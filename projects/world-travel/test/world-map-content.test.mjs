import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {verifyFrames} from './world-map-frames.mjs';
import {encodePng} from '../../../tools/pwa/product-icon.mjs';
import {fieldIds as fields} from '../scripts/m11/scope.mjs';
import {mapTabs} from '../systems/game-settings/map-router/map-tabs.mjs';
import {ensureParserView} from '../scripts/source-build/parser-view.mjs';
import {loadReviewedPins} from '../scripts/source-build/source-view.mjs';
import {projectWorldMap, extractWorldMapSource} from '../scripts/test-hub/world-map-content.mjs';

import {selectDestination, spawnChoices} from '../scripts/test-hub/world-map-destinations.mjs';

test('landing selection uses the shortest valid drop, source order and reviewed overrides', () => {
  const valid = [{sourceOrder: 3, distance: 12}, {sourceOrder: 4, distance: 12}, {sourceOrder: 0, distance: 412}];
  const choices = new Map([['000000003', {count: 3, valid}], ['000000001', {count: 1, valid: [valid[2]]}]]);
  const select = override => selectDestination('sample/2', [...choices.keys()], choices, override).action;
  assert.deepEqual(select(), {kind: 'field', targetMapId: '000000003', spawnSourceOrder: 3});
  assert.equal(select({targetMapId: '000000001', reason: 'town'}).spawnSourceOrder, 0);
  assert.equal(select({spawnSourceOrder: 4, reason: 'gate'}).spawnSourceOrder, 4);
  assert.throws(() => select({targetMapId: '000000004', reason: 'outside'}), /Invalid target/);
  assert.throws(() => select({spawnSourceOrder: 42, reason: 'bad'}), /No valid landing/);
  choices.get('000000003').valid = [];
  assert.throws(() => select(), /No valid landing/);
  const p = {type: 0, name: 'sp', sourceOrder: 1};
  assert.throws(() => spawnChoices({mapId: 'a', portalLogicalIndex: {mapId: 'a', entries: [p, p]}}), /duplicate spawn/);
});

const gameRoot = fileURLToPath(new URL('../', import.meta.url));
const wzRoot = resolve(gameRoot, '../../source-assets/cms079');
const regions = mapTabs.map(tab => tab.id);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Independent of WZ access, including the error paths in the composition step.
function sample() {
  const frame = () => ({width: 2, height: 2, origin: [1, 1],
    png: encodePng(2, 2, Buffer.alloc(16)).toString('base64')});
  const spots = [
    {id: '0', type: 0, position: [0, 0], mapNo: [3, 1, 3]},
    {id: '2', type: 1, position: [-1, 0], mapNo: [2]},
  ];
  return {
    regions: Object.fromEntries(regions.map(id => [id, {background: frame(), spots: structuredClone(spots)}])),
    mapImage: Array.from({length: 4}, frame),
    curPos: Array.from({length: 4}, () => ({...frame(), delayMs: 180})),
  };
}

test('normalizes and deduplicates mapNo in source order without renumbering filtered points', () => {
  const raw = sample();
  const first = projectWorldMap(raw, ['000000001', '000000003']);
  assert.deepEqual(first.plan.regions.WorldMap020.spots,
    [{id: '0', type: 0, position: [0, 0], mapIds: ['000000003', '000000001']}]);
  const next = projectWorldMap(raw, new Set(['000000002']));
  assert.deepEqual(next.plan.regions.WorldMap020.spots,
    [{id: '2', type: 1, position: [-1, 0], mapIds: ['000000002']}]);
  assert.throws(() => projectWorldMap(raw, ['2']), /Invalid World Travel field ID/);
});

for (const [name, change, error] of [
  ['missing background', r => { delete r.regions.WorldMap030.background; }, /Missing canvas WorldMap030/],
  ['missing icon', r => { delete r.mapImage[2]; }, /Missing canvas mapImage\/2/],
  ['wrong dimensions', r => { r.mapImage[0].width++; }, /Invalid PNG dimensions/],
  ['different marker pixels', r => { r.curPos[1].png = encodePng(2, 2, Buffer.alloc(16, 255)).toString('base64'); },
    /Conflicting world map image/],
  ['invalid marker delay', r => { r.curPos[2].delayMs = 0; }, /Invalid curPos delay/],
  ['unknown type', r => { r.regions.WorldMap020.spots[0].type = 4; }, /Unknown spot type/],
  ['fractional coordinates', r => { r.regions.WorldMap020.spots[0].position = [0, 0.5]; }, /Invalid coordinates/],
  ['out-of-bounds anchor', r => { r.regions.WorldMap020.spots[0].position = [1, 0]; }, /outside background/],
  ['illegal source ID', r => { r.regions.WorldMap020.spots[0].mapNo.push(1000000000); }, /Invalid mapNo/],
  ['ambiguous point', r => { r.regions.WorldMap020.spots[1].mapNo.push(1); }, /000000001.*020\/0.*020\/2/],
]) {
  test('rejects ' + name + ' even before filtering to a smaller scope', () => {
    const raw = sample();
    change(raw);
    assert.throws(() => projectWorldMap(raw, ['000000002']), error);
  });
}

