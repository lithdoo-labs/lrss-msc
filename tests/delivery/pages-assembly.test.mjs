import {fieldIds, scopeSha256, verifyFieldKeys} from '../../projects/world-travel/scripts/m11/scope.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir, writeFile, readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {assembleSite, config, root, sha} from '../../tools/pages/assemble.mjs';
import {readReleaseIndex, releaseNumber, verifyOfflineRelease} from '../../tools/pwa/offline-release.mjs';

test('Pages and APK configuration share the V3 product scopes', () => {
  assert.deepEqual(config.products.map(p => p.basePath), ['/pwa/v3/world-travel/', '/pwa/v3/boss-battle/']);
});

test('release sequences are canonical positive safe integers', () => {
  for (const invalid of ['0', '-1', '01', '1.1', '1e2', ' 7', '', '9007199254740992']) {
    assert.throws(() => releaseNumber(invalid), /PWA_RELEASE_SEQUENCE/);
  }
  assert.equal(releaseNumber('123'), 123);
});

test('Pages rejects obsolete map selectors before writing output', async () => {
  for (const m11 of [0, 5, 6]) await assert.rejects(assembleSite({m11}), /Unexpected Pages option/);
});

test('site assembly admits exactly both qualified scopes, APKs and root association files', async () => {
  const apks = resolve(root, '.work/pages/fixture-apks'); await mkdir(apks, {recursive: true});
  for (const product of config.products) await writeFile(resolve(apks, product.id + '.apk'), 'fixture APK for assembly only');
  const output = resolve(root, 'dist/pages-assembly-test');
  const report = await assembleSite({output, apkDirectory: apks, verify: async (_, product) => ({packageId: product.packageId,
    versionCode: 1000000000 + releaseNumber(process.env.PWA_RELEASE_SEQUENCE ?? '1'), certificateSha256: config.certificateSha256})});
  assert.deepEqual(report.products.map(p => p.id), ['world-travel', 'boss-battle']);
  assert.ok(report.totalBytes + (await readFile(resolve(output, 'release.json'))).length < 1000000000);
  const legacy = await readFile(resolve(output, 'pwa/adventure-island/index.html'), 'utf8');
  assert.ok(legacy.includes('url=/pwa/v3/world-travel/'));
  for (const product of report.products) {
    const read = name => readFile(resolve(output, product.basePath.slice(1), name));
    const raw = await read('installation-launch.json');
    const launch = JSON.parse(raw);
    assert.deepEqual(product.offline, {release: launch.offlineRelease.release, launchSha256: sha(raw)});
    assert.ok(!report.files[product.basePath.slice(1) + 'installation-bundle.json']);
    assert.equal(launch.offlineRelease.version, 3);
    assert.equal(launch.offlineRelease.basePath, `/pwa/v3/${product.id}/`);
    assert.match(launch.bundleId, /^loomrealm-pwa-v3-[a-f0-9]{64}$/);
    const old = `pwa/v2/${product.id}/`;
    assert.deepEqual(Object.keys(report.files).filter(path => path.startsWith(old)), [old + 'index.html']);
    const notice = await readFile(resolve(output, old + 'index.html'), 'utf8');
    assert.ok(notice.includes(`href="${product.basePath}"`) && notice.includes(`href="${product.apk.path}"`));
    const {version, ...sections} = JSON.parse(await read('installation-index.json'));
    assert.equal(version, 3);
    for (const page of [...Object.values(sections).flat(), ...launch.offlineRelease.shell]) {
      assert.equal(page.path, `indexes/${page.sha256}.json`);
      assert.deepEqual(report.files[product.basePath.slice(1) + page.path], {sha256: page.sha256, bytes: page.bytes});
    }
    const index = await readReleaseIndex(read);
    if (product.id === 'world-travel') {
      const maps = index.content.filter(e => e.namespace === 'struct.AdventureFieldPlan');
      verifyFieldKeys(maps.map(e => e.key));
      assert.deepEqual(report.worldTravelMaps, {count: fieldIds.length, scopeSha256});
      assert.ok(maps.some(e => e.key === 'map120000000'));
      assert.ok(maps.some(e => e.key === 'map221030000'));
    }
    assert.equal(index.packs.length, product.distribution.packCount);
    assert.equal(index.packs.reduce((n, p) => n + p.size, 0), launch.packBytes);
    const inputs = {basePath: product.basePath, appId: launch.offlineRelease.appId, bundle: launch, read};
    for (const page of [sections.content[0], launch.offlineRelease.shell[0]]) {
      const corrupt = name => name === page.path ? Buffer.from('[]') : read(name);
      await assert.rejects(verifyOfflineRelease({...inputs, read: corrupt}), /indexes\//);
    }
    await assert.rejects(verifyOfflineRelease({...inputs, read: name => name.endsWith('.bin') ? Buffer.from('bad') : read(name)}), /packs\//);
    await assert.rejects(verifyOfflineRelease({...inputs, expected: product.offline.release + 1}), /Unexpected release/);
    await assert.rejects(verifyOfflineRelease({...inputs, read: name => name === 'bootstrap.js' ? Buffer.from('changed') : read(name)}), /bootstrap.js/);
  }
  const links = JSON.parse(await readFile(resolve(output, '.well-known/assetlinks.json')));
  assert.deepEqual(links.map(l => l.target.package_name), config.products.map(p => p.packageId));
  assert.ok(Object.keys(report.files).every(name => !/\.(wz|keystore|p12)$/.test(name) && !name.includes('source-assets')));
  for (const [name, identity] of Object.entries(report.files)) {
    const bytes = await readFile(resolve(output, name)); assert.equal(bytes.length, identity.bytes); assert.equal(sha(bytes), identity.sha256);
  }
  await assert.rejects(assembleSite({output: resolve(root, '../outside-pages')}), /below repository dist/);
});
