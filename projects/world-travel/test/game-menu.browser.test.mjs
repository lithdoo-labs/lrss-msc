import {mapTabs} from '../systems/game-settings/map-router/map-tabs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createGameServer} from '../scripts/test-hub/serve.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {sourceRoot} from '../../shared/avatar-presets/content.mjs';
import {settings} from '../systems/game-settings/settings.mjs';
import {travelControls, chooseSpot} from './travel-controls.mjs';
import {startBehindControls} from '../../../tests/helpers/frame-stacks.mjs';
import {interceptImage, observeMapOpen} from '../../../tests/helpers/menu-observer.mjs';
import {closeTestServer, reloadOffline} from '../../../tests/helpers/reload-offline.mjs';

const names = mapTabs.map(tab => tab.name);
const ids = mapTabs.map(tab => tab.id);

function measure(dialog) {
  const box = el => {
    const {x, y, width, height} = el.getBoundingClientRect();
    return [x, y, width, height];
  };
  const mask = getComputedStyle(dialog, '::backdrop');
  return {box: box(dialog), close: box(dialog.querySelector('header button')),
    radius: getComputedStyle(dialog).borderRadius, mask: mask.backgroundColor, blur: mask.backdropFilter};
}

// Opaque source pixels from the background and one retained spot on each map.
const samples = [
  {background: [51, 136, 255, 255], point: [128, 95]},
  {background: [68, 119, 221, 255], point: [320, 122]},
  {background: [221, 187, 170, 255], point: [322, 75]},
  {background: [136, 187, 187, 255], point: [320, 189]},
  {background: [255, 255, 255, 255], point: [293, 378]},
  {background: [170, 238, 238, 255], point: [240, 212]},
  {background: [170, 187, 102, 255], point: [217, 142]},
];

async function checkMap(router, index, withMarker = false) {
  await router.locator('#' + ids[index] + '[aria-selected=true]').waitFor();
  await router.locator('wt-world-map[data-render-state=ready] canvas[aria-label="' + names[index] + '"]').waitFor();
  await router.locator('.cursor:visible').waitFor({timeout: 6000});
  if (withMarker) await router.locator('canvas.marker').waitFor({timeout: 3000});
  const state = await router.evaluate((dialog, point) => {
    const list = dialog.querySelector('[role=tablist]');
    const box = list.getBoundingClientRect();
    const current = list.querySelector('[aria-selected=true]').getBoundingClientRect();
    const panel = dialog.querySelector('[role=tabpanel]').getBoundingClientRect();
    const maps = dialog.querySelectorAll('[role=tabpanel] wt-world-map');
    const canvases = maps[0].shadowRoot.querySelectorAll('canvas[role=img]');
    const markers = maps[0].shadowRoot.querySelectorAll('canvas.marker');
    const canvas = canvases[0];
    const ctx = canvas.getContext('2d');
    const image = canvas.getBoundingClientRect();
    const scale = Math.min(panel.width / 640, panel.height / canvas.height);
    return {
      names: Array.from(list.children, el => el.textContent),
      rows: new Set(Array.from(list.children, el => el.getBoundingClientRect().top)).size,
      visible: current.left >= box.left - 1 && current.right <= box.right + 1,
      selected: list.querySelectorAll('[aria-selected=true]').length,
      surfaces: [maps.length, canvases.length, markers.length], size: [canvas.width, canvas.height],
      fitted: scale > 0 && Math.abs(image.width - scale * 640) < 1 && Math.abs(image.height - scale * canvas.height) < 1 &&
        Math.abs(image.left + image.right - panel.left - panel.right) < 2 &&
        Math.abs(image.top + image.bottom - panel.top - panel.bottom) < 2 &&
        image.top >= box.bottom && image.bottom <= dialog.querySelector('footer').getBoundingClientRect().top,
      background: [...ctx.getImageData(17, 20, 1, 1).data],
      spot: [...ctx.getImageData(...point, 1, 1).data],
    };
  }, samples[index].point);
  assert.deepEqual(state, {names, rows: 1, visible: true, selected: 1, surfaces: [1, 1, Number(withMarker)], size: [640, ids[index] === 'WorldMap012' ? 469 : 470],
    fitted: true, background: samples[index].background, spot: [2, 5].includes(index) ? [255, 204, 51, 255] : [17, 170, 255, 255]});
}

