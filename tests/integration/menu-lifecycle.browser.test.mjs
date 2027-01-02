import {mapTabs} from '../../projects/world-travel/systems/game-settings/map-router/map-tabs.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir, readFile, realpath, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {launchChromium} from '../../src/presentation/components/cms-actor/test/harness.mjs';
import * as travel from '../../projects/world-travel/scripts/test-hub/serve.mjs';
import * as battle from '../../projects/boss-battle/scripts/serve.mjs';
import {inspectStage} from '../../tools/pwa/offline-release.mjs';
import {interceptImage, observeMapOpen, observeMenus} from '../helpers/menu-observer.mjs';
import {observeFrameStacks} from '../helpers/frame-stacks.mjs';
import {closeTestServer, reloadOffline} from '../helpers/reload-offline.mjs';

const products = [
  {name: 'world-travel', server: travel, map: 'adventure-map', form: 'wt-settings'},
  {name: 'boss-battle', server: battle, map: 'boss-map', form: 'bb-settings'},
];

const tabs = mapTabs.map(({id, name}) => [id, name]);
const sample = page => page.evaluate(() => window.menuAudit.sample());
const keyboard = page => code => page.keyboard.press(code, {delay: 45});

// Only the sealed staging files are shared. Each scenario still installs into a fresh browser.
const verifiedStages = new Map();
async function verifyStage(directory, id, prefix, map) {
  const generationText = await readFile(join(directory, 'generation.json'), 'utf8');
  const launchText = await readFile(join(directory, 'installation-launch.json'), 'utf8');
  const key = JSON.stringify([directory, id, prefix, map, generationText, launchText]);
  if (verifiedStages.has(key)) return verifiedStages.get(key);

  const {index, launch, generation} = await inspectStage(directory);
  assert.deepEqual(generation, JSON.parse(generationText));
  assert.deepEqual(launch, JSON.parse(launchText));
  const entry = JSON.parse(index.gameEntryText);
  const keys = ['base', map, 'game-settings'];
  const bindings = keys.map(key => ({key, module: 'subsystems/' + key + '.mjs'}));
  assert.equal(generation.appId, id);
  assert.equal(generation.basePath, prefix);
  assert.deepEqual(entry.initial, {subsystem: 'base', input: map === 'boss-map' ? null : {settings: true}});
  assert.deepEqual(entry.subsystems.map(s => s.key), keys);
  assert.deepEqual(JSON.parse(index.launchManifestText).subsystems, bindings);
  assert.deepEqual(index.executables.map(e => e.logicalModule).sort(), bindings.map(b => b.module).sort());
  verifiedStages.set(key, launch.bundleId);
  return launch.bundleId;
}

async function install(t, {name, server: product, map}) {
  const id = map === 'boss-map' ? 'boss-battle' : 'adventure-island';
  const override = map === 'adventure-map' ? process.env.GAME_STAGING_DIR : undefined;
  const directory = await realpath(override ?? 'projects/' + name + '/dist/staging/' + id);
  const bundleId = await verifyStage(directory, id, product.prefix, map);
  const server = product.createGameServer(directory);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => closeTestServer(server));
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 960, height: 640}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await observeFrameStacks(page);
  await page.goto('http://127.0.0.1:' + server.address().port + product.prefix);
  await ready(page, '910000000', 'confirmed');
  return {page, server, errors, chromium: browser.version(), bundleId};
}

async function ready(page, mapId, mode) {
  await page.waitForFunction(({mapId, mode}) => document.documentElement.dataset.loomrealmOffline === mode &&
    document.querySelector('ms-viewport-frame')?.diagnostics().transition.phase === 'idle' &&
    document.querySelector('ms-avatar')?.dataset.renderState === 'ready' &&
    document.querySelector('ms-scene-view')?._data?.mapId === mapId, {mapId, mode}, {timeout: 120000});
}

