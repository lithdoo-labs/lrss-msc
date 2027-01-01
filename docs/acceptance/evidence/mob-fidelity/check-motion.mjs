/** Local WT field probes. Never builds a package or launches the game. */
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareMobAdditions} from '../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {activeMobs,createMapInstanceAllocator,createMapRuntime,captureSnapshot,restoreSnapshot,mobPosition,mobActionFrame,validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction,decideMobCombat,disengageMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {buildMobProjection} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs';
import {createMobVisualAllocator} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-visual-identity.mjs';

import {mapAttackTargetViews} from '../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs';
import {targetViews} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs';
import {selectMobContactFrame} from '../../../../projects/world-travel/systems/adventure-map/combat/contact/contact-frame-selection.mjs';
import {contactWorldRect} from '../../../../projects/world-travel/systems/adventure-map/combat/contact/contact-geometry.mjs';
import {beginMobOrdinaryOccupancy} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';

const [stageDir, heliosRoot] = process.argv.slice(2);
assert.ok(stageDir && heliosRoot, 'Expected baseline WT V3 installation and regional source directory');
const gameRoot = fileURLToPath(new URL('../../../../projects/world-travel', import.meta.url));
const stage = await readInstalledBundle(stageDir);
const entries = new Map(stage.content.map(r => [r.namespace + '/' + r.key, r]));
const read = (ns, key) => decodeEntry(entries.get(ns + '/' + key));
const content = {record: async (_, ns, key) => ({value: read(ns, key)})};
const ctx = {playerId:'player:adventure', playerSessionToken:'probe', sceneEpoch:1, contextRevision:0};
const ids = ['222010000','222010001','222010002','220010000','211010000','200030000',
  '200060000','221022300','230030100','220060400','220070400','211040101'];
const fields = ids.map(id => read('struct.AdventureFieldPlan', 'map' + id));
const patch = await prepareMobAdditions({gameRoot, heliosRoot, fields, content:entries});
const plans = new Map();
for (const field of fields) {
  const upgraded = patch.apply(field);
  const prepared = await prepareAdventureField(upgraded, content);
  const plan = prepared.mobPlan;
  assert.notEqual(plan.compatibilityStamp, field.mobPlan.compatibilityStamp);
  assert.equal(prepared.worldDepthPlan.mobCompatibilityStamp, plan.compatibilityStamp);
  assert.equal((await prepareSkillField(prepared,content)).mobPlan,plan);
  plans.set(field.mapId, plan);
}
const sample = id => createMapRuntime(plans.get(id), createMapInstanceAllocator(), {combatContext:ctx, skillSeed:0});
const actor = (r,id) => r.mobs.find(m => m.templateId === id);
const at = (x,y) => ({worldX:x, worldY:y, facing:'left', mainRect:{left:-5,right:5,top:-20,bottom:0}});
const input = player => ({context:ctx, player, protectionActive:false});
function step(r, player) {
  const {intents} = decideMobCombat(r, input(player));
  stepMobSimulation(r, 20, {combatIntents:intents});
  validateMapRuntime(r);
}
function engage(r, mob) {
  mob.ai.target = {...ctx};
  mob.ai.aggroRemainingMs = r.plan.ordinaryPolicy.aggroLeaseMs;
}
function project(runtime) {
  const {plan} = runtime;
  const scene = createMobVisualAllocator().createScene(1), ids = activeMobs(runtime).map(m => m.instanceId);
  const res = scene.prepareBindings(ids);
  scene.commitBindings(res);
  return buildMobProjection({plan, runtime, sceneEpoch:1, bindings:res.bindings,
    ranks:Object.fromEntries(ids.map((x,i) => [x,i+1]))}).nodes;
}
function views(r) {
  const context = {mapPlan:r.plan, placements:new Map(r.plan.placements.map(p => [p.placementId,p])),
    templates:new Map(r.plan.templates.map(t => [t.templateId,t]))};
  const mobs = r.mobs.map(m => ({instanceId:m.instanceId, placementId:m.placementId, life:m.combat.life, templateId:m.templateId}));
  return targetViews(context, {mobs}, mapAttackTargetViews(r));
}
function restore(r, combatContext = ctx) {
  const result = restoreSnapshot(r.plan, captureSnapshot(r), {combatContext});
  assert.equal(result.kind, 'restored', result.reason);
  return result.runtime;
}
function react(r, mob, terminal) {
  applyMobCombatReaction(r.plan, mob, {eventId:'probe', targetInstanceId:mob.instanceId, action:terminal?'die1':'hit1',
    restart:true, direction:1, recoil:'replace', terminal, clearTargetEffects:terminal}, terminal?3:1, ctx);
}