const progress = router => router.locator('.hold-arc').evaluate(el => el.getAnimations().length);
const holding = router => router.locator('.hold').waitFor({state: 'visible', timeout: 2500});
const reposition = async dialog => {
  await dialog.evaluate(el => document.body.insertBefore(el.getRootNode().host, null));
  assert.ok(await dialog.evaluate(el => el.matches(':modal') && el.matches(':focus-within')));
};

async function checkHoldCancellation(page, router) {
  const key = code => page.keyboard.press(code, {delay: 40});
  const view = router.locator('wt-world-map');
  assert.equal(await router.locator('.progress').count(), 0);
  assert.equal(await router.locator('footer').evaluate(el => getComputedStyle(el).borderTopWidth), '1px');
  assert.equal(await router.locator('.action').textContent(), 'South 长按传送');
  assert.equal(await progress(router), 0);
  for (const reason of ['move', 'tab', 'blur']) {
    await page.keyboard.down('KeyZ');
    try {
      await holding(router);
      assert.equal(await progress(router), 1);
      if (reason === 'move') {
        const start = await view.evaluateHandle(m => m.arc.getAnimations()[0]);
        await key('ArrowUp'); // No upward candidate from 020/0.
        await key('Enter');
        await page.keyboard.down('KeyZ'); // Auto-repeat.
        assert.ok(await start.evaluate(animation => animation.playState === 'running'));
        await start.evaluate(animation => animation.finish());
        await key('ArrowRight');
        await router.locator('.cursor[data-spot-id="35"]').waitFor();
      } else if (reason === 'tab') {
        await key('KeyE');
        await checkMap(router, 1);
      } else {
        await page.evaluate(() => {
          Object.defineProperty(document, 'hasFocus', {configurable: true, value: () => false});
          window.dispatchEvent(new Event('blur'));
        });
        assert.ok(await router.locator('.cursor').isHidden());
        assert.equal(await progress(router), 0);
        await page.evaluate(() => {
          delete document.hasFocus;
          window.dispatchEvent(new Event('focus'));
        });
        await checkMap(router, 0);
      }
      await page.waitForTimeout(650);
      assert.equal(await progress(router), 0);
      assert.ok(await router.locator('.hold').isHidden());
    } finally { await page.keyboard.up('KeyZ'); }
    if (reason === 'move') await chooseSpot(page, '0');
    if (reason === 'tab') { await key('KeyQ'); await checkMap(router, 0); }
  }
  // The image can be ready before the owning Frame accepts its visibility event.
  // Drop just that report and allow the ordinary retry to complete the handshake.
  const host = page.locator('wt-map-router');
  await host.evaluate(el => {
    const send = el.send;
    el.send = function(name, data, ...rest) {
      if (name !== 'map.visibility' || !data.ready) send.call(this, name, data, ...rest);
    };
  });
  await key('KeyE');
  await router.locator('canvas[aria-label="时间停止之湖"]:visible').waitFor();
  assert.ok(await router.locator('.cursor').isHidden());
  await page.keyboard.down('KeyZ');
  try {
    await page.waitForTimeout(150);
    assert.equal(await progress(router), 0);
    await host.evaluate(el => { delete el.send; });
    await checkMap(router, 1);
    await page.waitForTimeout(650);
    assert.equal(await progress(router), 0);
  } finally { await page.keyboard.up('KeyZ'); }
  await key('KeyQ');
  await checkMap(router, 0);
}

