import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {buildPwaBundle} from '../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs';
import {readInstalledBundle, readReleaseIndex, sealProduct} from '../../tools/pwa/offline-release.mjs';
import {productShell} from '../../tools/pwa/product-update.mjs';
import {createGameServer as worldServer} from '../../projects/world-travel/scripts/test-hub/serve.mjs';
import {createGameServer as bossServer} from '../../projects/boss-battle/scripts/serve.mjs';
import {writeInstallShell} from '../../projects/world-travel/scripts/pwa/install-shell.mjs';
import {writeShell} from '../../projects/boss-battle/scripts/shell.mjs';

const {chromium} = createRequire(new URL('../../frameworks/loom-realm/package.json', import.meta.url))('playwright');
const {products} = JSON.parse(await readFile('delivery/products.json'));

async function waitForGame(page, mode, label, start) {
  let writes = 0;
  for (;;) {
    // A completed batch earns a fresh wait. A stalled batch, shell-only
    // update, failed install or stuck render still has a five-minute limit.
    const handle = await page.waitForFunction(({mode, checkpoint}) => {
      const ds = document.documentElement.dataset;
      if (ds.loomrealmProduct === 'failed' || ds.loomrealmOffline === mode &&
          ds.loomrealmProduct === 'ready' && document.querySelector('ms-viewport-frame')?.diagnostics?.().presentation?.state === 'ready' &&
          document.querySelector('ms-avatar')?.getAttribute('data-render-state') === 'ready' &&
          document.querySelectorAll('ms-npc[data-render-state=ready]').length === 6) return 'settled';
      const completed = window.loomrealmPwa?.getState().progress?.completed;
      return completed >= checkpoint && completed;
    }, {mode, checkpoint: writes + 16}, {timeout: 300000, polling: 250});
    const result = await handle.jsonValue();
    await handle.dispose();
    if (result === 'settled') return;
    writes = result;
    console.log(JSON.stringify({...label, writes, ms: Date.now() - start}));
  }
}

// All variants are scratch builds. Never reseal a published staging directory.
async function variants(product, root) {
  const {id, basePath} = product;
  const world = id === 'world-travel';
  const initial = resolve(product.staging);
  const read = async (dir, name) => JSON.parse(await readFile(join(dir, name)));
  const {offlineRelease: {release, appId, generation}, bundleId} = await read(initial, 'installation-launch.json');
  const serve = dir => (world ? worldServer : bossServer)(dir).listeners('request')[0];
  const {bundleId: original, ...payload} = await readInstalledBundle(initial);
  const hashes = async dir => new Set((await readReleaseIndex(name => readFile(join(dir,name)))).packs.map(pack => pack.hash));
  assert.equal(original, bundleId);
  // Match production: every release is built into a fresh directory. Never reseal an already published sequence.
  async function publish(name, offset, updatedShell = false) {
    const build = await buildPwaBundle({appId, basePath, payload, shell:productShell, outputDir: join(root, id + '-' + name)});
    assert.equal(build.generation, generation);
    if (name === 'next') assert.notEqual(build.bundleId, original);
    else assert.equal(build.bundleId, original);
    await (world ? writeInstallShell : writeShell)(build.outputDir, payload);
    if (updatedShell) {
      const index = join(build.outputDir, 'index.html');
      await writeFile(index, await readFile(index, 'utf8') + '\n<!-- updated shell -->\n');
    }
    await sealProduct(build, release + offset);
    return build.outputDir;
  }
  const shell = await publish('shell', 1, true);
  const conflict = await publish('conflict', 2, true);
  const rollback = await publish('rollback', 3);
  const entry = payload.executables[0];
  entry.source += '\n// Upgrade qualification\n';
  entry.contentVersion = 'sha256:' + createHash('sha256').update(entry.source).digest('hex');
  const next = await publish('next', 2);
  const originalPacks = await hashes(initial);
  const changed = [...await hashes(next)].filter(h => !originalPacks.has(h));
  assert.ok(changed.length > 0 && changed.length < originalPacks.size);
  return {id, basePath, release, counts: {initial: originalPacks.size, next: changed.length},
    initial: serve(initial), shell: serve(shell), next: serve(next), conflict: serve(conflict), rollback: serve(rollback)};
}

