/** Installed population and snapshot checks. This is a deterministic logic
 * probe, not a gameplay frame-rate sample or an on-device hit count. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {loadRelease} from '../../../../tools/pwa/offline-release.mjs';
import {productScope} from '../../../../tools/pwa/product-scope.mjs';
import {decodeEntry} from '../test-hub/field-codec.mjs';
import {installedBatch,victoriaMaps} from './scope.mjs';
import {prepareAdventureField} from '../../systems/adventure-map/map/prepare-field-content.mjs';
import {createMapInstanceAllocator,createMapRuntime,captureSnapshot,restoreSnapshot,mobActionFrame,mobPosition,
  validateMapRuntime} from '../../systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../systems/adventure-map/combat/mob/mob-simulation.mjs';
import {decideMobCombat} from '../../systems/adventure-map/combat/mob/mob-combat-state.mjs';

const [dir,out]=process.argv.slice(2);
assert.ok(dir && out,'Expected STAGING OUTPUT.json');
const {bundle,launch}=await loadRelease({read:name=>readFile(join(resolve(dir),name)),
  basePath:productScope('world-travel'),appId:'adventure-island',materialize:true});
const rows=new Map(bundle.content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(namespace,key)=>decodeEntry(rows.get(namespace+'/'+key));
const content={record:async(_,ns,key)=>({value:read(ns,key)})};
const stage=installedBatch(bundle.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>e.key));
const fields=[];
for(const id of victoriaMaps(stage)){
  const field=await prepareAdventureField(read('struct.AdventureFieldPlan','map'+id),content);
  const plan=field.mobPlan;
  const combatContext={playerId:'player:adventure',playerSessionToken:'population',sceneEpoch:1,contextRevision:0};
  const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext,skillSeed:0});
  const count=plan.placements.length;
  assert.equal(runtime.mobs.length,count);
  const templates=new Set(runtime.mobs.map(m=>m.templateId));
  const frozen=new Set();
  for(let tick=0;tick<5;tick++) {
    stepMobSimulation(runtime);
    for(const mob of runtime.mobs){
      const {frameIndex}=mobActionFrame(plan,mob);
      const clip=plan.templates.find(t=>t.templateId===mob.templateId).actions[mob.action];
      assert.ok(clip.frames[frameIndex]);
      if(clip.playback.mode==='freeze-first'){
        frozen.add(mob.templateId);
        assert.equal(frameIndex,0);
      }
    }
  }
  validateMapRuntime(runtime);
  const snapshot=captureSnapshot(runtime);
  const restored=restoreSnapshot(plan,snapshot,{combatContext});
  assert.equal(restored.kind,'restored',restored.reason);
  const resumed=restored.runtime;
  assert.equal(resumed.mobs.length,count);
  assert.equal(resumed.simulationTimeMs,100);
  // An isolated decision probe gives every placement a near target once,
  // including remote spawns a single player's position cannot cover.
  for(const mob of resumed.mobs) {
    const {worldX,worldY}=mobPosition(plan,mob);
    mob.ai.target={...combatContext};
    mob.ai.aggroRemainingMs=12000;
    const input={context:combatContext,player:{worldX,worldY,facing:'right',
      mainRect:{left:-12,top:-50,right:12,bottom:0}},protectionActive:false};
    decideMobCombat({...resumed,mobs:[mob]},input);
  }
  if(id==='103000201')assert.equal(count,120);
  if(id==='104040002')assert.deepEqual([count,templates.size],[106,12]);
  if(id==='105040305')assert.deepEqual([count,templates.size],[92,8]);
  if(id==='105090900')assert.ok(plan.templates.find(t=>t.templateId==='8130100')?.actions.attack3);
  fields.push({id,count,templates:templates.size,frozen:[...frozen],images:plan.preparedImages.length,
    bindings:plan.templates.reduce((n,t)=>n+t.skillBindings.length,0)});
}
const total=fields.reduce((n,f)=>n+f.count,0);
assert.equal(total,[0,0,1662,4412,5464,6974,7211][stage]);
await writeFile(out,JSON.stringify({bundleId:launch.bundleId,stage,total,fields},null,2));
console.log({stage,total,fields:fields.length,peak:fields.toSorted((a,b)=>b.images-a.images)[0]});
