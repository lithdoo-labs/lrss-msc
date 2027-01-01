/** P10/P15. Two maps from an updated installation, with no content overlay. */
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {captureSnapshot, createMapInstanceAllocator, createMapRuntime, mobPosition,
  restoreSnapshot} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {applyMobCombatReaction, decideMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';

const bundle = await readInstalledBundle(process.argv[2]);
const entries = new Map(bundle.content.map(row => [row.namespace + '/' + row.key, row]));
const read = (ns, key) => decodeEntry(entries.get(ns + '/' + key));
const reader = {record: async (_, ns, key) => ({value: read(ns, key)})};
const combatContext = {playerId:'player:adventure', playerSessionToken:'air', sceneEpoch:1, contextRevision:0};

function resume(runtime) {
  const restored = restoreSnapshot(runtime.plan, captureSnapshot(runtime), {combatContext});
  assert.equal(restored.kind, 'restored', restored.reason);
  return restored.runtime;
}

function trial(plan, age, recoil) {
  const runtime = createMapRuntime(plan, createMapInstanceAllocator(), {combatContext, skillSeed:0});
  const parent = runtime.mobs.find(m => m.templateId === '5100001');
  const children = r => r.mobs.filter(m => m.summon?.owner === parent.instanceId);
  const start = mobPosition(plan, parent);
  parent.ai.target = {...combatContext};
  parent.ai.aggroRemainingMs = plan.ordinaryPolicy.aggroLeaseMs;
  const player = {worldX:start.worldX, worldY:start.worldY-40, facing:'left',
    mainRect:{left:-5, top:-20, right:5, bottom:0}};
  const {intents} = decideMobCombat(runtime, {context:combatContext, player, protectionActive:false});
  stepMobSimulation(runtime, 20, {combatIntents:intents});
  for (let tick = 1; tick < age; tick++) stepMobSimulation(runtime);
  assert.equal(parent.motion.air?.tick, age);
  assert.equal(parent.action, 'jump');
  assert.ok(mobPosition(plan, parent).worldY < start.worldY);
  applyMobCombatReaction(plan, parent, {
    eventId:'air:' + parent.instanceId, targetInstanceId:parent.instanceId, action:'die1',
    restart:true, direction:1, recoil, terminal:true, clearTargetEffects:true,
  }, 3, combatContext);

  let copy = resume(runtime);
  for (let tick = 1; tick <= 124; tick++) {
    stepMobSimulation(runtime);
    stepMobSimulation(copy);
    if (tick < 124) {
      assert.equal(parent.action, 'die1');
      assert.equal(parent.actionElapsedMs, tick * 20);
      assert.equal(children(runtime).length, 0);
    }
    if (tick === 28 - age || tick === 123) {
      assert.equal(parent.motion.air, undefined);
      assert.deepEqual(captureSnapshot(copy), captureSnapshot(runtime));
      copy = resume(copy);
    }
  }
  assert.equal(parent.combat.life, 'retired');
  assert.deepEqual(captureSnapshot(copy), captureSnapshot(runtime));
  const end = mobPosition(plan, parent);
  assert.deepEqual(children(runtime).map(m => m.templateId), ['6300001']);
  const [child] = children(runtime);
  assert.equal(child.actionElapsedMs, 0);
  assert.deepEqual(mobPosition(plan, child), end);
  const linked = plan.templates.find(t => t.templateId === child.templateId);
  assert.equal(linked.artworkId, '6300000');
  assert.equal(linked.actions.skill1, undefined);
  assert.deepEqual(linked.skillBindings, []);
  if (recoil === 'clear') assert.deepEqual(end, start);
  else assert.ok(end.worldX > start.worldX);
  const after = resume(runtime);
  stepMobSimulation(after);
  assert.deepEqual(children(after).map(m => m.instanceId), [child.instanceId]);
  console.log(plan.mapId, 'lethal jump tick', age, recoil, 'birth at 2480 ms', end);
}

for (const id of ['211020000', '211040100']) {
  const field = read('struct.AdventureFieldPlan', 'map' + id);
  const {mobPlan} = await prepareAdventureField(field, reader);
  if (id === '211040100' && field.mobVisualSlots) {
    const snowman = mobPlan.templates.find(t => t.templateId === '6300000');
    assert.deepEqual(snowman.skillBindings.map(b=>b.skillId), [100,102]);
  }
  for (const age of [1, 14, 27]) for (const recoil of ['clear','replace']) trial(mobPlan, age, recoil);
}
