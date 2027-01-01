/** Local firstAttack comparisons using selected installed fields. No game launch or package build. */
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareMobAdditions} from '../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {captureSnapshot,createMapInstanceAllocator,createMapRuntime,mobActionDuration,mobPosition,restoreSnapshot,
  validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {applyMobCombatReaction,decideMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';

const derive=process.argv.includes('--derive-controllers');
const [installation,heliosRoot] = process.argv.slice(2).filter(x=>x!=='--derive-controllers');
assert.ok(installation, 'Expected WT installation, optionally a regional sample directory for old packages');
const gameRoot = fileURLToPath(new URL('../../../../projects/world-travel', import.meta.url));
const stage = await readInstalledBundle(installation);
const entries = new Map(stage.content.map(r => [r.namespace + '/' + r.key, r]));
const read = (ns,key) => decodeEntry(entries.get(ns + '/' + key));
const reader = {record:async (_,ns,key) => ({value:read(ns,key)})};
const context = {playerId:'player:adventure',playerSessionToken:'aggro',sceneEpoch:1,contextRevision:0};
const cases = [
  ['200030000','4230105','4230122'], ['200060000','4130102','4130104'],
  ['230030100','2230108'], ['220060400','8160000'], ['220070400','8170000'],
  ['211040101','8220001'], ['230040000','7130020'],
];
const fields = cases.map(([id]) => read('struct.AdventureFieldPlan','map'+id));
const additions = heliosRoot && await prepareMobAdditions({gameRoot,heliosRoot,victoriaRoot:heliosRoot,fields,content:entries});
const plans = new Map();
const actor = (r,id) => r.mobs.find(m => m.templateId === id);
const rect = {left:-1,top:-2,right:1,bottom:0};
const fresh = plan => createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});

