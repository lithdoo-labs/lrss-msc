/** Offline branch checks on ten WT maps. No client, package generation or E2E. */
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {projectionHash} from '../../../../src/content/identity/hash.mjs';
import {decodeEntry} from '../test-hub/field-codec.mjs';
import {prepareMobSuccessors} from './build.mjs';
import {prepareAdventureField} from '../../systems/adventure-map/map/prepare-field-content.mjs';
import {validateFieldPlan} from '../../systems/adventure-map/map/field-plan-model.mjs';
import {applyMobCombatReaction, disengageMobCombat, finishMobSkill} from '../../systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {projectCasterEffects} from '../../systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {selectAdventureAudio} from '../test-hub/audio-content.mjs';
import {stepMobSimulation} from '../../systems/adventure-map/combat/mob/mob-simulation.mjs';
import {withMobSuccessors} from '../../systems/adventure-map/combat/mob/mob-successors.mjs';
import {createAttackMapState} from '../../systems/adventure-map/combat/player/player-attack-state.mjs';
import {activeMobs, captureSnapshot, createMapInstanceAllocator, createMapRuntime, mobActionDuration,
  mobPosition, restoreSnapshot, validateMapRuntime} from '../../systems/adventure-map/map/map-runtime-state.mjs';
import {createMobVisualAllocator} from '../../systems/adventure-map/presentation/field/mob-visual-identity.mjs';
import {buildMobProjection} from '../../systems/adventure-map/presentation/field/mob-render-projection.mjs';
import {mobDynamicOrderKeys} from '../../systems/adventure-map/presentation/field/world-depth-plan.mjs';
import {mapContactCandidates} from '../../systems/adventure-map/combat/contact/map-contact-candidates.mjs';

const [installation, heliosRoot] = process.argv.slice(2);
assert.ok(installation && heliosRoot, 'Expected WT installation and directory containing mob-successors.json');
const source = await readInstalledBundle(installation);
const content = new Map(source.content.map(e => [e.namespace + '/' + e.key, e]));
const read = (ns, key) => decodeEntry(content.get(ns + '/' + key));
const reader = {record: async (_, ns, key) => ({value: read(ns, key)})};
const cases = {
  '5100001': ['211020000', '211040100'], '6130201': ['222010400', '222010401'],
  '7130102': ['211040101', '211040200'], '8140555': ['230040000', '230040100', '230040200', '230040400'],
};
const fields = Object.values(cases).flat().map(id => read('struct.AdventureFieldPlan', 'map' + id));
const {byTemplate, resources} = await prepareMobSuccessors({heliosRoot, fields, content});
assert.equal(byTemplate.size, 4);
console.log('Source:', source.bundleId, 'additional images:', resources.length);
const combatContext = {playerId: 'player:adventure', playerSessionToken: 'probe', sceneEpoch: 1, contextRevision: 0};

function kill(plan, mob, recoil = 'clear') {
  applyMobCombatReaction(plan, mob, {
    eventId: 'death:' + mob.instanceId, targetInstanceId: mob.instanceId, action: 'die1',
    restart: true, direction: 1, recoil, terminal: true, clearTargetEffects: true,
  }, 3, combatContext);
}

// Adjacent lethal ticks must remain distinct even if a pause falls in the
// one-tick interval between births. Recoil also shifts the final foot point.
function verifyStaggered(plan, parentId, ticks, slots) {
  const runtime = createMapRuntime(plan,createMapInstanceAllocator(),{combatContext,skillSeed:0});
  const [first,second] = runtime.mobs.filter(m=>m.templateId===parentId);
  const start = mobPosition(plan,first);
  kill(plan,first,'replace');
  stepMobSimulation(runtime);
  kill(plan,second);
  for (let t=1;t<ticks;t++) stepMobSimulation(runtime);
  const end = mobPosition(plan,first);
  assert.ok(end.worldX>start.worldX);
  assert.equal(first.combat.life,'retired');
  assert.equal(second.combat.life,'dying');
  const branch = (r,parent) => r.mobs.filter(m=>m.summon?.owner===parent.instanceId);
  assert.deepEqual(branch(runtime,first).map(m=>m.templateId),slots);
  assert.equal(branch(runtime,second).length,0);
  for (const m of branch(runtime,first)) {
    const pos = mobPosition(plan,m);
    assert.ok(Math.hypot(pos.worldX-end.worldX,pos.worldY-end.worldY)<1e-6);
  }
  const resumed = restoreSnapshot(plan,captureSnapshot(runtime),{combatContext}).runtime;
  stepMobSimulation(runtime);
  stepMobSimulation(resumed);
  assert.deepEqual(captureSnapshot(runtime),captureSnapshot(resumed));
  assert.equal(branch(resumed,first).length,slots.length);
  assert.deepEqual(branch(resumed,second).map(m=>m.templateId),slots);
  assert.ok(branch(resumed,second).every(m=>m.actionElapsedMs===0));
}

