import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {productHandler} from '../../tools/testing/serve-products.mjs';
import {createGameServer as bossServer} from '../../projects/boss-battle/scripts/serve.mjs';
import {settings as travelSettings} from '../../projects/world-travel/systems/game-settings/settings.mjs';
import {SETTINGS_KEY} from '../../projects/boss-battle/systems/game-settings/settings.mjs';
import {buildPwaBundle} from '../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs';
import {productShell} from '../../tools/pwa/product-update.mjs';
import {writeShell} from '../../projects/boss-battle/scripts/shell.mjs';
import {readInstalledBundle, sealProduct} from '../../tools/pwa/offline-release.mjs';
const {chromium} = createRequire(new URL('../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');
const output = resolve('.work/pages');
const ready = (page, mode='confirmed') => page.waitForFunction(mode => document.documentElement.dataset.loomrealmProduct === 'ready'
  && document.documentElement.dataset.loomrealmOffline === mode
  && document.querySelector('ms-avatar')?.getAttribute('data-render-state') === 'ready'
  && document.querySelectorAll('ms-npc[data-render-state="ready"]').length === 6, mode, {timeout: 180000});
const id = page => page.evaluate(() => window.__loomrealmPwa.installationId);
async function toggleShoulders(page, expected) {
  await page.bringToFront();
  await page.keyboard.press('Tab', {delay: 900});
  const panel = page.locator('dialog[data-game-controls-fullscreen-overlay][open]');
  const shoulders = panel.getByRole('switch', {name: /肩键与扳机互换/});
  await shoulders.waitFor({timeout: 5000});
  assert.equal(await shoulders.getAttribute('aria-checked'), String(expected));
  await shoulders.click();
  assert.equal(await shoulders.getAttribute('aria-checked'), String(!expected));
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
}

async function openSettings(page, tag, key = 'avatar-setting') {
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector('ms-viewport-frame')?.diagnostics().transition.phase === 'idle');
  await page.keyboard.press('Enter', {delay: 70});
  const menu = tag === 'bb-settings' ? 'bb-basic-menu' : 'wt-basic-menu';
  await page.locator(menu + ' [data-key=' + key + ']').click();
  await page.locator(tag + ' dialog[open]').waitFor();
}
async function closeBattleSettings(page) {
  const elapsed = await page.locator('ms-world-item > ms-avatar').getAttribute('elapsed-ms');
  await page.keyboard.press('Enter');
  await page.locator('bb-settings').waitFor({state: 'detached'});
  await page.waitForFunction(before => {
    const current = document.querySelector('ms-world-item > ms-avatar')?.getAttribute('elapsed-ms');
    return current != null && current !== before;
  }, elapsed);
}
const records = page => page.evaluate(async name => {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(name);
    // Inspection must never create an empty database on a name mismatch.
    open.onupgradeneeded = () => {
      open.transaction.abort();
      reject(new Error('Missing installation database: ' + name));
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    const values = await new Promise((resolve, reject) => {
      const request = db.transaction('installations', 'readonly').objectStore('installations').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return values.map(({installationId, state, owner}) => ({installationId, state, owner}));
  } finally { db.close(); }
}, 'loomrealm-pwa-installations-v4');

async function activeRecords(page, worldId, bossId) {
  const rows = await records(page);
  for (const [installationId, owner] of [[worldId, '/pwa/v3/world-travel/'], [bossId, '/pwa/v3/boss-battle/']]) {
    const row = rows.find(row => row.installationId === installationId);
    assert.equal(row?.state, 'complete', installationId);
    assert.equal(row.owner, owner);
  }
  return rows;
}
const pauseWrites = page => page.addInitScript(() => {
  const original = FileSystemDirectoryHandle.prototype.getFileHandle;
  let first = true;
  FileSystemDirectoryHandle.prototype.getFileHandle = async function(...args) {
    if (first && args[1]?.create) {first = false; window.installPaused = true; await new Promise(resolve => {window.releaseInstall = resolve;});}
    return original.apply(this, args);
  };
});
// The narrower service worker takes over via a bootstrap reload. Wait for that
// navigation before intentionally interrupting the installation with another reload.
const bossBoot = page => page.waitForFunction(() => window.__loomrealmPwa &&
  navigator.serviceWorker.controller?.scriptURL === location.origin + '/pwa/v3/boss-battle/service-worker.js');

async function startUpdate(page) {
  await ready(page, 'local');
  await page.locator('#product-update [data-method=downloadUpdate]').click();
}

test('same-origin products retain active installations across refresh, update, interrupted install and retry', {timeout: 540000}, async () => {
  await mkdir(output, {recursive: true});
  const updateRoot = resolve('projects/boss-battle/dist/coexistence-update');
  const staged = resolve('projects/boss-battle/dist/staging/boss-battle');
  const {bundleId, ...payload} = await readInstalledBundle(staged);
  const current = JSON.parse(await readFile(resolve(staged, 'installation-launch.json')));
  assert.equal(bundleId, current.bundleId);
  // A build identity change only: no gameplay or resource mutation.
  payload.executables[0].source += '\n// coexistence update qualification\n';
  payload.executables[0].contentVersion = 'sha256:' + createHash('sha256').update(payload.executables[0].source).digest('hex');
  const candidate = await buildPwaBundle({payload, shell:productShell, outputDir: updateRoot, appId: 'boss-battle', basePath: '/pwa/v3/boss-battle/'});
  await writeShell(updateRoot, payload);
  await sealProduct(candidate, current.offlineRelease.release + 1);
  const serve = productHandler();
  const nextBoss = bossServer(updateRoot).listeners('request')[0];
  let update = false, rejectBundle = false;
  const server = createServer((req, res) => {
    if (req.url === '/legacy.html') return res.writeHead(200, {'content-type': 'text/html'}).end('<!doctype html><title>Legacy root worker</title>');
    if (req.url === '/service-worker.js') return res.writeHead(200, {'content-type': 'text/javascript'}).end('self.addEventListener("fetch",()=>{});');
    if (req.url.startsWith('/pwa/v3/boss-battle/')) {
      if (rejectBundle && /installation-launch\.json|packs\/[0-9a-f]{64}\.bin/.test(req.url)) return res.writeHead(503).end('qualification retry');
      if (update) return nextBoss(req, res);
    }
    return serve(req, res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch(), context = await browser.newContext({viewport: {width: 1100, height: 720}});
  const evidence = [];
  try {
    const legacy = await context.newPage();
    await legacy.goto(origin + '/legacy.html');
    await legacy.evaluate(async () => {await navigator.serviceWorker.register('/service-worker.js', {scope: '/'}); await navigator.serviceWorker.ready; localStorage.setItem('coexistence-sentinel', 'retained');});
    const a = await context.newPage(), b = await context.newPage();
    await pauseWrites(a);
    await a.goto(origin + '/pwa/v3/world-travel/', {waitUntil: 'domcontentloaded'});
    await a.waitForFunction(() => window.installPaused, null, {timeout: 180000});
    await b.goto(origin + '/pwa/v3/boss-battle/', {waitUntil: 'domcontentloaded'});
    await bossBoot(b);
    // V3 maintenance and pack locks are scoped per product. Boss can
    // finish its entire installation while Travel still holds a write.
    await ready(b);
    await toggleShoulders(b, false);
    await b.reload({waitUntil: 'domcontentloaded'});
    await bossBoot(b);
    await ready(b, 'local');
    await toggleShoulders(b, true);
    await a.evaluate(() => window.releaseInstall());
    await ready(a);
    await toggleShoulders(a, false);
    await toggleShoulders(a, true);
    const worldId = await id(a), bossId = await id(b);
    assert.notEqual(worldId, bossId);
    const travelChoices = {loadout: 'dragon-knight', speed: 110, jump: 110};
    await openSettings(a, 'wt-settings');
    for (const label of ['职业上一项', '移动速度下一项', '跳跃力下一项', '跳跃力下一项']) {
      await a.getByRole('button', {name: label}).click();
    }
    await a.keyboard.press('Enter');
    await a.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.jump === 110, travelSettings.storageKey);
    await a.locator('ms-world-item > ms-avatar[action=stand2]').waitFor({state: 'attached'});
    assert.equal(await b.evaluate(key => localStorage.getItem(key), SETTINGS_KEY), null);
    await openSettings(b, 'bb-settings');
    const choices = {loadout: 'brawler', speed: 140, jump: 123, balrogCount: 4};
    for (const label of ['职业下一项', '移动速度上一项', '跳跃力上一项']) {
      await b.getByRole('button', {name: label}).click();
    }
    await closeBattleSettings(b);
    await openSettings(b, 'bb-settings', 'boss-setting');
    await b.getByRole('button', {name: '蝙蝠魔数量下一项'}).click();
    await closeBattleSettings(b);
    await b.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.balrogCount === 4, SETTINGS_KEY);
    evidence.push({step: 'concurrent cold installation and refresh during install', worldId, bossId, records: await activeRecords(a, worldId, bossId)});
    await b.locator('ms-world-item > ms-avatar[action=stand1]').waitFor({state: 'attached'});
    await b.close();
    update = true;
    const interrupted = await context.newPage(); await pauseWrites(interrupted);
    await interrupted.goto(origin + '/pwa/v3/boss-battle/', {waitUntil: 'domcontentloaded'});
    await startUpdate(interrupted);
    await interrupted.waitForFunction(() => window.installPaused, null, {timeout: 180000});
    const orphan = (await records(interrupted)).find(row => row.state === 'staging' && row.owner === '/pwa/v3/boss-battle/'); assert.ok(orphan);
    await a.reload({waitUntil: 'domcontentloaded'});
    await ready(a, 'local');
    await interrupted.close();
    assert.equal(await id(a), worldId);
    assert.equal(await a.locator('bb-settings-launcher').count(), 0);
    const persisted = await a.evaluate(key => JSON.parse(localStorage.getItem(key)), SETTINGS_KEY);
    for (const [key, value] of Object.entries(choices)) assert.equal(persisted[key], value);
    // V3 can retain the interrupted staging record, but never expose it as complete.
    assert.ok(!(await records(a)).some(row => row.installationId === orphan.installationId && row.state === 'complete'));
    const c = await context.newPage();
    await c.goto(origin + '/pwa/v3/boss-battle/', {waitUntil: 'domcontentloaded'});
    await startUpdate(c);
    await c.locator('#product-update [data-method=activateUpdate]').click({timeout:180000});
    await ready(c);
    const updatedId = await id(c); assert.notEqual(updatedId, bossId);
    assert.equal(await id(a), worldId);
    assert.ok(!(await records(c)).some(row => row.installationId === orphan.installationId && row.state === 'staging'));
    evidence.push({step: 'interrupted update and successful retry', worldId, updatedId, interrupted: orphan.installationId});
    rejectBundle = true;
    await c.reload({waitUntil: 'domcontentloaded'});
    await ready(c, 'local');
    await c.waitForFunction(() => window.loomrealmPwa.getState().failure?.operation === 'checking');
    assert.equal(await id(c),updatedId);
    rejectBundle = false;
    await c.reload({waitUntil: 'domcontentloaded'}); await ready(c, 'local');
    assert.equal(await id(c), updatedId);
    await openSettings(a, 'wt-settings');
    assert.deepEqual(await a.locator('wt-settings').evaluate(el => el.data.active), travelChoices);
    await a.keyboard.press('Enter');
    await a.locator('wt-settings').waitFor({state: 'detached'});
    await openSettings(c, 'bb-settings');
    const role = await c.locator('bb-settings').evaluate(el => el.data.active);
    await closeBattleSettings(c);
    await openSettings(c, 'bb-settings', 'boss-setting');
    const boss = await c.locator('bb-settings').evaluate(el => el.data.active);
    assert.deepEqual({...role, ...boss}, persisted);
    await closeBattleSettings(c);
    assert.deepEqual(await c.evaluate(key => JSON.parse(localStorage.getItem(key)), travelSettings.storageKey), travelChoices);
    evidence.push({step: 'independent player settings after update and retry', travelChoices, battleChoices: persisted});
    assert.equal(await a.evaluate(() => localStorage.getItem('coexistence-sentinel')), 'retained');
    assert.ok((await a.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map(r => new URL(r.scope).pathname))).includes('/'));
    for (const page of [a, c]) {
      await page.bringToFront();
      // Both games start on the same flat market floor. Each must use its own saved jump.
      const floor = await page.locator('ms-world-item > ms-avatar').evaluate(el =>
        Number(el.parentElement.getAttribute('world-y')));
      await page.keyboard.press('KeyZ');
      await page.waitForFunction(y => Number(document.querySelector('ms-world-item > ms-avatar')
        .parentElement.getAttribute('world-y')) < y - 5, floor, {timeout: 5000});
      const height = await page.evaluate(async floor => {
        const player = document.querySelector('ms-world-item > ms-avatar').parentElement;
        let peak = 0;
        for (let frame = 0; frame < 240; frame++) {
          const delta = floor - Number(player.getAttribute('world-y'));
          if (delta === 0) return peak;
          peak = Math.max(peak, delta);
          await new Promise(requestAnimationFrame);
        }
        throw new Error('Player did not land in the market');
      }, floor);
      assert.ok(page === a ? height > 85 && height <= 94 : height > 110 && height <= 117,
        'unexpected jump height on ' + page.url() + ': ' + height);
      evidence.push({step: 'market jump', product: page === a ? 'world-travel' : 'boss-battle', height});
      await page.keyboard.down('ArrowRight'); await page.waitForTimeout(400); await page.keyboard.up('ArrowRight');
      assert.equal(await page.evaluate(() => document.querySelector('ms-scene-view')._data.mapId), '910000000');
    }
    await a.screenshot({path: resolve(output, 'world-travel.png')});
    await c.screenshot({path: resolve(output, 'boss-battle.png')});
    evidence.push({step: 'failed download retry, original root registration and both controls preserved', records: await activeRecords(a, worldId, updatedId)});
    await writeFile(resolve(output, 'coexistence.json'), JSON.stringify({status: 'passed', evidence}, null, 2));
  } finally {await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));}
});