async function checkNeighbors(page, router, index, pair) {
  const cursor = router.locator('.cursor:visible');
  for (const id of pair) {
    await chooseSpot(page, id);
    assert.equal(await cursor.count(), 1);
    assert.deepEqual(await cursor.evaluate(el => [el.dataset.spotId, el.offsetWidth,
      getComputedStyle(el).pointerEvents, el.getAttribute('aria-hidden')]), [id, 28, 'none', 'true']);
    for (const [width, height] of [[1000, 720], [375, 270], [375, 760]]) {
      await page.setViewportSize({width, height});
      await router.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      await checkMap(router, index);
      const layout = await router.evaluate(dialog => {
        const box = e => {
          const {x, y, width, height} = e.getBoundingClientRect();
          return [x, y, width, height];
        };
        return [dialog, ...dialog.querySelectorAll('[role=tablist],wt-world-map,footer')].map(box);
      });
      assert.ok(layout.every(([x, y, w, h]) => x >= 0 && y >= 0 && x + w <= width + 1 && y + h <= height + 1));
      if (process.env.WORLD_MAP_SCREENSHOTS) {
        const name = [ids[index], id, width, height].join('-');
        console.log('layout', name, JSON.stringify(layout));
        await page.screenshot({path: resolve(process.env.WORLD_MAP_SCREENSHOTS, name + '.png')});
      }
    }
  }
}