test('CMS079 extraction and complete World Travel point coverage', async t => {
  const checkout = process.env.WZ_PYTHON_CHECKOUT;
  if (!checkout) return t.skip('未验证真实资源，请设置 WZ_PYTHON_CHECKOUT');
  const map = await stat(join(wzRoot, 'Map.wz')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!map || map.size < 1024) return t.skip('未验证真实资源，请准备 CMS079 Map.wz 的 Git LFS 内容');
  const out = await mkdtemp(join(tmpdir(), 'wm1-'));
  t.after(() => rm(out, {recursive: true, force: true}));
  const pins = await loadReviewedPins(gameRoot);
  const parser = await ensureParserView({checkout, parent: out, pins: pins.parser});
  const options = {gameRoot, parser: parser.directory, wzRoot, out};
  const source = await extractWorldMapSource(options);
  const result = projectWorldMap(source, fields);
  const {plan, resources, report} = result;

  await t.test('checks all frame descriptors against decoded PNGs', () => {
    assert.deepEqual(source.tower, {title: '时间塔的隐秘场所', link: 'WorldMap031', parent: 'WorldMap030'});
    assert.equal(source.names['200000000'], '天空之城');
    for (const field of fields.filter(id => !report.unmatched.includes(id))) assert.ok(source.names[field]);
    assert.deepEqual(Object.keys(plan.regions), regions);
    verifyFrames(result);
  });

  await t.test('projects every region and distinguishes shared fields from unnamed destinations', () => {
    assert.deepEqual(report.regions, {
      WorldMap020: {original: 39, kept: 38, fields: 67, removed: ['33']},
      WorldMap030: {original: 72, kept: 72, fields: 145, removed: []},
      WorldMap031: {original: 13, kept: 12, fields: 12, removed: ['12']},
      WorldMap040: {original: 23, kept: 22, fields: 25, removed: ['20']},
      WorldMap010: {original: 91, kept: 91, fields: 187, removed: []},
      WorldMap011: {original: 10, kept: 10, fields: 10, removed: []},
      WorldMap012: {original: 39, kept: 39, fields: 39, removed: []},
    });
    const all = Object.values(plan.regions).flatMap(r => r.spots);
    const covered = new Set(all.flatMap(spot => spot.mapIds));
    assert.equal(all.length, 284);
    assert.equal(covered.size, 425);
    assert.deepEqual(report.unmatched, fields.filter(id => !covered.has(id)).sort());
    assert.deepEqual([report.fields, report.matched, report.unmatched.length, report.shared.length], [fields.length, 425, fields.length - covered.size, 60]);
    assert.ok(['910000000', '922200000'].every(id => report.unmatched.includes(id)));
    for (const id of regions) {
      const raw = source.regions[id].spots;
      const expected = raw.map(({id, type, position, mapNo}) => ({
        id, type, position, mapIds: mapNo.map(String).filter(field => fields.includes(field)),
      })).filter(spot => spot.mapIds.length);
      assert.deepEqual(plan.regions[id].spots, expected);
    }
    const tower = plan.regions.WorldMap031.spots.flatMap(spot => spot.mapIds);
    const mixed = plan.regions.WorldMap030.spots.find(spot => spot.id === '32');
    assert.equal(source.regions.WorldMap030.spots.find(spot => spot.id === '32').mapNo.length, 13);
    assert.equal(mixed.mapIds.length, 12);
    assert.deepEqual(mixed.mapIds, tower);
    const shared = all.flatMap(spot => spot.mapIds).filter((id, i, ids) => ids.indexOf(id) !== i);
    assert.deepEqual(report.shared, shared.sort());
    assert.ok(tower.every(id => report.shared.includes(id)));
    assert.ok(!covered.has('220080001') && !covered.has('230040420'));
  });

  await t.test('repeated extraction preserves serialized plan, key order and content digests', async () => {
    const again = projectWorldMap(await extractWorldMapSource(options), [...fields].reverse());
    const digests = entries => entries.map(e => [e.key, sha(Buffer.from(e.body, 'base64'))]);
    assert.equal(JSON.stringify(again.plan), JSON.stringify(plan));
    assert.deepEqual(digests(again.resources), digests(resources));
    assert.deepEqual(again.report, report);
    assert.deepEqual(await readdir(out), ['parser']);
  });

  await t.test('rejects a mismatched Map.wz and removes the failed extraction directory', async () => {
    const badRoot = await mkdtemp(join(out, 'invalid-'));
    await writeFile(join(badRoot, 'manifest.json'), await readFile(join(wzRoot, 'manifest.json')));
    await writeFile(join(badRoot, 'Map.wz'), 'invalid input');
    const before = await readdir(out);
    await assert.rejects(extractWorldMapSource({...options, wzRoot: badRoot}), /Unexpected archive Map\.wz/);
    assert.deepEqual(await readdir(out), before);
  });
  t.diagnostic(JSON.stringify({parser: parser.revision, ...report,
    pngBytes: resources.reduce((sum, e) => sum + Buffer.byteLength(e.body, 'base64'), 0)}));
});
