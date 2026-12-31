import {bundle as skillBrowser} from '../../../src/presentation/components/ms-skill-visual/scripts/build.mjs';
import {auditSkills} from './skill-budget.mjs';
export {skillBudget} from './skill-budget.mjs';
import {NPC_RENDER_CATALOG} from '../../../src/presentation/components/ms-npc/src/render-catalog.mjs';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, relative, isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {projectRoot, sourceRoot, adoptField, sha256} from './content.mjs';
import {buildPwaBundle} from '../../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs';
import {assertRepositoryFrameworkPin} from '../../world-travel/scripts/pwa/build-installation-bundle.mjs';
import {assertInstallationBudget} from '../../world-travel/scripts/pwa/assert-installation-budget.mjs';
import {installationSize} from './installation-size.mjs';
import {BATTLE_SCOPE, writeShell} from './shell.mjs';
import {inspectStage, sealProduct} from '../../../tools/pwa/offline-release.mjs';
import {buildMapContent} from './map-input.mjs';
import {readProductInput} from './product-input.mjs';

// The map worker validates complete candidate scenes. Keep only the reviewed NPC
// permissions reachable from this installation, without trusting record data as permissions.
function npcPermissions(content) {
  const plans = {}, templates = {};
  for (const entry of content.filter(e => e.namespace === 'struct.BossBattleField')) {
    const field = JSON.parse(Buffer.from(entry.body, 'base64'));
    for (const node of field.root.children) {
      const npc = node.children.find(child => child.tag === 'ms-npc');
      if (!npc) continue;
      const {planStamp, templateId} = npc.data;
      const plan = NPC_RENDER_CATALOG.plans[planStamp];
      assert.ok(plan?.mapId === field.mapId && plan.templates.includes(templateId));
      plans[planStamp] = plan;
      for (const id of plan.templates) {
        assert.ok(NPC_RENDER_CATALOG.templates[id]);
        templates[id] = NPC_RENDER_CATALOG.templates[id];
      }
    }
  }
  const catalog = {plans, templates, markerClips: NPC_RENDER_CATALOG.markerClips};
  return {name: 'boss-npc-permissions', setup(builder) {
    builder.onLoad({filter: /[\\/]ms-npc[\\/]src[\\/]render-catalog\.mjs$/}, () => ({
      contents: 'export const NPC_RENDER_CATALOG = Object.freeze(' + JSON.stringify(catalog) + ');',
    }));
  }};
}

export async function buildProject({sourceReport = resolve(sourceRoot, ".work/source-build/out/source-build.json"), validatePianus=false} = {}) {
  const root = resolve(projectRoot, '../..'), framework = resolve(root, 'frameworks/loom-realm');
  assertRepositoryFrameworkPin(root, framework);
  execFileSync(process.execPath, [resolve(root, 'tools/components/build.mjs')], {cwd: root, stdio: 'inherit'});
  const {source, payload: sourcePayload, fieldInput} = await readProductInput({sourceRoot, sourceReport});
  const field = await adoptField(fieldInput);
  const packages = await buildMapContent(field,fieldInput.original,sourcePayload,false,validatePianus);
  if (!validatePianus) return sealBuild(packages,field,source,root,framework);
  const results = [];
  for (const variant of packages) results.push(await sealBuild(variant,field,source,root,framework));
  return results;
}