async function install(t, viewport) {
  const server = createGameServer(resolve(sourceRoot, process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island'));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => closeTestServer(server));
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport, hasTouch: true});
  const controls = await travelControls(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await controls.ready('910000000', 300000);
  await page.waitForFunction(() => document.documentElement.dataset.loomrealmOffline === 'confirmed');
  return {page, server, errors, ...controls};
}

async function measureForm(form) {
  await form.locator('ms-avatar[data-render-state=ready]').waitFor({state: 'attached'});
  await form.evaluate(el => Promise.all(el.getAnimations({subtree: true})
    .filter(a => a instanceof CSSTransition).map(a => a.finished)));
  return form.evaluate(measure);
}

async function observeMenus(page) {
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
  return (reset = false) => page.evaluate(({key, reset}) => {
    const scene = document.querySelector('ms-scene-view');
    const avatar = document.querySelector('ms-avatar');
    const music = document.querySelector('ms-audio[group=bgm]');
    if (reset) window.original = {scene, avatar, music};
    return {
      same: scene === window.original.scene && avatar === window.original.avatar &&
        music === window.original.music && music.isConnected,
      mapId: scene._data.mapId,
      position: ['world-x', 'world-y'].map(k => avatar.parentElement.getAttribute(k)),
      menus: document.querySelectorAll('wt-basic-menu,wt-map-router,wt-settings').length,
      saves: window.audit.saves, writes: window.audit.writes, stored: localStorage.getItem(key),
    };
  }, {key: settings.storageKey, reset});
}

test('Travel Start menu, flat map tabs and return to the same field on both sides of the market portal',
  {timeout: 480000}, async t => {
  const {page, errors, ready, button, hold, attachPad} = await install(t, {width: 1000, height: 720});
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
  const blockControls = async () => {
    await hold([8], true);
    try { await page.waitForTimeout(1000); } finally { await hold([8], false); }
    const overlay = page.locator('dialog[data-game-controls-fullscreen-overlay]');
    assert.equal(await overlay.count(), 1);
    assert.equal(await overlay.isVisible(), false);
  };

  await attachPad();
  const snapshot = await observeMenus(page);
  await page.waitForTimeout(200);

  for (const [mapId, speed] of [['910000000', 110], ['200000000', 120]]) {
    const market = mapId === '910000000';
    const checkTab = index => checkMap(router, index, !market && index === 0);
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
    assert.deepEqual(await basic.locator('button').allTextContents(), ['角色配置', '地图导航']);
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
    const size = await measureForm(form);
    t.diagnostic(JSON.stringify({mapId, size}));
    const next = form.locator('section').nth(1).locator('.next');
    await next.click();
    await form.locator('header button').click();
    await resumed();
    await page.waitForFunction(({key, speed}) => JSON.parse(localStorage.getItem(key))?.speed === speed,
      {key: settings.storageKey, speed});

    const baseline = await snapshot(true);
    assert.equal(baseline.mapId, mapId);
    assert.ok(baseline.same);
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
    await hold([0], true);
    try {
      await router.waitFor();
      await page.waitForTimeout(730);
      assert.equal(await router.isVisible(), true);
    } finally { await hold([0], false); }
    await checkTab(0);
    assert.deepEqual(await router.evaluate(measure), size);
    if (process.env.WORLD_MAP_SCREENSHOTS) await page.screenshot({path: resolve(process.env.WORLD_MAP_SCREENSHOTS, mapId + '.png')});
    if (market) {
      await blockControls();
    } else {
      // The position overlay has a browser clock. The paused field must not
      // advance its simulation to produce any of these four positions.
      const clock = () => page.locator('ms-avatar').first().getAttribute('elapsed-ms');
      const elapsed = await clock();
      assert.notEqual(elapsed, null);
      const marker = await router.locator('canvas.marker').elementHandle();
      await page.waitForFunction(el => {
        const transform = new DOMMatrix(el.style.transform);
        const steps = window.audit.markerSteps ??= new Set();
        steps.add([transform.m41, transform.m42].join(','));
        return steps.size >= 4;
      }, marker, {timeout: 5000});
      assert.deepEqual(await page.evaluate(() => [...window.audit.markerSteps].sort()),
        ['118,52', '118,54', '118,56', '118,58']);
      assert.equal(await clock(), elapsed);
      assert.deepEqual(await position(), paused);
      await page.setViewportSize({width: 1000, height: 720});
      await reposition(router);
      await checkTab(0);
      if (process.env.WORLD_MAP_SCREENSHOTS) {
        await page.screenshot({path: resolve(process.env.WORLD_MAP_SCREENSHOTS, 'sky-city.png')});
      }
      await page.setViewportSize({width: 375, height: 270});
      await router.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      await checkTab(0);
      assert.deepEqual(await router.evaluate(measure), size);
    }
    const cursor = router.locator('.cursor');
    await cursor.waitFor({state: 'visible'});
    assert.equal(await cursor.getAttribute('data-spot-id'), '0');
    assert.equal(await cursor.evaluate(el => el.offsetWidth), 28);
    assert.equal(await router.locator('.place').textContent(), '天空之城');
    if (!market) {
      assert.equal(await router.locator('.action').textContent(), '已在此地图');
      await hold([0], true);
      try {
        await page.waitForTimeout(200);
        assert.equal(await progress(router), 0);
        await page.waitForTimeout(500);
        assert.deepEqual(await position(), paused);
      } finally { await hold([0], false); }
    }
    await key('ArrowRight');
    await router.locator('.cursor:not([data-spot-id="0"])').waitFor();
    const chosen = await cursor.getAttribute('data-spot-id');
    await key('KeyE');
    await checkTab(1);
    await key('KeyQ');
    await checkTab(0);
    assert.equal(await cursor.getAttribute('data-spot-id'), chosen);
    assert.deepEqual(await position(), paused);
    await key('Enter');
    await key('ArrowLeft');
    await button(0);
    await checkTab(0);
    const order = ids.map((_, i) => i);
    for (const [bumper, indices] of [[5, [...order.slice(1), 0]], [4, order.toReversed()]]) {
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
    // A DOM move invalidates the in-flight hold even when the same instance
    // is reconnected and immediately repainted from cache.
    await hold([0], true);
    try {
      await holding(router);
      await reposition(router);
      await page.waitForTimeout(750);
      assert.ok(await router.isVisible());
      assert.equal(await progress(router), 0);
    } finally { await hold([0], false); }
    await checkTab(2);
    await key('KeyQ');
    await checkTab(1);
    await chooseSpot(page, '32');
    assert.equal(await router.locator('.action').textContent(), 'South 长按进入子地图');
    await hold([0], true);
    try {
      await holding(router);
      assert.equal(await progress(router), 1);
    } finally { await hold([0], false); }
    await router.locator('.hold').waitFor({state: 'hidden'});
    assert.equal(await progress(router), 0);
    await checkTab(1);
    const evidence = process.env.WORLD_MAP_SCREENSHOTS;
    const mode = market ? 'desktop' : 'compact';
    if (evidence) await page.screenshot({path: resolve(evidence, mode + '-cancelled.png')});
    await hold([0], true);
    try {
      if (evidence) {
        await holding(router);
        await page.waitForTimeout(220);
        await page.screenshot({path: resolve(evidence, mode + '-hold.png')});
      }
      await checkTab(2);
      await page.waitForTimeout(750);
      await checkTab(2);
      assert.equal(await progress(router), 0);
    } finally { await hold([0], false); }
    await key('KeyQ');
    await checkTab(1);
    assert.equal(await cursor.getAttribute('data-spot-id'), '32');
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
    await key('KeyQ');
    await key('KeyQ');
    await checkTab(ids.length - 1);
    if (!market) {
      await page.evaluate(interceptImage, {key: 'curPos/0', mode: 'fail'});
      await key('KeyE');
      await page.waitForFunction(() => window.imageGate.released === 1, null, {timeout: 3000});
      await checkMap(router, 0, false);
      await key('KeyQ');
      await checkTab(ids.length - 1);
    }
    await key('KeyE');
    await checkTab(0);
    await router.locator('header button').click();
    await resumed();
    assert.deepEqual(await snapshot(), baseline);
  }
  const {dialogs, overlaps, frames, depth} = await page.evaluate(() => ({
    depth: Math.max(...window.frameStacks.map(stack => stack.length)),
    dialogs: window.audit.dialogs, overlaps: window.audit.overlaps,
    frames: new Set(window.frameStacks.flat().filter(f => f.subsystemKey === 'game-settings').map(f => f.frameId)).size,
  }));
  const sequence = ['wt-basic-menu', 'wt-settings', 'wt-basic-menu', 'wt-basic-menu', 'wt-map-router', 'wt-basic-menu', 'wt-map-router'];
  assert.deepEqual(dialogs, sequence.concat(sequence));
  assert.deepEqual(overlaps, []);
  assert.equal(frames, dialogs.length);
  assert.equal(depth, 2);
  // Also exercise the reverse order with Controls already on top.
  await hold([8], true);
  const overlay = page.locator('dialog[data-game-controls-fullscreen-overlay][open]');
  try { await overlay.waitFor(); } finally { await hold([8], false); }
  await startBehindControls(page, button, 'adventure-map');
  assert.ok(await overlay.isVisible());
  assert.equal(await page.evaluate(() => window.audit.dialogs.length), frames);
  await key('Escape');
  await overlay.waitFor({state: 'hidden'});
  await resumed();
  assert.deepEqual(errors, []);
});

test('compact offline navigation opens the underwater tab at the boat and preserves a moved cursor',
  {timeout: 360000}, async t => {
  const {page, server, ready, errors} = await install(t, {width: 320, height: 760});
  await reloadOffline(page, server);
  await ready('910000000');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.loomrealmOffline), 'local');
  const router = page.locator('wt-map-router dialog[open]');
  const key = code => page.keyboard.press(code, {delay: 45});
  const open = async () => {
    await key('Enter');
    await page.locator('wt-basic-menu [data-key=map-router]').click();
  };
  await open();
  await checkMap(router, 0); // Free Market has no matching point.
  const size = await router.evaluate(measure);
  await router.locator('#WorldMap040').click();
  await checkMap(router, 3);
  await chooseSpot(page, '14');
  await page.keyboard.down('KeyZ');
  try {
    await holding(router);
    await ready('230030101', 15000);
  } finally { await page.keyboard.up('KeyZ'); }

  await page.evaluate(observeMapOpen);
  await open();
  await checkMap(router, 3, true);
  const requests = await page.evaluate(() => window.finishMapOpen());
  assert.deepEqual(requests, [{selected: ids[3], revision: 0, key: ids[3] + '/base'}]);
  assert.deepEqual(await router.evaluate(measure), size);
  const fit = await router.evaluate(el => {
    const list = el.querySelector('[role=tablist]');
    const footer = el.querySelector('footer');
    return {scrolled: list.scrollLeft > 0, focus: el.getRootNode().activeElement === list,
      footer: footer.scrollWidth <= footer.clientWidth};
  });
  assert.deepEqual(fit, {scrolled: true, focus: true, footer: true});
  const cursor = router.locator('.cursor:visible');
  assert.equal(await cursor.getAttribute('data-spot-id'), '14');
  assert.equal(await router.locator('.place').textContent(), '太公的小船');
  assert.equal(await router.locator('.place').getAttribute('title'), '太公的小船');
  assert.equal(await router.locator('.action').textContent(), '已在此地图');
  const shot = async name => {
    if (process.env.WORLD_MAP_SCREENSHOTS) await page.screenshot({path: resolve(process.env.WORLD_MAP_SCREENSHOTS, name + '.png')});
  };
  await shot('boat-open');
  const marker = router.locator('canvas.marker');
  const markerX = () => marker.evaluate(el => new DOMMatrix(el.style.transform).m41);
  const x = await markerX();
  await chooseSpot(page, '0');
  assert.equal(await markerX(), x);
  await shot('boat-moved');
  await key('KeyE');
  await checkMap(router, 4);
  await key('KeyQ');
  await checkMap(router, 3, true);
  assert.equal(await cursor.getAttribute('data-spot-id'), '0');
  await page.setViewportSize({width: 640, height: 325});
  await reposition(router);
  await checkMap(router, 3, true);
  assert.equal(await cursor.getAttribute('data-spot-id'), '0');
  assert.equal(await markerX(), x);
  await key('KeyX');
  await router.waitFor({state: 'hidden'});
  await ready('230030101');
  assert.deepEqual(errors, []);
  t.diagnostic(JSON.stringify({requests, fit, size, markerX: x}));
});

