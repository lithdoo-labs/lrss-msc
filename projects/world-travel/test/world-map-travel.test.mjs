import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir, writeFile} from 'node:fs/promises';
import {installedMaps} from './world-map-installed.mjs';
import {buildArrivalMovementState} from '../../../src/simulation/map/portal.mjs';
import {stepMovementForMap} from '../../../src/simulation/movement/movement-step.mjs';
import {PLAYER_WORLD_ITEM_KEY, PLAYER_AVATAR_KEY} from '../systems/adventure-map/avatar/avatar-locomotion.mjs';
import {createAutomaticPortalGate} from '../systems/adventure-map/portal/logic/portal-automatic.mjs';
import {worldMapCandidate, worldMapLanding} from '../systems/adventure-map/portal/logic/world-map-travel.mjs';
import {evaluatePortalCandidate, prepareCrossMapPortalCommit} from '../systems/adventure-map/portal/host/portal-runtime-bridge.mjs';
import {applyCrossMapPortalRenderReplace, authorityAfterCrossMapReplace} from '../systems/adventure-map/portal/host/portal-cross-map-commit.mjs';
import {prepareAdventureField} from '../systems/adventure-map/map/prepare-field-content.mjs';
import {spawnChoices} from '../scripts/test-hub/world-map-destinations.mjs';
import {resolveTargetPortalByName} from '../systems/adventure-map/portal/logic/portal-target-resolve.mjs';

test('the map validates the requested point and rejects same-map or ambiguous arrivals', () => {
  const travel = {regionId: 'WorldMap020', spotId: '0'};
  const targetMapId = '200000000';
  const spot = {id: '0', mapIds: [targetMapId], action: {kind: 'field', targetMapId, spawnSourceOrder: 2}};
  const plan = {version: 2, regions: {WorldMap020: {spots: [spot]}}};
  const candidate = worldMapCandidate(plan, travel, '200000001');
  assert.equal(worldMapCandidate(plan, travel, targetMapId), null);
  assert.equal(worldMapCandidate(plan, {...travel, spotId: '33'}, targetMapId), null);
  assert.equal(worldMapCandidate({...plan, version: 1}, travel, '200000001'), null);
  assert.equal(evaluatePortalCandidate({activePlan: {mapId: targetMapId}, fieldState: {}, candidate}).type, 'none');
  const spawn = {type: 0, name: 'sp', sourceOrder: 2, enabled: false};
  const field = {mapId: targetMapId, portalLogicalIndex: {mapId: targetMapId, entries: [{...spawn, sourceOrder: 1}, spawn]}};
  assert.equal(resolveTargetPortalByName(field.portalLogicalIndex, 'sp').code, 'PORTAL_TARGET_DUPLICATE');
  assert.equal(worldMapLanding(field, candidate), spawn);
  field.portalLogicalIndex.entries.push({...spawn});
  assert.equal(worldMapLanding(field, candidate), null);
  assert.equal(worldMapLanding(field, {...candidate, targetMap: '000000000'}), null);
  for (const patch of [{kind: 'region'}, {targetMapId: '999999999'}, {spawnSourceOrder: -1}, {x: 0}]) {
    const action = {...spot.action, ...patch};
    const malformed = {version: 2, regions: {WorldMap020: {spots: [{...spot, action}]}}};
    assert.equal(worldMapCandidate(malformed, travel, '910000000'), null);
  }
});

