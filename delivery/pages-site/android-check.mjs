/** Real Android/Chrome acceptance against the published HTTPS origin; no DAL bypass. */
import {inspectUpgrade, waitForStartup, immersiveButton} from './android-startup.mjs';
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

async function connectPage(path, startupDeadline = Infinity) {
  const deadline = Math.min(startupDeadline, performance.now() + 90_000);
  const timeout = ms => Math.max(1, Math.ceil(Math.min(ms, deadline - performance.now())));
  while (performance.now() < deadline) {
    const targets = await fetch('http://127.0.0.1:9222/json', {signal: AbortSignal.timeout(timeout(5000))})
      .then(r => r.json()).catch(() => []);
    const target = targets.find(t => t.type === 'page' && t.url.startsWith(origin + path));
    if (target?.webSocketDebuggerUrl) {
      const socket = new WebSocket(target.webSocketDebuggerUrl), pending = new Map();
      const opened = await new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), timeout(5000));
        socket.addEventListener('open', () => {clearTimeout(timer); resolve(true);}, {once:true});
        socket.addEventListener('error', () => {clearTimeout(timer); resolve(false);}, {once:true});
      });
      if (!opened) {
        socket.close();
        await pause(timeout(1000));
        continue;
      }
      let id = 0;
      socket.addEventListener('close', () => {
        for (const done of pending.values()) done({error: 'CDP socket closed'});
        pending.clear();
      });
      socket.addEventListener('message', event => {
        const msg = JSON.parse(event.data);
        pending.get(msg.id)?.(msg);
        pending.delete(msg.id);
      });
      return {close: () => socket.close(), call: (method, params = {}, until = Infinity) => new Promise((resolve, reject) => {
        if (socket.readyState !== WebSocket.OPEN) return reject(new Error('CDP socket closed'));
        const next = ++id;
        const timer = setTimeout(() => {pending.delete(next); reject(new Error('CDP timeout: ' + method));},
          Math.max(1, Math.min(15_000, until - performance.now())));
        pending.set(next, msg => {clearTimeout(timer); msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);});
        socket.send(JSON.stringify({id: next, method, params}));
      })};
    }
    await pause(timeout(1000));
  }
  throw new Error('No Chrome target for ' + path);
}
function dumpUi(attempts = 4) {
  for (let n = 0; n < attempts; n++) {
    const file = '/sdcard/window-' + Date.now() + '.xml';
    try {
      const result = adb('shell', 'uiautomator', 'dump', file);
      if (result.includes(file)) return adb('shell', 'cat', file);
      console.log('Waiting for Android UI', result);
    } catch (error) {
      if (n === attempts - 1) throw error;
      console.log('Retrying Android UI dump', error.message);
    }
  }
  throw new Error('Could not read the Android window');
}
async function dismissImmersiveCling(ui) {
  const button = immersiveButton(ui);
  if (!button) return false;
  console.log('Dismissing Android first-time fullscreen cling at', ...button);
  adb('shell', 'input', 'tap', ...button.map(String));
  await pause(1000);
  return true;
}
let lastUi;

function startupProbe() {
  if (!document.documentElement) return null;
  const frame = document.querySelector('ms-viewport-frame');
  const diag = frame?.diagnostics?.();
  const font = globalThis[Symbol.for('adventure-island.npc-fonts.v1')]?.frames?.get(frame)?.diagnostics?.();
  return {
    url: location.href,
    visibility: document.visibilityState,
    focus: document.hasFocus(),
    progress: document.querySelector('#startup')?.innerText?.slice(-160),
    packs: performance.getEntriesByType('resource').filter(r => r.name.includes('/packs/')).length,
    product: document.documentElement.dataset.loomrealmProduct,
    offline: document.documentElement.dataset.loomrealmOffline,
    installationId: window.__loomrealmPwa?.installationId,
    map: document.querySelector('ms-scene-view')?._data?.mapId,
    scene: diag?.presentation?.state,
    preparationError: diag?.preparation?.error ?? null,
    fontFace: font?.face ?? null,
    // An about:blank document before the first navigation is not a secure
    // context, so Navigator.serviceWorker is absent there.
    controller: navigator.serviceWorker?.controller?.scriptURL,
    npcs: document.querySelectorAll('ms-npc').length,
    readyNpcs: document.querySelectorAll('ms-npc[data-render-state="ready"]').length,
    avatar: !!document.querySelector('ms-avatar'),
    avatarReady: document.querySelector('ms-avatar')?.getAttribute('data-render-state') === 'ready',
    mobs: document.querySelectorAll('ms-mob').length,
    skills: document.querySelectorAll('ms-skill-visual,ms-morph').length,
  };
}

