// #42/44. Coincident placements keep per-slot identity through retirement and snapshot restoration.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {captureSnapshot,createMapInstanceAllocator,createMapRuntime,restoreSnapshot,validateMapRuntime,mobPosition,spawnSkillMobs} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';

const {content}=await readInstalledBundle(process.argv[2]);
const entries=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,key)=>decodeEntry(entries.get(ns+'/'+key));
const reader={record:async(_,ns,key)=>({value:read(ns,key)})};
const context={playerId:'player:adventure',playerSessionToken:'life',sceneEpoch:1,contextRevision:0};
const children=(r,p)=>r.mobs.filter(m=>m.summon?.owner===p.instanceId);
const position=(plan,m)=>{const {worldX,worldY}=mobPosition(plan,m);return [worldX,worldY];};
function kill(r,m){
  applyMobCombatReaction(r.plan,m,{eventId:'death:'+m.instanceId,targetInstanceId:m.instanceId,
    action:'die1',restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,context);
}
function resume(r){
  const snapshot=captureSnapshot(r);
  const next=restoreSnapshot(r.plan,snapshot,{combatContext:{...context,sceneEpoch:2}});
  assert.equal(next.kind,'restored');
  assert.deepEqual(next.runtime.mobs.map(m=>m.instanceId),r.mobs.map(m=>m.instanceId));
  return next.runtime;
}
async function map(id){
  const field=await prepareAdventureField(read('struct.AdventureFieldPlan','map'+id),reader);
  return createMapRuntime(field.mobPlan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});
}
for(const mapId of ['230040000','230040100','230040200','230040400']){
  const r=await map(mapId),parents=r.mobs.filter(m=>m.templateId==='8140555');
  assert.ok(parents.length);
  for(const p of parents)kill(r,p);
  for(let i=0;i<50;i++)stepMobSimulation(r);
  assert.ok(parents.every(p=>p.combat.life==='dying'&&!children(r,p).length));
  const restored=resume(r);
  for(const world of [r,restored]){
    stepMobSimulation(world);
    for(const original of parents){
      const p=world.mobs.find(m=>m.instanceId===original.instanceId);
      const next=children(world,p);
      assert.equal(p.combat.life,'retired');
      assert.deepEqual(next.map(m=>m.summon.slot),[0,1,2,3,4,5]);
      for(const child of next){
        assert.equal(child.templateId,'7130020');
        assert.equal(child.actionElapsedMs,0);
        assert.deepEqual(position(world.plan,child),position(world.plan,p));
      }
      assert.equal(new Set(next.map(m=>m.summon.placement.seed32)).size,6);
    }
    validateMapRuntime(world);
  }
  const facts=world=>world.mobs.filter(m=>m.summon).map(m=>[m.instanceId,m.summon]);
  assert.deepEqual(facts(r),facts(restored));
  const entered=resume(r);
  stepMobSimulation(entered);
  assert.deepEqual(facts(entered),facts(r));
  console.log(mapId,parents.length,'parents',facts(r).length,'children, identical positions at birth');
}
const r=await map('211040101');
const parent=r.mobs.find(m=>m.templateId==='8220001');
const rule=r.plan.templates.find(t=>t.templateId===parent.templateId).skillBindings.find(b=>b.family==='summon');
parent.skill.cast={serial:parent.skill.nextSerial++,facing:'left'};
Object.assign(parent.skill,{cursor:1,extraCooldowns:[0,0]});
spawnSkillMobs(r,parent,rule);
parent.skill.cast=null;
const pair=children(r,parent);
assert.deepEqual(pair.map(m=>m.summon.slot),[0,1]);
assert.deepEqual(position(r.plan,pair[0]),position(r.plan,pair[1]));
assert.notEqual(pair[0].instanceId,pair[1].instanceId);
kill(r,pair[0]);
const back=resume(r);
assert.deepEqual(children(back,parent).map(m=>m.combat.life),['dying','alive']);
console.log('211040101 two coincident 200/77 siblings retain distinct life states');