test('all installed field destinations prepare, publish and install a new scene from the market', {timeout: 240000}, async t => {
  const {field, content, plan, bundleId} = await installedMaps();
  const signal = new AbortController().signal;
  const source = await prepareAdventureField(await field('910000000'), content, signal);
  const rows = ['region,spot,mapId,spawnSourceOrder,worldX,worldY,landedX,landedY,epoch,cameraX,cameraY,spawnCount,fall'];
  const viewport = {width: 800, height: 480};
  for (const [regionId, {spots}] of Object.entries(plan.regions)) for (const spot of spots) {
    const candidate = worldMapCandidate(plan, {regionId, spotId: spot.id}, source.mapId);
    if (spot.action.kind === 'region') {
      assert.equal(candidate, null);
      continue;
    }
    assert.ok(candidate, regionId + '/' + spot.id);
    const decision = evaluatePortalCandidate({activePlan: source, fieldState: source.fieldState, candidate});
    assert.equal(decision.type, 'cross-map');
    const prepared = await prepareCrossMapPortalCommit({scope: {content}, signal, sourcePlan: source,
      movementState: {facing: 'right'}, sourcePortal: decision.sourcePortal, fieldState: decision.fieldState,
      viewport, travelToken: decision.travelToken, sceneEpoch: 0, bootstrapMapId: source.mapId});
    assert.ok(prepared.ok, candidate.name + ' ' + prepared.code);
    const {commit} = prepared;
    const publications = [];
    applyCrossMapPortalRenderReplace(commit, {replace(next) { publications.push(next); }});
    assert.equal(publications.length, 1);
    assert.equal(publications[0].roots.length, 1);
    const next = authorityAfterCrossMapReplace(commit);
    const target = next.activePlan;
    assert.equal(target.mapId, spot.action.targetMapId);
    assert.equal(next.sceneEpoch, 1);
    assert.equal(next.fieldState.portalTravel.phase, 'committed');
    assert.ok(Number.isFinite(next.camera.cameraX) && Number.isFinite(next.camera.cameraY));
    const spawn = worldMapLanding(target, candidate);
    assert.ok(spawn);
    const {worldX, worldY} = next.fieldState.player;
    // A spawn on a sloping foothold can snap to a fractional surface height.
    const arrival = buildArrivalMovementState(spawn, target.footholdCollisionPlan, {mapEnvironment: target.mapEnvironment});
    assert.deepEqual([worldX, worldY, next.movementState.grounded], [spawn.x, arrival.worldY, arrival.grounded], target.mapId);
    if (!arrival.grounded) assert.equal(worldY, spawn.y - 10);
    const actor = next.activeRenderChildren.find(n => n.key === PLAYER_WORLD_ITEM_KEY);
    assert.deepEqual([Number(actor.attrs['world-x']), Number(actor.attrs['world-y'])], [worldX, worldY]);
    assert.equal(actor.children.find(c => c.key === PLAYER_AVATAR_KEY).attrs.facing, 'right');
    const {cameraX, cameraY} = next.camera;
    assert.deepEqual([next.fieldState.camera.cameraX, next.fieldState.camera.cameraY], [cameraX, cameraY]);
    const {count, valid} = spawnChoices(target);
    const choice = valid.find(c => c.sourceOrder === spawn.sourceOrder);
    assert.ok(choice);
    // Replay the committed movement itself, including the entry overlap guard.
    let movement = next.movementState;
    const gate = createAutomaticPortalGate();
    gate.arrive(next.portalIndex, movement);
    for (let tick = 0; tick < 100; tick++) {
      movement = stepMovementForMap(movement, {}, next.footholdCollisionPlan, next.ropeCollisionPlan,
        next.movementConfig, target.mapEnvironment);
      assert.ok(!gate.poll(next.portalIndex, movement), candidate.name);
    }
    assert.deepEqual([movement.grounded, movement.worldX, movement.worldY], [true, choice.x, choice.y]);
    rows.push([regionId, spot.id, target.mapId, spawn.sourceOrder, worldX, worldY, movement.worldX,
      movement.worldY, next.sceneEpoch, cameraX, cameraY, count, choice.distance].join(','));
  }
  const locations = Object.values(plan.regions).flatMap(r => r.spots).filter(s => s.action.kind === 'field');
  assert.equal(rows.length - 1, locations.length);
  await mkdir('.work/pages', {recursive: true});
  await writeFile('.work/pages/world-map-travel.csv', rows.join('\n') + '\n');
  t.diagnostic(JSON.stringify({bundleId, published: rows.length - 1}));
});