// The renderer may attach a dialog before the new top Frame owns input.
function menuDriver(page, form) {
  const key = keyboard(page);
  let expectedPages = 0;
  const activePage = async tag => {
    await page.locator(tag + ' dialog[open]').waitFor({timeout: 6000});
    await page.waitForFunction(expected => {
      const frames = window.frameStacks;
      return frames.at(-1)?.at(-1)?.subsystemKey === 'game-settings' &&
        new Set(frames.map(s => s.at(-1)).filter(f => f?.subsystemKey === 'game-settings')
          .map(f => f.frameId)).size === expected;
    }, ++expectedPages, {timeout: 6000});
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    assert.equal((await sample(page)).listeners, tag === 'wt-map-router' ? 2 : 1);
  };
  return async route => {
    await key('Enter');
    const menu = form === 'wt-settings' ? 'wt-basic-menu' : 'bb-basic-menu';
    await activePage(menu);
    assert.equal(await page.locator(menu + ' [aria-pressed=true]').getAttribute('data-key'), 'avatar-setting');
    if (route === 'cancel') return;
    if (route !== 'avatar-setting') await key('ArrowRight');
    await key('KeyZ');
    if (route === 'map-router') return activePage('wt-map-router');
    await activePage(form);
    const avatar = route === 'avatar-setting';
    assert.equal(await page.locator(form + ' h2').textContent(), avatar ? '角色配置' : 'BOSS 配置');
    if (avatar) {
      await page.locator(form + ' dialog[open] ms-avatar[data-render-state=ready]')
        .waitFor({state: 'attached', timeout: 8000});
    } else {
      assert.equal(await page.locator(form + ' ms-avatar').count(), 0);
    }
    await page.locator(form + ' form').evaluate(el => Promise.all(el.getAnimations({subtree: true})
      .filter(a => a instanceof CSSTransition).map(a => a.finished)));
  };
}

async function painted(page, [id, name]) {
  await page.locator('wt-map-router #' + id + '[aria-selected=true]').waitFor({timeout: 6000});
  await page.locator('wt-world-map[data-render-state=ready] canvas[role=img][aria-label="' + name + '"]')
    .waitFor({timeout: 6000});
}

function assertClosed(state, exited = false) {
  assert.equal(state.producers, exited ? 0 : 1);
  assert.equal(state.scenes, exited ? 0 : 1);
  for (const key of ['avatar', 'scene', 'music']) assert.equal(state[key], !exited, key);
  for (const key of ['menus', 'listeners', 'markers', 'cursors', 'progress', 'timers', 'active', 'queued', 'readActive', 'readQueued']) {
    assert.equal(state[key], 0, key);
  }
  if (exited) assert.equal(state.refs, 0);
}

async function shutdown(page) {
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.waitForFunction(() => !document.querySelector('game-controls-input,ms-scene-view,wt-basic-menu,wt-map-router,wt-settings,bb-basic-menu,bb-settings') &&
    window.menuAudit.idle() && !window.menuAudit.sample().refs, null, {timeout: 10000});
  const exit = await sample(page);
  assertClosed(exit, true);
  return exit;
}

async function record(t, report, samples) {
  t.diagnostic(JSON.stringify(report));
  await mkdir('.work/pages', {recursive: true});
  await writeFile('.work/pages/' + report.name + '-menu.json', JSON.stringify({...report, samples}, null, 2));
}