function sample(tid) {
  const plan = plans.get(tid), r = fresh(plan);
  if (tid === '7130020') {
    const parent = actor(r,'8140555');
    applyMobCombatReaction(plan,parent,{eventId:'split',targetInstanceId:parent.instanceId,action:'die1',
      restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,context);
    const die = plan.templates.find(t => t.templateId === parent.templateId).actions.die1;
    for (let i=0;i<mobActionDuration(die);i+=20) stepMobSimulation(r);
    assert.equal(r.mobs.filter(m => m.templateId === tid).length,6);
  }
  if (actor(r,tid).action === 'regen') {
    for (let i=0;i<45;i++) stepMobSimulation(r);
  }
  return r;
}

function observe(r,tid,dx,dy,{protectedNow=false,ready=true,mainRect=rect}={}) {
  const m = actor(r,tid), p = mobPosition(r.plan,m);
  const current = {worldX:p.worldX+dx,worldY:p.worldY+dy};
  const decision = decideMobCombat(r,{context,protectionActive:protectedNow,
    player:{...current,mainRect,facing:'left'}},ready);
  return {m,current,...decision};
}
function attacks(r,current) {
  return stepMobOrdinaryAttacks(r,{context,tick:r.simulationTimeMs/20,geometryRevision:0,ready:true,
    ordinaryPrepared:true,travelPending:false,player:{targetId:context.playerId,numberAnchor:null,
      frame:{facing:'left',mainRect:rect,contactRects:[]},motion:{previous:current,current,discontinuous:false}}});
}

for (const [id,tid,linked] of cases) {
  const field = fields.find(f => f.mapId === id);
  const {mobPlan} = await prepareAdventureField(additions ? additions.apply(field) :
    derive ? {...field,mobPursuit:2} : field,reader);
  assert.ok([1,2].includes(mobPlan.mobPursuit));
  plans.set(tid,mobPlan);
  const template = mobPlan.templates.find(t => t.templateId === tid);
  assert.equal(template.firstAttack,true);
  assert.equal(mobPlan.ordinaryPolicy.firstAttackEnabled,true);
  if (additions && tid !== '7130020') {
    const old = fresh((await prepareAdventureField(field,reader)).mobPlan);
    assert.equal(observe(old,tid,0,0).m.ai.target,null);
  }
  if (linked) {
    assert.equal(observe(fresh(mobPlan),tid,0,0).m.ai.target,null,'emerging');
    // Stand next to the passive copy itself, not next to the active plant.
    assert.equal(observe(sample(tid),linked,0,0).m.ai.target,null);
  }
  for (const gate of [{protectedNow:true},{ready:false},{mainRect:null}]) {
    assert.equal(observe(sample(tid),tid,8,0,gate).m.ai.target,null);
  }
  for (const direction of [-1,1]) {
    for (const offset of [409,410]) {
      const r = sample(tid), {m} = observe(r,tid,direction*offset,0);
      assert.deepEqual(m.ai.target,offset===409?context:null,tid+' '+direction*offset);
      validateMapRuntime(r);
    }
  }
  console.log(id,tid,'target gates and horizontal limits OK');
}

// The urchin cannot move. Being aware of a distant target cannot make
// attack1 reach it. v2 drops it at the next eligible control decision.
{
  const tid = '2230108', r = sample(tid), m = actor(r,tid), p = mobPosition(r.plan,m);
  const fixed=r.plan.mobPursuit===2;
  for (let tick=1;tick<=(fixed ? 2 : 100);tick++) {
    const {current,disengaged} = observe(r,tid,409,0);
    if (fixed) {
      assert.equal(m.ai.blockedMs,0);
      if (tick===2) assert.ok(disengaged.some(d=>d.instanceId===m.instanceId && d.reason==='fixed-geometry'));
    } else if (tick<100) assert.equal(m.ai.blockedMs,tick*20);
    else assert.ok(disengaged.some(d => d.instanceId===m.instanceId && d.reason==='blocked'));
    const phase = attacks(r,current);
    assert.equal(m.ordinaryAttack,null);
    assert.ok(!phase.candidates.some(row=>row.sourceInstanceId===m.instanceId));
    stepMobSimulation(r);
  }
  assert.equal(m.ai.target,null);
  assert.deepEqual(mobPosition(r.plan,m),p);
  assert.equal(observe(r,tid,409,0).m.ai.target,null);
  stepMobSimulation(r);
  assert.deepEqual(observe(r,tid,15,-10).m.ai.target,context);
  for (const [dx,dy,expected] of [[0,122,true],[0,123,false],[209,62,true],[210,62,false]]) {
    assert.equal(!!observe(sample(tid),tid,dx,dy).m.ai.target,expected);
  }
}

// A direct hit box can admit an otherwise distant player. Conversely, a
// weighted-distance match alone admits pursuit without an ordinary attack.
{
  const tid = '8160000', r = sample(tid);
  assert.deepEqual(observe(sample(tid),tid,280,-180).m.ai.target,context);
  const {m,intents} = observe(r,tid,409,0);
  const lease = m.ai.aggroRemainingMs;
  assert.ok(lease>=180020 && lease<=240000);
  const x = mobPosition(r.plan,m).worldX;
  stepMobSimulation(r,20,{combatIntents:intents});
  assert.ok(mobPosition(r.plan,m).worldX>x);
  assert.equal(observe(r,tid,600,0).m.ai.aggroRemainingMs,lease-20);
  stepMobSimulation(r);
  assert.deepEqual(observe(r,tid,600.01,0).m.ai.target,context);
  // The player is now directly above the monster, outside its legal arc.
  // Verify release, resumption from this point and the absence of teleport.
  for (let tick=1;tick<=100;tick++) {
    stepMobSimulation(r);
    const result=observe(r,tid,0,-700);
    if (tick===100) assert.ok(result.disengaged.some(e=>e.instanceId===m.instanceId && e.reason==='blocked'));
  }
  assert.equal(m.ai.target,null);
  const before=mobPosition(r.plan,m);
  stepMobSimulation(r);
  for (let tick=0;tick<600 && r.plan.mobPursuit===2 && mobPosition(r.plan,m).worldX===before.worldX;tick++) {
    assert.equal(m.action,'stand');
    stepMobSimulation(r);
  }
  const after=mobPosition(r.plan,m);
  assert.ok(Math.abs(after.worldX-before.worldX)>0 && Math.abs(after.worldX-before.worldX)<10);
}

{
  const tid = '7130020', r = sample(tid);
  const {m,current,intents} = observe(r,tid,200,-50);
  const children = r.mobs.filter(child=>child.templateId===tid);
  assert.equal(r.plan.templates.find(t=>t.templateId===tid).ordinaryAttacks.length,0);
  assert.ok(children.every(child=>child.ai.target?.playerId===context.playerId));
  const {candidates} = attacks(r,current);
  assert.ok(children.every(child=>!child.ordinaryAttack && !child.projectile));
  assert.ok(!candidates.some(c=>children.some(child=>child.instanceId===c.sourceInstanceId)));
  const p = mobPosition(r.plan,m), seed = m.motion.flightWords.slice();
  assert.equal(m.motion.goalKind,'chase');
  stepMobSimulation(r,20,{combatIntents:intents});
  if (r.plan.mobPursuit===2) {
    assert.equal(m.motion.velocityX,0);
    assert.equal(m.motion.velocityY,24);
    for(let step=1;step<=5;step++) {
      const next=observe(r,tid,200,-50);
      stepMobSimulation(r,20,{combatIntents:next.intents});
      if (step<5) assert.equal(m.motion.velocityX,0);
    }
    assert.ok(m.motion.worldX>p.worldX);
    if (m.motion.goalY<=p.worldY-10) assert.ok(m.motion.worldY<p.worldY);
  } else assert.ok(m.motion.worldX>p.worldX && m.motion.worldY<p.worldY);
  assert.deepEqual(m.motion.flightWords,seed);
  const snapshot = captureSnapshot(r);
  const same = restoreSnapshot(r.plan,snapshot,{combatContext:context});
  assert.equal(same.kind,'restored');
  assert.deepEqual(actor(same.runtime,tid).ai.target,context);
  const other = restoreSnapshot(r.plan,snapshot,{combatContext:{...context,playerSessionToken:'other'}});
  assert.equal(other.kind,'restored');
  assert.equal(actor(other.runtime,tid).ai.target,null);
  assert.equal(actor(other.runtime,tid).motion.goalKind,'none');
  assert.deepEqual(observe(r,tid,601,0).m.ai.target,context);
  m.ai.aggroRemainingMs=20;
  stepMobSimulation(r);
  observe(r,tid,100,0);
  assert.equal(m.ai.target,null);
  assert.equal(m.motion.goalKind,'roam');
  stepMobSimulation(r);
  assert.notDeepEqual(m.motion.flightWords,seed);
  assert.equal(observe(r,tid,100,0).m.ai.target,null);
  stepMobSimulation(r);
  assert.equal(observe(r,tid,410,0).m.ai.target,null);
  stepMobSimulation(r);
  assert.deepEqual(observe(r,tid,409,0).m.ai.target,context);
  validateMapRuntime(r);
}
console.log('Blocked timeout, geometric reach, pursuit, six swimmers, patrol and session restore OK');
