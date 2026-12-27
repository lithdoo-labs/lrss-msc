import {collectRenderResources} from '../../src/presentation/rendering/render-preparation.mjs';
import {readInstallation} from '../pwa/offline-release.mjs';
/** Same accepted Content, frozen original code versus current LRSS/MSC code. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,lstat} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {transformSync} from 'esbuild';
import {freeMarketCatalogs} from '../../tests/helpers/free-market-catalog.mjs';
import {decodeEntry} from '../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {installedStage} from '../../projects/world-travel/scripts/m10/scope.mjs';
import {verifyTravelSettings} from '../../projects/world-travel/scripts/test-hub/settings-content.mjs';
import {isWorldMapEntry} from '../../projects/world-travel/scripts/test-hub/world-map-content.mjs';
import {verifyAudio} from '../../projects/world-travel/scripts/test-hub/audio-content.mjs';
import {writeInstallShell} from '../../projects/world-travel/scripts/pwa/install-shell.mjs';
import {sealProduct} from '../pwa/offline-release.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url)),game=resolve(root,'projects/world-travel');
const out=resolve(root,'.work/original-new-comparison');await mkdir(out,{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex');
const raw=await readFile(resolve(root,'tests/fixtures/original-presentation.json.gz'));
const manifest=JSON.parse(await readFile(resolve(root,'tests/fixtures/original-presentation.manifest.json')));
assert.equal(sha(raw),manifest.snapshotSha256);const original=JSON.parse(gunzipSync(raw));
// The original build embedded NPC permissions as data in four scripts.
// Match the complete old literal exactly before substituting the reviewed
// catalog in memory. Both runtimes must see the same six-NPC hub.
const catalogs=await freeMarketCatalogs();
const frozenCatalog=JSON.stringify(catalogs.original);
const reviewedCatalog=JSON.stringify(catalogs.expected);
function bindCatalog(source,name,format) {
  // Field and viewport inline JSON. The NPC script and Worker went through esbuild.
  const literal=format==='json'?frozenCatalog:
    transformSync('catalog('+frozenCatalog+')',{minify:format==='minified'}).code.trim().slice('catalog('.length,-2);
  const parts=source.split(literal);
  assert.equal(parts.length,2,'expected one original NPC catalog in '+name);
  return parts.join(reviewedCatalog);
}
for(const name of ['ms-npc','ms-field','ms-viewport']) {
  const entry=original.scripts.find(e=>e.key===name+'/'+name+'.browser.js');
  const source=Buffer.from(entry.body,'base64').toString();
  entry.body=Buffer.from(bindCatalog(source,name,name==='ms-npc'?'esbuild':'json')).toString('base64');
}
const worker=original.executables.find(e=>e.logicalModule==='subsystems/adventure-map.mjs');
worker.source=bindCatalog(worker.source,worker.logicalModule,'minified');
worker.contentVersion='sha256:'+sha(worker.source);
const currentDir=resolve(game,process.env.GAME_STAGING_DIR??'dist/staging/adventure-island');
const current=JSON.parse(await readInstallation(currentDir));
const fields=current.content.filter(e=>e.namespace==='struct.AdventureFieldPlan');
assert.equal(installedStage(fields.map(e=>e.key)),4);
const {bundleId,...reference}=structuredClone(current);reference.executables=original.executables;
// Restore the original two-frame launch contract before installing the frozen worker.
const gameEntry=JSON.parse(reference.gameEntryText), launch=JSON.parse(reference.launchManifestText);
gameEntry.initial.input=null;
gameEntry.subsystems=gameEntry.subsystems.filter(s=>s.key!=='game-settings');
launch.subsystems=launch.subsystems.filter(s=>s.key!=='game-settings');
reference.gameEntryText=JSON.stringify(gameEntry);
reference.launchManifestText=JSON.stringify(launch);
await verifyTravelSettings(current,game);
const settingsScript='game-settings/game-settings.browser.js';
const menu=current.content.find(e=>e.namespace==='struct.AdventureLoadouts'&&e.key==='preview');
const dragon=current.content.find(e=>e.namespace==='struct.AdventureLoadouts'&&e.key==='dragon-knight');
const added=new Set(collectRenderResources([decodeEntry(menu),decodeEntry(dragon)])
  .map(({resource:r})=>r.namespace+'/'+r.key)
  .filter(k=>k.startsWith('resource.Skill/') || k.startsWith('resource.Avatar/dragon-knight/')));
const isSettings=e=>isWorldMapEntry(e) || e===dragon || e===menu || (e.namespace==='struct.AdventureLoadouts' && ['dragon-knight','preview'].includes(e.key)) ||
  e.namespace==='resource.Presentation' && e.key===settingsScript ||
  added.has(e.namespace+'/'+e.key);
const scripts=new Map(original.scripts.map(e=>[e.namespace+'/'+e.key,e]));
// The frozen Worker consumes raw JSON and has no audio adapter. Restore the exact
// bytes it understands, and verify the additive audio closure separately.
const audio = await verifyAudio(current,game);
const isAudio = e => e.namespace === 'resource.Sound' || e.namespace === 'struct.AdventureAudioPlan'
  || (e.namespace === 'resource.Presentation' && e.key === 'ms-audio/ms-audio.browser.js');
reference.presentation.scripts = reference.presentation.scripts.filter(s => s.key !== 'ms-audio/ms-audio.browser.js' && s.key !== settingsScript);
reference.content=reference.content.filter(e=>!isAudio(e)&&!isSettings(e)).map(e=>{
  if(e.namespace!=='struct.AdventureFieldPlan') return scripts.get(e.namespace+'/'+e.key)??e;
  const field=decodeEntry(e);
  const stored=JSON.parse(Buffer.from(e.body,'base64'));
  if(!stored.format)return e;
  const bytes=Buffer.from(JSON.stringify(field));
  assert.equal(sha(bytes),stored.sha256);
  return {...e,body:bytes.toString('base64')};
});
// The frozen Worker predates Helios and M10. Compare every decoded record
// below, but only install its original 123 maps in the legacy browser. The
// expanded raw JSON for all 271 maps also exceeds V8's string length limit.
const villages=await readFile(resolve(game,'scripts/wz_fsdb/village-walk-map-ids.txt'),'utf8');
const legacyKeys=new Set(['bootstrap','map910000000',...villages.trim().split(/\s+/u).map(id=>'map'+id)]);
assert.equal(legacyKeys.size,124);
const legacyContent=reference.content.filter(e=>e.namespace!=='struct.AdventureFieldPlan'||legacyKeys.has(e.key));
assert.equal(legacyContent.filter(e=>e.namespace==='struct.AdventureFieldPlan').length,legacyKeys.size);
await writeFile(resolve(out,'original-payload.json'),JSON.stringify({...reference,content:legacyContent}));
const staging=resolve(out,'original-staging');assert.equal(relative(out,staging),'original-staging');
for(const dir of [root,resolve(root,'.work'),out])assert.ok(!(await lstat(dir)).isSymbolicLink());
try{assert.ok(!(await lstat(staging)).isSymbolicLink());}catch(e){if(e.code!=='ENOENT')throw e;}
const build=spawnSync(process.execPath,[resolve(root,'frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs'),'--bundle',resolve(out,'original-payload.json'),'--app-id','adventure-island','--base-path','/pwa/v2/world-travel/','--output-dir',staging],{cwd:game,encoding:'utf8',maxBuffer:4*1024*1024});
assert.equal(build.status,0,build.stderr);await writeInstallShell(staging);
// The frozen comparison runs on its own loopback origin, before the current build.
await sealProduct(JSON.parse(build.stdout.trimEnd().split('\n').at(-1)), 1);
const reports={};
for(const [name,dir] of [['original',staging],['current',currentDir]]){
  console.log(`Checking ${name} game in Chromium`);
  const browserOut=resolve(out,name);
  const run=spawnSync(process.execPath,['scripts/test-hub/validate-pwa.mjs'],{cwd:game,env:{...process.env,GAME_STAGING_DIR:dir,GAME_BROWSER_OUTPUT:browserOut,GAME_FROZEN_PRESENTATION:name==='original'?'1':'0'},encoding:'utf8',maxBuffer:4*1024*1024});
  await writeFile(resolve(out,name+'.log'),(run.stdout??'')+(run.stderr??''));
  process.stdout.write(run.stdout??'');assert.equal(run.status,0,run.stderr??'browser failed');
  reports[name]=JSON.parse(await readFile(resolve(browserOut,'run.json')));
}
const project=r=>r.steps.map(s=>({name:s.name,status:s.status,map:s.evidence?.map,npcs:s.evidence?.npcs?.map(n=>n.id),city:s.evidence?.city?.map,back:s.evidence?.back?.map}));
const baseline=project(reports.original), published=project(reports.current);
const cities=steps=>steps.flatMap(step=>step.city?[step.city]:[]);
assert.deepEqual(cities(baseline),['200000000','211000100','230000000']);
assert.deepEqual(cities(published),[...cities(baseline),'220000000','221000000']);
for(const step of published){
  assert.equal(step.status,'passed');
  if(step.city) assert.equal(step.back,'910000000');
}
assert.deepEqual(published.filter(step=>!step.city||legacyKeys.has('map'+step.city)),baseline);
const data=reference.content.filter(e=>!scripts.has(e.namespace+'/'+e.key));
const shipped=current.content.filter(e=>!isAudio(e)&&!isSettings(e)&&!scripts.has(e.namespace+'/'+e.key));
assert.equal(data.length,shipped.length);
for (const [i,entry] of data.entries()) {
  const installed=shipped[i];
  if (entry.namespace==='struct.AdventureFieldPlan') {
    assert.deepEqual({...installed,body:entry.body},entry);
    assert.deepEqual(decodeEntry(installed), decodeEntry(entry));
  } else assert.deepEqual(entry,installed);
}
const result={status:'passed',audio,scope:'All 271 map records checked after decoding, audio verified separately. Chromium checks the three shared hub routes on both builds and both additional routes on the published build.',originalBundle:reports.original.bundleId,currentBundle:reports.current.bundleId,unchangedContentEntries:data.length,steps:project(reports.current),browser:reports.current.browser};
await writeFile(resolve(out,'comparison.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