for (const product of products) {
  const {name, map, form} = product;
  test(name + ' completes 100 installed Start round trips and shuts down with the form open',
    {timeout: 300000}, async t => {
    const {page, errors, chromium, bundleId} = await install(t, product);
    await page.evaluate(observeMenus, form);
    const open = menuDriver(page, form);
    const key = keyboard(page);
    const travel = map === 'adventure-map';
    await page.waitForFunction(() => window.menuAudit.idle());
    const cold = await sample(page);
    assertClosed(cold);
    assert.ok(cold.refs > 0);

    async function roundTrip(route, round) {
      const before = await sample(page);
      await open(route);
      if (route === 'map-router') {
        for (const [i, tab] of tabs.entries()) {
          if (i) await key('KeyE');
          await painted(page, tab);
          await page.locator('wt-world-map .cursor:visible').waitFor({timeout: 6000});
          const {markers, timers, cursors, progress} = await sample(page);
          assert.deepEqual([markers, timers, cursors, progress], [0, 0, 1, 0]);
        }
      }
      const elapsed = await page.evaluate(() => window.menuAudit.elapsed());
      const close = route === 'avatar-setting' || route === 'boss-setting' ? 'Enter' : 'KeyX';
      await page.keyboard.press(close, {delay: round === 1 ? 650 : 45});
      await page.waitForFunction(({map, elapsed}) =>
        window.frameStacks.at(-1)?.at(-1)?.subsystemKey === map &&
        window.menuAudit.elapsed() !== elapsed && window.menuAudit.idle(),
      {map, elapsed}, {timeout: 6000}).catch(async error => {
        t.diagnostic(JSON.stringify({round, route, elapsed, state: await sample(page),
          top: await page.evaluate(() => [window.frameStacks.at(-1)?.at(-1)?.subsystemKey,
            window.menuAudit.elapsed(), document.activeElement.localName]), errors}));
        throw error;
      });
      const current = await sample(page);
      assertClosed(current);
      assert.equal(current.refs, before.refs, name + ' pre-pause refs, round ' + round);
      assert.equal(current.refs, cold.refs, name + ' cold refs, round ' + round);
      return {round, route, beforeRefs: before.refs, ...current};
    }

    // End warm-up on the same route as both measured endpoints.
    const routes = ['avatar-setting', travel ? 'map-router' : 'boss-setting', 'cancel'];
    const warmup = [];
    for (const route of [...routes.slice(1), routes[0]]) warmup.push(await roundTrip(route, 0));
    const baseline = warmup.at(-1);
    const counts = Object.fromEntries(routes.map(key => [key, 0]));
    const samples = [];
    for (let i = 0; i < 100; i++) {
      const route = routes[i % routes.length];
      const current = await roundTrip(route, i + 1);
      for (const metric of ['entries', 'bytes', 'rawEntries', 'rawBytes']) {
        assert.ok(current[metric] <= baseline[metric], name + ' ' + metric + ' grew in round ' + current.round);
      }
      counts[route]++;
      samples.push(current);
    }
    const first = samples[0], last = samples.at(-1);
    assert.equal(first.route, last.route);
    assert.ok(last.entries <= first.entries && last.bytes <= first.bytes);
    const frames = await page.evaluate(map => {
      const stacks = window.frameStacks;
      const unique = key => new Set(stacks.flat().filter(f => f.subsystemKey === key).map(f => f.frameId)).size;
      return {base: unique('base'), map: unique(map), pages: unique('game-settings'),
        depth: Math.max(...stacks.map(s => s.length))};
    }, map);
    const visits = [...warmup, ...samples];
    const pages = visits.length + visits.filter(s => s.route !== 'cancel').length;
    assert.deepEqual(frames, {base: 1, map: 1 + visits.length, pages, depth: 2});
    await open('avatar-setting');
    const exit = await shutdown(page);
    assert.deepEqual(errors, []);
    await record(t, {name, chromium, bundleId, counts, frames, cold, warmup, baseline, first, last, exit}, samples);
  });
}

