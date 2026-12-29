import test from 'node:test';
import assert from 'node:assert/strict';
import * as root from 'lrss-msc';
import * as canonicalEntry from '../../src/simulation/index.mjs';
import * as legacyEntry from '../../lrss/index.mjs';

import * as simulation from 'lrss-msc/simulation';

test('simulation subpath exposes the exact existing LRSS root implementation', () => {
  assert.deepEqual(Object.keys(simulation).sort(), Object.keys(root).sort());
  for (const key of Object.keys(root)) assert.strictEqual(simulation[key], root[key], `${key} must be the same binding`);
});

test('canonical package entry, simulation subpath and legacy LRSS entry share one v1 surface', () => {
  const entries = [root,simulation,canonicalEntry,legacyEntry];
  for (const entry of entries) assert.deepEqual(Object.keys(entry).sort(),Object.keys(root).sort());
  for (const key of Object.keys(root)) for (const entry of entries.slice(1)) assert.strictEqual(entry[key],root[key],key+' must resolve to one canonical binding');
});

test('simulation facade remains a direct source re-export without duplicate implementation', async () => {
  const facade = await import('../../src/simulation/index.mjs');
  const legacy = await import('../../lrss/index.mjs');
  assert.deepEqual(Object.keys(facade).sort(), Object.keys(legacy).sort());
  for (const key of Object.keys(legacy)) assert.strictEqual(facade[key], legacy[key], `${key} must retain object identity`);
});

// Export names captured from all 30 M6 forwarding modules before removing the private paths.
// Private helpers stay private. Every public binding must still be the original v1 object.
const m6Surface = [
  ['actor/actor-capabilities', 'createActorCapabilities'],
  ['actor/actor-queries', 'createActorQueries'],
  ['actor/actor-writes', 'createActorWrites'],
  ['actor/actor', 'Actor'],
  ['actor/avatar-residency', 'AvatarResidency'],
  ['actor/committed-state', 'CommittedState'],
  ['actor/preparation-lifetime', 'PreparationLifetime'],
  ['contracts/business-result', 'businessResult prepareBusiness'],
  ['contracts/definitions', 'CONTRACT_VERSION ContractError defineAction defineBody defineGeometry defineMap defineMobTemplate identity immutableData requireContract'],
  ['contracts/population', 'Population'],
  ['execution/action-state', 'actionDuration advanceActionState'],
  ['map/map-lifecycle', 'MapLifecycle'],
  ['map/map-runtime', 'createMapRuntimeRegistry'],
  ['map/phase-driver', 'createPhaseDriver'],
  ['map/tick-driver', 'TickDriver'],
  ['movement/foothold-collision-plan', 'FOOTHOLD_COLLISION_PLAN_MAX_SEGMENTS finiteFootholdSegment footholdYAtX validateFootholdCollisionPlan'],
  ['movement/map-environment', 'MAP_ENVIRONMENT_NAMESPACE mapEnvironmentIsSwim mapEnvironmentRecordKey validateMapEnvironment'],
  ['movement/movement-dynamics', 'DROP_K HELD_BUOYANT_JUMP_MS MAX_FOOTHOLD_TRANSITIONS accelerate approach dropVerticalSpeed footholdTangent integrateFoothold jumpHorizontal physicalBoundsFromFootholds projectOntoFoothold settleGroundTravel stepAirVelocity stepAlongSpeed sweepAirMotion'],
  ['movement/movement-intent', 'movementIntentDuringSkillBody movementIntentFromHeld movementIntentFromHeldForState'],
  ['movement/movement-rope', 'CLIMB_DELTA_PER_TICK stepClimbMovement stepLandMovementWithRope verticalAxisFromIntent'],
  ['movement/movement-sim', 'BUSINESS_TICK_MS BUSINESS_TICK_S GROUND_EPSILON_PX UNCONTACTED_LAYER applyExternalImpulse createMovementState findDropTarget findLandingSegment findSpawnSupportSegment findSupportSegment heldFootholdSupport spacePlatformOf stepMovement'],
  ['movement/movement-step', 'createMovementStateForMap stepMovementForMap'],
  // Captain projectiles use the same internal swim integrator on a 30 ms step.
  // The public Simulation v1 entry below remains unchanged.
  ['movement/movement-water', 'WATER_JUMP_SPEED_MULTIPLIER createWaterMovementState integrateSwim physicalBoundsFromFootholds stepSwimMapMovement stepWaterMovement'],
  ['movement/rope-collision-plan', 'ROPE_COLLISION_PLAN_MAX_SEGMENTS ROPE_HIT_HALF_WIDTH_PX finiteRopeSegment queryRopeSegments validateRopeCollisionPlan'],
  ['movement/simulation-scheduler', 'MAX_CATCH_UP_TICKS SCHEDULER_PURGE_DIAGNOSTIC planSchedulerDrain'],
  ['orchestration/handler', 'Avatar Handler'],
  ['orchestration/handoff', 'prepareHandoff'],
  ['orchestration/host', 'createHost'],
  ['skills/skill-execution', 'advanceExecution executionNodeDue prepareExecutionResult'],
  ['skills/skill-registry', 'MobSkillRegistry PlayerSkillRegistry'],
];
const v1 = 'Actor Avatar AvatarResidency BUSINESS_TICK_MS CONTRACT_VERSION CommittedState ContractError Handler MapLifecycle MobSkillRegistry PlayerSkillRegistry Population PreparationLifetime TickDriver actionDuration advanceActionState advanceExecution businessResult createActorQueries createActorWrites createHost createMapRuntimeRegistry createMovementStateForMap createPhaseDriver defineAction defineBody defineGeometry defineMap defineMobTemplate executionNodeDue prepareBusiness prepareExecutionResult prepareHandoff stepMovementForMap'.split(' ');

test('the public v1 API retains its complete name set', () => {
  assert.deepEqual(Object.keys(root).sort(), v1);
});

for (const [module, symbols] of m6Surface) {
  test(`Simulation preserves the M6 exports of ${module}`, async () => {
    const current = await import(`../../src/simulation/${module}.mjs`);
    assert.deepEqual(Object.keys(current).sort(), symbols.split(' '));
    for (const key of Object.keys(current)) {
      if (Object.hasOwn(legacyEntry, key)) assert.strictEqual(current[key], legacyEntry[key], key);
    }
  });
}

test('the legacy Simulation directory contains only its public entry and contract', async () => {
  const {readdir} = await import('node:fs/promises');
  const names = await readdir(new URL('../../lrss/', import.meta.url));
  assert.deepEqual(names.filter(name => name !== 'README.md').sort(), ['PUBLIC-CONTRACT.md', 'index.d.ts', 'index.mjs']);
});