for (const id of ids.slice(0,3)) {
  const r = sample(id), mob = actor(r,'4230300');
  const {worldX:x,worldY:y} = mobPosition(r.plan,mob);
  const player = at(x + (mob.motion.direction * 180),y);
  engage(r,mob);
  step(r,player);
  assert.equal(mob.action,'chase');
  assert.equal(selectMobContactFrame(r.plan,mob).mainRect.left,-25);
  const box = views(r).get(mob.instanceId).bounds;
  assert.equal(box.right - box.left,48);
  assert.equal(project(r).length,r.mobs.length);
  assert.equal(actor(restore(r),'4230300').action,'chase');
  assert.equal(actor(restore(r,{...ctx, playerSessionToken:'other'}),'4230300').action,'move');
  if (id === '222010000') {
    const template = r.plan.templates.find(t => t.templateId===mob.templateId);
    const contains = (box,x,y) => box.left<=x && x<=box.right && box.top<=y && y<=box.bottom;
    for (const sign of [-1,1]) {
      const mirrored = restore(r), bunny = actor(mirrored,'4230300');
      bunny.motion.direction = sign;
      const {worldX,worldY} = mobPosition(r.plan,bunny);
      for (let index=0;index<6;index++) {
        bunny.actionElapsedMs = Math.ceil(index*90/20)*20;
        const frame = selectMobContactFrame(r.plan,bunny);
        assert.equal(frame.frameIndex,index);
        assert.equal(frame.facing,sign<0?'left':'right');
        const pose = {worldX,worldY};
        const chase = contactWorldRect(frame.mainRect,frame.facing,pose);
        const move = contactWorldRect(template.contact.actions.move[index].mainRect,frame.facing,pose);
        assert.notDeepEqual(chase,move);
        assert.deepEqual(views(mirrored).get(bunny.instanceId).bounds,chase);
        if (!index) {
          assert.equal(contains(chase,worldX+sign*24,worldY-70),true);
          assert.equal(contains(move,worldX+sign*24,worldY-70),false);
        }
      }
    }
    const attacking = restore(r), attacker = actor(attacking,'4230300');
    beginMobOrdinaryOccupancy(r.plan,attacker,0,'right');
    assert.equal(selectMobContactFrame(r.plan,attacker).action,'attack1');
    assert.equal(attacker.actionElapsedMs,0);
    step(attacking,player);
    assert.equal(attacker.action,'attack1');
    const cancelled = actor(restore(attacking),'4230300');
    assert.equal(cancelled.ordinaryAttack,null);
    assert.equal(cancelled.action,'move');
    const expected = new Map([[4,0],[5,1],[26,5],[27,0]]);
    for (let i=2;i<=27;i++) {
      step(r,player);
      if (expected.has(i)) assert.equal(mobActionFrame(r.plan,mob).frameIndex,expected.get(i));
    }
    assert.ok(Math.abs(mobPosition(r.plan,mob).worldX - x - 32.4) < 1e-6);
    assert.equal(actor(r,'2130100').action,'move');
    const current = mobPosition(r.plan,mob);
    step(r,at(current.worldX,current.worldY));
    assert.equal(mob.action,'stand');
    step(r,player);
    react(r,mob,false);
    assert.equal(mob.action,'hit1');
  } else {
    disengageMobCombat(r.plan,mob);
    assert.equal(mob.action,'move');
  }
}
console.log('Chase, timing, contact, targeting, stop, hit and restoration OK');

