import {readPayload} from '../../../../tools/pwa/payload-records.mjs';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
/** Exercise real FSDB plans and portal commits, with no wall-clock waits. */
import {decodeEntry} from '../test-hub/field-codec.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createMovementStateForMap,
  stepMovementForMap,
} from '../../../../src/simulation/movement/movement-step.mjs';
import { movementIntentFromHeld } from '../../../../src/simulation/movement/movement-intent.mjs';
import { readReactorTemplate } from '../../../../src/content/map/reactor.mjs';
import { validateFieldTree } from '../../../../src/presentation/components/ms-field/src/validate.mjs';
import { buildCanonicalAdventureFieldPlanContent as build } from './read-adventure-field-plan.mjs';
import { stationPatch } from '../../systems/adventure-map/presentation/field/helios-door.mjs';
import { heliosMaps, passengerTransfer } from '../../systems/adventure-map/transport/helios-elevator.mjs';
import {
  evaluatePortalOnUpEdge,
  evaluatePortalCandidate,
} from '../../systems/adventure-map/portal/host/portal-runtime-bridge.mjs';
import { resolvePortalDestination } from '../../systems/adventure-map/portal/logic/portal-target-resolve.mjs';
import { planCrossMapPortalCommit } from '../../systems/adventure-map/portal/host/portal-transaction.mjs';
import { planCrossMapPortalArrival } from '../../systems/adventure-map/portal/logic/portal-logical-transaction.mjs';

import { verifyWestCombat } from '../m9/verify-west-combat.mjs';
import { prepareAdventureField } from '../../systems/adventure-map/map/prepare-field-content.mjs';
import { createAutomaticPortalGate } from '../../systems/adventure-map/portal/logic/portal-automatic.mjs';

const [, , source, gameRoot] = process.argv;
const viewport = { width: 1000, height: 700 };
const plans = new Map();
const installed = source === '--installed';
const route = JSON.parse(
  await readFile(new URL('../../design/references/M9-HELIOS-ROUTE.json', import.meta.url)),
);
if (installed) {
  const { content } = gameRoot
    ? await readPayload(gameRoot)
    : await readInstalledBundle('dist/staging/adventure-island');
  const reader = {
    record: async (_, ns, key) => {
      const entry = content.find((e) => e.namespace === ns && e.key === key);
      assert.ok(entry, ns + '/' + key);
      return { value: decodeEntry(entry) };
    },
  };
  for (const id of [
    ...heliosMaps,
    ...route.west.map(String),
    '222000000',
    '222020000',
    '222020300',
    '220000500',
    '220000000',
  ]) {
    const { value } = await reader.record(null, 'struct.AdventureFieldPlan', 'map' + id);
    plans.set(id, await prepareAdventureField(value, reader));
  }
  const west = route.west.map((id) => plans.get(String(id)));
  verifyWestCombat(west);
  // Reusing a valid stamp with modified combat data must fail before scene allocation.
  const { value: catalog } = await reader.record(null, 'struct.AdventureMobSkillPlan', 'm9.west-combat');
  const caster = catalog.templates.find((t) => t.templateId === '3230103');
  caster.ordinaryAttacks[0].attackAfterMs++;
  await assert.rejects(
    prepareAdventureField(west[0], {
      record: async (_, ns, key) => {
        assert.equal(ns, 'struct.AdventureMobSkillPlan');
        assert.equal(key, 'm9.west-combat');
        return { value: catalog };
      },
    }),
    /payload differs from reviewed content/u,
  );
  const excluded = plans
    .get('220000000')
    .portalLogicalIndex.entries.filter((p) => /^ev0[0-7]$/u.test(p.name));
  assert.equal(excluded.length, 8);
  assert.ok(excluded.every((p) => !p.enabled));
} else {
  const record = JSON.parse(await readFile(join(source, '[struct]map.Reactor', 'reactor.2208004.json')));
  const heliosTemplate = readReactorTemplate(record);
  for (const mapId of heliosMaps) {
    const { plan } = await build({
      gameRoot,
      repoRoot: gameRoot,
      mapId,
      viewport,
      heliosTemplate,
      publishedMapIds: heliosMaps,
    });
    assert.ok(validateFieldTree(plan.root).ok);
    plans.set(mapId, plan);
  }
}
let activePlan = plans.get(installed ? '222000000' : '222020100'),
  fieldState = activePlan.fieldState;
