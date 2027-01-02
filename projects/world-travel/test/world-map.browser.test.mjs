import {fieldIds} from '../scripts/m11/scope.mjs';
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {packPath} from '../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {decodePng} from '../../../src/presentation/components/ms-field/test/png-decode.mjs';
import {loadRelease} from '../../../tools/pwa/offline-release.mjs';
import {productScope} from '../../../tools/pwa/product-scope.mjs';
import {mapTabs} from '../systems/game-settings/map-router/map-tabs.mjs';
import {mapRouterPage} from '../systems/game-settings/map-router/page.mjs';
import {positionMarker} from '../systems/game-settings/map-router/world-map-layout.mjs';
import {verifyFrames} from './world-map-frames.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
let browser, script, plan, resources, bundleId, fields;

before(async () => {
  const stage = resolve(root, process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island');
  const read = path => readFile(join(stage, path));
  const {index, launch} = await loadRelease({read, appId: 'adventure-island', basePath: productScope('world-travel')});
  bundleId = launch.bundleId;
  fields = index.content.filter(e => e.namespace === 'struct.AdventureFieldPlan' && e.key !== 'bootstrap')
    .map(e => e.key.slice(3));
  resources = [];
  for (const entry of index.content) {
    if (!['struct.AdventureWorldMapPlan', 'resource.WorldMap'].includes(entry.namespace)) continue;
    const pack = await read(packPath(entry.pack));
    const bytes = pack.subarray(entry.offset, entry.offset + entry.size);
    if (entry.kind === 'record') plan = JSON.parse(bytes);
    else resources.push({...entry, body: bytes.toString('base64'), encoding: 'base64'});
  }
  verifyFrames({plan, resources});
  // WM3 mounts the component independently of the shipped Settings bundle.
  const bundle = await build({
    stdin: {resolveDir: root, contents: `
      import './systems/game-settings/map-router/world-map.browser.mjs';
      export {getRenderResourceService} from '../../src/presentation/resources/render-resource-service.mjs';
    `},
    platform: 'browser', format: 'iife', globalName: 'harness', bundle: true, write: false,
  });
  script = bundle.outputFiles[0].text;
  browser = await launchChromium();
});
after(async () => browser?.close());

async function mount(t, deviceScaleFactor = 1, freeze = false) {
  const page = await browser.newPage({viewport: {width: 640, height: 470}, deviceScaleFactor});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.setContent('<style>body{margin:0}main{width:100vw;height:100vh}</style><main></main>');
  if (freeze) {
    await page.clock.install({time: new Date('2025-01-01T00:00:00Z')});
    await page.clock.pauseAt(new Date('2025-01-01T00:00:10Z'));
  }
  await page.addScriptTag({content: script});
  await page.evaluate(({plan, resources, tabs}) => {
    const client = {
      async resource(db, namespace, key, contentVersion) {
        const entry = resources.find(e => e.databasePath === db && e.namespace === namespace &&
          e.key === key && e.contentVersion === contentVersion);
        return {mime: entry.mime, contentVersion, bytes: Uint8Array.fromBase64(entry.body)};
      },
    };
    const view = document.createElement('wt-world-map');
    const host = document.querySelector('main');
    const pool = harness.getRenderResourceService(client);
    const keys = new WeakMap();
    const draws = [], leases = [], gates = [];
    const acquire = pool.acquire.bind(pool);
    pool.acquire = (resource, options) => {
      const lease = acquire(resource, options);
      const log = {key: resource.key, releases: 0};
      leases.push(log);
      // A decoded result can still arrive after the view released its lease.
      const gate = gates.find(g => !g.claimed && g.key === resource.key);
      if (gate) gate.claimed = true;
      return {
        ready: lease.ready.then(async bitmap => {
          keys.set(bitmap, resource.key);
          if (gate) {
            gate.waiting = true;
            await gate.promise;
          }
          return bitmap;
        }),
        release() { log.releases++; lease.release(); },
      };
    };
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function(bitmap, ...args) {
      // The overlay is populated before it is attached to the surface.
      if (keys.has(bitmap)) draws.push([keys.get(bitmap), ...args]);
      return draw.call(this, bitmap, ...args);
    };
    // Track short frame timers separately from the resource cache's idle sweeps.
    const timers = new Set();
    const schedule = window.setTimeout, cancel = window.clearTimeout;
    window.setTimeout = (callback, ms, ...args) => {
      if (!(ms > 0 && ms <= 180)) return schedule(callback, ms, ...args);
      const id = schedule(() => {
        timers.delete(id);
        wm.ticks++;
        callback(...args);
      }, ms);
      timers.add(id);
      return id;
    };
    window.clearTimeout = id => { timers.delete(id); cancel(id); };
    function select(i, delay, mapId) {
      const tab = tabs[i];
      if (delay) gates.push({key: delay, ...Promise.withResolvers()});
      view.receiveRenderData({tab, region: plan.regions[tab.id], mapImage: plan.mapImage, curPos: plan.curPos, mapId});
    }
    window.wm = {view, host, client, draws, leases, gates, select, timers, ticks: 0, stats: () => pool.diagnostics()};
    view.receiveRenderContext({resources: client});
    host.append(view);
  }, {plan, resources, tabs: mapTabs});
  return page;
}

const settled = (page, state = 'ready') => page.waitForFunction(
  state => wm.view.dataset.renderState === state, state, {timeout: 5000});

async function assertReleased(page) {
  await page.waitForFunction(() => {
    const {active, queued, reads} = wm.stats();
    return active + queued + reads.active + reads.queued === 0;
  }, null, {timeout: 3000});
  const {releases, stats} = await page.evaluate(() => ({
    releases: wm.leases.map(l => l.releases), stats: wm.stats(),
  }));
  assert.ok(releases.length && releases.every(count => count === 1));
  assert.equal(stats.refs + stats.active + stats.queued + stats.reads.active + stats.reads.queued, 0);
}

test('draws all installed backgrounds and exactly the retained points, in source order', async t => {
  const page = await mount(t);
  t.diagnostic(JSON.stringify({chromium: browser.version(), bundleId}));
  const images = new Map(resources.map(e => [e.key, decodePng(Buffer.from(e.body, 'base64'))]));
  const removed = {WorldMap020: [565, 330], WorldMap031: [318, 271], WorldMap040: [173, 413]};
  for (const [i, tab] of mapTabs.entries()) {
    const {spots, background} = plan.regions[tab.id];
    const baseKey = background.resource.key;
    const expected = [[baseKey, 0, 0]];
    const samples = [];
    function sample(key, x, y, sourceX = x, sourceY = y) {
      const {rgba, width} = images.get(key);
      const offset = 4 * (sourceY * width + sourceX);
      assert.equal(rgba[offset + 3], 255);
      samples.push({x, y, pixel: [...rgba.subarray(offset, offset + 4)]});
    }
    sample(baseKey, 17, 20);
    sample(baseKey, 312, 448);
    if (removed[tab.id]) sample(baseKey, ...removed[tab.id]);
    for (const {type, position: [dx, dy]} of spots) {
      const {resource, origin, width, height} = plan.mapImage[type];
      const x = background.origin[0] + dx - origin[0], y = background.origin[1] + dy - origin[1];
      expected.push([resource.key, x, y, width, height]);
      const u = Math.floor(width / 2), v = Math.floor(height / 2);
      sample(resource.key, x + u, y + v, u, v);
    }
    await page.evaluate(i => { wm.draws.length = wm.leases.length = 0; wm.select(i); }, i);
    await settled(page);
    const actual = await page.evaluate(samples => {
      const [canvas] = wm.view.shadowRoot.querySelectorAll('canvas');
      const ctx = canvas.getContext('2d');
      return {
        size: [canvas.width, canvas.height], label: canvas.getAttribute('aria-label'),
        draws: wm.draws, leases: wm.leases.map(l => l.key),
        pixels: samples.map(({x, y}) => [...ctx.getImageData(x, y, 1, 1).data]),
      };
    }, samples);
    assert.deepEqual(actual.size, [background.width, background.height]);
    assert.equal(actual.label, tab.name);
    assert.equal(actual.draws.length, spots.length + 1);
    assert.deepEqual(actual.draws, expected);
    assert.deepEqual(actual.leases.sort(), [...new Set(expected.map(row => row[0]))].sort());
    assert.deepEqual(actual.pixels, samples.map(s => s.pixel));
    await assertReleased(page);
    t.diagnostic(JSON.stringify({id: tab.id, spots: spots.length, samples: samples.length, leases: actual.leases.length}));
  }
  assert.equal(await page.evaluate(() => wm.stats().decodes), resources.length - 1);
});

for (const dpr of [1, 2]) {
  test('fits hidden, portrait and landscape containers without re-decoding at DPR ' + dpr, async t => {
    const page = await mount(t, dpr);
    await page.evaluate(() => { wm.host.hidden = true; wm.select(0); });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    assert.equal(await page.evaluate(() => wm.leases.length), 0);
    await page.evaluate(() => { wm.host.hidden = false; });
    await settled(page);
    const before = await page.evaluate(() => [wm.stats().decodes, wm.leases.length, wm.draws.length]);
    for (const [width, height] of [[640, 470], [351, 121], [255, 380], [434, 325], [800, 600]]) {
      await page.setViewportSize({width, height});
      const scale = Math.min(width / 640, height / 470);
      const expected = [(width - scale * 640) / 2, (height - scale * 470) / 2, scale * 640, scale * 470];
      await page.waitForFunction(target => {
        const box = wm.view.shadowRoot.querySelector('canvas').getBoundingClientRect();
        return [box.left, box.top, box.width, box.height].every((n, i) => Math.abs(n - target[i]) <= 1);
      }, expected, {timeout: 3000});
      const actual = await page.evaluate(() => {
        const [canvas] = wm.view.shadowRoot.querySelectorAll('canvas');
        const box = canvas.getBoundingClientRect();
        return {ratio: box.width / box.height, dpr: devicePixelRatio, size: [canvas.width, canvas.height],
          count: wm.view.shadowRoot.querySelectorAll('canvas').length};
      });
      assert.ok(Math.abs(actual.ratio - 640 / 470) < 0.00001);
      assert.deepEqual(actual.size, [640, 470]);
      assert.equal(actual.dpr, dpr);
      assert.equal(actual.count, 1);
    }
    assert.deepEqual(await page.evaluate(() => [wm.stats().decodes, wm.leases.length, wm.draws.length]), before);
    await assertReleased(page);
  });
}

async function hold(page, index, key) {
  await page.evaluate(([index, key]) => wm.select(index, key), [index, key]);
  await page.waitForFunction(() => wm.gates.at(-1).waiting, null, {timeout: 5000});
  assert.equal(await page.evaluate(() => wm.view.dataset.renderState), 'loading');
}

test('A → B → A ignores a late success and a late error, including the earlier A', async t => {
  const page = await mount(t);
  await hold(page, 0, 'WorldMap020/base');
  await hold(page, 1, 'WorldMap030/base');
  await page.evaluate(() => wm.select(0));
  await settled(page);
  await page.evaluate(async () => {
    wm.gates[1].reject(new Error('late B'));
    wm.gates[0].resolve();
    await new Promise(done => requestAnimationFrame(done));
  });
  assert.deepEqual(await page.evaluate(() => [wm.view.dataset.renderState, wm.draws.length, wm.draws[0][0]]),
    ['ready', 39, 'WorldMap020/base']);
  await assertReleased(page);
});

test('a failed icon or background clears the previous map and permits retry', async t => {
  const page = await mount(t);
  await page.evaluate(() => wm.select(1));
  await settled(page);
  for (const key of ['mapImage/1', 'WorldMap031/base']) {
    await hold(page, 2, key);
    assert.equal(await page.locator('canvas').isVisible(), false);
    await page.evaluate(() => wm.gates.at(-1).reject(new Error('unavailable')));
    await settled(page, 'error');
    assert.equal(await page.locator('canvas').isVisible(), false);
    assert.ok(await page.getByText('时间塔最底层 · 地图暂不可用', {exact: true}).isVisible());
    await assertReleased(page);
    await page.evaluate(() => wm.select(2));
    await settled(page);
    assert.equal(await page.locator('canvas').getAttribute('aria-label'), '时间塔最底层');
  }
  await assertReleased(page);
});

test('disconnect releases pending work and reconnect restores only the selected map', async t => {
  const page = await mount(t);
  await hold(page, 3, 'WorldMap040/base');
  await page.evaluate(() => wm.view.remove());
  await assertReleased(page);
  await page.evaluate(() => wm.host.append(wm.view));
  await settled(page);
  await page.evaluate(async () => {
    wm.gates[0].resolve();
    await new Promise(done => requestAnimationFrame(done));
  });
  assert.deepEqual(await page.evaluate(() => [wm.draws[0][0], wm.draws.length]), ['WorldMap040/base', 23]);
  await page.evaluate(() => wm.view.remove());
  await assertReleased(page);
});

test('all installed cursors stay centered at every scale without repainting or restarting the marker', async t => {
  const page = await mount(t, 2);
  for (const [i, tab] of mapTabs.entries()) {
    const {spots, background} = plan.regions[tab.id];
    await page.evaluate(([i, id]) => wm.select(i, null, id), [i, spots[0].mapIds[0]]);
    await markerReady(page);
    for (const [width, height] of [[640, 470], [1000, 720], [375, 760], [375, 270]]) {
      await page.setViewportSize({width, height});
      const scale = Math.min(width / 640, height / background.height);
      await page.waitForFunction(s => Math.abs(wm.view.canvas.getBoundingClientRect().width - 640 * s) < 1, scale);
      const sample = await page.evaluate(() => {
        const {view, draws, leases, timers} = wm;
        const {cursor, marker} = view;
        const counts = () => [draws.length, leases.length, wm.stats().decodes, timers.size];
        const before = counts(), timer = marker.timer;
        const points = view.data.region.spots.map(spot => {
          view.selectSpot(spot.id);
          view.selectSpot(spot.id);
          const rect = cursor.getBoundingClientRect();
          return [cursor.dataset.spotId, rect.x + rect.width / 2, rect.y + rect.height / 2,
            rect.width, rect.height, cursor.offsetWidth, getComputedStyle(cursor).borderTopWidth];
        });
        return {before, after: counts(), points, sameMarker: marker === view.marker && timer === marker.timer};
      });
      assert.deepEqual(sample.after, sample.before);
      assert.equal(sample.before[3], 1);
      assert.ok(sample.sameMarker);
      let compact = 0;
      for (const [j, spot] of spots.entries()) {
        const [id, x, y, w, h, size, border] = sample.points[j];
        const [sx, sy] = spot.position;
        const dense = spots.some(p => p.id !== spot.id && Math.hypot(sx - p.position[0], sy - p.position[1]) < 30);
        if (dense) compact++;
        assert.deepEqual([id, size, border], [spot.id, dense ? 28 : 32, '4px']);
        assert.ok(Math.abs(x - (width / 2 + scale * (background.origin[0] + sx - 320))) <= 1);
        assert.ok(Math.abs(y - (height / 2 + scale * (background.origin[1] + sy - background.height / 2))) <= 1);
        assert.ok(Math.abs(w - size * scale) < 1 && Math.abs(h - w) < 1);
      }
      assert.equal(compact, [6, 43, 0, 0, 80, 0, 29][i]);
    }
  }
  await assertReleased(page);
});

test('only the glow pulses and it stops with reduced motion, hiding or detachment', async t => {
  const page = await mount(t);
  await page.evaluate(() => wm.select(0));
  await settled(page);
  const state = await page.evaluate(() => {
    const {view} = wm, {cursor, data} = view;
    const choose = spots => {
      data.region = {...data.region, spots};
      view.selectSpot('7');
      return cursor.offsetWidth;
    };
    const spot = {id: '7', position: [0, 0]};
    const sizes = [choose([]), choose([spot]), choose([spot, {id:'9', position:[18, 24]}]),
      choose([spot, {id:'9', position:[18, 23]}])];
    const [pulse] = cursor.getAnimations({subtree:true});
    pulse.pause();
    const samples = [0, 600, 1200].map(ms => {
      pulse.currentTime = ms;
      const {x, y, width, height} = cursor.getBoundingClientRect();
      return [Number(getComputedStyle(cursor, '::before').opacity), x, y, width, height];
    });
    return {sizes, samples, period: pulse.effect.getTiming().duration};
  });
  assert.deepEqual(state.sizes, [0, 32, 32, 28]);
  assert.equal(state.period, 1200);
  const [low, high, end] = state.samples;
  assert.ok(low[0] < high[0]);
  assert.deepEqual(low.slice(1), high.slice(1));
  assert.deepEqual(low, end);
  const active = () => page.evaluate(() => wm.view.cursor.getAnimations({subtree:true}).length);
  await page.emulateMedia({reducedMotion: 'reduce'});
  assert.equal(await active(), 0);
  assert.ok(await page.locator('.cursor').isVisible());
  await page.emulateMedia({reducedMotion: 'no-preference'});
  assert.equal(await active(), 1);
  await page.evaluate(() => wm.view.selectSpot('invalid'));
  assert.equal(await active(), 0);
  await page.evaluate(() => { wm.view.selectSpot('7'); wm.view.visible(false); });
  assert.equal(await active(), 0);
  await page.evaluate(() => wm.view.update());
  assert.equal(await active(), 1);
  await page.evaluate(() => wm.view.remove());
  assert.equal(await active(), 0);
  await assertReleased(page);
});

test('both hold rings fill clockwise from twelve and remain centered above the player marker', async t => {
  const page = await mount(t, 2);
  for (const [i, mapId, diameter] of [[0, '200000001', 38], [2, '910000000', 42]]) {
    await page.evaluate(([i, id]) => wm.select(i, null, id), [i, mapId]);
    await settled(page);
    if (i === 0) await markerReady(page);
    const geometry = await page.evaluate(() => {
      const {view} = wm;
      view.selectSpot('0');
      view.animateHold(600);
      const arc = view.shadowRoot.querySelector('.hold-arc');
      const [animation] = arc.getAnimations();
      animation.pause();
      const svg = arc.ownerSVGElement, rect = svg.getBoundingClientRect(), ring = view.cursor.getBoundingClientRect();
      return {gap: (rect.width - ring.width) / 2 - 4, center: [rect.x - ring.x, rect.y - ring.y],
        size: [rect.width, rect.height], stroke: getComputedStyle(arc).strokeWidth,
        hidden: svg.getAttribute('aria-hidden'), pointer: getComputedStyle(arc).pointerEvents,
        animations: view.cursor.getAnimations({subtree: true}).length};
    });
    assert.deepEqual(geometry, {gap: 1, center: [-5, -5], size: [diameter, diameter],
      stroke: '4px', hidden: 'true', pointer: 'none', animations: 1});
    for (const ms of [0, 150, 300, 450, 600]) {
      const offset = await page.evaluate(ms => {
        const arc = wm.view.shadowRoot.querySelector('.hold-arc');
        arc.getAnimations()[0].currentTime = ms;
        return parseFloat(getComputedStyle(arc).strokeDashoffset);
      }, ms);
      assert.equal(offset, 100 - ms / 6);
      const file = 'ring-' + diameter + '-' + ms + '.png';
      const path = process.env.WORLD_MAP_SCREENSHOTS && join(process.env.WORLD_MAP_SCREENSHOTS, file);
      const {width, height, rgba} = decodePng(await page.locator('.hold').screenshot({path}));
      assert.deepEqual([width, height], [2 * diameter, 2 * diameter]);
      // Include the join at twelve o'clock for both the empty and complete ring.
      const endpoint = ms === 0 || ms === 600;
      for (let angle = endpoint ? 0 : 5; angle < 360; angle += endpoint ? 1 : 10) {
        const a = angle * Math.PI / 180;
        const x = Math.floor(diameter + (diameter - 4) * Math.sin(a));
        const y = Math.floor(diameter - (diameter - 4) * Math.cos(a));
        const start = (y * width + x) * 4;
        const expected = angle < ms * 360 / 600 ? [116, 230, 201] : [53, 33, 13];
        assert.deepEqual([...rgba.subarray(start, start + 3)], expected, file + ' at ' + angle);
      }
    }
    await page.evaluate(() => wm.view.animateHold(0));
    assert.equal(await page.locator('.hold').isVisible(), false);
  }
  await assertReleased(page);
});

test('hold animation follows the event duration, survives resize and is discarded on invalidation', async t => {
  const page = await mount(t);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.evaluate(() => wm.select(0));
  await settled(page);
  const clear = async () => {
    assert.deepEqual(await page.evaluate(() => {
      const {view} = wm;
      return [view.holdAnimation, view.cursor.classList.contains('holding'), view.arc.getAnimations().length];
    }), [null, false, 0]);
  };
  await page.evaluate(() => wm.view.animateHold(400));
  await clear();
  const initial = await page.evaluate(() => {
    const {view, draws, leases} = wm;
    const before = [draws.length, leases.length];
    view.selectSpot('0');
    view.animateHold(400);
    wm.animation = view.arc.getAnimations()[0];
    wm.animation.pause();
    wm.animation.currentTime = 100;
    view.selectSpot('0');
    view.animateHold(600);
    return {before, duration: view.holdAnimation.effect.getTiming().duration};
  });
  assert.equal(initial.duration, 400);
  await page.setViewportSize({width: 320, height: 470});
  await page.waitForFunction(() => wm.view.canvas.getBoundingClientRect().width === 320);
  const resized = await page.evaluate(() => {
    const {view, draws, leases, animation} = wm;
    return [animation === view.holdAnimation, view.arc.getAnimations().length,
      parseFloat(getComputedStyle(view.arc).strokeDashoffset), view.arc.ownerSVGElement.getBoundingClientRect().width,
      [draws.length, leases.length]];
  });
  assert.deepEqual(resized, [true, 1, 75, 19, initial.before]);
  await page.evaluate(() => wm.view.selectSpot('36'));
  await clear();
  await page.evaluate(() => {
    wm.view.animateHold(400);
    wm.host.hidden = true;
  });
  await page.waitForFunction(() => !wm.view.shown);
  await clear();
  await page.evaluate(() => { wm.host.hidden = false; });
  await page.waitForFunction(() => wm.view.shown);
  await clear();
  await page.evaluate(() => {
    wm.view.animateHold(400);
    Object.defineProperty(document, 'hidden', {value: true, configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
    wm.view.animateHold(400);
  });
  await clear();
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    wm.view.animateHold(400);
    wm.view.remove();
    wm.view.resetHold();
  });
  await clear();
  await assertReleased(page);
});

test('disconnect cancels an in-flight Content read and permits a fresh request on reconnect', async t => {
  const page = await mount(t);
  await page.evaluate(() => {
    const read = wm.client.resource;
    wm.client.resource = async (...args) => {
      if (args[2] !== 'WorldMap030/base') return read(...args);
      wm.client.resource = read;
      wm.signal = args[4].signal;
      await new Promise(resolve => wm.signal.addEventListener('abort', resolve, {once: true}));
      throw wm.signal.reason;
    };
    wm.select(1);
  });
  await page.waitForFunction(() => wm.signal && !wm.signal.aborted, null, {timeout: 3000});
  await page.evaluate(() => wm.view.remove());
  await assertReleased(page);
  assert.ok(await page.evaluate(() => wm.signal.aborted && !wm.draws.length));
  await page.evaluate(() => wm.host.append(wm.view));
  await settled(page);
  assert.equal(await page.evaluate(() => wm.draws[0][0]), 'WorldMap030/base');
  await assertReleased(page);
});

test('a missing region has a readable fallback and does not request a bitmap', async t => {
  const page = await mount(t);
  await page.evaluate(tab => wm.view.receiveRenderData({tab, region: null}), mapTabs[0]);
  await settled(page, 'error');
  assert.ok(await page.getByText('冰峰雪域 · 地图暂不可用', {exact: true}).isVisible());
  assert.equal(await page.evaluate(() => wm.leases.length), 0);
  await page.evaluate(() => wm.select(3));
  await settled(page);
  assert.equal(await page.locator('canvas').getAttribute('aria-label'), '水下世界');
  await assertReleased(page);
});

// Independent scan of the installed mapIds in the opposite direction from the
// component's per-region lookup. A field can have two different spot IDs.
function fieldSpots() {
  const fieldsToSpots = new Map(fields.map(id => [id, {}]));
  for (const {id} of mapTabs) {
    for (const spot of plan.regions[id].spots) {
      for (const field of spot.mapIds) fieldsToSpots.get(field)[id] = spot.id;
    }
  }
  return fieldsToSpots;
}

test('all installed fields open at their own spot or fall back to the first tab without a marker', async t => {
  const byField = fieldSpots();
  assert.deepEqual(new Set(byField.keys()), new Set(fieldIds));
  const counts = [0, 0, 0];
  const opens = Object.fromEntries(mapTabs.map(tab => [tab.id, 0]));
  const rows = ['mapId,selected,cursor,marker,here,targetMapId'];
  let here = 0, sharedPoint = 0;
  const content = {record: async () => ({value: plan})};
  for (const [id, spots] of byField) {
    const {data} = await mapRouterPage({params: {mapId: id}, content, signal: new AbortController().signal});
    // A destination inside a submap takes precedence over its parent entrance.
    const matches = Object.keys(spots);
    const direct = matches.filter(region =>
      plan.regions[region].spots.find(s => s.id === spots[region]).action.kind === 'field');
    assert.ok(direct.length <= 1);
    const expected = direct[0] ?? matches[0] ?? 'WorldMap020';
    const spotId = spots[expected] ?? '0';
    const point = plan.regions[expected].spots.find(s => s.id === spotId);
    if (matches.length > 1) assert.equal(point.action.kind, 'field');
    assert.equal(data.selected, expected, id);
    assert.equal(data.revision, 0);
    assert.equal(data.mapId, id);
    assert.equal(data.cursor.spotId, spotId, id);
    assert.equal(data.cursor.here, point.action.targetMapId === id, id);
    const markerId = positionMarker(plan.regions[data.selected], id, plan.curPos)?.spotId;
    assert.equal(markerId, matches.length ? data.cursor.spotId : undefined, id);
    if (data.cursor.here) here++;
    else if (matches.length) sharedPoint++;
    opens[data.selected]++;
    counts[matches.length]++;
    rows.push([id, data.selected, data.cursor.spotId, markerId, data.cursor.here, point.action.targetMapId].join(','));
    for (const tab of mapTabs) {
      const marker = positionMarker(plan.regions[tab.id], id, plan.curPos);
      assert.equal(marker?.spotId, spots[tab.id], id + ' on ' + tab.id);
    }
  }
  assert.deepEqual(counts, [fieldIds.length - 425, 365, 60]);
  assert.deepEqual(opens, {WorldMap020: fieldIds.length - 425 + 67, WorldMap030: 133, WorldMap031: 12, WorldMap040: 25,
    WorldMap010: 139, WorldMap011: 10, WorldMap012: 39});
  assert.deepEqual([here, sharedPoint], [281, 144]);
  for (const id of ['200000000', '200000001', '200000002']) assert.deepEqual(byField.get(id), {WorldMap020: '0'});
  assert.deepEqual(byField.get('220050300'), {WorldMap030: '32', WorldMap031: '0'});
  for (const id of ['910000000', '922200000']) assert.deepEqual(byField.get(id), {});
  t.diagnostic(JSON.stringify({bundleId, opens, here, sharedPoint, unmatched: counts[0]}));
  if (process.env.WORLD_MAP_SCREENSHOTS) {
    await mkdir(process.env.WORLD_MAP_SCREENSHOTS, {recursive: true});
    await writeFile(join(process.env.WORLD_MAP_SCREENSHOTS, 'initial-regions.csv'), rows.join('\n') + '\n');
  }
});

const markerReady = page => page.locator('wt-world-map canvas.marker').waitFor({state: 'attached', timeout: 3000});
const markerState = page => page.evaluate(() => {
  const markers = wm.view.shadowRoot.querySelectorAll('canvas.marker');
  const marker = markers[0];
  const transform = marker && new DOMMatrix(marker.style.transform);
  return {
    count: markers.length, timers: wm.timers.size,
    xy: marker ? [transform.m41, transform.m42] : null,
  };
});

test('all unmatched and shared fields render the correct overlay and only request it for a match', async t => {
  const page = await mount(t, 1, true);
  let views = 0, hits = 0;
  for (const [id, spots] of fieldSpots()) {
    if (Object.keys(spots).length === 1 && !['200000000', '200000001', '200000002'].includes(id)) continue;
    for (const [i, tab] of mapTabs.entries()) {
      const spot = plan.regions[tab.id].spots.find(s => s.id === spots[tab.id]);
      await page.evaluate(([i, id]) => wm.select(i, null, id), [i, id]);
      await settled(page);
      if (spot) {
        await markerReady(page);
        hits++;
      }
      const xy = spot ? [311 + spot.position[0], plan.regions[tab.id].background.origin[1] - 42 + spot.position[1]] : null;
      assert.deepEqual(await markerState(page), {count: Number(!!spot), timers: Number(!!spot), xy}, id + '/' + tab.id);
      assert.equal(await page.evaluate(() => wm.leases.filter(l => l.key === 'curPos/0').length), hits);
      views++;
    }
  }
  assert.deepEqual([views, hits], [(fieldIds.length - 425 + 60 + 3) * mapTabs.length, 60 * 2 + 3]);
  assert.equal(await page.evaluate(() => wm.stats().decodes), resources.length);
  await assertReleased(page);
  t.diagnostic(JSON.stringify({views, hits, unmatched: fieldIds.length - 425, shared: 60, city: 3}));
});

test('the installed city marker moves at exact boundaries without repainting or decoding', async t => {
  const page = await mount(t, 1, true);
  await page.evaluate(() => wm.select(0, null, '200000000'));
  await markerReady(page);
  const activity = () => page.evaluate(() => [
    wm.draws.filter(([key]) => key !== 'curPos/0').length,
    wm.draws.filter(([key]) => key === 'curPos/0').length,
    wm.leases.length, wm.stats().decodes,
  ]);
  const before = await activity();
  assert.deepEqual(before, [39, 1, 5, 5]);
  assert.deepEqual(await page.locator('canvas.marker').evaluate(el => [
    el.width, el.height, el.getAttribute('aria-hidden'), ...el.getContext('2d').getImageData(8, 24, 1, 1).data,
  ]), [17, 35, 'true', 170, 0, 0, 255]);
  await assertReleased(page);
  let elapsed = 0;
  for (const [ms, y] of [[0, 52], [179, 52], [180, 54], [359, 54], [360, 56], [539, 56], [540, 58], [719, 58], [720, 52]]) {
    if (ms > elapsed) await page.clock.runFor(ms - elapsed);
    elapsed = ms;
    assert.deepEqual(await markerState(page), {count: 1, timers: 1, xy: [118, y]}, String(ms));
  }
  // A late browser task skips missed frames rather than extending the cycle.
  await page.clock.fastForward(710);
  assert.deepEqual((await markerState(page)).xy, [118, 58]);
  await page.clock.runFor(10);
  assert.deepEqual((await markerState(page)).xy, [118, 52]);
  assert.deepEqual(await activity(), before);
  const ticks = await page.evaluate(() => { wm.view.remove(); return wm.ticks; });
  await page.clock.runFor(1440);
  assert.equal(await page.evaluate(() => wm.ticks), ticks);
  assert.deepEqual(await markerState(page), {count: 0, timers: 0, xy: null});
  await assertReleased(page);
});

test('rotation, hiding and reconnect keep at most one scaled marker and timer', async t => {
  const page = await mount(t, 2, true);
  await page.evaluate(() => wm.select(0, null, '200000002'));
  await markerReady(page);
  const active = {count: 1, timers: 1, xy: [118, 52]};
  const idle = {count: 0, timers: 0, xy: null};
  for (const [width, height] of [[375, 760], [760, 375], [375, 270]]) {
    await page.setViewportSize({width, height});
    await page.waitForFunction(scale => {
      const box = wm.view.shadowRoot.querySelector('canvas[role=img]').getBoundingClientRect();
      const marker = wm.view.shadowRoot.querySelector('.marker').getBoundingClientRect();
      const values = [marker.left - box.left, marker.top - box.top, marker.width, marker.height];
      return [118, 52, 17, 35].every((v, i) => Math.abs(scale * v - values[i]) < 0.1);
    }, Math.min(width / 640, height / 470), {timeout: 3000});
    assert.deepEqual(await markerState(page), active);
  }
  assert.deepEqual(await page.evaluate(() => [wm.leases.length, wm.draws.length, wm.stats().decodes]), [5, 40, 5]);
  await page.evaluate(() => { wm.host.hidden = true; });
  await page.locator('canvas.marker').waitFor({state: 'detached'});
  assert.deepEqual(await markerState(page), idle);
  await page.evaluate(() => { wm.host.hidden = false; });
  await markerReady(page);
  assert.deepEqual(await markerState(page), active);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', {value: true, configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.deepEqual(await markerState(page), idle);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await markerReady(page);
  assert.deepEqual(await markerState(page), active);
  await page.evaluate(() => wm.host.append(wm.view));
  await markerReady(page);
  assert.deepEqual(await markerState(page), active);
  await page.clock.runFor(180);
  assert.deepEqual(await markerState(page), {...active, xy: [118, 54]});
  await page.evaluate(() => wm.select(1, 'WorldMap030/base', '200000002'));
  assert.deepEqual(await markerState(page), idle);
  await page.evaluate(() => wm.gates[0].resolve());
  await settled(page);
  assert.deepEqual(await markerState(page), idle);
  await page.evaluate(() => wm.select(0, null, '200000002'));
  await markerReady(page);
  assert.deepEqual(await markerState(page), active);
  await page.evaluate(() => wm.view.remove());
  assert.deepEqual(await markerState(page), idle);
  await assertReleased(page);
});

test('missing and stale marker images leave the static map and next selection intact', async t => {
  const page = await mount(t, 1, true);
  const holdMarker = async i => {
    await page.evaluate(i => wm.select(i, 'curPos/0', '220050300'), i);
    await page.waitForFunction(() => wm.gates.at(-1).waiting, null, {timeout: 3000});
    assert.equal(await page.evaluate(() => wm.view.dataset.renderState), 'ready');
    assert.deepEqual(await markerState(page), {count: 0, timers: 0, xy: null});
  };
  await holdMarker(1);
  await page.evaluate(() => wm.gates[0].reject(new Error('missing position bitmap')));
  await assertReleased(page);
  assert.ok(await page.getByRole('img', {name: '时间停止之湖'}).isVisible());
  assert.equal(await page.evaluate(() => wm.view.dataset.renderState), 'ready');
  assert.deepEqual(await markerState(page), {count: 0, timers: 0, xy: null});

  await holdMarker(2);
  await page.evaluate(() => wm.select(1, null, '220050300'));
  await markerReady(page);
  await page.evaluate(() => wm.gates[1].resolve());
  assert.deepEqual(await markerState(page), {count: 1, timers: 1, xy: [309, 277]});
  await holdMarker(2);
  await page.evaluate(() => wm.view.remove());
  await assertReleased(page);
  await page.evaluate(() => wm.gates[2].resolve());
  assert.deepEqual(await markerState(page), {count: 0, timers: 0, xy: null});
  await page.evaluate(() => wm.host.append(wm.view));
  await markerReady(page);
  assert.deepEqual(await markerState(page), {count: 1, timers: 1, xy: [312, 32]});
  await page.evaluate(() => wm.view.remove());
  await assertReleased(page);
});
