/** Four WT fields only. Use --derive-controllers for an unchanged candidate r6. */
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {captureSnapshot,createMapInstanceAllocator,createMapRuntime,mobPosition,restoreSnapshot,validateMapRuntime}
  from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction,decideMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';

const bundle=await readInstalledBundle(process.argv[2]);
const entries=new Map(bundle.content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,key)=>decodeEntry(entries.get(ns+'/'+key));
const content={record:async(_,ns,key)=>({value:read(ns,key)})};
const context={playerId:'player:adventure',playerSessionToken:'controls',sceneEpoch:1,contextRevision:0};
const mainRect={left:-1,right:1,top:-2,bottom:0};
async function fresh(id) {
  const field=read('struct.AdventureFieldPlan','map'+id);
  if (process.argv.includes('--derive-controllers')) field.mobPursuit=2;
  const {mobPlan}=await prepareSkillField(field,content);
  assert.equal(mobPlan.mobPursuit,2);
  return createMapRuntime(mobPlan,createMapInstanceAllocator(),{combatContext:context,skillSeed:1});
}
const restore=(r,s=captureSnapshot(r),ctx=context)=>restoreSnapshot(r.plan,s,{combatContext:ctx});
const find=(r,tid)=>r.mobs.find(m=>m.templateId===tid);
const position=(r,m)=>mobPosition(r.plan,m);
const decide=(r,current,protectionActive=false)=>decideMobCombat(r,{context,protectionActive,
  player:{worldX:current.worldX,worldY:current.worldY,supportId:current.supportId ?? null,mainRect,facing:'left'}});
function tick(r,current) {
  const {intents}=decide(r,current);
  stepMobSimulation(r,20,{combatIntents:intents});
}
function hit(r,m) {
  applyMobCombatReaction(r.plan,m,{eventId:'hit:'+m.instanceId,targetInstanceId:m.instanceId,
    action:'hit1',restart:true,direction:1,recoil:'clear',terminal:false,clearTargetEffects:false},1,context);
  for(let i=0;i<100 && m.combat.pose==='hit';i++) stepMobSimulation(r);
  assert.equal(m.combat.pose,'patrol');
  assert.deepEqual(m.ai.target,context);
}

{
  const r=await fresh('220010000');
  const walkers=r.mobs.filter(m=>m.templateId==='3230305');
  const initial=walkers.map(m=>position(r,m)), words=walkers.map(m=>m.ai.leaseWords.slice(0,3));
  stepMobSimulation(r);
  assert.deepEqual(new Set(walkers.map(m=>m.ai.heading)),new Set([-1,0,1]));
  for(const [i,m] of walkers.entries()) {
    assert.ok(m.ai.controlTicks>=10 && m.ai.controlTicks<=32);
    assert.equal(position(r,m).worldX===initial[i].worldX,m.action==='stand');
    assert.deepEqual(m.ai.leaseWords.slice(0,3),words[i]);
  }
  const first=walkers[0].ai.controlTicks;
  for(let i=0;i<4;i++) stepMobSimulation(r);
  assert.deepEqual([walkers[0].ai.controlPhaseMs,walkers[0].ai.controlTicks],[10,first]);
  const snap=captureSnapshot(r), copy=restore(r,snap).runtime;
  for(const bad of [{controlPhaseMs:15},{controlTicks:33},{heading:2},{leaseWords:[2,8,16]}]) {
    const draft=structuredClone(snap);
    Object.assign(draft.mobs[r.mobs.indexOf(walkers[0])].ai,bad);
    assert.equal(restore(r,draft).kind,'invalid-snapshot');
  }
  const blocked=r.mobs.find(m=>m.placementId==='220010000:4');
  const stopped=r.mobs.find(m=>m.placementId==='220010000:5');
  const jumps=[];
  let start;
  for(let step=6;step<=879;step++) {
    if (step===852) {
      assert.equal(stopped.action,'stand');
      start=position(r,stopped);
    }
    stepMobSimulation(r); stepMobSimulation(copy);
    if (step===6) assert.deepEqual([walkers[0].ai.controlPhaseMs,walkers[0].ai.controlTicks],[30,first-1]);
    // The vertical arc from support 2 would land on 61, outside this patrol.
    if (step===186) assert.deepEqual([blocked.action,position(r,blocked).supportId,blocked.ai.heading,
      blocked.ai.controlTicks],['stand',2,0,0]);
    for (const m of r.mobs) if (m.motion.air?.tick===1) jumps.push([step,m.placementId,m.motion.air.direction]);
    if (start) {
      assert.equal(position(r,stopped).worldX,start.worldX);
      assert.equal(stopped.ai.controlPhaseMs,step*20%90);
    }
  }
  assert.deepEqual(jumps,[[681,'220010000:2',-1],[712,'220010000:2',-1],
    [829,'220010000:4',1],[852,'220010000:5',0]]);
  assert.deepEqual(position(r,stopped),start);
  assert.equal(stopped.motion.air,undefined);
  assert.deepEqual(copy.mobs,r.mobs);
  console.log('220010000 stop/walk, both headings, patrol jump and replay OK');
}

