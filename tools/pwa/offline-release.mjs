import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {assertProductStatistics} from './product-budget.mjs';
import {bundleJsonChunks} from './payload-records.mjs';
import {finalizeOfflineRelease, readPwaRelease, verifyPwaRelease} from '../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs';
import {parseLaunch, shellFiles, shellAssets, launchPath, readIndex, packPath, verifyIdentity} from '../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {planInstallation} from '../../frameworks/loom-realm/apps/pwa/src/installation-plan.mjs';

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
  const {launch} = await verifyPwaRelease(product.outputDir);
  assert.equal(launch.offlineRelease?.release, releaseNumber(release), 'Missing or stale offline seal');
  return release;
}

// HTTP previews and the Pages allowlist supply a read callback. Check every
// referenced page before decoding it, including the separate shell directory.
async function verifiedBytes(read, file) {
  const bytes = await read(file.path.split('?')[0]);
  assert.equal(bytes.length, file.bytes, file.path);
  assert.equal(sha(bytes), file.sha256, file.path);
  return bytes;
}

async function readHeader(read) {
  const generation = JSON.parse(await read('generation.json'));
  assert.equal(generation.version, 1);
  assert.match(generation.generation, /^pwa-v1-[a-f0-9]{32}$/);
  const raw = await read(launchPath);
  const {value: launch, D} = await parseLaunch(raw.toString('utf8'), generation.basePath);
  await verifyIdentity(generation.generation, launch);
  if (launch.offlineRelease) {
    assert.equal(launch.offlineRelease.appId, generation.appId);
    assert.equal(launch.offlineRelease.generation, generation.generation);
  }
  const page = async descriptor => JSON.parse(await verifiedBytes(read, descriptor));
  const index = await readIndex(await page(launch.index), page);
  return {generation, launch, index, launchSha256: D};
}

// For incremental download calculations, read only the V3 descriptors.
export async function readReleaseIndex(read) {
  return (await readHeader(read)).index;
}

export async function inspectInstallation({read, basePath, appId, payload, materialize = false}) {
  const header = await readHeader(read);
  const {generation, launch} = header;
  assert.equal(generation.appId, appId);
  assert.equal(generation.basePath, basePath);
  for (const name of [...shellFiles.slice(1), 'service-worker.js']) {
    assert.equal(sha(await read(name)), generation.runtime?.[name], name);
  }
  const pages = [];
  for (const file of launch.offlineRelease?.shell ?? []) pages.push(JSON.parse(await verifiedBytes(read, file)));
  const required = pages.length ? shellAssets(pages) : [];
  for (const file of required) await verifiedBytes(read, file);
  return inspectRecords({...header, required}, read, {payload, materialize});
}

// Compare in physical order while preserving the original logical ordering.
// Only audits that need the bodies should request materialization.
async function inspectRecords(header, read, {payload, materialize}) {
  const {launch, index} = header;
  const {gameEntryText, launchManifestText, presentation, packs, content, executables} = index;
  const {packBytes, logicalBytes} = planInstallation(index);
  assert.equal(packBytes, launch.packBytes);
  let largestObjectBytes = 0;
  for (const rows of [content, executables]) {
    for (const entry of rows) largestObjectBytes = Math.max(largestObjectBytes, entry.size);
  }
  const statistics = {logicalBytes, packBytes, largestObjectBytes, packCount: packs.length,
    contentCount: content.length, executableCount: executables.length};
  const {appId} = header.generation;
  if (appId === 'adventure-island' || appId === 'boss-battle') assertProductStatistics(statistics, appId);
  if (payload) {
    assert.equal(payload.formatVersion, 1);
    assert.equal(payload.gameEntryText, gameEntryText);
    assert.equal(payload.launchManifestText, launchManifestText);
    assert.deepEqual(payload.presentation, presentation);
    assert.equal(payload.content.length, content.length);
    assert.equal(payload.executables.length, executables.length);
  }
  const pending = new Map(packs.map(({hash, size}) => [hash, {size, refs: []}]));
  const bundle = materialize ? {bundleId: launch.bundleId, formatVersion: 1, gameEntryText, launchManifestText,
    presentation, content: [], executables: []} : undefined;
  for (const group of ['content', 'executables']) {
    for (const [i, ref] of index[group].entries()) pending.get(ref.pack).refs.push({ref, group, i});
  }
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
  const distribution = {indexSha256: launch.index.sha256, indexBytes: launch.index.bytes, packBytes, packCount: packs.length};
  return {...header, distribution, statistics, bundle};
}

export async function inspectStage(dir, options = {}) {
  // The native directory reader also rejects linked or non-regular artifacts.
  const {launch, index, digest, required} = await readPwaRelease(dir);
  const read = name => readFile(join(dir, name));
  const generation = JSON.parse(await read('generation.json'));
  if (options.appId !== undefined) assert.equal(generation.appId, options.appId);
  if (options.basePath !== undefined) assert.equal(generation.basePath, options.basePath);
  for (const file of required) await verifiedBytes(read, file);
  return inspectRecords({launch, index, generation, required, launchSha256: digest}, read, options);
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
  assert.deepEqual(result.required.map(file => file.path), [...shellFiles, ...dependencies(manifest, basePath)].sort());
  return {...result, offline: {release: meta.release, launchSha256: result.launchSha256}};
}

export async function verifyOfflineRelease({bundle, ...options}) {
  const {launch, index, offline} = await loadRelease(options);
  assert.equal(launch.bundleId, bundle.bundleId);
  if (bundle.presentation) assert.deepEqual(index.presentation, bundle.presentation);
  return offline;
}
