import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdir, writeFile} from 'node:fs/promises';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {sourceRoot} from '../../shared/avatar-presets/content.mjs';
import {observeMapOpen, observeMenus} from '../../../tests/helpers/menu-observer.mjs';
import {createGameServer} from '../scripts/test-hub/serve.mjs';
import {chooseSpot, travelControls} from './travel-controls.mjs';

test('real offline navigation, repeated arrivals and no chained input', {timeout: 600000}, async t => {
  const server = createGameServer(resolve(sourceRoot, process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island'));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 960, height: 640}});
  const {ready, hold, attachPad} = await travelControls(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await ready('910000000', 300000);
  await page.waitForFunction(() => document.documentElement.dataset.loomrealmOffline === 'confirmed');
  await page.context().setOffline(true);
  await page.reload();
  await ready('910000000');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.loomrealmOffline), 'local');
  await attachPad();
  await page.evaluate(observeMenus, 'wt-settings');
  const router = page.locator('wt-map-router dialog[open]');
  const key = code => page.keyboard.press(code, {delay: 40});
  const place = id => router.locator('#WorldMap' + id + '[aria-selected=true]').waitFor({timeout: 5000});
  const visible = () => router.locator('wt-world-map[data-render-state=ready] .cursor:visible').waitFor({timeout: 6000});
  const progress = () => page.evaluate(() => window.menuAudit.sample().progress);
  const holding = () => page.waitForFunction(() => window.menuAudit.sample().progress === 1, null, {timeout: 2500});
  const position = () => page.evaluate(() => {
    const actor = document.querySelector('ms-avatar').parentElement;
    return ['world-x', 'world-y'].map(k => Number(actor.getAttribute(k)));
  });
  const openings = [];
  async function open(id, spotId = '0') {
    await page.evaluate(observeMapOpen);
    await key('Enter');
    await page.locator('wt-basic-menu [data-key=map-router]').click({timeout: 5000});
    await place(id);
    await visible();
    assert.equal(await progress(), 0);
    const selected = 'WorldMap' + id;
    const requests = await page.evaluate(() => window.finishMapOpen());
    assert.deepEqual(requests, [{selected, revision: 0, key: selected + '/base'}]);
    const current = await page.locator('wt-map-router').evaluate(m => ({
      mapId: m.data.mapId, selected: m.selected, revision: m.revision, spotId: m.map.cursor.dataset.spotId,
    }));
    const mapId = await page.locator('ms-scene-view').evaluate(scene => scene._data.mapId);
    assert.deepEqual(current, {mapId, selected, revision: 0, spotId});
    if (mapId !== '910000000') await router.locator('canvas.marker').waitFor({timeout: 3000});
    else assert.equal(await router.locator('canvas.marker').count(), 0);
    openings.push({...current, key: requests[0].key});
  }
  async function selectTab(id) {
    await router.locator('#WorldMap' + id).click();
    await place(id);
    await visible();
    assert.equal(await progress(), 0);
  }
  async function enterTower() {
    assert.equal(await router.locator('.action').textContent(), 'South 长按进入子地图');
    await hold([0], true);
    try {
      await holding();
      await place('031');
      await visible();
      assert.equal(await progress(), 0);
      await page.waitForTimeout(850);
      assert.ok(await router.isVisible());
      assert.equal(await router.locator('.place').textContent(), '时间通道');
      assert.equal(await progress(), 0);
    } finally { await hold([0], false); }
  }
  async function arrive(mapId) {
    assert.equal(await router.locator('.action').textContent(), 'South 长按传送');
    await page.evaluate(() => {
      const scenes = new Set([document.querySelector('ms-scene-view')]);
      const observer = new MutationObserver(() => {
        const scene = document.querySelector('ms-scene-view');
        if (scene) scenes.add(scene);
      });
      observer.observe(document.body, {subtree: true, childList: true});
      window.arrivalCount = () => {
        observer.disconnect();
        return scenes.size - 1;
      };
    });
    const view = await router.locator('wt-world-map').elementHandle();
    await hold([0], true);
    try {
      await holding();
      await router.waitFor({state: 'hidden', timeout: 4000});
      await ready(mapId, 15000);
      await page.waitForTimeout(280);
    } finally { await hold([0], false); }
    assert.deepEqual(await view.evaluate(m => [m.isConnected, m.holdAnimation,
      m.cursor.getAnimations({subtree: true}).length]), [false, null, 0]);
    await view.dispose();
    assert.equal(await page.evaluate(() => window.arrivalCount()), 1);
    assert.equal(await page.locator('ms-scene-view').count(), 1);
    assert.equal(await page.locator('ms-audio[group=bgm]').count(), 1);
    assert.equal(await page.locator('wt-settings-launcher output').textContent(), '');
  }
  const city = '200000000', corridor = '220050300';
  await open('020');
  await hold([0], true);
  try { await holding(); } finally { await hold([0], false); }
  await page.waitForFunction(() => window.menuAudit.sample().progress === 0);
  await page.waitForTimeout(650);
  assert.ok(await router.isVisible());
  await arrive(city);
  const before = await position();
  await open('020');
  assert.equal(await router.locator('.action').textContent(), '已在此地图');
  await page.keyboard.down('KeyZ');
  await page.waitForTimeout(250);
  assert.equal(await progress(), 0);
  await page.waitForTimeout(550);
  await page.keyboard.up('KeyZ');
  assert.ok(await router.isVisible());
  assert.deepEqual(await position(), before);
  await key('KeyX');
  await ready(city);

  // Approach the weapon shop via the real in00 door. Re-selecting the
  // shared point from inside the shop must lead to the city.
  await page.keyboard.down('ArrowLeft');
  try {
    await page.waitForFunction(() => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) <= -613,
      null, {timeout: 7000});
  } finally { await page.keyboard.up('ArrowLeft'); }
  await page.waitForTimeout(350);
  const [x, y] = await position();
  assert.ok(Math.abs(x + 626) <= 20 && Math.abs(y + 63) <= 50, JSON.stringify({x, y}));
  await key('ArrowUp');
  await ready('200000001', 8000);
  await open('020');
  assert.equal(await router.locator('.place').textContent(), '天空之城');
  await arrive(city);

  await open('020');
  await selectTab('030');
  await chooseSpot(page, '32');
  await enterTower();
  await arrive(corridor);
  await open('031');
  assert.equal(await router.locator('.action').textContent(), '已在此地图');
  await selectTab('030');
  await router.locator('.cursor[data-spot-id="32"]').waitFor({timeout: 3000});
  await router.locator('canvas.marker').waitFor({timeout: 3000});
  await enterTower();
  await router.locator('canvas.marker').waitFor({timeout: 3000});
  assert.equal(await router.locator('.action').textContent(), '已在此地图');
  const paused = await position();
  await key('KeyX');
  await router.waitFor({state: 'hidden', timeout: 4000});
  await ready(corridor);
  assert.deepEqual(await position(), paused);
  await open('031');
  await key('KeyE');
  await place('040');
  await visible();
  await arrive('230000000');
  await open('040');
  await selectTab('020');
  await arrive(city);

  await open('020');
  await selectTab('030');
  await chooseSpot(page, '12');
  await arrive('220020000');
  await open('030', '12');
  assert.equal(await router.locator('.place').textContent(), '玩具工厂<第1工程>第1地区');
  assert.equal(await router.locator('.action').textContent(), '已在此地图');
  await selectTab('020');
  await arrive(city);

  const samples = [];
  for (let round = 0; round <= 10; round++) {
    for (const [id, mapId] of [['031', corridor], ['020', city]]) {
      await open(id === '031' ? '020' : '031');
      await selectTab(id);
      t.diagnostic('round ' + round + ' to ' + mapId);
      await arrive(mapId);
      await page.waitForFunction(() => window.menuAudit.idle(), null, {timeout: 8000});
      const sample = await page.evaluate(() => window.menuAudit.sample());
      assert.deepEqual([sample.producers, sample.scenes, sample.menus, sample.listeners, sample.markers, sample.timers],
        [1, 1, 0, 0, 0, 0]);
      assert.deepEqual([sample.cursors, sample.progress, sample.active, sample.queued, sample.readActive, sample.readQueued],
        [0, 0, 0, 0, 0, 0]);
      const top = await page.evaluate(() => frameStacks.at(-1).at(-1));
      assert.equal(top.subsystemKey, 'adventure-map');
      samples.push({round, mapId, frame: top.frameId, ...sample});
    }
  }
  const depth = await page.evaluate(() => Math.max(...frameStacks.map(s => s.length)));
  assert.equal(depth, 2);
  assert.equal(new Set(samples.map(s => s.frame)).size, samples.length);
  assert.deepEqual(errors, []);
  await mkdir('.work/pages', {recursive: true});
  await writeFile('.work/pages/world-map-openings.json', JSON.stringify(openings, null, 2));
  t.diagnostic(JSON.stringify({opens: openings.length, firstBackgrounds: [...new Set(openings.map(o => o.key))]}));
  await writeFile('.work/pages/world-map-roundtrips.json', JSON.stringify(samples, null, 2));
  for (const mapId of [city, corridor]) {
    const visits = samples.filter(s => s.mapId === mapId);
    assert.ok(visits.every(s => s.refs === visits[0].refs));
    t.diagnostic(JSON.stringify({mapId, depth, warm: visits[0], last: visits.at(-1)}));
  }
});