test('offline Travel keeps the final city marker after rapid reversals and exits while it is moving',
  {timeout: 240000}, async t => {
  const {page, server, errors, chromium, bundleId} = await install(t, products[0]);
  await reloadOffline(page, server);
  await ready(page, '910000000', 'local');
  const key = keyboard(page);
  await page.keyboard.down('ArrowRight');
  try {
    await page.waitForFunction(() => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) >= 514);
  } finally { await page.keyboard.up('ArrowRight'); }
  await key('ArrowUp');
  await ready(page, '200000000', 'local');
  await page.evaluate(observeMenus, 'wt-settings');
  await page.waitForFunction(() => window.menuAudit.idle());
  const cold = await sample(page);
  assertClosed(cold);
  const open = menuDriver(page, 'wt-settings');
  await open('map-router');
  await painted(page, tabs[0]);
  const marker = page.locator('wt-world-map canvas.marker');
  await marker.waitFor();
  const elapsed = await page.evaluate(() => window.menuAudit.elapsed());

  // Hold one decoded result across the entire burst. Count committed Tab
  // changes at the panel, not just key presses or the final selection.
  await page.evaluate(interceptImage, {mode: 'hold', key: 'WorldMap030/base'});
  await key('KeyE');
  await page.waitForFunction(() => window.imageGate.waiting, null, {timeout: 6000});
  assert.equal(await marker.count(), 0);
  const pending = await sample(page);
  assert.deepEqual([pending.timers, pending.progress, pending.cursors], [0, 0, 0]);
  const panel = page.locator('wt-map-router [role=tabpanel]');
  await panel.evaluate(el => {
    window.historyOfTabs = [];
    window.staleCursors = [];
    window.tabObserver = new MutationObserver(records => {
      for (const record of records) window.historyOfTabs.push(record.oldValue);
      const m = el.querySelector('wt-world-map');
      const state = window.menuAudit.sample();
      if (state.progress || state.cursors && (!m.shown || m.data.tab.id !== el.getAttribute('aria-labelledby') ||
        m.cursor.dataset.spotId !== el.getRootNode().host.cursor.spotId)) window.staleCursors.push(state);
    });
    window.tabObserver.observe(el, {attributeOldValue: true, attributeFilter: ['aria-labelledby']});
  });
  const pattern = [1, 1, -1, -1, -1, -1, 1, 1];
  const directions = [-1, ...Array.from({length: 100}, (_, i) => pattern[i % pattern.length])];
  const expected = [];
  let selected = 1;
  for (const step of directions) {
    expected.push(tabs[selected][0]);
    selected = (selected + step + tabs.length) % tabs.length;
    await page.keyboard.press(step > 0 ? 'KeyE' : 'KeyQ', {delay: 12});
  }
  assert.equal(selected, 0);
  await page.waitForFunction(count => window.historyOfTabs.length >= count, expected.length, {timeout: 6000});
  const observed = await page.evaluate(() => {
    window.tabObserver.disconnect();
    return window.historyOfTabs;
  });
  assert.deepEqual(observed, expected);
  assert.deepEqual(await page.evaluate(() => window.staleCursors), []);
  await painted(page, tabs[0]);
  await marker.waitFor();
  const city = page.locator('wt-world-map .cursor[data-spot-id="0"]:visible');
  await city.waitFor({timeout: 6000});
  const canvas = page.locator('wt-world-map canvas[role=img]');
  const bitmap = await canvas.evaluate(el => el.toDataURL());
  assert.equal(await page.evaluate(() => window.imageGate.released), 1);
  const first = await sample(page);
  await page.evaluate(() => window.imageGate.resolve());
  await page.waitForFunction(ticks => window.menuAudit.sample().ticks >= ticks + 4 && window.menuAudit.idle(),
    first.ticks, {timeout: 6000});
  await painted(page, tabs[0]);
  assert.ok(await canvas.evaluate((el, bitmap) => el.toDataURL() === bitmap, bitmap));
  const position = await marker.evaluate(el => {
    const transform = new DOMMatrix(el.style.transform);
    return [transform.m41, transform.m42];
  });
  assert.equal(position[0], 118);
  assert.ok([52, 54, 56, 58].includes(position[1]));
  const last = await sample(page);
  assert.ok(await city.isVisible());
  assert.deepEqual([first.cursors, first.progress, last.cursors, last.progress], [1, 0, 1, 0]);
  assert.deepEqual([last.markers, last.timers, last.listeners, last.refs], [1, 1, 2, cold.refs]);
  assert.equal(await page.evaluate(() => window.menuAudit.elapsed()), elapsed);
  const depth = await page.evaluate(() => Math.max(...window.frameStacks.map(stack => stack.length)));
  assert.equal(depth, 2);
  const exit = await shutdown(page);
  await page.waitForTimeout(800);
  const late = await sample(page);
  assertClosed(late, true);
  assert.equal(late.ticks, exit.ticks);
  assert.deepEqual(errors, []);
  const samples = observed.map((from, i) => ({from, to: observed[i + 1] ?? tabs[selected][0], direction: directions[i]}));
  await record(t, {name: 'world-map-stress', chromium, bundleId, depth, cold, switches: samples.length,
    position, first, last, exit, late}, samples);
});

test('a delayed initial Toy City background cannot replace a manual selection after refocus',
  {timeout: 200000}, async t => {
  const {page, server, errors, chromium, bundleId} = await install(t, products[0]);
  await reloadOffline(page, server);
  await ready(page, '910000000', 'local');
  await page.evaluate(observeMenus, 'wt-settings');
  const open = menuDriver(page, 'wt-settings');
  const key = keyboard(page);
  await open('map-router');
  await painted(page, tabs[0]);
  await key('KeyE');
  await painted(page, tabs[1]);
  const cursor = page.locator('wt-world-map .cursor:visible');
  await cursor.waitFor({timeout: 6000});
  await page.keyboard.down('KeyZ');
  try {
    await page.waitForFunction(() => window.menuAudit.sample().progress === 1);
    await ready(page, '220000000', 'local');
  } finally { await page.keyboard.up('KeyZ'); }
  await page.waitForFunction(() => window.menuAudit.idle());
  const cold = await sample(page);
  await page.evaluate(observeMapOpen);
  await page.evaluate(interceptImage, {mode: 'hold', key: 'WorldMap030/base'});
  await open('map-router');
  await page.waitForFunction(() => window.imageGate.waiting, null, {timeout: 6000});
  const requests = await page.evaluate(() => window.finishMapOpen());
  assert.deepEqual(requests, [{selected: tabs[1][0], revision: 0, key: 'WorldMap030/base'}]);
  const pending = await sample(page);
  assert.ok(pending.refs > cold.refs);
  assert.deepEqual([pending.cursors, pending.markers, pending.timers, pending.progress], [0, 0, 0, 0]);
  await key('KeyE');
  await painted(page, tabs[2]);
  await cursor.waitFor({timeout: 6000});
  assert.equal(await page.evaluate(() => window.imageGate.released), 1);
  const canvas = page.locator('wt-world-map canvas[role=img]');
  const bitmap = await canvas.evaluate(el => el.toDataURL());
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', {configurable: true, value: () => false});
    window.dispatchEvent(new Event('blur'));
    window.imageGate.resolve();
  });
  await cursor.waitFor({state: 'hidden', timeout: 3000});
  await page.evaluate(() => {
    delete document.hasFocus;
    window.dispatchEvent(new Event('focus'));
  });
  await painted(page, tabs[2]);
  await cursor.waitFor({timeout: 6000});
  await page.waitForFunction(() => window.menuAudit.idle());
  assert.equal(await page.locator('wt-map-router').evaluate(m => m.revision), 1);
  assert.ok(await canvas.evaluate((el, bitmap) => el.toDataURL() === bitmap, bitmap));
  const late = await sample(page);
  assert.deepEqual([late.cursors, late.markers, late.timers, late.progress, late.refs], [1, 0, 0, 0, cold.refs]);
  const exit = await shutdown(page);
  assert.deepEqual(errors, []);
  await record(t, {name: 'world-map-location', chromium, bundleId, requests, cold, pending, late, exit});
});