let movementState = { facing: 'right' },
  epoch = 0;
function up(time, name = 'in00') {
  const portalIndex = activePlan.portalLogicalIndex;
  const entry = portalIndex.entries.find((p) => p.name === name);
  const player = { ...fieldState.player, worldX: entry.x, worldY: entry.y };
  return evaluatePortalOnUpEdge({
    activePlan,
    portalIndex,
    fieldState: { ...fieldState, player },
    movementState: { ...movementState, grounded: true, contact: {} },
    viewport,
    transportMs: time,
  });
}
function due(time) {
  return evaluatePortalCandidate({
    activePlan,
    fieldState,
    movementState,
    viewport,
    candidate: passengerTransfer(fieldState, time),
  });
}
function travel(decision, expected, time) {
  assert.equal(decision.type, 'cross-map');
  assert.equal(decision.targetMapId, expected);
  const targetPlan = plans.get(expected),
    sourcePortal = decision.sourcePortal;
  const resolved = resolvePortalDestination(targetPlan, sourcePortal);
  assert.ok(resolved.ok, resolved.code);
  const input = {
    sourcePlan: activePlan,
    targetPlan,
    fieldState: decision.fieldState,
    movementState,
    sourcePortal,
    targetPortal: resolved.portal,
    viewport,
    travelToken: decision.travelToken,
    nextSceneEpoch: ++epoch,
  };
  const commit = planCrossMapPortalCommit(input);
  const logical = planCrossMapPortalArrival(input);
  assert.deepEqual(commit.movementState, logical.movementState);
  assert.deepEqual(commit.fieldState.portalTravel, logical.fieldState.portalTravel);
  assert.equal(commit.fieldState.mapId, expected);
  assert.ok(validateFieldTree(commit.renderRoot).ok);
  stationPatch(targetPlan.portalLogicalIndex, commit.renderRoot.children, time);
  ({ fieldState, movementState, activePlan } = commit);
  console.log(
    time,
    expected,
    resolved.portal.name,
    resolved.portal.sourceOrder,
    movementState.worldX,
    movementState.worldY,
  );
}
// Probe the authored trigger positions, with the same automatic overlap gate used in play.
function automatic(name) {
  const index = activePlan.portalLogicalIndex;
  const portal = index.entries.find((p) => p.name === name);
  const player = { ...fieldState.player, worldX: portal.x, worldY: portal.y };
  const gate = createAutomaticPortalGate();
  const candidate = gate.poll(index, player);
  assert.ok(candidate && candidate.type === 3);
  assert.equal(gate.poll(index, player), null);
  return evaluatePortalCandidate({ activePlan, fieldState: { ...fieldState, player }, candidate });
}
if (installed) {
  travel(up(100, 'tower00'), '222020000', 100);
  travel(up(200, 'out00'), '222020100', 200);
}
assert.equal(up(500).type, 'none');
travel(up(520), '222020110', 520);
travel(up(540, 'out00'), '222020100', 540);
travel(up(600), '222020110', 600);
assert.equal(due(14980).type, 'none');
travel(due(15000), '222020111', 15000);
assert.equal(due(24980).type, 'none');
travel(due(25000), '222020200', 25000);
assert.equal(up(25500).type, 'none');
travel(up(25520), '222020210', 25520);
travel(due(40000), '222020211', 40000);
travel(due(50000), '222020100', 50000);
assert.equal(fieldState.portalTravel.passenger, undefined);
if (installed) {
  travel(up(51000), '222020110', 51000);
  travel(due(65000), '222020111', 65000);
  travel(due(75000), '222020200', 75000);
  travel(automatic('top00'), '222020300', 76000);
  travel(up(77000, 'top00'), '220000500', 77000);
  travel(up(78000, 'west00'), '220000000', 78000);
  const links = route.walkingLinks.filter((l) => route.west.includes(l.b));
  assert.equal(links.length, 49);
  let crossing = 0;
  const idle = movementIntentFromHeld([]);
  const climbing = movementIntentFromHeld(['up']);
  const counts = { climb: 0, fall: 0, up: 0 };
  function step(plan, state, intent) {
    return stepMovementForMap(
      state,
      intent,
      plan.footholdCollisionPlan,
      plan.ropeCollisionPlan,
      plan.movementConfig,
      plan.mapEnvironment,
    );
  }
  // Exercise the last approach to each portal. Start below the upper trigger
  // on the ladder line, or above the floor for a drop or grounded Up press.
  function approach(portal, time) {
    const index = activePlan.portalLogicalIndex;
    const gate = createAutomaticPortalGate();
    const auto = portal.type === 3;
    const climb = auto && portal.name === 'top00';
    const rope =
      climb &&
      activePlan.ropeCollisionPlan.segments.find(
        (r) => Math.abs(r.x - portal.x) < 50 && r.y1 < portal.y + 50 && r.y2 > portal.y + 50,
      );
    if (climb) assert.ok(rope, activePlan.mapId);
    let state = createMovementStateForMap({
      worldX: climb ? rope.x : portal.x,
      worldY: climb ? rope.y2 - 10 : portal.y - 60,
      mapEnvironment: activePlan.mapEnvironment,
      segments: [],
    });
    assert.equal(gate.poll(index, state), null);
    for (let tick = 0; tick < 250; tick++) {
      state = step(activePlan, state, climb ? climbing : idle);
      const candidate = gate.poll(index, state);
      const player = { ...fieldState.player, worldX: state.worldX, worldY: state.worldY };
      const input = { activePlan, fieldState: { ...fieldState, player }, movementState: state, viewport };
      if (auto && candidate) {
        assert.equal(candidate.sourceOrder, portal.sourceOrder);
        assert.equal(gate.poll(index, state), null);
        if (climb) assert.equal(state.mode, 'climb');
        counts[climb ? 'climb' : 'fall']++;
        return evaluatePortalCandidate({ ...input, candidate });
      }
      if (!auto && state.grounded) {
        assert.ok(state.contact);
        counts.up++;
        return evaluatePortalOnUpEdge({ ...input, portalIndex: index, transportMs: time });
      }
    }
    assert.fail('unreachable portal ' + activePlan.mapId + '/' + portal.name);
  }
  function checkLanding(plan, arrival) {
    const index = plan.portalLogicalIndex;
    const gate = createAutomaticPortalGate();
    gate.arrive(index, arrival);
    let player = arrival;
    // Apply gravity from the authored arrival offset. A reciprocal automatic
    // portal must stay suppressed through landing without any keyboard input.
    for (let tick = 0; tick < 250; tick++) {
      assert.equal(gate.poll(index, player), null, 'automatic return on ' + plan.mapId);
      if (player.grounded) return;
      player = step(plan, player, idle);
    }
    assert.fail('no foothold after arrival on ' + plan.mapId);
  }
  function walk([name, landing], mapId) {
    const portal = activePlan.portalLogicalIndex.entries.find((p) => p.name === name);
    assert.ok(portal?.enabled && portal.targetName === landing, activePlan.mapId + '/' + name);
    const time = 78000 + ++crossing * 500;
    travel(approach(portal, time), String(mapId), time);
    checkLanding(activePlan, movementState);
  }
  for (const l of links) walk(l.forward, l.b);
  assert.equal(activePlan.mapId, '221000000');
  for (const l of links.reverse()) walk(l.reverse, l.a);
  assert.deepEqual(counts, { climb: 22, fall: 22, up: 54 });
  console.log(counts);
  assert.equal(activePlan.mapId, '220000000');
  // A complete loop advances the schedule by one cycle.
  travel(up(129000, 'east00'), '220000500', 129000);
  travel(up(130000, 'tower00'), '222020300', 130000);
  travel(automatic('under00'), '222020200', 131000);
  travel(up(132000), '222020210', 132000);
  travel(due(140000), '222020211', 140000);
  travel(due(150000), '222020100', 150000);
  travel(up(151000, 'in01'), '222020000', 151000);
  travel(up(152000, 'out01'), '222000000', 152000);
}
