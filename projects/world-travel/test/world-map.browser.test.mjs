import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {packPath} from '../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {decodePng} from '../../../src/presentation/components/ms-field/test/png-decode.mjs';
import {loadRelease} from '../../../tools/pwa/offline-release.mjs';
import {productScope} from '../../../tools/pwa/product-scope.mjs';
import {mapTabs} from '../systems/game-settings/map-router/map-tabs.mjs';
import {verifyFrames} from './world-map-frames.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
let browser, script, plan, resources, bundleId;

before(async () => {
  const read = path => readFile(join(root, 'dist/staging/adventure-island', path));
  const {index, launch} = await loadRelease({read, appId: 'adventure-island', basePath: productScope('world-travel')});
  bundleId = launch.bundleId;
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

async function mount(t, deviceScaleFactor = 1) {
  const page = await browser.newPage({viewport: {width: 640, height: 470}, deviceScaleFactor});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.setContent('<style>body{margin:0}main{width:100vw;height:100vh}</style><main></main>');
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
      if (this.canvas.getRootNode().host === view) draws.push([keys.get(bitmap), ...args]);
      return draw.call(this, bitmap, ...args);
    };
    function select(i, delay) {
      const tab = tabs[i];
      if (delay) gates.push({key: delay, ...Promise.withResolvers()});
      view.receiveRenderData({tab, region: plan.regions[tab.id], mapImage: plan.mapImage});
    }
    window.wm = {view, host, client, draws, leases, gates, select, stats: () => pool.diagnostics()};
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

test('draws all four installed backgrounds and exactly the retained points, in source order', async t => {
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
      const x = 320 + dx - origin[0], y = 235 + dy - origin[1];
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
    assert.deepEqual(actual.size, [640, 470]);
    assert.equal(actual.label, tab.name);
    assert.equal(actual.draws.length, [38, 72, 12, 22][i] + 1);
    assert.deepEqual(actual.draws, expected);
    assert.deepEqual(actual.leases.sort(), [...new Set(expected.map(row => row[0]))].sort());
    assert.deepEqual(actual.pixels, samples.map(s => s.pixel));
    await assertReleased(page);
    t.diagnostic(JSON.stringify({id: tab.id, spots: spots.length, samples: samples.length, leases: actual.leases.length}));
  }
  assert.equal(await page.evaluate(() => wm.stats().decodes), 8);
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
