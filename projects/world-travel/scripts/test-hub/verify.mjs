/** Verify the installed hub bytes against the current executable and classic artifacts. */
import {expandMobFrames} from '../m11/mob-frames.mjs';
import {verifyAudio} from './audio-content.mjs';
import {decodeEntry as decode} from './field-codec.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {verifyTravelSettings} from './settings-content.mjs';
import {CONTENT_SCRIPT_SOURCE_BINDINGS,bundleExecutableSource} from '../pwa/build-installation-bundle.mjs';
import {INSTALL_BASE_PATH, assertInstallShell} from '../pwa/install-shell.mjs';
import {installedBundleDigest,loadRelease} from '../../../../tools/pwa/offline-release.mjs';
import {assertInstallationBudget} from '../pwa/assert-installation-budget.mjs';
import {verifyFlowFields} from './verify-flow-fields.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
/**
 * `stagingDir` is the installed product, `gameRoot` is where the classic
 * artifacts and the production subsystem are bundled from, and `base` is the
 * M87 package the hub was composed on (the frozen reviewed package by default,
 * or the package the from-source pipeline assembled in the same run).
 */
export async function verifyInstalledHub({m10=0,m11=0,victoriaRoot,stagingDir='dist/staging/adventure-island',gameRoot=process.cwd(),heliosRoot,base,worldMapSource}={}){
  const root=resolve(gameRoot);
  const {bundle:payload,distribution}=await loadRelease({read:name=>readFile(join(stagingDir,name)),
    basePath:INSTALL_BASE_PATH,appId:'adventure-island',materialize:true});
  const digest=installedBundleDigest(payload);
  for(const [id,file] of Object.entries(CONTENT_SCRIPT_SOURCE_BINDINGS)){
    const [,ns,key]=id.split('\0'),e=payload.content.find(e=>e.namespace===ns&&e.key===key);assert.equal(e.body,(await readFile(resolve(root,file))).toString('base64'),'stale classic '+file);
  }
  const executable=payload.executables.find(e=>e.logicalModule==='subsystems/adventure-map.mjs');
  assert.equal(executable.source,await bundleExecutableSource(root,resolve(root,'systems/adventure-map/subsystem.mjs'),executable.logicalModule),'stale production executable');
  assert.equal(decode(payload.content.find(e=>e.namespace==='struct.AdventureFieldPlan'&&e.key==='bootstrap')).mapId,'910000000');
  assert.equal(decode(payload.content.find(e=>e.namespace==='struct.AdventureFieldPlan'&&e.key==='map222000000')).mapId,'222000000');
  await assertInstallShell(stagingDir,payload);
  const logical = expandMobFrames(payload);
  const full = JSON.parse(payload.gameEntryText).initial.input?.settings || m10 === 4;
  const worldMap = full ? await verifyTravelSettings(logical, root, worldMapSource) : undefined;
  const audio = await verifyAudio(logical, root);
  const report={audio,worldMap,...distribution,bundleId:payload.bundleId,...digest,initialMapId:'910000000',classicArtifacts:payload.presentation.scripts.length,
    workerSha256:sha(executable.source),...assertInstallationBudget(payload)};
  const flow=await verifyFlowFields(logical,{m10,m11,victoriaRoot,heliosRoot,base,gameRoot:root});
  if (m11) {
    const {auditTravel,assertTravelScope} = await import('../m11/audit-travel.mjs');
    const travel = await auditTravel(logical.content);
    assert.equal(travel.stage,m11);
    assertTravelScope(travel);
    report.travel = travel;
  }
  return {report,flow,payload};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const {report,flow}=await verifyInstalledHub();
  await mkdir('.work/test-hub',{recursive:true});await writeFile('.work/test-hub/installation.json',JSON.stringify(report,null,2)+'\n');
  await writeFile('.work/test-hub/flow-fields.json',JSON.stringify(flow,null,2)+'\n');
  await import('./audit-costs.mjs');console.log(JSON.stringify(report));
}
