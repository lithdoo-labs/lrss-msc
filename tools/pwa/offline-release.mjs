import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {bundleJsonChunks} from './payload-records.mjs';
import {finalizeOfflineRelease} from '../../frameworks/loom-realm/apps/pwa/scripts/finalize-offline-release.mjs';
import {parseLaunch, shellFiles, indexPath, packPath, verifyIdentity} from '../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {MAX_CONTENT_ENTRIES, MAX_EXECUTABLE_MODULES, MAX_INSTALLATION_BYTES, MAX_OBJECT_BYTES} from '../../frameworks/loom-realm/apps/pwa/src/installation-limits.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export function releaseNumber(value = process.env.PWA_RELEASE_SEQUENCE ?? String(Date.now())) {
  const number = Number(value);
  assert.ok(Number.isSafeInteger(number) && number > 0 && String(number) === String(value),
    'PWA_RELEASE_SEQUENCE must be a positive safe integer');
  return number;
}

function dependencies(manifest, scope) {
  for (const key of ['id', 'scope', 'start_url']) assert.equal(manifest[key], scope);
  assert.deepEqual(manifest.icons.map(icon => icon.sizes).sort(), ['192x192', '512x512']);
  return ['bootstrap.js', 'manifest.json', ...manifest.icons.map(icon => icon.src)];
}

export async function sealProduct(product, release = releaseNumber()) {
  const manifest = JSON.parse(await readFile(join(product.outputDir, 'manifest.json'), 'utf8'));
  await finalizeOfflineRelease({product, release: releaseNumber(release), assets: dependencies(manifest, product.basePath)});
  return release;
}

// Verify published bytes in physical order, while keeping the original logical order.
// Only Node audits that actually need bodies should request materialization.
export async function inspectInstallation({read, basePath, appId, payload, materialize = false}) {
  const generation = JSON.parse(await read('generation.json'));
  assert.equal(generation.appId, appId);
  assert.equal(generation.basePath, basePath);
  const raw = await read('installation-launch.json');
  const {value: launch, D} = await parseLaunch(raw.toString('utf8'), basePath);
  await verifyIdentity(generation.generation, launch);
  const data = await read(indexPath);
  assert.equal(data.length, launch.index.bytes, indexPath);
  assert.equal(sha(data), launch.index.sha256, indexPath);
  const index = JSON.parse(data);
  assert.equal(index.version, 2);
  assert.deepEqual(index.presentation, launch.presentation);
  const {gameEntryText, launchManifestText, presentation, packs, content, executables} = index;
  assert.ok(content.length <= MAX_CONTENT_ENTRIES && executables.length > 0 && executables.length <= MAX_EXECUTABLE_MODULES);
  if (payload) {
    assert.equal(payload.formatVersion, 1);
    assert.equal(payload.gameEntryText, gameEntryText);
    assert.equal(payload.launchManifestText, launchManifestText);
    assert.deepEqual(payload.presentation, presentation);
    assert.equal(payload.content.length, content.length);
    assert.equal(payload.executables.length, executables.length);
  }
  const pending = new Map();
  let total = 0;
  for (const {hash, size} of packs) {
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.ok(!pending.has(hash) && Number.isSafeInteger(size) && size >= 0 && size <= MAX_OBJECT_BYTES);
    total += size;
    pending.set(hash, {size, refs: []});
  }
  assert.equal(total, launch.packBytes);
  const bundle = materialize ? {bundleId: launch.bundleId, formatVersion: 1, gameEntryText, launchManifestText,
    presentation, content: [], executables: []} : undefined;
  let logical = Buffer.byteLength(gameEntryText) + Buffer.byteLength(launchManifestText);
  for (const group of ['content', 'executables']) {
    for (const [i, ref] of index[group].entries()) {
      const {pack, offset, size} = ref;
      const target = pending.get(pack);
      assert.ok(target && Number.isSafeInteger(offset) && Number.isSafeInteger(size) &&
        offset >= 0 && size >= 0 && offset + size <= target.size, 'Invalid pack reference');
      target.refs.push({ref, group, i});
      logical += size;
    }
  }
  assert.ok(logical <= MAX_INSTALLATION_BYTES);
  for (const [hash, {size, refs}] of pending) {
    assert.ok(refs.length, 'Unreferenced pack');
    const name = packPath(hash), bytes = await read(name);
    assert.equal(bytes.length, size, name);
    assert.equal(sha(bytes), hash, name);
    for (const {ref, group, i} of refs) {
      const {pack, offset, size, contentVersion, ...meta} = ref;
      const slice = bytes.subarray(offset, offset + size);
      assert.equal('sha256:' + sha(slice), contentVersion, name);
      const isContent = group === 'content';
      if (payload) {
        const {body, encoding, source, contentVersion: sourceVersion, ...original} = payload[group][i];
        assert.deepEqual(meta, original);
        if (isContent) assert.equal(encoding, 'base64');
        else if (sourceVersion !== undefined) assert.equal(contentVersion, sourceVersion);
        assert.ok(slice.equals(isContent ? Buffer.from(body, 'base64') : Buffer.from(source)), group + '[' + i + ']');
      }
      if (bundle) bundle[group][i] = isContent ? {...meta, encoding: 'base64', body: slice.toString('base64')}
        : {...meta, source: slice.toString('utf8'), contentVersion};
    }
  }
  const distribution = {indexSha256: launch.index.sha256, indexBytes: data.length, packBytes: total, packCount: packs.length};
  return {launch, index, generation, distribution, bundle, launchSha256: D};
}