{
  const r=await fresh('220010000');
  const at=runtime=>runtime.mobs.find(m=>m.placementId==='220010000:0');
  const m=at(r);
  hit(r,m);
  const route=r.plan.routes.find(v=>v.routeId===m.motion.routeId);
  m.motion.distancePx=route.lengthPx-.5;
  m.motion.direction=1;
  Object.assign(m.ai,{heading:1,controlTicks:3,controlPhaseMs:20});
  const p=position(r,m), lease=m.ai.aggroRemainingMs;
  assert.equal(p.worldX,963.5);
  const copy=restore(r).runtime;
  // A player still ahead leaves the mob stopped. If the player passes
  // behind it during the held heading, the next step crosses 984-20.
  tick(copy,{...p,worldX:p.worldX+100});
  assert.equal(at(copy).ai.aggroRemainingMs,lease-20);
  assert.equal(position(copy,at(copy)).worldX,963.5);
  tick(r,{...p,worldX:p.worldX-100});
  assert.deepEqual([position(r,m).worldX,m.ai.heading,m.motion.direction,m.ai.aggroRemainingMs],[964,-1,-1,3620]);
  assert.deepEqual(restore(r).runtime.mobs,r.mobs);
  console.log('220010000:0 group boundary, reversal, capped lease and replay OK');
}

{
  const r=await fresh('101030001'), key='101030001:1';
  const at=runtime=>runtime.mobs.find(m=>m.placementId===key);
  const m=at(r), higher={worldX:771,worldY:1185,supportId:108};
  assert.deepEqual(position(r,m),{worldX:771,worldY:1425,supportId:74});
  hit(r,m);
  // +0x250 feeds lease, chase count, then [1,1,1,1,2,1,2,2,0].
  // The ninth roll is due at the first WT step on or after 810 ms.
  assert.equal(r.plan.controlStreamPolicy,'gms062-controller');
  for(let i=0;i<41;i++) tick(r,higher);
  assert.equal(m.motion.air,undefined);
  assert.equal(m.ai.controlPhaseMs,10);
  const snap=captureSnapshot(r);
  const foreign=restore(r,snap,{...context,playerSessionToken:'next'}).runtime;
  assert.deepEqual([at(foreign).ai.target,at(foreign).ai.controlPhaseMs,at(foreign).ai.controlTicks],[null,0,0]);
  for(const player of [{...higher,supportId:74},{...higher,worldY:1425},{...higher,supportId:null}]) {
    const copy=restore(r,snap).runtime;
    tick(copy,player);
    assert.equal(at(copy).motion.air,undefined);
    assert.deepEqual(at(copy).ai.leaseWords,m.ai.leaseWords);
  }
  const replay=restore(r,snap).runtime;
  tick(r,higher); tick(replay,higher);
  assert.equal(m.action,'jump');
  assert.deepEqual(m.motion.air,{tick:1,direction:1});
  for(let i=0;i<50 && m.motion.air;i++) {tick(r,higher);tick(replay,higher);}
  assert.equal(m.motion.air,undefined);
  assert.deepEqual(r.mobs,replay.mobs);
  assert.notEqual(position(r,m).supportId,108);
  console.log('101030001 higher group 37 to 44, no fabricated landing, paused/replayed OK');
}

{
  const r=await fresh('221022300');
  for(const tid of ['2230103','2230104']) {
    const m=find(r,tid), p=position(r,m);
    hit(r,m);
    for(const [dx,dy,inside] of [[-1000,-600,true],[999,599,true],[-1001,0,false],[1000,0,false],[0,600,false]]) {
      const copy=restore(r).runtime, actor=find(copy,tid);
      decide(copy,{worldX:p.worldX+dx,worldY:p.worldY+dy});
      assert.equal(!!actor.ai.target,inside);
      assert.equal(actor.combat.skillHitCount,1);
      assert.deepEqual(position(copy,actor),p);
    }
  }
  console.log('221022300 both non-attacking stationary templates, half-open rectangle OK');
}

{
  const r=await fresh('230030100'), tid='2230108', m=find(r,tid), p=position(r,m);
  const near={worldX:p.worldX+105,worldY:p.worldY-10}, far={...near,worldX:p.worldX+320};
  decide(r,near);
  stepMobSimulation(r);
  decide(r,near);
  const count=m.ai.controlTicks;
  assert.ok(count>=8 && count<=13);
  const early=restore(r).runtime;
  stepMobOrdinaryAttacks(early,{context,tick:early.simulationTimeMs/20,geometryRevision:0,
    ready:true,ordinaryPrepared:true,travelPending:false,player:{targetId:context.playerId,numberAnchor:null,
    frame:{facing:'left',mainRect,contactRects:[]},motion:{previous:near,current:near,discontinuous:false}}});
  assert.equal(find(early,tid).ordinaryAttack.facing,'left');
  const expected=Math.ceil((count+1)*90/20);
  for(let i=1;i<=expected;i++) {
    stepMobSimulation(r);
    decide(r,far);
    assert.equal(!!m.ai.target,i<expected);
  }
  stepMobSimulation(r); decide(r,far);
  assert.equal(m.ai.target,null);
  stepMobSimulation(r); decide(r,near);
  assert.deepEqual(m.ai.target,context);
  validateMapRuntime(r);
  console.log('230030100 reverse-only attack, delayed recheck and re-lock OK',count,expected*20);
}