function verifySelfBuff(plan, snapshot, depth, pending) {
  const {runtime} = restoreSnapshot(plan, snapshot, {combatContext});
  const find = r => r.mobs.find(m => m.templateId === '6130202');
  const owner = find(runtime);
  assert.equal(owner.ai.target,null);
  assert.equal(owner.skill.nextSerial,1);
  owner.ai.target = {...combatContext};
  owner.ai.aggroRemainingMs = 12000;
  const {worldX,worldY} = mobPosition(plan,owner);
  const here = {worldX,worldY};
  const player = {targetId:combatContext.playerId, frame:{facing:'left',mainRect:{left:-8,right:8,top:-60,bottom:0},contactRects:[]},
    motion:{previous:here,current:here,discontinuous:false},numberAnchor:null};
  for (let tick=0;tick<=44;tick++) {
    stepMobSimulation(runtime);
    const result = stepMobOrdinaryAttacks(runtime,{context:combatContext, tick, geometryRevision:0, player,
      ready:true,ordinaryPrepared:true,travelPending:pending && tick === 1});
    assert.equal(result.candidates.length,0);
    assert.equal(result.skillReleases.length,0);
    assert.equal(owner.action,'skill1');
    assert.equal(owner.skill.cast.ageMs,20*tick);
    assert.equal(owner.skill.cooldownMs,40000-20*tick);
    assert.ok(runtime.mobs.every(m => m===owner || !m.skill?.selfBuffMs));
    const effects = projectCasterEffects(runtime);
    assert.ok(effects.every(e => e.effect.owner.instanceId === owner.instanceId));
    const caster = effects.find(e => e.node.key.startsWith('m86:caster'));
    const icon = effects.find(e => e.node.key.startsWith('m10:selfBuff'));
    assert.equal(!!caster,tick < 40);
    assert.equal(!!icon,!pending && tick > 0);
    if (tick===39) assert.equal(caster.node.attrs.opacity,'51');
    if (tick===1) {
      assert.equal(owner.skill.selfBuffMs,pending ? undefined : 30000);
      verifyProjection(runtime,depth);
      const saved = captureSnapshot(runtime);
      const returned = restoreSnapshot(plan, saved, {combatContext}).runtime;
      assert.equal(find(returned).skill.cast,null);
      assert.equal(projectCasterEffects(returned).length,pending ? 0 : 1);
      const bad = structuredClone(saved);
      find(bad).skill.selfBuffMs = 29980;
      assert.equal(restoreSnapshot(plan,bad,{combatContext}).kind,'invalid-snapshot');
      kill(plan,find(returned));
      assert.equal(projectCasterEffects(returned).length,0);
    }
  }
  finishMobSkill(plan,owner);
  disengageMobCombat(plan,owner);
  if (!pending) {
    for (let tick=45;tick<=1500;tick++) stepMobSimulation(runtime);
    assert.equal(owner.skill.selfBuffMs,20);
    assert.equal(projectCasterEffects(runtime).length,1);
    stepMobSimulation(runtime);
    assert.equal(owner.skill.selfBuffMs,0);
    assert.equal(owner.skill.cooldownMs,9980);
    assert.equal(projectCasterEffects(runtime).length,0);
  }
}

function verifyProjection(runtime, depth) {
  const ids = activeMobs(runtime).map(m => m.instanceId);
  const scene = createMobVisualAllocator().createScene(1), r = scene.prepareBindings(ids);
  scene.commitBindings(r);
  const ranks = Object.fromEntries(ids.map((id, i) => [id, i + 1]));
  const projection = buildMobProjection({plan: runtime.plan, runtime, sceneEpoch: 1, bindings: r.bindings, ranks});
  assert.equal(projection.nodes.length, ids.length);
  assert.equal(mobDynamicOrderKeys(runtime.plan, captureSnapshot(runtime), depth, r.bindings).length, ids.length);
  const target = runtime.mobs.at(-1);
  const {worldX, worldY} = mobPosition(runtime.plan, target);
  const current = {worldX, worldY};
  const player = {frame: {mainRect: {left: -10, right: 10, top: -50, bottom: 0}, facing: 'right'},
    motion: {previous: current, current, discontinuous: false}};
  const contacts = mapContactCandidates(runtime, runtime.mobs.length, new Map(), player, 1);
  assert.ok(contacts.some(c => c.instanceId === target.instanceId && c.motion.discontinuous));
  createAttackMapState({plan: runtime.plan, attackRngState: runtime.attackRngState, instanceGeneration: runtime.instanceGeneration,
    mobs: runtime.mobs.map(m => ({instanceId: m.instanceId, placementId: m.placementId, templateId: m.templateId,
      life: m.combat.life, skillHitCount: m.combat.skillHitCount, ...(m.summon && {summonPlacement: m.summon.placement})}))});
}

