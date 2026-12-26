import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createGameServer} from '../scripts/test-hub/serve.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {sourceRoot} from '../../shared/avatar-presets/content.mjs';
import {settings} from '../systems/game-settings/settings.mjs';
import {travelControls} from './travel-controls.mjs';

const names = ['冰峰雪域', '时间停止之湖', '时间塔最底层', '水下世界'];
const ids = ['WorldMap020', 'WorldMap030', 'WorldMap031', 'WorldMap040'];

function measure(dialog) {
  const box = el => {
    const {x, y, width, height} = el.getBoundingClientRect();
    return [x, y, width, height];
  };
  const mask = getComputedStyle(dialog, '::backdrop');
  return {box: box(dialog), close: box(dialog.querySelector('header button')),
    radius: getComputedStyle(dialog).borderRadius, mask: mask.backgroundColor, blur: mask.backdropFilter};
}

test('Travel Start menu, flat map tabs and return to the same field on both sides of the market portal',
  {timeout: 480000}, async t => {
  const server = createGameServer(resolve(sourceRoot, process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island'));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 1000, height: 720}, hasTouch: true});
  const {ready, button, hold, attachPad} = await travelControls(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const basic = page.locator('wt-basic-menu dialog[open]');
  const form = page.locator('wt-settings dialog[open]');
  const router = page.locator('wt-map-router dialog[open]');
  const key = code => page.keyboard.press(code, {delay: 45});
  const resumed = async () => {
    await page.waitForFunction(() => window.frameStacks.at(-1)?.at(-1)?.subsystemKey === 'adventure-map');
    assert.equal(await page.locator('wt-basic-menu,wt-map-router,wt-settings').count(), 0);
  };
  const selected = index => basic.locator('button[aria-pressed=true]').and(basic.locator('button').nth(index)).waitFor();
  const position = () => page.evaluate(() => ['world-x', 'world-y'].map(k =>
    document.querySelector('ms-avatar').parentElement.getAttribute(k)));
  const checkTab = async index => {
    await router.locator('#' + ids[index] + '[aria-selected=true]').waitFor();
    const state = await router.evaluate(dialog => {
      const list = dialog.querySelector('[role=tablist]');
      const box = list.getBoundingClientRect();
      const current = list.querySelector('[aria-selected=true]').getBoundingClientRect();
      return {
        names: Array.from(list.children, el => el.textContent),
        rows: new Set(Array.from(list.children, el => el.getBoundingClientRect().top)).size,
        visible: current.left >= box.left - 1 && current.right <= box.right + 1,
        selected: list.querySelectorAll('[aria-selected=true]').length,
        text: dialog.querySelector('[role=tabpanel]').textContent,
        media: dialog.querySelectorAll('img,canvas').length,
      };
    });
    assert.deepEqual(state, {names, rows: 1, visible: true, selected: 1, text: names[index], media: 0});
  };
  const reposition = async dialog => {
    await dialog.evaluate(el => document.body.insertBefore(el.getRootNode().host, null));
    assert.ok(await dialog.evaluate(el => el.matches(':modal') && el.matches(':focus-within')));
  };
  const blockControls = async () => {
    await hold([8], true);
    try { await page.waitForTimeout(1000); } finally { await hold([8], false); }
    const overlay = page.locator('dialog[data-game-controls-fullscreen-overlay]');
    assert.equal(await overlay.count(), 1);
    assert.equal(await overlay.isVisible(), false);
  };

  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await ready('910000000', 300000);
  await page.waitForFunction(() => document.documentElement.dataset.loomrealmOffline === 'confirmed');
  await attachPad();
  await page.evaluate(storageKey => {
    window.audit = {saves: 0, writes: 0, dialogs: [], overlaps: []};
    const seen = new WeakSet();
    const store = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === storageKey) window.audit.writes++;
      return store.call(this, key, value);
    };
    const prototype = customElements.get('wt-settings').prototype;
    const save = prototype.save;
    prototype.save = function() { window.audit.saves++; return save.call(this); };
    const show = HTMLDialogElement.prototype.showModal;
    HTMLDialogElement.prototype.showModal = function() {
      const host = this.getRootNode().host;
      if (host?.matches('wt-basic-menu,wt-map-router,wt-settings')) {
        const count = document.querySelectorAll('wt-basic-menu,wt-map-router,wt-settings').length;
        if (count !== 1 || document.activeElement?.localName === 'wt-basic-menu') {
          window.audit.overlaps.push([host.localName, count, document.activeElement?.localName]);
        }
        // Moving a connected root with insertBefore can re-show its native
        // dialog. Count distinct instances and cross-check actual Frame IDs.
        if (!seen.has(this)) window.audit.dialogs.push(host.localName);
        seen.add(this);
      }
      return show.call(this);
    };
  }, settings.storageKey);
  await page.waitForTimeout(200);

  for (const [mapId, speed] of [['910000000', 110], ['200000000', 120]]) {
    const market = mapId === '910000000';
    if (!market) {
      await page.keyboard.down('ArrowRight');
      try {
        await page.waitForFunction(() => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) >= 514);
      } finally { await page.keyboard.up('ArrowRight'); }
      await key('ArrowUp');
      await ready(mapId);
      await page.setViewportSize({width: 375, height: 270});
    }
    await button(9);
    await basic.waitFor();
    await selected(0);
    assert.deepEqual(await basic.locator('button').allTextContents(), ['游戏配置', '地图导航']);
    const [left, right] = await basic.locator('button').evaluateAll(buttons => buttons.map(el => el.getBoundingClientRect().toJSON()));
    assert.ok(left.width > 130 && left.height > 100 && left.right < right.left && left.top === right.top);
    assert.ok(Math.abs(left.left + right.right - page.viewportSize().width) < 2);
    assert.ok(Math.abs(left.top + left.bottom - page.viewportSize().height) < 2);
    await button(15);
    await selected(1);
    await key('ArrowRight');
    await selected(1);
    await button(14);
    await selected(0);
    await button(0);
    await form.locator('ms-avatar[data-render-state=ready]').waitFor({state: 'attached'});
    await form.evaluate(el => Promise.all(el.getAnimations({subtree: true})
      .filter(a => a instanceof CSSTransition).map(a => a.finished)));
    const size = await form.evaluate(measure);
    t.diagnostic(JSON.stringify({mapId, size}));
    const next = form.locator('section').nth(1).locator('.next');
    await next.click();
    await form.locator('header button').click();
    await resumed();
    await page.waitForFunction(({key, speed}) => JSON.parse(localStorage.getItem(key))?.speed === speed,
      {key: settings.storageKey, speed});

    const snapshot = () => page.evaluate(key => {
      const scene = document.querySelector('ms-scene-view');
      const avatar = document.querySelector('ms-avatar');
      window.original = window.original ?? {scene, avatar};
      return {same: scene === window.original.scene && avatar === window.original.avatar,
        mapId: scene._data.mapId, saves: window.audit.saves, writes: window.audit.writes, stored: localStorage.getItem(key)};
    }, settings.storageKey);
    await page.evaluate(() => { window.original = null; });
    const baseline = await snapshot();
    assert.equal(baseline.mapId, mapId);
    assert.equal(baseline.saves, market ? 1 : 2);
    assert.equal(baseline.writes, baseline.saves);
    await key('Enter');
    await selected(0);
    if (market) await blockControls();
    await button(1);
    await resumed();
    assert.deepEqual(await snapshot(), baseline);

    await hold([9], true);
    await basic.waitFor();
    const paused = await position();
    await page.waitForTimeout(550);
    await hold([9], false);
    await key('Enter');
    await key('Enter');
    await key('ArrowRight');
    await selected(1);
    await reposition(basic);
    await selected(1);
    await key('KeyZ');
    await router.waitFor();
    await checkTab(0);
    assert.deepEqual(await router.evaluate(measure), size);
    if (market) await blockControls();
    await key('Enter');
    await key('ArrowLeft');
    await button(0);
    await checkTab(0);
    for (const [bumper, indices] of [[5, [1, 2, 3, 0]], [4, [3, 2, 1, 0]]]) {
      for (const i of indices) {
        await button(bumper);
        await checkTab(i);
        assert.deepEqual(await router.evaluate(measure), size);
      }
    }
    for (const i of [3, 1, 0, 2]) {
      const tab = router.getByRole('tab').nth(i);
      if (i % 2) await tab.tap();
      else await tab.click();
      await checkTab(i);
    }
    await reposition(router);
    await checkTab(2);
    await key('KeyQ');
    await checkTab(1);
    await hold([5], true);
    try { await page.waitForTimeout(700); } finally { await hold([5], false); }
    await checkTab(2);
    assert.deepEqual(await position(), paused);
    await button(1);
    await resumed();
    assert.deepEqual(await snapshot(), baseline);

    await key('Enter');
    await selected(0);
    await basic.locator('button').nth(1).dblclick();
    await checkTab(0);
    await key('KeyE');
    await checkTab(1);
    await router.locator('header button').click();
    await resumed();
    assert.deepEqual(await snapshot(), baseline);
  }
  const {dialogs, overlaps, frames} = await page.evaluate(() => ({
    dialogs: window.audit.dialogs, overlaps: window.audit.overlaps,
    frames: new Set(window.frameStacks.flat().filter(f => f.subsystemKey === 'game-settings').map(f => f.frameId)).size,
  }));
  const sequence = ['wt-basic-menu', 'wt-settings', 'wt-basic-menu', 'wt-basic-menu', 'wt-map-router', 'wt-basic-menu', 'wt-map-router'];
  assert.deepEqual(dialogs, sequence.concat(sequence));
  assert.deepEqual(overlaps, []);
  assert.equal(frames, dialogs.length);
  // Also exercise the reverse order with Controls already on top.
  await hold([8], true);
  const overlay = page.locator('dialog[data-game-controls-fullscreen-overlay][open]');
  try { await overlay.waitFor(); } finally { await hold([8], false); }
  await button(9);
  await page.waitForTimeout(200);
  assert.ok(await overlay.isVisible());
  assert.equal(await page.evaluate(() => window.audit.dialogs.length), frames);
  await key('Escape');
  await overlay.waitFor({state: 'hidden'});
  await resumed();
  assert.deepEqual(errors, []);
});