export async function inspectStage(dir, options = {}) {
  const read = name => readFile(join(dir, name));
  const {appId, basePath} = JSON.parse(await read('generation.json'));
  return inspectInstallation({read, appId, basePath, ...options});
}

export function installedBundleDigest(bundle) {
  const hash = createHash('sha256');
  let fileBytes = 0;
  for (const chunk of bundleJsonChunks(bundle, true)) {
    fileBytes += Buffer.byteLength(chunk);
    hash.update(chunk);
  }
  return {sha256: hash.digest('hex'), fileBytes};
}

export async function readInstalledBundle(dir) {
  const {bundle} = await inspectStage(dir, {materialize: true});
  return bundle;
}

// Older callers compare or serve exact v1 bytes. New audits consume records directly.
export async function readInstallation(dir) {
  const bundle = await readInstalledBundle(dir);
  return Buffer.concat(Array.from(bundleJsonChunks(bundle, true), chunk => Buffer.from(chunk)));
}

export async function loadRelease({read, basePath, appId, expected = process.env.PWA_RELEASE_SEQUENCE, ...options}) {
  const result = await inspectInstallation({read, basePath, appId, ...options});
  const meta = result.launch.offlineRelease;
  assert.ok(meta, 'Missing offline seal for ' + basePath);
  if (expected !== undefined) assert.equal(meta.release, releaseNumber(expected), 'Unexpected release sequence');
  assert.equal(meta.appId, appId);
  assert.equal(meta.generation, result.generation.generation);
  const manifest = JSON.parse(await read('manifest.json'));
  assert.deepEqual(meta.required.map(file => file.path), [...shellFiles, ...dependencies(manifest, basePath)].sort());
  for (const file of meta.required) {
    const bytes = await read(file.path.split('?')[0]);
    assert.equal(bytes.length, file.bytes, file.path);
    assert.equal(sha(bytes), file.sha256, file.path);
  }
  return {...result, offline: {release: meta.release, launchSha256: result.launchSha256}};
}

export async function verifyOfflineRelease({bundle, ...options}) {
  const {launch, offline} = await loadRelease(options);
  assert.equal(launch.bundleId, bundle.bundleId);
  assert.deepEqual(launch.presentation, bundle.presentation);
  return offline;
}
