// #31/33/35. Installed skill releases and cross-map preparation, no writes.
import assert from 'node:assert/strict';
import {advanceControls} from '../../../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs';
import {createSkillRandom} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-random.mjs';
import {prepareCrossMapPortalCommit} from '../../../../projects/world-travel/systems/adventure-map/portal/host/portal-runtime-bridge.mjs';
import {carryPortalControls} from '../../../../projects/world-travel/systems/adventure-map/portal/logic/portal-control-carry.mjs';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
const stage=await readInstalledBundle(process.argv[2]);
const records=new Map(stage.content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,key)=>decodeEntry(records.get(ns+'/'+key));
const reader={record:async (_,ns,key)=>({value:read(ns,key)})};
const field=async id=>prepareAdventureField(read('struct.AdventureFieldPlan','map'+id),reader);

const bootstrapMapId=read('struct.AdventureFieldPlan','bootstrap').mapId;
const empty=()=>({playerEffects:[],applicationSequence:0});
const runtime=plan=>({plan,instanceGeneration:1,skillRandom:createSkillRandom(1)});
function release(plan,templateId,family) {
  const t=plan.templates.find(t=>t.templateId===templateId);
  const binding=t.skillBindings.find(b=>b.family===family);
  return {templateId,instanceId:'isolated',serial:1,binding};
}
for(const [origin,templateId,level,target,count,duration] of [
  ['211010000','6090001',4,211000000,9,1050],
  ['103000105','5090000',5,103000100,1,1200],
  ['222010300','6090003',9,222000000,6,1320],
]) {
  const sourcePlan=await field(origin);
  const draft=runtime(sourcePlan.mobPlan);
  const row=release(draft.plan,templateId,'banish');
  const prior=empty();
  const effects=advanceControls(prior,[row,{...row,serial:2}],draft);
  const b=effects.banish;
  assert.equal(b,row.binding);
  assert.deepEqual([b.skillId,b.level,b.destination,b.matchingPortals.length,b.releaseAgeMs],
    [129,level,{field:target,portal:'sp'},count,20]);
  assert.equal(draft.skillRandom.cursor,0);
  assert.equal(effects.dispelReleased,false);
  const prepare=banish=>prepareCrossMapPortalCommit({
    scope:reader,signal:new AbortController().signal,sourcePlan,bootstrapMapId,
    sourcePortal:{targetMap:target},travelToken:1,banish,deferCommit:true
  });
  const stale={...b,matchingPortals:b.matchingPortals.map(p=>({...p,x:p.x+1}))};
  assert.deepEqual(await prepare(stale),{ok:false,code:'BANISH_TARGET_SPAWN_MISMATCH'});
  assert.deepEqual(prior,empty());
  const result=await prepare({...b,matchingPortals:b.matchingPortals.slice().reverse()});
  assert.equal(result.ok,true,result.code);
  const {targetPlan,targetPortal}=result.ticket;
  assert.deepEqual([targetPlan.mapId,targetPortal.name,targetPortal.sourceOrder],[String(target),'sp',0]);
  const carry=carryPortalControls(prior,b);
  assert.equal(carry.arrivalEffects.length,1);
  assert.deepEqual([carry.arrivalEffects[0].family,carry.arrivalEffects[0].remainingMs],['banish',duration]);
  assert.deepEqual(prior,empty());
}
for(const [map,templateId] of [['230040400','8150100'],['230030200','9410051']]) {
  const draft=runtime((await field(map)).mobPlan);
  const row=release(draft.plan,templateId,'dispel');
  const active=advanceControls(empty(),[row],draft);
  assert.deepEqual([row.binding.skillId,row.binding.level,active.dispelReleased,draft.skillRandom.cursor],[127,3,true,0]);
  assert.equal(active.banish,undefined);
  assert.equal(active.playerEffects[0].remainingMs,100);
  let tick=active;
  for(let i=0;i<5;i++) {
    tick=advanceControls(tick,[],draft);
    assert.equal(tick.dispelReleased,false);
    assert.equal(tick.playerEffects.length,Number(i<4));
  }
}
const draft=runtime((await field('222010300')).mobPlan);
const row=release(draft.plan,'5100004','curse');
assert.deepEqual([row.binding.skillId,row.binding.level,row.binding.probabilityPercent],[124,4,30]);
// Seed 1 misses the first attempt, so a second release is still eligible.
const retried=advanceControls(empty(),[row,{...row,serial:2}],draft);
assert.deepEqual([retried.applicationSequence,retried.playerEffects.length,draft.skillRandom.cursor],[1,1,2]);
draft.skillRandom=createSkillRandom(5);
const active=advanceControls(empty(),[row,{...row,serial:2}],draft);
assert.deepEqual([active.applicationSequence,active.playerEffects[0].remainingMs,draft.skillRandom.cursor],[1,15000,1]);
const again=advanceControls(active,[{...row,serial:3}],draft);
assert.deepEqual([again.applicationSequence,again.playerEffects[0].remainingMs,draft.skillRandom.cursor],[1,14980,1]);
// The second sample of this seed misses. A draw while occupied would alter the next outcome.
let expired=again;
for(let i=0;i<748;i++)expired=advanceControls(expired,[],draft);
assert.equal(expired.playerEffects[0].remainingMs,20);
expired=advanceControls(expired,[{...row,serial:4}],draft);
assert.deepEqual([expired.applicationSequence,expired.playerEffects.length,draft.skillRandom.cursor],[1,0,2]);
console.log('WT 3 banish targets including stale destinations and arrival clips, 2 dispels, curse overlap and expiry');
