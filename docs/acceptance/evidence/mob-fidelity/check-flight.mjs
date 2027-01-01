/** Exercise only the 35 WT fields with authored free monsters. The r5 input
 * stays on disk unchanged. check-aggro.mjs covers the six dynamic swimmers. */
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {captureSnapshot,createMapInstanceAllocator,createMapRuntime,restoreSnapshot,validateMapRuntime,
  sealCombatFrame,forkCombatPopulation} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction,decideMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';

const ids=`100040105 100040106 103000102 103000103 103000104 105050400 105060000 221020500
221020600 221021100 221021400 221021500 221022400 221022500 221022600 221022700
221023200 221023300 221023500 221023600 221040100 221040200 221040300 230010000
230010001 230010100 230010200 230010300 230020000 230020100 230020200 230020300
230030000 230030100 230040410`.split(/\s+/);
const stage=await readInstalledBundle(process.argv[2]);
const derive=process.argv.includes('--derive-controllers');
const entries=new Map(stage.content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,k)=>decodeEntry(entries.get(ns+'/'+k));
const content={record:async(_,ns,k)=>({value:read(ns,k)})};
const ctx={playerId:'player:adventure',playerSessionToken:'flight',sceneEpoch:1,contextRevision:0};
const fresh=plan=>createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:ctx,skillSeed:42});
const restore=(p,s,c=ctx)=>restoreSnapshot(p,s,{combatContext:c});
const decide=(r,x,y)=>decideMobCombat(r,{context:ctx,player:{worldX:x,worldY:y,
  facing:'left',mainRect:{left:-3,right:3,top:-12,bottom:0}},protectionActive:false});
const hit=(r,m)=>applyMobCombatReaction(r.plan,m,{eventId:'hit:'+m.instanceId,targetInstanceId:m.instanceId,action:'hit1',
  restart:true,direction:1,recoil:'clear',terminal:false,clearTargetEffects:false},1,ctx);
