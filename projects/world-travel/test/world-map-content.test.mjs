import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {decodePng} from '../../../src/presentation/components/ms-field/test/png-decode.mjs';
import {encodePng} from '../../../tools/pwa/product-icon.mjs';
import route from '../design/references/M9-HELIOS-ROUTE.json' with {type: 'json'};
import {installedStage, ordinaryMaps} from '../scripts/m10/scope.mjs';
import {ensureParserView} from '../scripts/source-build/parser-view.mjs';
import {loadReviewedPins} from '../scripts/source-build/source-view.mjs';
import {buildWorldMapContent, extractWorldMapSource} from '../scripts/test-hub/world-map-content.mjs';

const gameRoot = fileURLToPath(new URL('../', import.meta.url));
const wzRoot = resolve(gameRoot, '../../source-assets/cms079');
const regions = ['WorldMap020', 'WorldMap030', 'WorldMap031', 'WorldMap040'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function travelFields() {
  const villages = await readFile(join(gameRoot, 'scripts/wz_fsdb/village-walk-map-ids.txt'), 'utf8');
  const fields = [...villages.trim().split(/\s+/u), '910000000', ...route.east.map(String),
    ...route.west.map(String), ...ordinaryMaps(4)];
  assert.equal(fields.length, 271);
  assert.equal(installedStage(['bootstrap', ...fields.map(id => 'map' + id)]), 4);
  return fields;
}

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
  const first = buildWorldMapContent(raw, ['000000001', '000000003']);
  assert.deepEqual(first.plan.regions.WorldMap020.spots,
    [{id: '0', type: 0, position: [0, 0], mapIds: ['000000003', '000000001']}]);
  const next = buildWorldMapContent(raw, new Set(['000000002']));
  assert.deepEqual(next.plan.regions.WorldMap020.spots,
    [{id: '2', type: 1, position: [-1, 0], mapIds: ['000000002']}]);
  assert.throws(() => buildWorldMapContent(raw, ['2']), /Invalid World Travel field ID/);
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
    assert.throws(() => buildWorldMapContent(raw, ['000000002']), error);
  });
}

// SHA-256 of the RGBA pixels read directly from CMS079, independent of PNG compression.
const pixels = {
  'WorldMap020/base': 'a1c1f14022134b3c688fae51284d1e66520167ee09ed363555d602e3e05f4b08',
  'WorldMap030/base': '1369ba330d1575d6e57c5af3df74535c4eae37039a32d727b660787be43a5080',
  'WorldMap031/base': '56a04a4220ed6c7267d9f6e55ef2ceb95dcd4304bc699374f073447d9062511a',
  'WorldMap040/base': 'd07e843afc6791f2a04d3414c74a50829676237ef65b855fdfceab6909465668',
  'curPos/0': 'c0d1c449b5153683d6f07acd0692acb6d49d9ac2bcaa14c1dc825fb17fa9689c',
  'mapImage/0': '576313f472ca5443c99c30e55941afe7f8642e1801c07ee5e4666e93f3f58709',
  'mapImage/1': '0bcebc37dd73f37679b654f76dafdf49a4250e9a27e0b8241917064edfa2e906',
  'mapImage/2': 'd52c291b776b9253e8edddc47b976bf41fa0a1ac8c575bd64c9dbf3d0fb78870',
  'mapImage/3': 'f6b4eb342e97f10ea7acb2fd30951a2b33a51b5067ff3c3f21d5ff5c37384046',
};

function verifyFrames({plan, resources}) {
  assert.deepEqual(resources.map(e => e.key), Object.keys(pixels));
  const verify = (frame, key, width, height, origin, delayMs) => {
    const entry = resources.find(e => e.key === key);
    assert.deepEqual([entry.databasePath, entry.kind, entry.namespace, entry.mime, entry.encoding],
      ['adventure', 'resource', 'resource.WorldMap', 'image/png', 'base64']);
    const bytes = Buffer.from(entry.body, 'base64');
    const image = decodePng(bytes);
    assert.deepEqual([image.width, image.height, sha(image.rgba)], [width, height, pixels[key]], key);
    assert.deepEqual([frame.width, frame.height, frame.origin, frame.delayMs], [width, height, origin, delayMs]);
    assert.deepEqual(frame.resource, {namespace: entry.namespace, key, contentVersion: 'sha256:' + sha(bytes)});
  };
  for (const id of regions) verify(plan.regions[id].background, id + '/base', 640, 470, [320, 235]);
  for (const [i, size] of [20, 14, 20, 13].entries()) {
    const offset = [9, 6, 9, 6][i];
    verify(plan.mapImage[i], 'mapImage/' + i, size, size, [offset, offset]);
    verify(plan.curPos[i], 'curPos/0', 17, 35, [9, 42 - 2 * i], 180);
  }
}

test('CMS079 extraction and M10.4 point coverage', async t => {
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
  const fields = await travelFields();
  const source = await extractWorldMapSource(options);
  const result = buildWorldMapContent(source, fields);
  const {plan, resources, report} = result;

  await t.test('checks all twelve frame descriptors against nine decoded PNGs', () => {
    assert.equal(plan.version, 1);
    assert.deepEqual(Object.keys(plan.regions), regions);
    verifyFrames(result);
  });

  await t.test('keeps 144 of 147 points and matches 237 unique fields, including 12 shared fields', () => {
    assert.deepEqual(report.regions, {
      WorldMap020: {original: 39, kept: 38, fields: 67, removed: ['33']},
      WorldMap030: {original: 72, kept: 72, fields: 145, removed: []},
      WorldMap031: {original: 13, kept: 12, fields: 12, removed: ['12']},
      WorldMap040: {original: 23, kept: 22, fields: 25, removed: ['20']},
    });
    const all = Object.values(plan.regions).flatMap(r => r.spots);
    const covered = new Set(all.flatMap(spot => spot.mapIds));
    assert.equal(all.length, 144);
    assert.equal(covered.size, 237);
    assert.deepEqual(report.unmatched, fields.filter(id => !covered.has(id)).sort());
    assert.deepEqual([report.fields, report.matched, report.unmatched.length, report.shared.length], [271, 237, 34, 12]);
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
    assert.deepEqual(report.shared, tower.sort());
    assert.ok(!covered.has('220080001') && !covered.has('230040420'));
  });

  await t.test('rebuilds the same source for a smaller product scope', () => {
    const small = buildWorldMapContent(source, ['200000001', '220050300', '910000000']);
    const spots = regions.map(id => small.plan.regions[id].spots);
    assert.deepEqual(spots[0], [{id: '0', type: 0, position: [-193, -141], mapIds: ['200000001']}]);
    assert.deepEqual(spots.map(list => list.map(spot => spot.id)), [['0'], ['32'], ['0'], []]);
    assert.deepEqual(small.report.shared, ['220050300']);
    assert.deepEqual(small.report.unmatched, ['910000000']);
  });

  await t.test('repeated extraction preserves serialized plan, key order and content digests', async () => {
    const again = buildWorldMapContent(await extractWorldMapSource(options), [...fields].reverse());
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