for (const [id,tid] of [['220010000','3000005'],['211010000','5130104']]) {
  const r = sample(id), mob = actor(r,tid), start = mobPosition(r.plan,mob);
  const player = at(start.worldX+16,start.worldY-40);
  engage(r,mob);
  for (let i=0;i<13;i++) step(r,player);
  assert.equal(mob.action,'jump');
  assert.equal(mob.actionElapsedMs,tid==='3000005'?0:20);
  assert.ok(mobPosition(r.plan,mob).worldY < start.worldY-70);
  assert.equal(selectMobContactFrame(r.plan,mob).frameIndex,0);
  assert.ok(views(r).get(mob.instanceId).bounds);
  if (tid==='3000005') assert.equal(actor(r,'3230305').action,'move');
  const resumed = restore(r);
  assert.deepEqual(project(r),project(resumed));
  const invalid = structuredClone(captureSnapshot(r));
  actor(invalid,tid).motion.air.tick = 999;
  assert.equal(restoreSnapshot(r.plan,invalid,{combatContext:ctx}).kind,'invalid-snapshot');
  for (const terminal of [false,true]) {
    const hit = restore(r), target = actor(hit,tid);
    react(hit,target,terminal);
    for (let i=0;i<16;i++) step(hit,player);
    assert.equal(target.action,terminal?'die1':'hit1');
    assert.ok(!target.motion.air);
    if (terminal) {
      for (let i=0;i<50;i++) step(hit,player);
      assert.equal(target.combat.life,'retired');
    }
  }
  for (let i=13;i<28;i++) { step(r,player); step(resumed,player); }
  assert.deepEqual(captureSnapshot(r),captureSnapshot(resumed));
  assert.deepEqual(mobPosition(r.plan,mob),start);
  assert.equal(mob.action,'stand');
}
console.log('Two jump clips, interrupted jumps, landing and replay OK');