async function inspect(product, phase, mode) {
  console.log('Inspecting',product.id,phase);
  lastUi = undefined;
  adb('logcat', '-c');
  adb('shell', 'am', 'force-stop', 'com.android.chrome');
  adb('shell', 'am', 'force-stop', product.apk.packageId);
  adb('shell', 'am', 'start', '-W', '-n', product.apk.packageId + '/com.google.androidbrowserhelper.trusted.LauncherActivity');
  let page = await connectPage(product.basePath);
  let state, ui;
  try {
    state = await waitForStartup({
      label: product.id + ' ' + phase,
      mode,
      async dismiss() {
        // The optional early check may race ongoing animation. The final UI
        // inspection below still requires a fresh, verified Chrome window.
        try {
          lastUi = dumpUi(1);
        } catch (error) {
          console.log('Android window not idle yet', error.message);
          return false;
        }
        return dismissImmersiveCling(lastUi);
      },
      async reconnect(deadline) {
        page.close();
        page = await connectPage(product.basePath, deadline);
      },
      async read(deadline) {
        const result = await page.call('Runtime.evaluate', {expression: '(' + startupProbe + ')()', returnByValue:true}, deadline);
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        return result.result?.value;
      },
    });
    console.log('Final state',product.id,phase,JSON.stringify(state));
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
    // Only stop animation after all game checks and the screenshot. The native
    // Android window tree dump requires an idle interval for accessibility events.
    await page.call('Debugger.enable');
    try {
      await page.call('Debugger.pause');
      await pause(1200);
      ui = dumpUi();
      if (await dismissImmersiveCling(ui)) ui = dumpUi();
      lastUi = ui;
    } finally {
      await page.call('Debugger.disable');
    }
  } finally {page.close();}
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
  // Chrome 124 leaves FetchEvent.clientId and resultingClientId empty for worker
  // requests, so the service worker refuses worker-runner.js with Response.error()
  // and the game never reaches its first scene. Fail here, not after a 10 minute wait.
  assert.ok(Number((evidence.chrome ?? '').split('.')[0]) >= 133,
    'Chrome ' + evidence.chrome + ' is too old for the PWA service worker; use an emulator image with Chrome 133 or newer');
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
    const {initial, upgraded, reopened} = await inspectUpgrade(product, previousScope, inspect, () => {
      const installedAt = before.match(/firstInstallTime=([^\n]+)/)?.[1];
      assert.ok(installedAt, 'Missing APK install timestamp');
      assert.match(adb('install', '-r', 'evidence/' + product.id + '.apk'), /Success/);
      const after = adb('shell', 'dumpsys', 'package', product.apk.packageId);
      assert.equal(Number(after.match(/versionCode=(\d+)/)?.[1]), product.apk.versionCode);
      assert.ok(after.includes(product.basePath), 'Missing V3 APK pathPrefix');
      assert.equal(after.match(/firstInstallTime=([^\n]+)/)?.[1], installedAt);
    });
    evidence.products.push({id: product.id, oldVersion, versionCode:product.apk.versionCode, previousScope, initial, upgraded, reopened});
  }
  for (const product of release.products) assert.ok(adb('shell', 'pm', 'path', product.apk.packageId));
  evidence.status = 'passed';
} finally {
  await writeFile('evidence/result.json', JSON.stringify(evidence, null, 2));
  await writeFile('evidence/logcat-final.txt', adb('logcat', '-d'));
  if (lastUi) await writeFile('evidence/window-last-inspected.xml', lastUi);
  await writeFile('evidence/screen-final.png',execFileSync('adb',['exec-out','screencap','-p'],{timeout:30000}));
  await writeFile('evidence/chrome-targets.json',JSON.stringify(await fetch('http://127.0.0.1:9222/json').then(r=>r.json()).catch(e=>({error:String(e)})),null,2));
}
