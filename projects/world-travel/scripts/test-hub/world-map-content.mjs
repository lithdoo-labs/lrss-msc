import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {installedBatch} from '../m11/scope.mjs';
import {mapTabs, allMapTabs} from '../../systems/game-settings/map-router/map-tabs.mjs';
import {installedStage} from '../m10/scope.mjs';
import {decodeEntry} from './field-codec.mjs';
import {destinations, spawnChoices} from './world-map-destinations.mjs';

const legacy = mapTabs.map(tab => tab.id);
const allRegions = allMapTabs.map(tab => tab.id);
function visibleRegions(fields) {
  return [...legacy, ...(fields.has('100000000') ? ['WorldMap010'] : []),
    ...(fields.has('120000000') ? ['WorldMap011'] : []),
    ...(fields.has('105040302') ? ['WorldMap012'] : [])];
}
const namespace = 'resource.WorldMap';
export const worldMapNamespace = 'struct.AdventureWorldMapPlan';
export const isWorldMapEntry = entry => entry.namespace === worldMapNamespace || entry.namespace === namespace;

// The source builder supplies the reviewed parser view. Neither this step nor
// the pure filtering step below needs an installed product or a running game.
export async function extractWorldMapSource({gameRoot, parser, wzRoot, out}) {
  const dir = await mkdtemp(join(out, 'travel-world-map-'));
  try {
    await promisify(execFile)(process.env.PYTHON ?? 'python', ['-B', '-X', 'utf8',
      join(gameRoot, 'scripts/test-hub/extract-world-map.py'), parser, wzRoot, dir, ...allRegions]);
    return JSON.parse(await readFile(join(dir, 'world-map.json'), 'utf8'));
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}

function vector(value, label) {
  assert.ok(Array.isArray(value) && value.length === 2 && value.every(Number.isSafeInteger),
    'Invalid coordinates for ' + label);
  return [...value];
}

function checkPng(bytes, key, width, height) {
  assert.ok(bytes.length >= 33 && bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
    bytes.toString('ascii', 12, 16) === 'IHDR' && width > 0 && height > 0 &&
    bytes.readUInt32BE(16) === width && bytes.readUInt32BE(20) === height,
    'Invalid PNG dimensions for ' + key);
  return 'sha256:' + createHash('sha256').update(bytes).digest('hex');
}

function collectFrame(frame, key, entries) {
  assert.ok(frame?.png, 'Missing canvas ' + key);
  const {width, height, png} = frame;
  const contentVersion = checkPng(Buffer.from(png, 'base64'), key, width, height);
  // CMS079 curPos has four different origins but byte-identical PNGs.
  if (entries.has(key)) {
    assert.ok(entries.get(key).body === png, 'Conflicting world map image ' + key);
  } else {
    entries.set(key, {databasePath: 'adventure', kind: 'resource', namespace, key,
      mime: 'image/png', encoding: 'base64', body: png});
  }
  return {width, height, origin: vector(frame.origin, key), resource: {namespace, key, contentVersion}};
}

function filterSpots(region, source, background, mapImage, fields) {
  const owners = new Map();
  const spots = [], removed = [];
  let previous = -1;
  for (const {id, type, position, mapNo} of source) {
    const label = region + '/' + id;
    assert.ok(typeof id === 'string' && /^(0|[1-9]\d*)$/u.test(id) && Number(id) > previous,
      'Invalid or unordered spot ' + label);
    previous = Number(id);
    assert.ok(Number.isInteger(type) && mapImage[type], 'Unknown spot type at ' + label);
    const [x, y] = vector(position, label);
    const [ox, oy] = background.origin;
    assert.ok(x + ox >= 0 && x + ox < background.width && y + oy >= 0 && y + oy < background.height,
      'Spot outside background at ' + label);
    assert.ok(Array.isArray(mapNo) && mapNo.length, 'Missing mapNo at ' + label);
    const mapIds = [];
    for (const value of new Set(mapNo)) {
      assert.ok(Number.isInteger(value) && value >= 0 && value <= 999999999, 'Invalid mapNo at ' + label);
      const mapId = String(value).padStart(9, '0');
      assert.ok(!owners.has(mapId),
        `Conflicting field ${mapId} at ${region}/${owners.get(mapId)} and ${label}`);
      owners.set(mapId, id);
      if (fields.has(mapId)) mapIds.push(mapId);
    }
    if (mapIds.length) spots.push({id, type, position: [x, y], mapIds});
    else removed.push(id);
  }
  return {spots, removed};
}

export function projectWorldMap(source, fieldIds) {
  const fields = new Set(fieldIds);
  for (const id of fields) assert.match(id, /^\d{9}$/u, 'Invalid World Travel field ID');
  const regionIds = visibleRegions(fields);
  const keys = Object.keys(source.regions).sort();
  assert.deepEqual(keys, [...(keys.length === legacy.length && regionIds.length === legacy.length ?
    legacy : allRegions)].sort());
  assert.equal(source.mapImage.length, 4);
  assert.equal(source.curPos.length, 4);
  const entries = new Map();
  const mapImage = Array.from(source.mapImage, (frame, i) => collectFrame(frame, 'mapImage/' + i, entries));
  const curPos = Array.from(source.curPos, frame => {
    const image = collectFrame(frame, 'curPos/0', entries);
    assert.ok(Number.isSafeInteger(frame.delayMs) && frame.delayMs > 0, 'Invalid curPos delay');
    return {...image, delayMs: frame.delayMs};
  });

  const regions = {}, counts = {};
  const matches = new Map();
  for (const id of regionIds) {
    const raw = source.regions[id];
    const background = collectFrame(raw.background, id + '/base', entries);
    const {spots, removed} = filterSpots(id, raw.spots, background, mapImage, fields);
    regions[id] = {background, spots};
    const ids = spots.flatMap(spot => spot.mapIds);
    for (const field of ids) matches.set(field, (matches.get(field) ?? 0) + 1);
    counts[id] = {original: raw.spots.length, kept: spots.length, fields: ids.length, removed};
  }
  const report = {
    regions: counts, fields: fields.size, matched: matches.size,
    unmatched: [...fields].filter(id => !matches.has(id)).sort(),
    shared: [...matches.keys()].filter(id => matches.get(id) > 1).sort(),
  };
  const resources = [...entries.keys()].sort().map(key => entries.get(key));
  return {plan: {regions, mapImage, curPos}, resources, report};
}

function installDestinations(result, choices, source) {
  result.report.destinations = destinations(result.plan.regions, choices, source);
  result.plan.version = 2;
  return result;
}

export function buildWorldMapContent(source, fields) {
  const result = projectWorldMap(source, fields.map(f => f.mapId));
  const unmatched = new Set(result.report.unmatched);
  const choices = new Map(fields.filter(f => !unmatched.has(f.mapId)).map(f => [f.mapId, spawnChoices(f)]));
  return installDestinations(result, choices, source);
}

// Restaging and the historical comparison can verify the installed records
// without the WZ checkout. A source build also checks the complete projection.
export function verifyWorldMapContent(content, source) {
  const keys = content.filter(e => e.namespace === 'struct.AdventureFieldPlan').map(e => e.key);
  const batch = installedBatch(keys);
  const stage = batch ? 4 : installedStage(keys);
  const fields = new Set(keys.filter(key => key !== 'bootstrap').map(key => key.slice(3)));
  const records = content.filter(e => e.namespace === worldMapNamespace);
  assert.equal(records.length, 1, 'Expected one world map plan');
  const {body, ...meta} = records[0];
  assert.deepEqual(meta, {databasePath: 'adventure', kind: 'record', namespace: worldMapNamespace,
    key: 'default', mime: 'application/json; charset=utf-8', encoding: 'base64'});
  const bytes = Buffer.from(body, 'base64');
  const plan = JSON.parse(bytes);
  assert.equal(plan.version, 2, 'Unknown world map plan version');
  const regionIds = visibleRegions(fields);
  assert.deepEqual(Object.keys(plan.regions), regionIds);

  const images = new Map();
  let pngBytes = 0;
  for (const entry of content.filter(e => e.namespace === namespace)) {
    const {key, body, ...imageMeta} = entry;
    assert.deepEqual(imageMeta, {databasePath: 'adventure', kind: 'resource', namespace,
      mime: 'image/png', encoding: 'base64'});
    assert.ok(!images.has(key), 'Duplicate world map image ' + key);
    const png = Buffer.from(body, 'base64');
    pngBytes += png.length;
    images.set(key, png);
  }
  const used = new Set();
  function checkFrame(frame, key, width, height, origin, delayMs) {
    const png = images.get(key);
    assert.ok(png, 'Missing world map image ' + key);
    const contentVersion = checkPng(png, key, width, height);
    const expected = {width, height, origin, resource: {namespace, key, contentVersion}};
    if (delayMs !== undefined) expected.delayMs = delayMs;
    assert.deepEqual(frame, expected, 'Invalid world map frame ' + key);
    used.add(key);
  }
  assert.equal(plan.mapImage.length, 4);
  assert.equal(plan.curPos.length, 4);
  for (const [i, size] of [20, 14, 20, 13].entries()) {
    const offset = [9, 6, 9, 6][i];
    checkFrame(plan.mapImage[i], 'mapImage/' + i, size, size, [offset, offset]);
    checkFrame(plan.curPos[i], 'curPos/0', 17, 35, [9, 42 - i * 2], 180);
  }
  const matched = new Set(), counts = {};
  for (const id of regionIds) {
    const {background, spots} = plan.regions[id];
    const underground = id === 'WorldMap012';
    checkFrame(background, id + '/base', 640, underground ? 469 : 470, [320, underground ? 236 : 235]);
    // Reuse the coordinate, ordering and ownership checks. A second
    // intersection must not remove or normalize any published field ID.
    const raw = spots.map(spot => ({...spot, mapNo: spot.mapIds.map(Number)}));
    const filtered = filterSpots(id, raw, background, plan.mapImage, fields);
    assert.deepEqual(spots.map(({name, action, ...spot}) => spot), filtered.spots,
      'Invalid world map field membership in ' + id);
    for (const spot of spots) for (const field of spot.mapIds) matched.add(field);
    counts[id] = spots.length;
  }
  assert.equal(images.size, used.size, 'Unreferenced world map image');
  if (stage === 4) {
    const extra = [[],[3],[40],[66],[82],[83,39],[91,10,39]][batch];
    assert.deepEqual(Object.values(counts), [38, 72, 12, 22, ...extra]);
    assert.equal(matched.size, 237 + [0,11,48,112,128,170,188][batch]);
  }
  const choices = new Map();
  for (const entry of content) {
    if (entry.namespace !== 'struct.AdventureFieldPlan' || !matched.has(entry.key.slice(3))) continue;
    const field = decodeEntry(entry);
    assert.equal(entry.key, 'map' + field.mapId);
    choices.set(field.mapId, spawnChoices(field));
  }
  const {points, ...summary} = destinations(plan.regions, choices);
  if (stage === 4) {
    const old = Object.fromEntries(legacy.map(id => [id,plan.regions[id]]));
    const oldChoices = new Map([...choices].filter(([id])=>!id.startsWith('1') && id !== '910320000'));
    const {points:prior, ...original} = destinations(old,oldChoices);
    assert.deepEqual(original, {spawns: 762, multiple: 200, targets: 143});
    assert.equal(new Set(prior.filter(p => p.spawn).map(p => p.action.targetMapId)).size, 143);
  }
  const expected = source && installDestinations(projectWorldMap(source, fields), choices, source);
  if (expected) assert.deepEqual(plan, expected.plan, 'World map does not match CMS079 and installed fields');
  return {planBytes: bytes.length, images: images.size, pngBytes, spots: counts, matched: matched.size,
    destinations: summary, ...(expected && {coverage: expected.report.regions})};
}