for (const id of ['200030000','200060000','221022300']) {
  const r = sample(id), initial = views(r);
  const emerging = r.mobs.filter(m=>m.action==='regen');
  assert.ok(emerging.length);
  assert.equal(project(r).length,r.mobs.length);
  for (const mob of emerging) {
    assert.equal(initial.get(mob.instanceId).eligible,false);
    assert.equal(selectMobContactFrame(r.plan,mob).eligible,false);
  }
  for (let i=0;i<10;i++) stepMobSimulation(r);
  assert.deepEqual(project(r),project(restore(r)));
  for (let i=10;i<45;i++) stepMobSimulation(r);
  assert.ok(emerging.every(m=>m.action!=='regen'));
}
for (const [id,tid,passive] of [['200030000','4230105','4230122'],['200060000','4130102','4130104'],
  ['230030100','2230108'],['220060400','8160000'],['220070400','8170000'],['211040101','8220001']]) {
  const r = sample(id), mob = actor(r,tid);
  for (let i=0;i<45;i++) stepMobSimulation(r);
  const {worldX:x,worldY:y} = mobPosition(r.plan,mob), player = at(x+8,y);
  step(r,at(x+900,y));
  assert.equal(mob.ai.target,null);
  const {intents} = decideMobCombat(r,input(player),false);
  assert.equal(mob.ai.target,null);
  stepMobSimulation(r,20,{combatIntents:intents});
  step(r,player);
  assert.deepEqual(mob.ai.target,ctx,tid);
  if (passive) assert.equal(actor(r,passive).ai.target,null);
  step(r,at(x+900,y));
  assert.equal(mob.ai.target,null);
}
console.log('Six emergence templates and six proactive templates OK');
// Map 211040101 has both a skill summoner and a two-slot death branch.
{
  const r = sample('211040101'), boss = actor(r,'8220001'), parent = actor(r,'7130102');
  const point = mobPosition(r.plan,boss);
  const current = {worldX:point.worldX-20,worldY:point.worldY};
  const player = {targetId:ctx.playerId,frame:{facing:'right',mainRect:{left:-10,right:10,top:-60,bottom:0},contactRects:[]},
    motion:{previous:current,current,discontinuous:false},numberAnchor:current};
  engage(r,boss);
  react(r,parent,true);
  for (let tick=1;tick<=30;tick++) {
    stepMobSimulation(r);
    stepMobOrdinaryAttacks(r,{context:ctx,tick,geometryRevision:0,player,ready:true,ordinaryPrepared:true,travelPending:false});
  }
  const after = restore(r);
  assert.equal(after.mobs.filter(m=>m.summon?.owner===boss.instanceId).length,2);
  assert.deepEqual(after.mobs.filter(m=>m.summon?.owner===parent.instanceId).map(m=>m.templateId),['6300002','6130102']);
  assert.equal(actor(after,'7130102').combat.life,'retired');
  assert.equal(project(after).length,after.mobs.length-1);
}
console.log('Dynamically summoned and death-spawned children coexist across a snapshot');
const bad = structuredClone(patch.apply(fields[0]));
bad.mobMotion[0].clip.frames[0].origin[0]++;
await assert.rejects(prepareAdventureField(bad,content),/unreviewed Mob motion/);
const foreign = {...patch.apply(fields[5]),mobFirstAttack:['4230122']};
await assert.rejects(prepareAdventureField(foreign,content),/unreviewed firstAttack/);
const altered = structuredClone(patch.apply(fields[3]));
altered.movementConfig.jumpSpeed++;
await assert.rejects(prepareAdventureField(altered,content),/unreviewed Mob jump physics/);
const legacy = await prepareAdventureField(fields[0],content);
const current = await prepareAdventureField(patch.apply(fields[0]),content);
await assert.rejects(prepareSkillField({...current,mobMotion:undefined},content),/missing previously admitted/);
const oldRuntime = createMapRuntime(legacy.mobPlan,createMapInstanceAllocator(),{combatContext:ctx,skillSeed:0});
assert.notEqual(restoreSnapshot(current.mobPlan,captureSnapshot(oldRuntime),{combatContext:ctx}).kind,'restored');
assert.notEqual(restoreSnapshot(legacy.mobPlan,captureSnapshot(sample(ids[0])),{combatContext:ctx}).kind,'restored');
console.log('Tampered art, physics, inconsistent additions and incompatible snapshots rejected');

// Measure the existing product rule separately from the 079 jumpAttack flag.
// The victim may move upward without leaving the authored rectangle.
for (const [id, tid, release] of [['211010000','5130104',900],['221020701','4130103',1140]]) {
  const f = patch.apply(read('struct.AdventureFieldPlan','map'+id));
  const {mobPlan:plan} = await prepareAdventureField(f,content);
  for (const elevation of [0,15,200]) {
    const r = createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:ctx,skillSeed:0});
    const mob = actor(r,tid), origin = mobPosition(plan,mob);
    engage(r,mob);
    beginMobOrdinaryOccupancy(plan,mob,0,'left');
    const current = {worldX:origin.worldX-10,worldY:origin.worldY-elevation};
    const player = {targetId:ctx.playerId,frame:{facing:'left',mainRect:at(0,0).mainRect,contactRects:[]},
      motion:{previous:current,current,discontinuous:false},numberAnchor:null};
    const hits = [];
    for (let tick = 1; tick <= release/20; tick++) {
      stepMobSimulation(r);
      const result = stepMobOrdinaryAttacks(r,{context:ctx,tick,geometryRevision:0,player,
        ready:true,ordinaryPrepared:true,travelPending:false});
      if (result.candidates.length) hits.push(tick*20);
      assert.deepEqual(mobPosition(plan,mob),origin);
    }
    assert.equal(mob.ordinaryAttack.releaseResolved,true);
    assert.deepEqual(hits,elevation===200?[]:[release]);
  }
}
console.log('WT type-0 attacks at 900/1140 ms, two intersecting heights and one out-of-range height OK');
