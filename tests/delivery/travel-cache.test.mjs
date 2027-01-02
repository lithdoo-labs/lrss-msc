import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test from 'node:test';
import {cacheKeys, checkTravelInput} from '../../tools/pwa/travel-cache.mjs';
import {writePayload} from '../../tools/pwa/payload-records.mjs';
import {fieldIds, scopeSha256, manifestSha256} from '../../projects/world-travel/scripts/m11/scope.mjs';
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
  const victoria = await change('projects/world-travel/scripts/m11/maps.json', 'another region');
  assert.notEqual(victoria.resources, maps.resources);
  assert.notEqual(victoria.payload, maps.payload);
  const preview = await change('projects/shared/avatar-presets/preview.mjs', 'nine');
  assert.equal(preview.resources, victoria.resources);
  assert.notEqual(preview.payload, victoria.payload);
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

test('Travel reuse checks the full manifest, pins, shared inputs and payload blocks before restaging', async t => {
  const dir = await fixture(t);
  const out = 'dist';
  await mkdir(join(dir, out), {recursive: true});
  const content = ['bootstrap', ...fieldIds.map(id => 'map' + id)].map(key =>
    ({namespace: 'struct.AdventureFieldPlan', key, encoding: 'base64', body: 'e30='}));
  const payloadPath = out + '/adventure-island-installation-bundle.json';
  const {sha256: payloadSha256} = await writePayload(join(dir, payloadPath), {content});
  async function declare(name) {
    const path = out + '/' + name + '.json';
    await writeFile(join(dir, path), name);
    return {path, sha256: createHash('sha256').update(name).digest('hex')};
  }
  const product = {deterministic: true, bundleId: 'loomrealm-pwa-v3-' + '2'.repeat(64),
    costs: {maps: fieldIds.length, pairs: fieldIds.length * (fieldIds.length + 1) / 2}, payloadPath, payloadSha256,
    freeMarket: await declare('free-market-input'), bossSource: await declare('boss-source-input')};
  const report = {route: 'wz-source', maps: {scopeSha256, manifestSha256}, admission: {differences: [], outsideScope: []},
    steps: {product, repository: {frameworkSha: 'pin'}, 'source-view-from-wz': {identical: true}}};
  const check = () => checkTravelInput(dir, report, 'pin');
  assert.deepEqual((await check()).content, content);
  await assert.rejects(checkTravelInput(dir, report, 'different'));
  product.bundleId = product.bundleId.replace('-v3-', '-v2-');
  await assert.rejects(check(), /Expected a V3 source report/);
  product.bundleId = product.bundleId.replace('-v2-', '-v3-');
  report.maps.scopeSha256 = 'stale';
  await assert.rejects(check(), /Stale map manifest/);
  report.maps.scopeSha256 = scopeSha256;
  product.costs.maps--;
  await assert.rejects(check(), /Incomplete map audit/);
  product.costs.maps++;
  product.costs.pairs--;
  await assert.rejects(check(), /Incomplete map pair audit/);
  product.costs.pairs++;
  const replaced = content.with(-1, {...content.at(-1), key: 'map999999999'});
  product.payloadSha256 = (await writePayload(join(dir, payloadPath), {content:replaced})).sha256;
  await assert.rejects(check(), /FieldPlan scope/);
  product.payloadSha256 = (await writePayload(join(dir, payloadPath), {content})).sha256;
  await writeFile(join(dir, product.freeMarket.path), 'corrupt');
  await assert.rejects(check());
  await declare('free-market-input');
  await writeFile(join(dir, product.bossSource.path), 'corrupt');
  await assert.rejects(check());
  await declare('boss-source-input');
  const blocks = join(dir, out, 'adventure-island-installation-bundle.objects');
  const [file] = await readdir(blocks);
  await writeFile(join(blocks, file), 'corrupt');
  await assert.rejects(check(), /Incorrect payload block/);
});
