import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonicalJson} from '../../../../src/content/identity/canonical-json.mjs';
import {loadSkillPlayer,prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {createMapInstanceAllocator,createMapRuntime,spawnSkillMobs,captureSnapshot,restoreSnapshot,validateMapRuntime,mobPosition} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {projectCasterEffects} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {beginPlayerAttack} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs';
import {createMapAttackState,stepMapAttackTick} from '../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs';
const stage=await readInstalledBundle(process.argv[2]);
const lookup=new Map(stage.content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,key)=>decodeEntry(lookup.get(ns+'/'+key));
const content={record:async(_,ns,key)=>({value:read(ns,key)})};
const context={playerId:'player:adventure',playerSessionToken:'summons',sceneEpoch:1,contextRevision:0};
async function field(map) {
  const raw=read('struct.AdventureFieldPlan','map'+map);
  return (await prepareSkillField(raw,content)).mobPlan;
}
const create=plan=>createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});
const children=(r,m)=>r.mobs.filter(c=>c.summon?.owner===m.instanceId);
const byId=(r,tid)=>r.mobs.filter(m=>m.templateId===tid);
function spawn(r,parent) {
  const b=r.plan.templates.find(t=>t.templateId===parent.templateId).skillBindings.find(b=>b.family==='summon');
  parent.skill.cast={serial:parent.skill.nextSerial++,facing:'left'};
  if (parent.templateId==='8220001') Object.assign(parent.skill,{cursor:1,extraCooldowns:[0,0]});
  spawnSkillMobs(r,parent,b);
  const count=r.mobs.length;
  spawnSkillMobs(r,parent,b);
  assert.equal(r.mobs.length,count);
  parent.skill.cast=null;
  validateMapRuntime(r);
}
function kill(r,m) {
  applyMobCombatReaction(r.plan,m,{eventId:'terminal',targetInstanceId:m.instanceId,action:'die1',
    restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,context);
}
async function hitParent(r,parent){
 const {plan}=r, contentPlan=await loadSkillPlayer(content,null,plan);
 parent.combat.skillHitCount=2;
 const initial=createMapAttackState(r,{contentPlan,sceneEpoch:1});
 let state=beginPlayerAttack(initial,{sceneEpoch:1,serial:1,skillId:'5121005',facing:'left',
    attackSpeed:6,startedAtMs:0,elapsedMs:0},{ready:true,crossMapPreparing:false}).state;
 while(state.atMs<300) {
   stepMobSimulation(r);
   const point=mobPosition(plan,r.mobs.find(m=>m.instanceId===parent.instanceId));
   const tick=stepMapAttackTick(r,state,{sceneEpoch:1,mapGeneration:r.instanceGeneration,atMs:state.atMs+20,
      player:{worldX:point.worldX+100,worldY:point.worldY},cancel:null,eventSequence:state.eventSequenceFloor,numberSlots:8});
   assert.equal(tick.kind,'stepped',String(tick.error));
   state=tick.state;
 }
}

const effects=r=>projectCasterEffects(r).filter(e=>e.effect.effectClass==='summon');
const advance=(r,ticks)=>{for(let i=0;i<ticks;i++)stepMobSimulation(r);};
function roundtrip(r){
  const snapshot=captureSnapshot(r), next={...context,sceneEpoch:2};
  const back=restoreSnapshot(r.plan,snapshot,{combatContext:next});
  assert.equal(back.kind,'restored');
  assert.deepEqual(back.runtime.mobs.map(m=>m.instanceId),r.mobs.map(m=>m.instanceId));
  assert.equal(effects(back.runtime).length,0,'saved birth effects must not replay');
  for (const corrupt of [
    m=>{m.summon.bornMs=0;},
    m=>{m.summon.release={atMs:820,worldX:0,worldY:0};},
    m=>{m.summon.placement.worldY-=1;},
    m=>{m.summon.placement.depthAnchor.source='inferred';},
    m=>{m.summon.serial+=1;},
    m=>{m.summon.owner='stale';}
  ]) {
    const stale=structuredClone(snapshot);
    corrupt(stale.mobs.find(m=>m.summon));
    assert.notEqual(restoreSnapshot(r.plan,stale,{combatContext:next}).kind,'restored');
  }
  assert.equal(restoreSnapshot(r.plan,{...snapshot,instanceGeneration:snapshot.instanceGeneration+1},
    {combatContext:next}).kind,'invalid-snapshot');
  return back.runtime;
}

const plan6=await field('221040201'),plan1=await field('211040101');
// #43. A child killed before (or on) release must not start a birth track
// during its death pose. An earlier release finishes at its original point.
for (const [plan,tid,start,delay,count] of [[plan1,'8220001',0,120,4],[plan6,'4240000',820,100,8]]) {
  const template=plan.templates.find(t=>t.templateId===tid);
  const clip=template.skillBindings.find(b=>b.family==='summon').clips.externalSummon;
  assert.deepEqual(clip.frames.map(f=>f.durationMs),Array(count).fill(delay));
  for (const lethal of [start-20,start,start+20].filter(n=>n>=0)) {
    const r=create(plan),[p]=byId(r,tid);
    spawn(r,p);
    const id=children(r,p)[0].instanceId;
    const child=()=>r.mobs.find(m=>m.instanceId===id);
    const track=()=>effects(r).find(e=>e.effect.owner.instanceId===id)?.node;
    const die=plan.templates.find(t=>t.templateId===child().templateId).actions.die1;
    assert.ok(die.frames.reduce((n,f)=>n+f.durationMs,0)>count*delay);
    advance(r,lethal/20);
    const before=track();
    kill(r,child());
    assert.equal(child().combat.life,'dying');
    const back=roundtrip(r);
    advance(back,2);
    assert.equal(effects(back).length,0);
    while (r.simulationTimeMs<start+delay*count) {
      const visible=track();
      if (lethal<=start) assert.equal(visible,undefined);
      else {
        assert.equal(visible.key,before.key);
        for (const k of ['world-x','world-y']) assert.equal(visible.attrs[k],before.attrs[k]);
        assert.equal(Number(visible.attrs['frame-index']),Math.floor((r.simulationTimeMs-start)/delay));
      }
      advance(r,1);
    }
    assert.equal(track(),undefined);
    validateMapRuntime(r);
  }
  console.log('birth during child death',tid,start,delay*count,'ms, no replay after restore');
}
// Reproduce the old derived map identity by dropping only the new control policy.
for (const plan of [plan1,plan6]) {
  const {compatibilityStamp,...payload}=plan;
  const stamp=()=> 'sha256:'+createHash('sha256').update(canonicalJson(payload)).digest('hex');
  assert.equal(stamp(),compatibilityStamp);
  assert.equal(payload.controlStreamPolicy,'gms062-controller');
  delete payload.controlStreamPolicy;
  const old={...captureSnapshot(create(plan)),compatibilityStamp:stamp()};
  assert.deepEqual(restoreSnapshot(plan,old,{combatContext:context}),
    {kind:'invalid-snapshot',reason:'incompatible snapshot'});
}
{
  const r=create(plan6), parents=byId(r,'4240000');
  assert.equal(parents.length,3);
  for(const parent of parents) for(let i=0;i<4;i++)spawn(r,parent);
  assert.deepEqual(parents.map(p=>children(r,p).length),[3,3,3]);
  assert.equal(new Set(r.mobs.map(m=>m.instanceId)).size,r.mobs.length);
  advance(r,39);
  assert.equal(effects(r).length,0);
  const replaced=roundtrip(r);
  advance(replaced,1);
  assert.equal(effects(replaced).length,0);
  advance(r,1);
  assert.equal(effects(r).length,0);
  const anchors=r.mobs.filter(m=>m.summon).map(m=>mobPosition(r.plan,m));
  const coords=()=>effects(r).map(({node:{attrs:a}})=>[Number(a['world-x']),Number(a['world-y'])]);
  advance(r,1);
  assert.equal(effects(r).length,9);
  const begin=coords();
  assert.deepEqual(begin,anchors.map(p=>[p.worldX,p.worldY]));
  roundtrip(r);
  advance(r,39);
  assert.equal(effects(r).length,9);
  assert.deepEqual(coords(),begin);
  assert.ok(r.mobs.filter(m=>m.summon).some((m,i)=>mobPosition(r.plan,m).worldX!==anchors[i].worldX));
  advance(r,1);
  assert.equal(effects(r).length,0);
  console.log('three same-template parents, quota 3 each, 780/800/820/1600/1620, fixed point, departure and stale snapshots');
}
{
  const r=create(plan1),[parent]=byId(r,'8220001');
  for(let n=0;n<15;n++)spawn(r,parent);
  const c=children(r,parent);
  assert.equal(c.length,30);
  kill(r,c[0]);
  spawn(r,parent);
  assert.deepEqual(children(r,parent).map(m=>m.instanceId),c.map(m=>m.instanceId));
  for(let i=0; i<200 && children(r,parent).length===30;i++)advance(r,1);
  assert.equal(children(r,parent).length,29);
  spawn(r,parent);
  const now=children(r,parent);
  assert.equal(now.length,30);
  assert.equal(now.at(-1).summon.slot,0);
  assert.notEqual(now.at(-1).instanceId,c[0].instanceId);
  assert.equal(now.filter(m=>m.summon.serial===now.at(-1).summon.serial).length,1);
  roundtrip(r);
  console.log('two-slot summon, dying child holds quota, one free slot -> one new child');
}
for(const [plan,tid] of [[plan1,'8220001'],[plan6,'4240000']]) {
  const r=create(plan), parents=byId(r,tid);
  for(const p of parents)spawn(r,p);
  const siblings=parents.slice(1).flatMap(p=>children(r,p).map(m=>m.instanceId));
  if(tid==='4240000') advance(r,41);
  assert.ok(effects(r).length);
  await hitParent(r,parents[0]);
  const [first,...rest]=byId(r,tid);
  assert.equal(first.combat.life,'dying');
  assert.equal(children(r,first).length,0);
  assert.deepEqual(rest.flatMap(m=>children(r,m).map(c=>c.instanceId)),siblings);
  assert.deepEqual(effects(r).map(e=>e.effect.owner.instanceId).sort(),siblings.sort());
  validateMapRuntime(r);
  console.log('committed lethal player attack, only its owned summons and effects retired',tid);
}