const templates=new Set();
let air=0,water=0;
for (const id of ids) {
  const field=read('struct.AdventureFieldPlan','map'+id);
  if (process.argv.includes('--installed')) assert.ok([1,2].includes(field.mobPursuit));
  const version=derive ? 2 : field.mobPursuit ?? 1;
  const prepared=await prepareSkillField({...field,mobPursuit:version},content);
  const plan=prepared.mobPlan;
  assert.equal(plan.mobPursuit,version);
  assert.equal((await prepareSkillField(prepared,content)).mobPlan,plan);
  assert.equal(prepared.worldDepthPlan.mobCompatibilityStamp,plan.compatibilityStamp);
  const r=fresh(plan);
  const actors=r.mobs.filter(m=>m.motion.kind==='free');
  assert.ok(actors.length);
  if (plan.mapEnvironment.swim) water+=actors.length;
  else air+=actors.length;
  for (const m of actors) templates.add(m.templateId);
  stepMobSimulation(r);
  validateMapRuntime(r);
  for (const {motion:m} of actors) {
    assert.equal(m.goalKind,'roam');
    assert.ok(m.goalGroup>=0 && m.remainingGoals>=0);
    if (version===2) {
      assert.equal(m.velocityX,0);
      assert.equal(m.velocityY,24);
    }
  }
  const snap=captureSnapshot(r);
  const same=restore(plan,snap);
  assert.equal(same.kind,'restored');
  if (version===2 && (id==='221040300' || id==='230030100')) {
    const changed=structuredClone(snap), flight=changed.mobs.find(m=>m.motion.kind==='free').motion;
    flight.steerY=-1;
    assert.equal(restore(plan,changed).kind,'invalid-snapshot');
    delete flight.steerX;
    delete flight.steerY;
    assert.equal(restore(plan,changed).kind,'invalid-snapshot');
  }
  for (const current of [r,same.runtime]) stepMobSimulation(current);
  assert.deepEqual(same.runtime.mobs,r.mobs);
  if (id!=='221040300' && id!=='230030100') continue;

  const old=await prepareSkillField(field,content);
  if (field.mobPursuit!==version) {
    assert.notEqual(old.mobPlan.compatibilityStamp,plan.compatibilityStamp);
    assert.equal(restore(plan,captureSnapshot(fresh(old.mobPlan))).kind,'invalid-snapshot');
    assert.equal(restore(old.mobPlan,snap).kind,'invalid-snapshot');
  }
  const original=sealCombatFrame(r);
  const before=structuredClone(original.mobs);
  const draft={...original,mobs:forkCombatPopulation(original.mobs)};
  const index=draft.mobs.findIndex(m=>m.motion.kind==='free');
  const mob=draft.mobs[index], m=mob.motion;
  hit(draft,mob);
  assert.ok(mob.ai.aggroRemainingMs>=180020 && mob.ai.aggroRemainingMs<=240000);
  const lease=mob.ai.aggroRemainingMs;
  for (let i=0;i<100 && mob.combat.pose==='hit';i++) stepMobSimulation(draft);
  assert.equal(mob.combat.pose,'patrol');
  const pos={x:m.worldX+650,y:m.worldY-100};
  decide(draft,pos.x,pos.y);
  assert.equal(m.goalKind,'chase');
  if (version===2) assert.deepEqual([m.steerX,m.steerY],[0,1]);
  assert.ok(m.remainingGoals>=59 && m.remainingGoals<=118);
  assert.ok(mob.ai.aggroRemainingMs<lease);
  assert.deepEqual(before,original.mobs);
  const pursuit=captureSnapshot(draft);
  const again=restore(plan,pursuit);
  assert.equal(again.kind,'restored');
  const other=restore(plan,pursuit,{...ctx,playerSessionToken:'next'});
  assert.equal(other.runtime.mobs[index].motion.goalKind,'none');
  assert.equal(other.runtime.mobs[index].ai.target,null);
  for (const bad of [{remainingGoals:119},{flightWords:Array(21).fill(0)},{goalGroup:0}]) {
    const edited=structuredClone(pursuit);
    Object.assign(edited.mobs[index].motion,bad);
    assert.equal(restore(plan,edited).kind,'invalid-snapshot');
  }
  if (version===2) {
    for (const bad of [{steerX:2},{steerY:0.1},{velocityY:1000},{controlPhaseMs:19}]) {
      const edited=structuredClone(pursuit);
      Object.assign(edited.mobs[index].motion,bad);
      assert.equal(restore(plan,edited).kind,'invalid-snapshot');
    }
  }
  for (const current of [draft,again.runtime]) {
    for (let tick=0;tick<25;tick++) {
      stepMobSimulation(current);
      decide(current,pos.x,pos.y);
    }
  }
  assert.deepEqual(draft.mobs,again.runtime.mobs);
  // Moving the target outside the previous goal box forces one draw per
  // controller decision. No draw is due in intervening WT motion steps.
  const remaining=m.remainingGoals;
  let count=0,ticks=0;
  while (mob.ai.target && ticks++<=remaining*5) {
    const prior=m.remainingGoals;
    stepMobSimulation(draft);
    const x=m.goalX>m.worldX ? m.worldX-200 : m.worldX+200;
    const decision=decide(draft,x,m.worldY);
    if (!mob.ai.target) assert.ok(decision.disengaged.some(d=>d.instanceId===mob.instanceId && d.reason==='flight-visits'));
    if (!mob.ai.target || prior!==m.remainingGoals) count++;
  }
  assert.equal(count,remaining);
  if (version===2) assert.ok(Math.abs(ticks*20-count*90)<=90);
  assert.equal(m.goalKind,'roam');
  assert.equal(mob.ai.target,null);
  assert.equal(mob.combat.skillHitCount,1);
  hit(draft,mob);
  assert.deepEqual(mob.ai.target,ctx);
  assert.equal(mob.ai.releasedSession,null);
  validateMapRuntime(draft);
  console.log(id,'remaining visits exercised',remaining,'initial target deadline',lease);
}
assert.deepEqual([air,water,templates.size],[496,157,14]);
console.log(ids.length,'flight maps, placements',air,water,'free template count',templates.size);
