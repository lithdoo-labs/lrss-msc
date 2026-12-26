import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir, writeFile} from 'node:fs/promises';
import {launchChromium} from '../../src/presentation/components/cms-actor/test/harness.mjs';
import * as travel from '../../projects/world-travel/scripts/test-hub/serve.mjs';
import * as battle from '../../projects/boss-battle/scripts/serve.mjs';
import {inspectStage} from '../../tools/pwa/offline-release.mjs';
import {observeFrameStacks} from '../helpers/frame-stacks.mjs';

const products = [
  {name: 'world-travel', server: travel, map: 'adventure-map', form: 'wt-settings'},
  {name: 'boss-battle', server: battle, map: 'boss-map', form: 'bb-settings'},
];

// Use the actual renderer, installation and worker modules. Keep the resource
// pool reference across pagehide to check release even after the DOM is gone.
function sample() {
  const {refs, active, queued, entries, bytes} = window.menuPool.diagnostics();
  return {
    producers: document.querySelectorAll('game-controls-input').length,
    scenes: document.querySelectorAll('ms-scene-view').length,
    menus: document.querySelectorAll('wt-basic-menu,wt-map-router,wt-settings,bb-settings').length,
    avatar: document.querySelector('ms-avatar') === window.marketActor && window.marketActor.isConnected,
    market: document.querySelector('ms-scene-view') === window.marketScene && window.marketScene.isConnected,
    music: document.querySelector('ms-audio[group=bgm]') === window.marketMusic && window.marketMusic.isConnected,
    refs, active, queued, entries, bytes,
  };
}