async function sealBuild({content,mapIds,maps,initialAvatar,skillLevels,archives,side},field,source,root,framework) {
  const skillAudit = auditSkills(content);
  const skillCache = skillAudit.limits;
  // The three component entry points normally carry the entire World Travel
  // catalog. Compile against exactly the same permissions as the BB map worker.
  const scopedComponents = new Map([
    ['ms-field','elements'],['ms-npc','ms-npc'],['ms-viewport','element'],
  ]);
  const permissions = npcPermissions(content);
  const presentation = JSON.parse(await readFile(resolve(projectRoot, 'presentation.json')));
  for (const ref of presentation.scripts) {
    const component = ref.key.split('/')[0];
    let script;
    if (ref.key.startsWith('controls/')) script = await readFile(resolve(framework, 'game-libs/game-common-controls/dist/browser/device-input.browser.js'));
    else if (ref.key.startsWith('ms-skill-visual/')) script = Buffer.from(skillBrowser(skillCache));
    else if (ref.key === 'boss-hud/boss-hud.browser.js') script = await readFile(resolve(projectRoot, 'presentation/boss-hud.browser.js'));
    else if (scopedComponents.has(component) || ['core-preload','game-settings'].includes(component)) {
      const scoped = scopedComponents.get(component);
      const entry = scoped ? resolve(root,'src/presentation/components',component,'src',scoped+'.mjs')
        : 'presentation/'+component+'.browser.mjs';
      const result = await build({absWorkingDir: projectRoot, entryPoints:[entry],
        plugins: scoped ? [permissions] : [], minifyWhitespace: !!scoped,
        bundle: true, format: 'iife', platform: 'browser', target: 'chrome140', write: false, metafile: true});
      for (const file of Object.keys(result.metafile.inputs)) {
        const name = relative(root, resolve(projectRoot, file)).replaceAll('\\', '/');
        assert.ok(!name.startsWith('projects/world-travel/'), 'browser must not import World Travel product code: ' + name);
      }
      script = Buffer.from(result.outputFiles[0].contents);
    } else script = await readFile(resolve(root, 'src/presentation/components', ref.key.split('/')[0], 'browser', ref.key.split('/')[1]));
    content.push({databasePath: ref.databasePath, kind: 'resource', namespace: 'resource.Presentation', key: ref.key,
      mime: 'text/javascript; charset=utf-8', encoding: 'base64', body: script.toString('base64')});
  }
  const executables = [], inputs = new Set();
  const gameEntryText = await readFile(resolve(projectRoot, 'game.json'), 'utf8');
  for (const {key} of JSON.parse(gameEntryText).subsystems) {
    const result = await build({absWorkingDir: projectRoot, entryPoints: [`systems/${key}/subsystem.mjs`], bundle: true,
      plugins: key === 'boss-map' ? [permissions] : [],
      format: 'esm', platform: 'browser', target: 'chrome140', minifyWhitespace: true, write: false, metafile: true});
    for (const file of Object.keys(result.metafile.inputs)) {
      const path = resolve(projectRoot, file), name = relative(root, path).replaceAll('\\', '/');
      assert.ok(!name.startsWith('projects/world-travel/'), 'runtime must not import World Travel product code: ' + name);
      inputs.add(name);
    }
    assert.ok(Object.values(result.metafile.outputs).every(output => output.imports.length === 0));
    const source = result.outputFiles[0].text;
    executables.push({logicalModule: `subsystems/${key}.mjs`, mime: 'text/javascript', source, contentVersion: 'sha256:' + sha256(source)});
  }
  const payload = {formatVersion: 1, gameEntryText,
    launchManifestText: await readFile(resolve(projectRoot, 'launch.pwa.json'), 'utf8'), presentation, executables,
    content: content.sort((a, b) => (a.namespace + '/' + a.key).localeCompare(b.namespace + '/' + b.key, 'en'))};
  const budget = assertInstallationBudget(payload);
  const {temporaryBudget} = JSON.parse(await readFile(resolve(projectRoot, 'content/project.json')));
  const size = installationSize(content, budget.conservativeInstallationBytes, maps, temporaryBudget);
  if (size.overWarning) console.warn('Boss Battle non-audio content ' +
    (size.nonAudioBytes / 1024 ** 2).toFixed(2) + ' MiB exceeds temporary target ' + size.temporaryWarningMiB + ' MiB');
  // Keep single-side test installs outside the publication tree.
  const dist = side ? resolve(projectRoot,'.work/pianus',side) : resolve(projectRoot,'dist');
  const outputDir = resolve(dist, 'staging/boss-battle');
  const inside = relative(dist, outputDir);
  assert.ok(inside && !inside.startsWith('..') && !isAbsolute(inside), 'builder cleanup must stay inside the selected build directory');
  await mkdir(dist, {recursive: true});
  const bundlePath = resolve(dist, 'installation-bundle.json');
  await writeFile(bundlePath, JSON.stringify(payload));
  const product = await buildPwaBundle({bundlePath, outputDir, appId: 'boss-battle', basePath: BATTLE_SCOPE});
  await writeShell(outputDir, payload);
  const release = await sealProduct(product);
  const {distribution} = await inspectStage(outputDir, {payload});
  const report = {mapIds, maps, skillCache, skillAudit, initialAvatar, skillLevels, playerSkills: Object.keys(skillLevels).length, mapMonsters: maps.reduce((n, m) => n + m.bosses.length, 0),
    npcCount: maps.reduce((n, map) => n + map.npcs, 0),
    sourceSha256: field.sourceSha256, source: {archives, route: source.route, payloadSha256: source.steps.product.payloadSha256,
      freeMarket: source.steps.product.freeMarket, bossSource: source.steps.product.bossSource,
      viewStamp: source.steps['source-view'].stamp},
    runtimeInputs: [...inputs].sort(), ...budget, installationSize: size, product, release, distribution};
  await writeFile(resolve(dist, 'build-report.json'), JSON.stringify(report, null, 2));
  return {mapIds: report.mapIds, npcCount: report.npcCount, ...budget, installationSize: size, outputDir};
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) console.log(JSON.stringify(await buildProject({validatePianus:process.argv.includes('--pianus')})));
