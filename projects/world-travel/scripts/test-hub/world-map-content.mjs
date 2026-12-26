import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {mapTabs} from '../../systems/game-settings/map-router/map-tabs.mjs';

const regionIds = mapTabs.map(tab => tab.id);
const namespace = 'resource.WorldMap';

// The source builder supplies the reviewed parser view. Neither this step nor
// the pure filtering step below needs an installed product or a running game.
export async function extractWorldMapSource({gameRoot, parser, wzRoot, out}) {
  const dir = await mkdtemp(join(out, 'travel-world-map-'));
  try {
    await promisify(execFile)(process.env.PYTHON ?? 'python', ['-B', '-X', 'utf8',
      join(gameRoot, 'scripts/test-hub/extract-world-map.py'), parser, wzRoot, dir, ...regionIds]);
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

function collectFrame(frame, key, entries) {
  assert.ok(frame?.png, 'Missing canvas ' + key);
  const {width, height, png} = frame;
  const bytes = Buffer.from(png, 'base64');
  assert.ok(bytes.length >= 33 && bytes.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
    bytes.toString('ascii', 12, 16) === 'IHDR' && width > 0 && height > 0 &&
    bytes.readUInt32BE(16) === width && bytes.readUInt32BE(20) === height,
    'Invalid PNG dimensions for ' + key);
  // CMS079 curPos has four different origins but byte-identical PNGs.
  if (entries.has(key)) {
    assert.ok(entries.get(key).body === png, 'Conflicting world map image ' + key);
  } else {
    entries.set(key, {databasePath: 'adventure', kind: 'resource', namespace, key,
      mime: 'image/png', encoding: 'base64', body: png});
  }
  const contentVersion = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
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

export function buildWorldMapContent(source, fieldIds) {
  const fields = new Set(fieldIds);
  for (const id of fields) assert.match(id, /^\d{9}$/u, 'Invalid World Travel field ID');
  assert.deepEqual(Object.keys(source.regions).sort(), [...regionIds].sort());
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
  return {plan: {version: 1, regions, mapImage, curPos}, resources, report};
}