for (const {name, server: product, map, form} of products) {
  test(name + ' completes 100 installed Start round trips and shuts down with the form open',
    {timeout: 300000}, async t => {
    const id = map === 'boss-map' ? 'boss-battle' : 'adventure-island';
    const {index, launch, generation} = await inspectStage('projects/' + name + '/dist/staging/' + id);
    const entry = JSON.parse(index.gameEntryText);
    const keys = ['base', map, 'game-settings'];
    const bindings = keys.map(key => ({key, module: 'subsystems/' + key + '.mjs'}));
    assert.equal(generation.appId, id);
    assert.equal(generation.basePath, product.prefix);
    assert.deepEqual(entry.initial, {subsystem: 'base', input: map === 'boss-map' ? null : {settings: true}});
    assert.deepEqual(entry.subsystems.map(s => s.key), keys);
    assert.deepEqual(JSON.parse(index.launchManifestText).subsystems, bindings);
    assert.deepEqual(index.executables.map(e => e.logicalModule).sort(), bindings.map(b => b.module).sort());
    const server = product.createGameServer();
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    t.after(() => { server.closeAllConnections(); server.close(); });
    const browser = await launchChromium();
    t.after(() => browser.close());
    const chromium = browser.version();
    const page = await browser.newPage({viewport: {width: 960, height: 640}});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await observeFrameStacks(page);
    await page.goto('http://127.0.0.1:' + server.address().port + product.prefix);
    await page.waitForFunction(() => document.documentElement.dataset.loomrealmOffline === 'confirmed' &&
      document.querySelector('ms-viewport-frame')?.diagnostics().transition.phase === 'idle' &&
      document.querySelector('ms-avatar')?.dataset.renderState === 'ready' &&
      document.querySelector('ms-scene-view')?._data?.mapId === '910000000', null, {timeout: 120000});
    await page.evaluate(form => {
      const launcher = document.querySelector(form + '-launcher');
      window.menuPool = window[Symbol.for('adventure-island.render-resources.v1')].clients.get(launcher.context.resources);
      window.marketActor = document.querySelector('ms-avatar');
      window.marketScene = document.querySelector('ms-scene-view');
      window.marketMusic = document.querySelector('ms-audio[group=bgm]');
    }, form);

    const key = code => page.keyboard.press(code, {delay: 45});
    // The renderer may attach a dialog before the new top Frame owns input.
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
    };
    const open = async route => {
      await key('Enter');
      if (map === 'adventure-map') {
        await activePage('wt-basic-menu');
        if (route === 'cancel') return;
        if (route === 'map-router') await key('ArrowRight');
        await key('KeyZ');
      }
      if (route === 'map-router') {
        await activePage('wt-map-router');
        const canvas = page.locator('wt-map-router wt-world-map[data-render-state=ready] canvas');
        await canvas.and(page.getByRole('img', {name: '冰峰雪域'})).waitFor({timeout: 6000});
        await key('KeyE');
        await page.locator('wt-map-router #WorldMap030[aria-selected=true]').waitFor({timeout: 6000});
        await canvas.and(page.getByRole('img', {name: '时间停止之湖'})).waitFor({timeout: 6000});
      } else {
        await activePage(form);
        await page.locator(form + ' dialog[open] ms-avatar[data-render-state=ready]')
          .waitFor({state: 'attached', timeout: 8000});
        await page.locator(form + ' form').evaluate(el => Promise.all(el.getAnimations({subtree: true})
          .filter(a => a instanceof CSSTransition).map(a => a.finished)));
      }
    };
    const counts = {'game-setting': 0, 'map-router': 0, cancel: 0};
    const samples = [];
    for (let i = 0; i < 100; i++) {
      const route = map === 'boss-map' ? 'game-setting' : ['game-setting','map-router','cancel'][i % 3];
      await open(route);
      counts[route]++;
      const elapsed = await page.evaluate(() => window.marketActor.getAttribute('elapsed-ms'));
      await page.keyboard.press(route === 'game-setting' ? 'Enter' : 'KeyX', {delay: i === 0 ? 650 : 45});
      await page.waitForFunction(({map, elapsed}) => {
        const pool = window.menuPool.diagnostics();
        return window.frameStacks.at(-1)?.at(-1)?.subsystemKey === map &&
          window.marketActor.getAttribute('elapsed-ms') !== elapsed && !pool.active && !pool.queued;
      }, {map, elapsed}, {timeout: 6000}).catch(async error => {
        t.diagnostic(JSON.stringify({round: i + 1, route, elapsed, state: await page.evaluate(sample),
          top: await page.evaluate(() => [window.frameStacks.at(-1)?.at(-1)?.subsystemKey,
            window.marketActor.getAttribute('elapsed-ms'), document.activeElement.localName]), errors}));
        throw error;
      });
      const current = await page.evaluate(sample);
      assert.equal(current.producers, 1);
      assert.equal(current.scenes, 1);
      assert.equal(current.menus, 0);
      assert.ok(current.avatar && current.market && current.music);
      if (i) assert.equal(current.refs, samples[0].refs, name + ' round ' + (i + 1));
      samples.push(current);
    }
    // WT's first full cycle also warms the two map tabs. Compare the same
    // configuration route after warm-up, keeping the ref check from round 1.
    const baseline = samples[map === 'boss-map' ? 0 : 3];
    assert.ok(samples.at(-1).entries <= baseline.entries);
    assert.ok(samples.at(-1).bytes <= baseline.bytes);
    const frames = await page.evaluate(map => {
      const stacks = window.frameStacks;
      const unique = key => new Set(stacks.flat().filter(f => f.subsystemKey === key).map(f => f.frameId)).size;
      return {base: unique('base'), map: unique(map), pages: unique('game-settings'),
        depth: Math.max(...stacks.map(s => s.length))};
    }, map);
    assert.deepEqual(frames, {base: 1, map: 101, pages: map === 'boss-map' ? 100 : 167, depth: 2});
    await open('game-setting');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await page.waitForFunction(() => !document.querySelector('game-controls-input,ms-scene-view,wt-settings,bb-settings') &&
      window.menuPool.diagnostics().refs === 0, null, {timeout: 10000});
    const exit = await page.evaluate(sample);
    assert.equal(exit.refs + exit.active + exit.queued, 0);
    assert.ok(!exit.avatar && !exit.market && !exit.music);
    assert.equal(exit.menus + exit.scenes + exit.producers, 0);
    assert.deepEqual(errors, []);
    const report = {name, chromium, bundleId: launch.bundleId, counts, frames, first: samples[0], baseline, last: samples.at(-1), exit};
    t.diagnostic(JSON.stringify(report));
    await mkdir('.work/pages', {recursive: true});
    await writeFile('.work/pages/' + name + '-menu.json', JSON.stringify({...report, samples}, null, 2));
  });
}
