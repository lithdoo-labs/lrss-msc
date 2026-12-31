import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir, rm, lstat, copyFile} from 'node:fs/promises';
import {resolve, dirname, relative, isAbsolute, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {verifyFieldKeys} from '../../projects/world-travel/scripts/m11/scope.mjs';
import {loadRelease} from '../pwa/offline-release.mjs';
export const root = fileURLToPath(new URL('../../', import.meta.url));
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const config = JSON.parse(await readFile(resolve(root, 'delivery/products.json'), 'utf8'));
const common = ['index.html', 'window.js', 'session-worker.js', 'worker-runner.js', 'service-worker.js', 'generation.json',
  'installation-launch.json', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png'];

export async function verifyApk(file, product) {
  const sdk = process.env.ANDROID_SDK_ROOT ?? process.env.ANDROID_HOME;
  assert.ok(sdk, 'ANDROID_SDK_ROOT or ANDROID_HOME is required to verify APKs');
  const directory = resolve(sdk, 'build-tools/36.0.0');
  const certificate = execFileSync(join(directory, process.platform === 'win32' ? 'apksigner.bat' : 'apksigner'),
    ['verify', '--print-certs', file], {encoding: 'utf8', shell: process.platform === 'win32'});
  const digest = certificate.match(/Signer #1 certificate SHA-256 digest: ([a-f0-9]+)/i)?.[1]?.toUpperCase();
  assert.equal(digest, config.certificateSha256.replaceAll(':', ''), 'APK signing certificate changed');
  const badging = execFileSync(join(directory, process.platform === 'win32' ? 'aapt.exe' : 'aapt'), ['dump', 'badging', file], {encoding: 'utf8'});
  const identity = badging.match(/package: name='([^']+)' versionCode='(\d+)'/);
  assert.equal(identity?.[1], product.packageId, 'APK package identity changed');
  const versionCode = Number(identity[2]);
  assert.ok(Number.isSafeInteger(versionCode) && versionCode > 0 && versionCode <= 2100000000);
  const manifest = execFileSync(join(directory, process.platform === 'win32' ? 'aapt.exe' : 'aapt'), ['dump', 'xmltree', file, 'AndroidManifest.xml'], {encoding: 'utf8'});
  assert.ok(manifest.includes(config.origin + product.basePath), 'APK launches the wrong product');
  return {packageId: product.packageId, versionCode, certificateSha256: config.certificateSha256};
}

export async function assembleSite({output = resolve(root, 'dist/pages'), apkDirectory = resolve(root, 'dist/twa'),
  verify = verifyApk, m11 = 0} = {}) {
  assert.ok(m11 === 0 || m11 === 6, 'Pages requires a complete World Travel release');
  const dist = resolve(root, 'dist'), target = resolve(output), inside = relative(dist, target);
  assert.ok(inside && !inside.startsWith('..') && !isAbsolute(inside), 'Pages output must be below repository dist');
  for (let path = target; path !== dirname(root); path = dirname(path)) {
    const facts = await lstat(path).catch(error => {if (error.code !== 'ENOENT') throw error; return null;});
    assert.ok(!facts?.isSymbolicLink(), 'Pages output contains a symlink');
    if (path === root) break;
  }
  const files = new Map(), products = [];
  const admit = async (name, source) => {
    assert.ok((await lstat(source)).isFile() && !(await lstat(source)).isSymbolicLink(), 'Only regular release files are admitted');
    const bytes = await readFile(source); files.set(name, bytes); return bytes;
  };
  let travelMaps;
  for (const product of config.products) {
    const prefix = product.basePath.slice(1);
    const staging = product.id === 'world-travel' && m11
      ? resolve(root, 'projects/world-travel/dist/m11/native-' + m11 + '/adventure-island')
      : resolve(root, product.staging);
    for (const name of [...common, 'bootstrap.js']) await admit(prefix + name, resolve(staging, name));
    const manifest = JSON.parse(files.get(prefix + 'manifest.json'));
    for (const key of ['id', 'scope', 'start_url']) assert.equal(manifest[key], product.basePath, product.id + ':' + key);
    const generation = JSON.parse(files.get(prefix + 'generation.json'));
    assert.equal(generation.basePath, product.basePath);
    // Only names validated by the sealed index can extend the fixed asset list.
    const {launch, index, distribution, offline} = await loadRelease({
      read: name => files.get(prefix + name) ?? admit(prefix + name, resolve(staging, name)),
      basePath: product.basePath, appId: product.id === 'world-travel' ? 'adventure-island' : product.id,
    });

    if (product.id === 'world-travel') {
      const fields = index.content.filter(e => e.namespace === 'struct.AdventureFieldPlan');
      travelMaps = verifyFieldKeys(fields.map(e => e.key), m11).maps;
    }
    const apkPath = resolve(apkDirectory, product.id + '.apk');
    const apk = await verify(apkPath, product);
    if (verify === verifyApk || process.env.PWA_RELEASE_SEQUENCE !== undefined) {
      assert.equal(apk.versionCode, 1000000000 + offline.release, 'APK and PWA must belong to the same release');
      if (products.length) assert.equal(offline.release, products[0].offline.release, 'Mixed product release sequences');
    }
    const bytes = await admit(product.apkPath.slice(1), apkPath);
    products.push({id: product.id, bundleId: launch.bundleId, distribution, basePath: product.basePath, offline, apk: {...apk, path: product.apkPath, sha256: sha(bytes)}});
  }
  const assetlinks = products.map(({apk}) => ({relation: ['delegate_permission/common.handle_all_urls'],
    target: {namespace: 'android_app', package_name: apk.packageId, sha256_cert_fingerprints: [apk.certificateSha256]}}));
  files.set('.well-known/assetlinks.json', Buffer.from(JSON.stringify(assetlinks, null, 2) + '\n'));
  files.set('.nojekyll', Buffer.alloc(0));
  files.set('index.html', Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lithdoo Games</title><main><h1>Lithdoo Games</h1>' + config.products.map(p => `<section><h2>${p.name}</h2><p><a href="${p.basePath}">打开应用</a> · <a href="${p.apkPath}" download>下载 Android APK</a></p></section>`).join('') + '</main></html>'));
  files.set('pwa/adventure-island/index.html', Buffer.from('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/pwa/v2/world-travel/"><a href="/pwa/v2/world-travel/">打开 World Travel</a>'));
  const totalBytes = [...files.values()].reduce((n, b) => n + b.length, 0);
  assert.ok(totalBytes < 1000000000, 'Pages site exceeds the 1 GB site budget');
  const source = JSON.parse(await readFile(resolve(root, 'projects/world-travel/.work/source-build/out/source-build.json')));
  assert.equal(source.steps.product.deterministic, true);
  const travel = products.find(p => p.id === 'world-travel');
  assert.equal(source.steps.product.bundleId, travel.bundleId);
  for (const [key, value] of Object.entries(travel.distribution)) assert.equal(source.steps.product.installation[key], value, key);
  assert.equal(source.m11?.batch ?? 0, m11, 'World Travel report belongs to a different batch');
  assert.equal(source.steps.product.costs.maps, travelMaps);
  assert.deepEqual(source.admission.differences, []);
  const sourceSha = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
  const release = {formatVersion: 1, sourceRepository: config.sourceRepository, sourceSha, origin: config.origin,
    wzManifestSha256: sha(await readFile(resolve(root, 'source-assets/cms079/manifest.json'))),
    frameworkSha: source.steps.repository.frameworkSha, products, totalBytes,
    files: Object.fromEntries([...files].map(([name, bytes]) => [name, {bytes: bytes.length, sha256: sha(bytes)}]))};
  files.set('release.json', Buffer.from(JSON.stringify(release, null, 2) + '\n'));
  await rm(target, {recursive: true, force: true});
  for (const [name, bytes] of files) {const file = resolve(target, name); await mkdir(dirname(file), {recursive: true}); await writeFile(file, bytes);}
  return release;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  assert.ok(!args.length || (args.length === 2 && args[0] === '--m11' && args[1] === '6'), 'Expected [--m11 6]');
  const result = await assembleSite({m11: args.length ? 6 : 0});
  console.log(JSON.stringify({sourceSha: result.sourceSha, products: result.products, totalBytes: result.totalBytes}));
}