for (const field of fields) {
  const id = field.mapId, parentId = Object.keys(cases).find(t => cases[t].includes(id));
  const row = byTemplate.get(parentId), extended = {...field, mobSuccessors: [row]};
  const {mobPlan: plan, worldDepthPlan} = validateFieldPlan(await prepareAdventureField(extended, reader));
  const altered = structuredClone(row);
  altered.slots.pop();
  await assert.rejects(prepareAdventureField({...field, mobSuccessors: [altered]}, reader), /unreviewed successor/);
  const tampered = structuredClone(row);
  tampered.deathDelaysMs[0]++;
  await assert.rejects(prepareAdventureField({...field,mobSuccessors:[tampered]},reader), /unreviewed successor/);
  const mismatchedPlan = structuredClone(field.mobPlan);
  const frames = mismatchedPlan.templates.find(t=>t.templateId===parentId).actions.die1.frames;
  frames[0].durationMs++;
  frames[1].durationMs--;
  await assert.rejects(withMobSuccessors(mismatchedPlan,extended,projectionHash), /death timeline mismatch/);
  const runtime = createMapRuntime(plan, createMapInstanceAllocator(), {combatContext, skillSeed: 0});
  const parents = runtime.mobs.filter(m => m.templateId === parentId);
  assert.ok(parents.length);
  const total = parents.length * row.slots.length;
  for (const parent of parents) kill(plan, parent);
  const death = plan.templates.find(t => t.templateId === parentId).actions.die1;
  assert.deepEqual(death.frames.map(f=>f.durationMs),row.deathDelaysMs);
  assert.equal(mobActionDuration(death),{'5100001':2470,'6130201':1005,'7130102':600,'8140555':1010}[parentId]);
  const ticks = Math.ceil(mobActionDuration(death) / 20);
  if (['211040100','222010401','211040101','230040000'].includes(id)) verifyStaggered(plan,parentId,ticks,row.slots);
  for (let i = 1; i < ticks; i++) stepMobSimulation(runtime);
  assert.equal(runtime.mobs.length, plan.placements.length);
  assert.ok(parents.every(m => m.combat.life === 'dying'));
  assert.ok(parents.every(m => m.action==='die1' && m.actionElapsedMs === (ticks-1)*20));
  const before = restoreSnapshot(plan, captureSnapshot(runtime), {combatContext});
  assert.equal(before.kind, 'restored');
  stepMobSimulation(runtime);
  stepMobSimulation(before.runtime);
  assert.deepEqual(captureSnapshot(before.runtime), captureSnapshot(runtime));
  validateMapRuntime(runtime);
  assert.equal(runtime.mobs.length, plan.placements.length + total);
  for (const parent of parents) {
    const children = runtime.mobs.filter(m => m.summon?.owner === parent.instanceId);
    assert.deepEqual(children.map(m => m.templateId), row.slots);
    assert.equal(parent.combat.life, 'retired');
    for (const child of children) {
      assert.equal(child.actionElapsedMs, 0);
      assert.equal(child.combat.skillHitCount, 0);
      const a = mobPosition(plan, child), b = mobPosition(plan, parent);
      assert.ok(Math.hypot(a.worldX - b.worldX, a.worldY - b.worldY) < 1e-6);
    }
  }
  verifyProjection(runtime, worldDepthPlan);
  const snapshot = captureSnapshot(runtime);
  if (parentId==='6130201') {
    assert.ok(selectAdventureAudio([extended],'full',[]).mobs['6130202'].includes('Skill1'));
    verifySelfBuff(plan,snapshot,worldDepthPlan,id==='222010400');
  } else if (parentId==='8140555') {
    assert.equal(plan.ordinaryPolicy.firstAttackEnabled,true);
    assert.equal(plan.templates.find(t=>t.templateId==='7130020').firstAttack,true);
  } else {
    const linked = plan.templates.find(t=>['6300001','6300002'].includes(t.templateId));
    assert.equal(linked.skillBindings.length,0);
    assert.equal(linked.actions.skill1,undefined);
  }
  const firstParent = s => s.mobs.find(m => m.templateId === parentId);
  for (const mutate of [s => s.mobs.pop(), s => { s.mobs.at(-1).summon.placement.worldX++; },
    s => { delete firstParent(s).motion; },
    s => { firstParent(s).motion.routeId = 'missing'; },
    s => { s.mobs = s.mobs.filter(m => !m.summon); delete firstParent(s).motion; },
    s => { s.mobs.at(-1).summon.owner = 'unrelated'; }]) {
    const corrupted = structuredClone(snapshot);
    mutate(corrupted);
    assert.equal(restoreSnapshot(plan, corrupted, {combatContext}).kind, 'invalid-snapshot');
  }
  const restored = restoreSnapshot(plan, snapshot, {combatContext});
  assert.equal(restored.kind, 'restored');
  for (let i = 0; i < 10; i++) stepMobSimulation(restored.runtime);
  assert.equal(restored.runtime.mobs.length, runtime.mobs.length);
  const child = restored.runtime.mobs.at(-1);
  kill(plan, child);
  const duration = mobActionDuration(plan.templates.find(t => t.templateId === child.templateId).actions.die1);
  for (let i = 0; i < Math.ceil(duration / 20); i++) stepMobSimulation(restored.runtime);
  assert.equal(child.combat.life, 'retired');
  const last = restoreSnapshot(plan, captureSnapshot(restored.runtime), {combatContext});
  assert.equal(last.kind, 'restored');
  assert.equal(last.runtime.mobs.length, runtime.mobs.length);
  console.log(id, parents.length, 'parents', ticks, 'ticks', total, 'children', activeMobs(runtime).length, 'visible');
}
