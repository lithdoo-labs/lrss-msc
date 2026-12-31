/** Real Android/Chrome acceptance against the published HTTPS origin; no DAL bypass. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const origin = 'https://lithdoo-labs.github.io';
const adb = (...args) => execFileSync('adb', args, {encoding: 'utf8', timeout: 120000, maxBuffer: 32 * 1024 * 1024}).trim();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir('evidence', {recursive: true});
const releaseResponse = await fetch(origin + '/release.json'); assert.equal(releaseResponse.status, 200);
const release = await releaseResponse.json();
if (process.env.EXPECTED_SOURCE_SHA) assert.equal(release.sourceSha, process.env.EXPECTED_SOURCE_SHA);
const linksResponse = await fetch(origin + '/.well-known/assetlinks.json'); assert.equal(linksResponse.status, 200);
const links = await linksResponse.json();
assert.deepEqual(release.products.map(p => p.id), ['world-travel', 'boss-battle']);
for (const product of release.products) {
  assert.equal(product.basePath, `/pwa/v3/${product.id}/`);
  assert.ok(links.some(link => link.target.package_name === product.apk.packageId
    && link.target.sha256_cert_fingerprints.includes(product.apk.certificateSha256)), 'assetlinks missing ' + product.apk.packageId);
}
await writeFile('evidence/release.json', JSON.stringify(release, null, 2));
assert.ok(adb('shell', 'pm', 'path', 'com.android.chrome').includes('package:'), 'Google Chrome must be installed');
// Freeze only Play Store background updates in this disposable test emulator.
// Chrome and Google Play Services remain enabled, including origin verification.
adb('shell', 'pm', 'disable-user', '--user', '0', 'com.android.vending');
// Only skip Chrome onboarding and expose inspection. Origin verification remains enabled.
await writeFile('evidence/chrome-command-line', 'chrome --no-first-run --disable-fre --remote-debugging-socket-name=chrome_devtools_remote\n');
adb('shell', 'am', 'set-debug-app', '--persistent', 'com.android.chrome');
adb('push', 'evidence/chrome-command-line', '/data/local/tmp/chrome-command-line');
adb('shell', 'setprop', 'log.tag.OriginVerifier', 'VERBOSE');
adb('shell', 'setprop', 'log.tag.cr_OriginVerifier', 'VERBOSE');
adb('forward', 'tcp:9222', 'localabstract:chrome_devtools_remote');

async function connectPage(path) {
  for (let attempt = 0; attempt < 90; attempt++) {
    const targets = await fetch('http://127.0.0.1:9222/json').then(r => r.json()).catch(() => []);
    const target = targets.find(t => t.type === 'page' && t.url.startsWith(origin + path));
    if (target?.webSocketDebuggerUrl) {
      const socket = new WebSocket(target.webSocketDebuggerUrl), pending = new Map(); let id = 0;
      await new Promise((resolve, reject) => {socket.addEventListener('open', resolve, {once:true}); socket.addEventListener('error', reject, {once:true});});
      socket.addEventListener('message', event => {const msg = JSON.parse(event.data); if (msg.id && pending.has(msg.id)) {pending.get(msg.id)(msg); pending.delete(msg.id);}});
      return {close: () => socket.close(), call: (method, params = {}) => new Promise((resolve, reject) => {
        const next = ++id, timer = setTimeout(() => {pending.delete(next); reject(new Error('CDP timeout: ' + method));}, 15000);
        pending.set(next, msg => {clearTimeout(timer); msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);});
        socket.send(JSON.stringify({id: next, method, params}));
      })};
    }
    await pause(1000);
  }
  throw new Error('No Chrome target for ' + path);
}
function dumpUi() {
  adb('shell', 'uiautomator', 'dump', '/sdcard/window.xml');
  return adb('shell', 'cat', '/sdcard/window.xml');
}
async function dismissImmersiveCling(ui) {
  if (!ui.includes('resource-id="android:id/immersive_cling_title"')) return ui;
  const ok = ui.match(/resource-id="android:id\/ok"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!ok) return ui;
  const x = Math.round((Number(ok[1]) + Number(ok[3])) / 2);
  const y = Math.round((Number(ok[2]) + Number(ok[4])) / 2);
  console.log('Dismissing Android first-time fullscreen cling at', x, y);
  adb('shell', 'input', 'tap', String(x), String(y));
  await pause(1000);
  return dumpUi();
}
async function inspect(product, phase, mode) {
  console.log('Inspecting',product.id,phase);
  adb('logcat', '-c');
  adb('shell', 'am', 'force-stop', 'com.android.chrome');
  adb('shell', 'am', 'force-stop', product.apk.packageId);
  adb('shell', 'am', 'start', '-W', '-n', product.apk.packageId + '/com.google.androidbrowserhelper.trusted.LauncherActivity');
  const page = await connectPage(product.basePath);
  let state;
  try {
    for (let attempt = 0; attempt < 180; attempt++) {
      const result = await page.call('Runtime.evaluate', {expression: `(() => {
        const frame = document.querySelector('ms-viewport-frame');
        const diag = frame?.diagnostics?.();
        const font = globalThis[Symbol.for('adventure-island.npc-fonts.v1')]?.frames?.get(frame)?.diagnostics?.();
        return JSON.stringify({
          url: location.href,
          product: document.documentElement.dataset.loomrealmProduct,
          offline: document.documentElement.dataset.loomrealmOffline,
          installationId: window.__loomrealmPwa?.installationId,
          map: document.querySelector('ms-scene-view')?._data?.mapId,
          scene: diag?.presentation?.state,
          preparationError: diag?.preparation?.error ?? null,
          fontFace: font?.face ?? null,
          controller: navigator.serviceWorker.controller?.scriptURL,
          npcs: document.querySelectorAll('ms-npc').length,
          readyNpcs: document.querySelectorAll('ms-npc[data-render-state="ready"]').length,
          avatar: !!document.querySelector('ms-avatar'),
          avatarReady: document.querySelector('ms-avatar')?.getAttribute('data-render-state') === 'ready',
          mobs: document.querySelectorAll('ms-mob').length,
          skills: document.querySelectorAll('ms-skill-visual,ms-morph').length
        });
      })()`, returnByValue:true});
      state = JSON.parse(result.result.value);
      if (attempt === 0 || attempt % 15 === 0) console.log(product.id,phase,JSON.stringify(state));
      if (state.product === 'failed' || state.scene === 'error') throw new Error(JSON.stringify(state));
      if (state.product === 'ready' && state.offline === mode && state.scene === 'ready' && state.readyNpcs === 6 && state.avatarReady) break;
      await pause(1000);
    }
    assert.equal(state.product, 'ready'); assert.equal(state.scene, 'ready');
    assert.equal(state.offline, mode); assert.ok(state.installationId);
    assert.equal(state.map, '910000000'); assert.equal(state.npcs, 6); assert.equal(state.readyNpcs, 6);
    assert.equal(state.avatar, true); assert.equal(state.avatarReady, true);
    assert.ok(['Microsoft YaHei', 'PingFang SC', 'Noto Sans CJK SC', 'NotoSansCJKsc-Regular'].includes(state.fontFace), 'unexpected font face: ' + state.fontFace);
    if (product.id === 'boss-battle') {assert.equal(state.mobs, 0); assert.equal(state.skills, 0);}
    assert.equal(state.controller, origin + product.basePath + 'service-worker.js');
    await page.call('Runtime.evaluate', {expression: 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true});
    const shot = await page.call('Page.captureScreenshot', {format:'png'});
    await writeFile(`evidence/${product.id}-${phase}.png`, Buffer.from(shot.data, 'base64'));
  } finally {page.close();}
  const ui = await dismissImmersiveCling(dumpUi());
  await writeFile(`evidence/${product.id}-${phase}.xml`, ui);
  await writeFile(`evidence/${product.id}-${phase}-device.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], {timeout: 30000}));
  const logs = adb('logcat', '-d'); await writeFile(`evidence/${product.id}-${phase}.log`, logs);
  // A Custom Tab fallback exposes browser URL controls; a verified TWA does not.
  assert.match(ui, /package="com\.android\.chrome"/, 'UI hierarchy must show the Chrome TWA window');
  assert.doesNotMatch(ui, /resource-id="com\.android\.chrome:id\/(?:url_bar|toolbar|custom_tabs_toolbar|custom_tabs_close_button)"/, 'Unverified Custom Tab fallback');
  assert.match(adb('shell', 'dumpsys', 'activity', 'activities'), /com\.android\.chrome/, 'Chrome must own the visible web activity');
  return state;
}
const evidence = {sourceSha: release.sourceSha, android: adb('shell', 'getprop', 'ro.build.version.release'), chrome: adb('shell', 'dumpsys', 'package', 'com.android.chrome').match(/versionName=([^\s]+)/)?.[1], products:[]};
try {
  for (const product of release.products) {
    const response = await fetch(origin + product.apk.path); assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(digest(bytes), product.apk.sha256);
    await writeFile('evidence/' + product.id + '.apk', bytes);
    assert.match(adb('install', 'previous/' + product.id + '.apk'), /Success/);
  }
  for (const product of release.products) {
    const before = adb('shell', 'dumpsys', 'package', product.apk.packageId);
    const oldVersion = Number(before.match(/versionCode=(\d+)/)?.[1]);
    assert.ok(oldVersion < product.apk.versionCode, 'Upgrade must increase versionCode');
    // The first V3 deployment replaces the V2 endpoint with a migration notice.
    // Verify APK continuity across the cutover and installation reuse within V3.
    const previousScope = before.includes(product.basePath) ? product.basePath : `/pwa/v2/${product.id}/`;
    assert.ok(before.includes(previousScope), 'Unknown previous APK pathPrefix');
    const initial = previousScope === product.basePath ? await inspect(product, 'before-upgrade', 'confirmed') : null;
    const installedAt = before.match(/firstInstallTime=([^\n]+)/)?.[1];
    assert.ok(installedAt, 'Missing APK install timestamp');
    assert.match(adb('install', '-r', 'evidence/' + product.id + '.apk'), /Success/);
    const after = adb('shell', 'dumpsys', 'package', product.apk.packageId);
    assert.equal(Number(after.match(/versionCode=(\d+)/)?.[1]), product.apk.versionCode);
    assert.ok(after.includes(product.basePath), 'Missing V3 APK pathPrefix');
    assert.equal(after.match(/firstInstallTime=([^\n]+)/)?.[1], installedAt);
    const upgraded = await inspect(product, 'after-upgrade', initial ? 'local' : 'confirmed');
    const reopened = initial ? null : await inspect(product, 'reopen', 'local');
    assert.equal(upgraded.installationId, (initial ?? reopened).installationId);
    evidence.products.push({id: product.id, oldVersion, versionCode:product.apk.versionCode, previousScope, initial, upgraded, reopened});
  }
  for (const product of release.products) assert.ok(adb('shell', 'pm', 'path', product.apk.packageId));
  evidence.status = 'passed';
} finally {
  await writeFile('evidence/result.json', JSON.stringify(evidence, null, 2));
  await writeFile('evidence/logcat-final.txt', adb('logcat', '-d'));
  adb('shell', 'uiautomator', 'dump', '/sdcard/final.xml');
  await writeFile('evidence/window-final.xml', adb('shell','cat','/sdcard/final.xml'));
  await writeFile('evidence/screen-final.png',execFileSync('adb',['exec-out','screencap','-p'],{timeout:30000}));
  await writeFile('evidence/chrome-targets.json',JSON.stringify(await fetch('http://127.0.0.1:9222/json').then(r=>r.json()).catch(e=>({error:String(e)})),null,2));
}
