import {fieldIds} from '../scripts/m11/scope.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {packPath} from '../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {loadRelease} from '../../../tools/pwa/offline-release.mjs';
import {productScope} from '../../../tools/pwa/product-scope.mjs';
import {verifyWorldMapContent} from '../scripts/test-hub/world-map-content.mjs';
import {verifyFrames} from './world-map-frames.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const record = 'struct.AdventureWorldMapPlan';
const image = 'resource.WorldMap';

// Check the offline seal and every pack first, then read the relevant slices
// directly from the published index, without the source payload or WZ checkout.
async function installed(name, appId, map) {
  const dir = fileURLToPath(new URL('../../' + name + '/dist/staging/' + appId + '/', import.meta.url));
  const read = path => readFile(join(dir, path));
  const {index, launch, distribution} = await loadRelease({read, appId, basePath: productScope(name)});
  const keys = ['base', map, 'game-settings'];
  const modules = keys.map(key => ({key, module: 'subsystems/' + key + '.mjs'}));
  assert.deepEqual(JSON.parse(index.gameEntryText).subsystems.map(s => s.key), keys);
  assert.deepEqual(JSON.parse(index.launchManifestText).subsystems, modules);
  assert.deepEqual(index.executables.map(e => e.logicalModule).sort(), modules.map(e => e.module).sort());

  async function bytes(ref) {
    const data = await read(packPath(ref.pack));
    const part = data.subarray(ref.offset, ref.offset + ref.size);
    assert.equal(part.length, ref.size);
    assert.equal('sha256:' + sha(part), ref.contentVersion);
    return part;
  }
  const script = index.content.find(e => e.namespace === 'resource.Presentation' &&
    e.key === 'game-settings/game-settings.browser.js');
  const browser = (await bytes(script)).toString('utf8');
  const worker = (await bytes(index.executables.find(e => e.logicalModule === 'subsystems/game-settings.mjs'))).toString('utf8');
  const travel = name === 'world-travel';
  for (const code of [browser, worker]) {
    assert.ok(code.includes(travel ? 'wt-basic-menu' : 'bb-basic-menu'));
    assert.ok(code.includes('avatar-setting'));
    assert.equal(code.includes('boss-setting'), !travel);
    assert.doesNotMatch(code, /["']game-setting["']/);
  }
  assert.equal(browser.includes('wt-map-router'), travel);
  assert.equal(worker.includes('wt-map-router'), travel);
  if (!travel) assert.doesNotMatch(browser + worker, /wt-world-map|wt-basic-menu|map-router|AdventureWorldMapPlan|resource\.WorldMap/);
  else assert.doesNotMatch(browser + worker, /bb-basic-menu|bb-settings|BossBattleLoadouts/);

  const fields = [];
  const navigation = [];
  if (travel) {
    let current, data;
    for (const entry of index.content.filter(e => e.namespace === 'struct.AdventureFieldPlan')) {
      if (current !== entry.pack) {
        current = entry.pack;
        data = await read(packPath(current));
      }
      const body = data.subarray(entry.offset, entry.offset + entry.size);
      assert.equal('sha256:' + sha(body), entry.contentVersion);
      fields.push({...entry, body: body.toString('base64')});
    }
  }
  for (const entry of index.content.filter(e => e.namespace === record || e.namespace === image)) {
    const {pack, offset, size, contentVersion, ...meta} = entry;
    navigation.push({...meta, encoding: 'base64', body: (await bytes(entry)).toString('base64')});
  }
  return {navigation, fields, index, bundleId: launch.bundleId, distribution};
}

test('Battle retains its own three subsystems without Travel navigation', async t => {
  const {navigation, bundleId, distribution} = await installed('boss-battle', 'boss-battle', 'boss-map');
  assert.deepEqual(navigation, []);
  t.diagnostic(JSON.stringify({bundleId, ...distribution}));
});

test('Travel offline world map records and PNGs match the CMS079 projection', async t => {
  const {navigation, fields, index, bundleId, distribution} = await installed('world-travel', 'adventure-island', 'adventure-map');
  const ids = new Set(fields.filter(e => e.key !== 'bootstrap').map(e => e.key.slice(3)));
  assert.deepEqual(ids, new Set(fieldIds));
  assert.equal(navigation.length, 13);
  const stats = verifyWorldMapContent([...fields, ...navigation]);
  const plan = JSON.parse(Buffer.from(navigation.find(e => e.namespace === record).body, 'base64'));
  const resources = navigation.filter(e => e.namespace === image);
  verifyFrames({plan, resources});
  assert.equal(plan.version, 2);
  assert.deepEqual(stats.destinations, {spawns: 2026, multiple: 365, targets: 281});
  const points = Object.values(plan.regions).flatMap(r => r.spots);
  assert.equal(points.filter(p => p.mapIds.length === 1).length, 247);
  assert.equal(points.filter(p => p.mapIds.length > 1 && p.action.kind === 'field').length, 34);
  const city = plan.regions.WorldMap020.spots[0];
  assert.deepEqual(city.mapIds, ['200000000', '200000001', '200000002']);
  assert.equal(city.action.targetMapId, '200000000');
  assert.equal(city.name, '天空之城');
  assert.deepEqual(plan.regions.WorldMap030.spots.find(p => p.id === '32').action,
    {kind: 'region', targetRegionId: 'WorldMap031'});
  assert.equal(points.find(p => p.action.targetMapId === '211030000').action.spawnSourceOrder, 2);
  for (const [name, change] of [
    ['invalid kind', a => { a.kind = 'other'; }],
    ['invalid primary', a => { a.targetMapId = '200000001'; }],
    ['uninstalled', a => { a.targetMapId = '999999999'; }],
    ['incorrect spawn', a => { a.spawnSourceOrder = 123; }],
    ['mixed actions', a => { a.targetRegionId = 'WorldMap031'; }],
  ]) await reject(name, (_, p) => change(p.regions.WorldMap020.spots[0].action), /Invalid destination/);
  for (const id of ['WorldMap030', 'WorldMap021']) await reject('invalid region ' + id, (_, p) => {
    p.regions.WorldMap030.spots.find(s => s.id === '32').action.targetRegionId = id;
  }, /Invalid destination/);
  const digests = new Set(resources.map(e => 'sha256:' + sha(Buffer.from(e.body, 'base64'))));
  assert.ok(!index.content.some(e => e.namespace === 'resource.Map' && digests.has(e.contentVersion)));

  // Independently projected from CMS079 MapList in numeric source order.
  // Include IDs, coordinates, types and the ordered intersection, not just counts.
  const expected = {
    WorldMap010: '8a28389ebd8ba12acf227efc8dc42599cd1b2ba09d01939270f5f4ec1a1d5fec',
    WorldMap011: '4483226bfe23c525a68e0c7fff6555c45f4c7b3a5ce5ed9e63606e2dc0b71c0e',
    WorldMap012: '92cbdb6871d61c705448adf78a3710a447e2d487f9683584c05a9a0322c2a615',
    WorldMap020: '36a7e351730839c9d362acc7df21144e621a2f5a47f8d48b6aed2ad03fc51bb3',
    WorldMap030: '9169f05caf74699a7626deb42e817817847c62326ed1285547e884dc29ae14d9',
    WorldMap031: '4d8168d006867bfef2c54d3de1c3ecb00d571462717b7ae42c73c7f471518a82',
    WorldMap040: '6918b9609f4ccf3b217e6a06376b72bd21cf402d825a5be6aff7c9480a053fab',
  };
  const hits = new Map();
  for (const [id, hash] of Object.entries(expected)) {
    const rows = plan.regions[id].spots.map(({id, type, position, mapIds}) => {
      for (const field of mapIds) {
        assert.ok(ids.has(field), field);
        hits.set(field, (hits.get(field) ?? 0) + 1);
      }
      return [id, type, position, mapIds];
    });
    assert.equal(sha(JSON.stringify(rows)), hash, id);
  }
  assert.equal(hits.size, 425);
  assert.equal([...hits.values()].filter(n => n === 2).length, 60);
  assert.ok(!hits.has('910000000'));
  t.diagnostic(JSON.stringify({bundleId, ...distribution, ...stats}));

  // Keep the signed installation intact. Mutate only private copies of the
  // navigation entries so that each test reaches the product validator.
  function reject(name, change, error) {
    return t.test(name, () => {
      const entries = structuredClone(navigation);
      const planEntry = entries.find(e => e.namespace === record);
      const copy = structuredClone(plan);
      change(entries, copy, entries.find(e => e.key === 'WorldMap020/base'));
      planEntry.body = Buffer.from(JSON.stringify(copy)).toString('base64');
      assert.throws(() => verifyWorldMapContent([...fields, ...entries]), error);
    });
  }
  await reject('missing plan', entries => entries.splice(entries.findIndex(e => e.namespace === record), 1),
    /Expected one world map plan/);
  await reject('missing image', (entries, _, base) => entries.splice(entries.indexOf(base), 1),
    /Missing world map image/);
  await reject('unreferenced image', (entries, _, base) => entries.push({...base, key: 'other'}),
    /Unreferenced world map image/);
  await reject('duplicate image', (entries, _, base) => entries.push(base), /Duplicate world map image/);
  await reject('wrong image MIME', (_, plan, base) => { base.mime = 'image/jpeg'; }, /image\/jpeg/);
  await reject('changed PNG bytes', (_, plan, base) => {
    const png = Buffer.from(base.body, 'base64');
    png[40] ^= 1;
    base.body = png.toString('base64');
  }, /Invalid world map frame/);
  await reject('wrong plan version', (_, p) => { p.version++; }, /Unknown world map plan version/);
  await reject('incorrect image dimensions', (_, p) => { p.regions.WorldMap020.background.width--; },
    /Invalid world map frame/);
  await reject('wrong resource digest', (_, p) => { p.curPos[2].resource.contentVersion = 'sha256:' + '0'.repeat(64); },
    /Invalid world map frame/);
  await reject('out-of-bounds point', (_, p) => { p.regions.WorldMap020.spots[0].position[0] = 320; },
    /outside background/);
  await reject('Battle-only field', (_, p) => { p.regions.WorldMap031.spots[0].mapIds.push('220080001'); },
    /Invalid world map field membership/);
});
