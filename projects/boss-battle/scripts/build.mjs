import {bundle as skillBrowser} from '../../../src/presentation/components/ms-skill-visual/scripts/build.mjs';
import {SKILL_PRELOAD_LIMITS} from '../../../src/presentation/components/ms-skill-visual/src/skill-preload-policy.mjs';
import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {NPC_RENDER_CATALOG} from '../../../src/presentation/components/ms-npc/src/render-catalog.mjs';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, relative, isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {projectRoot, sourceRoot, adoptField, sha256} from './content.mjs';
import {buildPwaBundle} from '../../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs';
import {assertInstallationBudget} from '../../world-travel/scripts/pwa/assert-installation-budget.mjs';
import {installationSize} from './installation-size.mjs';
import {writeShell} from './shell.mjs';
import {sealProduct} from '../../../tools/pwa/offline-release.mjs';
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

// Scope the effect cache to this product's largest scene, including glyphs and the
// two clips that can coexist during an action change. The shared decoded pool still applies.
export function skillBudget(content) {
  let {maxBytes,maxResources} = SKILL_PRELOAD_LIMITS;
  const alternatives = content.filter(e => e.namespace === 'struct.BossBattleLoadouts' && e.key !== 'preview')
    .map(e => JSON.parse(Buffer.from(e.body, 'base64')).set);
  for (const e of content.filter(e => e.namespace === 'struct.BossBattleField')) {
    const f = JSON.parse(Buffer.from(e.body, 'base64'));
    const effects = f.root.children.filter(n => n.tag === 'ms-effect');
    const deferred = Object.values(f.boss?.onDemand ?? {}).flatMap(actions => Object.values(actions)
      .map(a => collectRenderResources(a.effect ?? a.body)));
    const bytes = frames => frames.reduce((n,v) => n + 4*v.width*v.height, 0);
    const shared = effects.filter(n => !n.key.startsWith('use:'));
    for (const player of [effects, ...alternatives.map(set => [shared, set])]) {
      const resident = collectRenderResources([player, f.boss?.glyphs, f.boss?.incomingGlyphs]);
      maxResources = Math.max(maxResources,resident.length + 2*Math.max(0,...deferred.map(fs => fs.length)));
      maxBytes = Math.max(maxBytes,bytes(resident) + 2*Math.max(0,...deferred.map(bytes)));
    }
  }
  return {maxBytes,maxResources};
}

export async function buildProject({sourceReport = resolve(sourceRoot, ".work/source-build/out/source-build.json")} = {}) {
  const root = resolve(projectRoot, '../..'), framework = resolve(root, 'frameworks/loom-realm');
  const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();
  assert.equal(git(framework, 'rev-parse', 'HEAD'), git(root, 'rev-parse', 'HEAD:frameworks/loom-realm'), 'framework must retain its reviewed pin');
  execFileSync(process.execPath, [resolve(root, 'tools/components/build.mjs')], {cwd: root, stdio: 'inherit'});
  const {source, payload: sourcePayload, fieldInput} = await readProductInput({sourceRoot, sourceReport});
  const field = await adoptField(fieldInput);
  const {content, mapIds, maps, initialAvatar, skillLevels, archives} = await buildMapContent(field, fieldInput.original, sourcePayload);
  const skillCache = skillBudget(content);
  const presentation = JSON.parse(await readFile(resolve(projectRoot, 'presentation.json')));
  for (const ref of presentation.scripts) {
    let script;
    if (ref.key.startsWith('controls/')) script = await readFile(resolve(framework, 'game-libs/game-common-controls/dist/browser/device-input.browser.js'));
    else if (ref.key.startsWith('ms-skill-visual/')) script = Buffer.from(skillBrowser(skillCache));
    else if (ref.key === 'boss-hud/boss-hud.browser.js') script = await readFile(resolve(projectRoot, 'presentation/boss-hud.browser.js'));
    else if (['core-preload/core-preload.browser.js', 'game-settings/game-settings.browser.js'].includes(ref.key)) {
      const result = await build({absWorkingDir: projectRoot, entryPoints: ['presentation/' + ref.key.split('/')[0] + '.browser.mjs'],
        bundle: true, format: 'iife', platform: 'browser', target: 'chrome140', write: false});
      script = Buffer.from(result.outputFiles[0].contents);
    } else script = await readFile(resolve(root, 'src/presentation/components', ref.key.split('/')[0], 'browser', ref.key.split('/')[1]));
    content.push({databasePath: ref.databasePath, kind: 'resource', namespace: 'resource.Presentation', key: ref.key,
      mime: 'text/javascript; charset=utf-8', encoding: 'base64', body: script.toString('base64')});
  }
  const executables = [], inputs = new Set();
  const gameEntryText = await readFile(resolve(projectRoot, 'game.json'), 'utf8');
  for (const {key} of JSON.parse(gameEntryText).subsystems) {
    const result = await build({absWorkingDir: projectRoot, entryPoints: [`systems/${key}/subsystem.mjs`], bundle: true,
      plugins: key === 'boss-map' ? [npcPermissions(content)] : [],
      format: 'esm', platform: 'browser', target: 'chrome140', write: false, metafile: true});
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
  const dist = resolve(projectRoot, 'dist'), outputDir = resolve(dist, 'staging/boss-battle');
  const inside = relative(dist, outputDir);
  assert.ok(inside && !inside.startsWith('..') && !isAbsolute(inside), 'builder cleanup must stay inside boss-battle/dist');
  await mkdir(dist, {recursive: true});
  const bundlePath = resolve(dist, 'installation-bundle.json');
  await writeFile(bundlePath, JSON.stringify(payload));
  const product = await buildPwaBundle({bundlePath, outputDir, appId: 'boss-battle', basePath: '/pwa/boss-battle/'});
  await writeShell(outputDir, payload);
  const release = await sealProduct(product);
  const report = {mapIds, maps, skillCache, initialAvatar, skillLevels, playerSkills: Object.keys(skillLevels).length, mapMonsters: maps.reduce((n, m) => n + m.bosses.length, 0),
    npcCount: maps.reduce((n, map) => n + map.npcs, 0),
    sourceSha256: field.sourceSha256, source: {archives, route: source.route, payloadSha256: source.steps.product.payloadSha256,
      freeMarket: source.steps.product.freeMarket, viewStamp: source.steps['source-view'].stamp},
    runtimeInputs: [...inputs].sort(), ...budget, installationSize: size, product, release};
  await writeFile(resolve(dist, 'build-report.json'), JSON.stringify(report, null, 2));
  return {mapIds: report.mapIds, npcCount: report.npcCount, ...budget, installationSize: size, outputDir};
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) console.log(JSON.stringify(await buildProject()));
