import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test from 'node:test';
import {cacheKeys, checkTravelInput} from '../../tools/pwa/travel-cache.mjs';
import {writePayload} from '../../tools/pwa/payload-records.mjs';
import {fieldIds} from '../../projects/world-travel/scripts/m11/scope.mjs';
import {prepareSourceOutput} from '../../projects/world-travel/scripts/source-build/build.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'travel-cache-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return root;
}

test('Travel input identity distinguishes Battle, MSC, framework and WZ changes', async t => {
  const root = await fixture(t);
  const git = (...args) => execFileSync('git', args, {cwd: root});
  git('init', '-q');
  async function change(path, value) {
    const file = join(root, path);
    await mkdir(dirname(file), {recursive: true});
    await writeFile(file, value);
    git('add', '--', path);
    git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
    return cacheKeys(root);
  }
  const original = await change('projects/world-travel/content/map.json', 'one');
  assert.match(original.payload, /^v3-/);
  assert.deepEqual(await change('projects/boss-battle/game.json', 'two'), original);
  assert.deepEqual(await change('tests/delivery/probe.mjs', 'three'), original);
  const msc = await change('src/presentation/map.mjs', 'four');
  assert.equal(msc.resources, original.resources);
  assert.notEqual(msc.payload, original.payload);
  const pin = await change('frameworks/loom-realm/version', 'five');
  assert.notEqual(pin.payload, msc.payload);
  assert.equal(pin.resources, msc.resources);
  const wz = await change('source-assets/cms079/manifest.json', 'six');
  assert.notEqual(wz.resources, pin.resources);
  assert.notEqual(wz.payload, pin.payload);
  const tools = await change('projects/world-travel/scripts/wz_fsdb/import.py', 'seven');
  assert.notEqual(tools.resources, wz.resources);
  assert.notEqual(tools.payload, wz.payload);
  const maps = await change('projects/world-travel/scripts/m10/maps.json', 'eight');
  assert.notEqual(maps.resources, tools.resources);
  assert.notEqual(maps.payload, tools.payload);
  const victoria = cacheKeys(root, 6);
  assert.notEqual(victoria.resources, maps.resources);
  assert.notEqual(victoria.payload, maps.payload);
  assert.notEqual(victoria.payload, cacheKeys(root, 5).payload);
  const preview = await change('projects/shared/avatar-presets/preview.mjs', 'nine');
  assert.equal(preview.resources, maps.resources);
  assert.notEqual(preview.payload, maps.payload);
  const drops = await change('projects/shared/field-drops/build.mjs', 'ten');
  assert.equal(drops.resources, preview.resources);
  assert.notEqual(drops.payload, preview.payload);
  const extractor = await change('projects/world-travel/scripts/test-hub/extract-world-map.py', 'eleven');
  assert.notEqual(extractor.resources, drops.resources);
  assert.notEqual(extractor.payload, drops.payload);
  const navigation = await change('projects/world-travel/scripts/test-hub/world-map-content.mjs', 'twelve');
  assert.notEqual(navigation.resources, extractor.resources);
  assert.notEqual(navigation.payload, extractor.payload);
  const tabs = await change('projects/world-travel/systems/game-settings/map-router/map-tabs.mjs', 'thirteen');
  assert.notEqual(tabs.payload, navigation.payload);
});

test('only a matching complete map tree survives a cache restore, never old reports', async t => {
  const out = join(await fixture(t), 'out');
  async function run(key, options = {}) {
    const maps = await prepareSourceOutput({out, cacheHelios: true, ...options});
    return maps.generate(key, async () => {
      await mkdir(out, {recursive: true});
      await mkdir(maps.root);
      await writeFile(join(maps.root, 'corridor.txt'), '220000000');
    });
  }
  assert.equal(await run('first'), false);
  await writeFile(join(out, 'source-build.json'), 'stale');
  assert.equal(await run('first'), true);
  assert.deepEqual(await readdir(out), ['helios']);
  await rm(join(out, 'helios/corridor.txt'));
  assert.equal(await run('first'), false);
  assert.equal(await run('changed'), false);
  assert.equal(await run('changed', {noCache: true}), false);
  assert.equal(await run('changed'), false);
});

test('Travel reuse rejects stale pins, incomplete reports and tampered inputs', async t => {
  const dir = await fixture(t);
  await mkdir(join(dir, 'dist'));
  const sha = value => createHash('sha256').update(value).digest('hex');
  const product = {
    deterministic: true, bundleId: 'loomrealm-pwa-v3-' + '1'.repeat(64), costs: {maps: 271},
    payloadPath: 'dist/adventure-island-installation-bundle.json', payloadSha256: sha('payload'),
    freeMarket: {path: 'dist/free-market-input.json', sha256: sha('hub')},
  };
  const report = {route: 'wz-source', admission: {differences: [], outsideScope: []}, steps: {
    product, repository: {frameworkSha: 'pin'}, 'source-view-from-wz': {identical: true},
  }};
  await writeFile(join(dir, product.payloadPath), 'payload');
  await writeFile(join(dir, product.freeMarket.path), 'hub');
  const check = () => checkTravelInput(dir, report, 'pin');
  await check();
  product.bundleId = product.bundleId.replace('-v3-', '-v2-');
  await assert.rejects(check(), /Expected a V3 source report/);
  product.bundleId = product.bundleId.replace('-v2-', '-v3-');
  await assert.rejects(checkTravelInput(dir, report, 'different'));
  product.costs.maps = 270;
  await assert.rejects(check());
  product.costs.maps = 271;
  await writeFile(join(dir, product.freeMarket.path), 'corrupt');
  await assert.rejects(check());
  await writeFile(join(dir, product.freeMarket.path), 'hub');
  await writeFile(join(dir, product.payloadPath), 'corrupt');
  await assert.rejects(check());
});

test('M11 cache checks the selected batch, shared inputs and payload blocks before restaging', async t => {
  const dir = await fixture(t);
  const out = '.work/source-build/out';
  await mkdir(join(dir, out), {recursive: true});
  const content = ['bootstrap', ...fieldIds(6).map(id => 'map' + id)].map(key =>
    ({namespace: 'struct.AdventureFieldPlan', key, encoding: 'base64', body: 'e30='}));
  const payloadPath = out + '/m11-payload.json';
  const {sha256: payloadSha256} = await writePayload(join(dir, payloadPath), {content});
  async function declare(name) {
    const path = out + '/' + name + '.json';
    await writeFile(join(dir, path), name);
    return {path, sha256: createHash('sha256').update(name).digest('hex')};
  }
  const product = {deterministic: true, bundleId: 'loomrealm-pwa-v3-' + '2'.repeat(64),
    costs: {maps: 505}, payloadPath, payloadSha256,
    freeMarket: await declare('free-market-input'), bossSource: await declare('boss-source-input')};
  const report = {route: 'wz-source', m11: {batch: 6}, admission: {differences: [], outsideScope: []},
    steps: {product, repository: {frameworkSha: 'pin'}, 'source-view-from-wz': {identical: true}}};
  await assert.rejects(checkTravelInput(dir, report, 'pin'), /batch mismatch/);
  const check = () => checkTravelInput(dir, report, 'pin', 6);
  assert.deepEqual((await check()).content, content);
  await writeFile(join(dir, product.bossSource.path), 'corrupt');
  await assert.rejects(check());
  await declare('boss-source-input');
  const blocks = join(dir, out, 'm11-payload.objects');
  const [file] = await readdir(blocks);
  await writeFile(join(blocks, file), 'corrupt');
  await assert.rejects(check(), /Incorrect payload block/);
});