test('first navigation from the offline Free Market fits portrait and recovers from missing or delayed content',
  {timeout: 360000}, async t => {
  const {page, server, ready, errors} = await install(t, {width: 375, height: 760});
  await reloadOffline(page, server);
  await ready('910000000');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.loomrealmOffline), 'local');
  const basic = page.locator('wt-basic-menu dialog[open]');
  const router = page.locator('wt-map-router dialog[open]');
  const key = code => page.keyboard.press(code, {delay: 45});
  const open = async () => {
    await key('Enter');
    await basic.locator('[data-key=map-router]').click();
    await router.locator('#WorldMap020[aria-selected=true]').waitFor();
  };
  const snapshot = await observeMenus(page);
  const baseline = await snapshot(true);
  assert.ok(baseline.same && !baseline.menus && !baseline.writes);
  let visits = 0;
  const resumed = async () => {
    await page.waitForFunction(() => window.frameStacks.at(-1)?.at(-1)?.subsystemKey === 'adventure-map');
    visits++;
    assert.deepEqual(await snapshot(), baseline);
    const counts = await page.evaluate(() => {
      const frames = window.frameStacks.flat();
      const count = key => new Set(frames.filter(f => f.subsystemKey === key).map(f => f.frameId)).size;
      return {maps: count('adventure-map'), pages: count('game-settings'), overlaps: window.audit.overlaps};
    });
    assert.deepEqual(counts, {maps: visits + 1, pages: 2 * visits, overlaps: []});
  };
  await open();
  const size = await router.evaluate(measure);
  let stackedSize;
  await checkMap(router, 0);
  await checkHoldCancellation(page, router);
  for (let i = 0; i < names.length; i++) {
    if (i) await key('KeyE');
    await checkMap(router, i);
    assert.deepEqual(await router.evaluate(measure), size);
    if (process.env.WORLD_MAP_SCREENSHOTS) await page.screenshot({path: resolve(process.env.WORLD_MAP_SCREENSHOTS, ids[i] + '.png')});
    if (i < 2) await checkNeighbors(page, router, i, i === 0 ? ['0', '36'] : ['39', '40']);
    if (i === 1) {
      await chooseSpot(page, '12');
      const place = router.locator('.place');
      assert.equal(await place.textContent(), '玩具工厂<第1工程>第1地区');
      assert.equal(await place.getAttribute('title'), await place.textContent());
      for (const width of [320, 375]) {
        await page.setViewportSize({width, height: 760});
        const fit = await place.evaluate(el => ({
          available: el.clientWidth, text: el.scrollWidth, overflow: getComputedStyle(el).textOverflow,
          footer: el.parentElement.scrollWidth - el.parentElement.clientWidth,
        }));
        t.diagnostic(JSON.stringify({width, fit}));
        assert.ok(fit.available > 0 && fit.footer <= 0);
        assert.equal(fit.overflow, 'ellipsis');
        if (width === 320) {
          assert.ok(fit.text > fit.available);
          stackedSize = await router.evaluate(measure);
        }
      }
    }
  }
  await key('Escape');
  await resumed();

  // The worker returns a null plan on a rejected content.record (covered in
  // settings-pages). Supply that result at the renderer boundary for one call.
  await page.evaluate(() => {
    const proto = customElements.get('wt-map-router').prototype;
    const receive = proto.receiveRenderData;
    proto.receiveRenderData = function(data) {
      delete proto.receiveRenderData;
      receive.call(this, {...data, plan: null});
    };
  });
  const unavailable = async index => {
    const map = router.locator('wt-world-map[data-render-state=error]');
    await map.getByText(names[index] + ' · 地图暂不可用').waitFor();
    assert.equal(await map.locator('canvas').isVisible(), false);
    await key('KeyZ');
    assert.equal(await progress(router), 0);
    assert.ok(await map.locator('.cursor').isHidden());
  };
  await open();
  await unavailable(0);
  await key('KeyQ');
  await unavailable(ids.length - 1);
  await page.mouse.click(3, 3);
  await resumed();

  await page.evaluate(interceptImage, {mode: 'fail'});
  await open();
  await unavailable(0);
  assert.equal(await page.evaluate(() => window.imageGate.released), 1);
  await key('KeyE');
  await checkMap(router, 1);
  await page.keyboard.down('KeyZ');
  try {
    await holding(router);
    await page.mouse.click(3, 3);
    await page.waitForTimeout(750);
    await resumed();
  } finally { await page.keyboard.up('KeyZ'); }

  await page.evaluate(interceptImage, {mode: 'hold'});
  await open();
  await page.waitForFunction(() => window.imageGate.waiting);
  const pending = await router.locator('wt-world-map[data-render-state=loading]').elementHandle();
  await page.keyboard.down('KeyZ');
  try {
    await page.waitForTimeout(200);
    assert.equal(await progress(router), 0);
    assert.ok(await router.locator('.cursor').isHidden());
  } finally { await page.keyboard.up('KeyZ'); }
  await key('KeyX');
  await resumed();
  assert.equal(await page.evaluate(() => window.imageGate.released), 1);
  // Resolve the old image only after a new navigation has selected another tab.
  await open();
  await checkMap(router, 0);
  for (const code of ['KeyE', 'KeyE', 'KeyE', 'KeyQ']) await key(code);
  await checkMap(router, 2);
  await page.evaluate(() => window.imageGate.resolve());
  assert.deepEqual(await pending.evaluate(el =>
    [el.isConnected, el.dataset.renderState, el.shadowRoot.querySelector('canvas').width,
      el.holdAnimation, el.cursor.getAnimations({subtree: true}).length]), [false, 'idle', 0, null, 0]);
  await checkMap(router, 2);
  assert.equal(await progress(router), 0);
  await key('KeyX');
  await resumed();

  await key('Enter');
  await basic.locator('[data-key=avatar-setting]').click();
  const form = page.locator('wt-settings dialog[open]');
  assert.deepEqual(await measureForm(form), size);
  await page.setViewportSize({width: 320, height: 760});
  assert.deepEqual(await measureForm(form), stackedSize);
  t.diagnostic(JSON.stringify({offline: true, visits, size, stackedSize}));
  assert.deepEqual(errors, []);
});