test('Travel pagehide releases a pending map before a delayed background returns',
  {timeout: 180000}, async t => {
  const {page, errors, chromium, bundleId} = await install(t, products[0]);
  await page.evaluate(observeMenus, 'wt-settings');
  await page.waitForFunction(() => window.menuAudit.idle());
  const cold = await sample(page);
  assertClosed(cold);
  await page.evaluate(interceptImage, {mode: 'hold'});
  const open = menuDriver(page, 'wt-settings');
  await open('map-router');
  await page.waitForFunction(() => window.imageGate.waiting, null, {timeout: 6000});
  const view = await page.locator('wt-world-map[data-render-state=loading]').elementHandle();
  const pending = await sample(page);
  assert.ok(pending.refs > cold.refs);
  assert.equal(pending.listeners, 2);
  assert.deepEqual([pending.cursors, pending.progress], [0, 0]);
  const exit = await shutdown(page);
  assert.equal(await page.evaluate(() => window.imageGate.released), 1);
  await page.evaluate(async () => {
    window.imageGate.resolve();
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  assert.deepEqual(await view.evaluate(el => [el.isConnected, el.dataset.renderState,
    el.shadowRoot.querySelector('canvas[role=img]').width, el.shadowRoot.querySelectorAll('.marker').length]),
  [false, 'idle', 0, 0]);
  const late = await sample(page);
  assertClosed(late, true);
  assert.equal(late.ticks, 0);
  assert.deepEqual(errors, []);
  await record(t, {name: 'world-map-pending', chromium, bundleId, cold, pending, exit, late});
});
test('World Travel pagehide cancels an active hold and a transfer before publication',
  {timeout: 200000}, async t => {
    const {page, server, errors, chromium, bundleId} = await install(t, products[0]);
    const phases = [];
    for (const phase of ['hold', 'cover']) {
      if (phase === 'cover') {
        await reloadOffline(page, server);
        await ready(page, '910000000', 'local');
      }
      await page.evaluate(observeMenus, 'wt-settings');
      await menuDriver(page, 'wt-settings')('map-router');
      await page.locator('wt-world-map .cursor:visible').waitFor({timeout: 6000});
      const map = await page.locator('wt-world-map').elementHandle();
      assert.equal((await sample(page)).progress, 0);
      await page.keyboard.down('KeyZ');
      await page.waitForFunction(() => window.menuAudit.sample().progress === 1, null, {timeout: 3000});
      if (phase === 'cover') {
        await page.waitForFunction(() => document.querySelector('ms-viewport-frame')
          ?.diagnostics().transition.phase === 'cover', null, {timeout: 5000});
        assert.equal((await sample(page)).progress, 0);
      }
      assert.equal(await page.evaluate(() => document.querySelector('ms-scene-view')._data.mapId), '910000000');
      const exit = await shutdown(page);
      await page.keyboard.up('KeyZ');
      await page.waitForTimeout(750);
      assert.deepEqual(await map.evaluate(view => [view.isConnected, view.holdAnimation,
        view.cursor.getAnimations({subtree: true}).length, view.arc.getAnimations().length]), [false, null, 0, 0]);
      const late = await sample(page);
      assertClosed(late, true);
      phases.push({phase, exit, late});
    }
    assert.deepEqual(errors, []);
    await record(t, {name: 'world-map-travel-exit', chromium, bundleId, phases});
  });
