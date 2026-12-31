import assert from 'node:assert/strict';
import {buildArrivalMovementState} from '../../../../src/simulation/map/portal.mjs';
import {stepMovementForMap} from '../../../../src/simulation/movement/movement-step.mjs';
import {createAutomaticPortalGate} from '../../systems/adventure-map/portal/logic/portal-automatic.mjs';

// MapLink identifies a region pair, but does not identify a MapList key.
const entrance = 'WorldMap030/32';
const tower = 'WorldMap031';
// The dock belongs to the parent. The three cave maps only occur in the
// parent group. The western forest is on the cave page as well as its own spot.
const victoriaLinks = new Map([
  ['WorldMap010/89', {id:'WorldMap011', name:'诺特勒斯号', parentOnly:['120000000'], childOnly:[]}],
  ['WorldMap010/5', {id:'WorldMap012', name:'林中之城与地下区域',
    parentOnly:['105040306','105040400','105070002'], childOnly:['107000500']}],
]);
const overrides = new Map(); // point -> {targetMapId?, spawnSourceOrder?, reason}

export function landing(field, portal) {
  const {footholdCollisionPlan: floors, ropeCollisionPlan: ropes, movementConfig, mapEnvironment,
    portalLogicalIndex: index, sourceBounds: bounds} = field;
  let pos = buildArrivalMovementState(portal, floors, {mapEnvironment});
  const gate = createAutomaticPortalGate();
  gate.arrive(index, pos);
  const start = pos.worldY;
  let distance = pos.grounded ? 0 : undefined;
  for (let tick = 0; tick < 100; tick++) {
    pos = stepMovementForMap(pos, {}, floors, ropes, movementConfig, mapEnvironment);
    if (!(pos.worldX >= bounds.left && pos.worldX <= bounds.right &&
        pos.worldY >= bounds.top && pos.worldY <= bounds.bottom) || gate.poll(index, pos)) return;
    if (pos.grounded) distance ??= Math.abs(pos.worldY - start);
  }
  if (pos.grounded) return {sourceOrder: portal.sourceOrder, distance, x: pos.worldX, y: pos.worldY};
}

export function spawnChoices(field) {
  assert.equal(field.portalLogicalIndex.mapId, field.mapId);
  const entries = field.portalLogicalIndex.entries.filter(p => p.type === 0 && p.name === 'sp');
  const orders = new Set();
  for (const {sourceOrder} of entries) {
    assert.ok(Number.isSafeInteger(sourceOrder) && sourceOrder >= 0 && !orders.has(sourceOrder),
      'Invalid or duplicate spawn in ' + field.mapId);
    orders.add(sourceOrder);
  }
  const valid = entries.map(p => landing(field, p)).filter(Boolean)
    .sort((a, b) => a.distance - b.distance || a.sourceOrder - b.sourceOrder);
  return {count: entries.length, valid};
}

export function selectDestination(label, mapIds, choices, override = overrides.get(label)) {
  if (override) assert.ok(override.reason?.trim(), 'Missing override reason at ' + label);
  const targetMapId = override?.targetMapId ?? mapIds[0];
  assert.ok(mapIds.includes(targetMapId) && choices.has(targetMapId), 'Invalid target at ' + label);
  const {count, valid} = choices.get(targetMapId);
  const spawn = override?.spawnSourceOrder === undefined ? valid[0] :
    valid.find(p => p.sourceOrder === override.spawnSourceOrder);
  assert.ok(spawn, 'No valid landing at ' + label + ' in ' + targetMapId);
  return {action: {kind: 'field', targetMapId, spawnSourceOrder: spawn.sourceOrder},
    count, spawn, reason: override?.reason ?? 'source-order / shortest-fall'};
}

// The package verifier also runs this projection, using the actual installed
// fields. The source build additionally checks names, title and both WZ links.
export function destinations(regions, choices, source) {
  const report = {spawns: 0, multiple: 0, targets: 0, points: []};
  for (const {count} of choices.values()) {
    report.spawns += count;
    if (count > 1) report.multiple++;
  }
  for (const [id, region] of Object.entries(regions)) for (const spot of region.spots) {
    const label = id + '/' + spot.id;
    let name, result;
    const link = victoriaLinks.get(label);
    if (link) {
      const child = new Set(regions[link.id].spots.flatMap(s=>s.mapIds));
      assert.deepEqual(spot.mapIds.filter(m=>!child.has(m)).sort(), link.parentOnly);
      assert.deepEqual([...child].filter(m=>!spot.mapIds.includes(m)).sort(), link.childOnly);
      name = link.name;
      result = {action:{kind:'region',targetRegionId:link.id}};
    } else if (label === entrance) {
      const child = regions[tower].spots.flatMap(s => s.mapIds);
      assert.deepEqual(new Set(spot.mapIds), new Set(child), 'Invalid tower membership at ' + label);
      if (source) {
        assert.equal(source.tower.link, tower);
        assert.equal(source.tower.parent, id);
      }
      name = source ? source.tower.title : spot.name;
      result = {action: {kind: 'region', targetRegionId: tower}};
    } else {
      result = selectDestination(label, spot.mapIds, choices);
      name = source ? source.names[result.action.targetMapId] : spot.name;
      report.targets++;
    }
    assert.ok(typeof name === 'string' && name.trim(), 'Missing world map name at ' + label);
    if (source) Object.assign(spot, {name, action: result.action});
    else assert.deepEqual(spot.action, result.action, 'Invalid destination at ' + label);
    report.points.push({label, name, ...result});
  }
  return report;
}