test('both installed games survive outages, interrupted upgrades and forward-numbered content rollback', {timeout: 1500000}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'lr-products-'));
  const profile = join(root, 'profile');
  let context, version = 'initial', interrupt = false, downloads = 0, attempts = 0;
  const games = [];
  const isPart = url => /\/packs\/[0-9a-f]{64}\.bin$/.test(url);
  const server = createServer((req, res) => {
    const game = games.find(g => req.url.startsWith(g.basePath));
    if (!game) return res.writeHead(404).end();
    if (isPart(req.url)) {
      downloads++;
      if (interrupt) return res.writeHead(503).end('interrupted');
    }
    game[version](req, res);
  });
  const listen = port => new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  const stop = async () => {
    if (!server.listening) return;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  };
  t.after(async () => {
    await context?.close();
    await stop();
    await rm(root, {recursive:true, force:true, maxRetries:4});
  });
  for (const product of products) games.push(await variants(product, root));
  await listen(0);
  const port = server.address().port;
  const origin = 'http://127.0.0.1:' + port;
  async function restart(offline) {
    if (context) {
      const cdp = await context.newCDPSession(context.pages()[0]);
      await cdp.send('Network.clearBrowserCache');
      await context.close();
    }
    if (offline) await stop();
    else if (!server.listening) await listen(port);
    context = await chromium.launchPersistentContext(profile, {headless:true, offline});
    context.on('request', req => { if (isPart(req.url()) || req.url().endsWith('/installation-bundle.json')) attempts++; });
  }
  async function open(game, mode, offset, expectedDownloads) {
    const page = await context.newPage();
    const url = origin + game.basePath;
    const label = {id: game.id, version, mode};
    attempts = downloads = 0;
    const start = Date.now();
    try {
      await page.goto(url, {waitUntil:'domcontentloaded', timeout:45000});
      try {
        const update = mode !== 'local' && (offset > 0 || mode === 'failed');
        if (update) {
          await waitForGame(page, 'local', label, start);
          const current = await page.evaluate(() => window.__loomrealmPwa.installationId);
          if (mode === 'failed' && !interrupt) {
            // A rejected probe must not replace the confirmed version.
            await page.waitForFunction(() => window.loomrealmPwa.getState().failure?.operation === 'checking');
          } else {
            const button = page.locator('#product-update [data-action=update]');
            await page.waitForFunction(release => {
              const state = window.loomrealmPwa.getState();
              return state.activity === 'idle' && state.update?.release === release;
            }, game.release + offset);
            await button.click();
            await page.waitForFunction(() => {
              const state = window.loomrealmPwa.getState();
              return state.activity === 'idle' && (state.failure || state.update?.status === 'downloaded');
            }, null, {timeout:300000});
            const failure = await page.evaluate(() => window.loomrealmPwa.getState().failure);
            if (interrupt) assert.equal(failure?.code,'network');
            else assert.ok(!failure, JSON.stringify(failure));
            assert.equal(await page.evaluate(() => window.__loomrealmPwa.installationId), current);
            if (!interrupt) await button.click();
          }
        }
        await waitForGame(page, mode === 'failed' ? 'local' : mode, label, start);
      } catch (error) {
        const state = await page.evaluate(() => ({writes: window.__deliveryWrites, ...document.documentElement.dataset}))
          .catch(() => null);
        throw new Error('Offline product wait failed ' + JSON.stringify({...label, downloads, attempts, state}), {cause: error});
      }
      if (interrupt) assert.ok(downloads > 1, 'Expected a failed transfer and retry');
      else assert.equal(downloads, expectedDownloads ? game.counts[version] : 0);
      assert.equal(attempts, downloads);
      const state = await page.evaluate(() => ({id: window.__loomrealmPwa?.installationId,
        epoch: window.__loomrealmPwa?.sessionEpoch, status: document.documentElement.dataset.loomrealmProduct,
        mode: document.documentElement.dataset.loomrealmOffline, failure: window.__loomrealmPwa?.failure,
        map: document.querySelector('ms-scene-view')?._data?.mapId}));
      console.log(JSON.stringify({id:game.id, version, mode, downloads, ms:Date.now()-start, state}));
      if (mode === 'failed') {
        assert.equal(state.status,'ready');
        assert.equal(state.mode,'local');
        assert.equal(state.id, interrupt ? game.original : game.updated);
        assert.equal(state.map,'910000000');
        return;
      }
      assert.equal(state.status, 'ready', JSON.stringify(state));
      assert.equal(state.mode, mode);
      assert.equal(state.map, '910000000');
      assert.ok(state.id && state.epoch);
      assert.notEqual(state.epoch, game.epoch);
      game.epoch = state.epoch;
      const selected = await page.evaluate(async () => {
        const launch = await (await fetch('./installation-launch.json')).json();
        const manifest = await (await fetch('./manifest.json')).json();
        for (const icon of manifest.icons) {
          const res = await fetch(icon.src);
          if (!res.ok || !(await res.blob()).size) throw Error('Missing icon ' + icon.src);
        }
        return {scope:manifest.scope, release:launch.offlineRelease.release, sw:navigator.serviceWorker.controller.scriptURL};
      });
      assert.deepEqual(selected, {scope:game.basePath, release:game.release + offset, sw:url + 'service-worker.js'});
      return state.id;
    } finally { await page.close(); }
  }
  await restart(false);
  for (const game of games) {
    game.original = await open(game, 'confirmed', 0, 1);
    assert.equal(await open(game, 'local', 0, 0), game.original);
  }
  assert.notEqual(games[0].original, games[1].original);
  await restart(true);
  for (const game of games) assert.equal(await open(game, 'local', 0, 0), game.original);
  await restart(false);
  version = 'shell';
  for (const game of games) assert.equal(await open(game, 'confirmed', 1, 0), game.original);
  version = 'next';
  interrupt = true;
  for (const game of games) await open(game, 'failed', 2, 1);
  interrupt = false;
  await restart(true);
  for (const game of games) assert.equal(await open(game, 'local', 1, 0), game.original);
  await restart(false);
  for (const game of games) {
    game.updated = await open(game, 'confirmed', 2, 1);
    assert.notEqual(game.updated, game.original);
  }
  await restart(true);
  for (const game of games) assert.equal(await open(game, 'local', 2, 0), game.updated);
  await restart(false);
  version = 'initial';
  for (const game of games) await open(game, 'failed', 0, 0);
  version = 'conflict';
  for (const game of games) {
    await open(game, 'failed', 2, 0);
  }
  version = 'rollback';
  for (const game of games) {
    assert.equal(await open(game, 'confirmed', 3, 0), game.original);
  }
  await restart(true);
  for (const game of games) assert.equal(await open(game, 'local', 3, 0), game.original);
});
