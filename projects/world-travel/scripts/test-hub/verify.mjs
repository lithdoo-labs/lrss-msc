/** Verify the installed hub bytes against the current executable and classic artifacts. */
import {expandMobFrames} from '../m11/mob-frames.mjs';
import {verifyAudio} from './audio-content.mjs';
import {decodeEntry as decode} from './field-codec.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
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
 * M87 input assembled by the source pipeline in the same run.
 */
export async function verifyInstalledHub({victoriaRoot,stagingDir='dist/staging/adventure-island',gameRoot=process.cwd(),heliosRoot,base,worldMapSource}={}){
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
  const worldMap = await verifyTravelSettings(logical, root, worldMapSource);
  const audio = await verifyAudio(logical, root);
  const report={audio,worldMap,...distribution,bundleId:payload.bundleId,...digest,initialMapId:'910000000',classicArtifacts:payload.presentation.scripts.length,
    workerSha256:sha(executable.source),...assertInstallationBudget(payload)};
  const flow=await verifyFlowFields(logical,{victoriaRoot,heliosRoot,base,gameRoot:root});
  const {auditTravel,assertTravelScope} = await import('../m11/audit-travel.mjs');
  const travel = await auditTravel(logical.content);
  assertTravelScope(travel, worldMap.spots);
  report.travel = travel;
  return {report,flow,payload};
}
