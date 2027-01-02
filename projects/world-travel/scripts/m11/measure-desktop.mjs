/** M11.0 desktop baseline. Each run uses a fresh browser context and the actual sealed release. */
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {launchChromium} from '../../../../src/presentation/components/cms-actor/test/harness.mjs';
import {createGameServer, verifyPreview} from '../test-hub/serve.mjs';
import {chooseSpot} from '../../test/travel-controls.mjs';

const [directory, report, rounds = '5'] = process.argv.slice(2);
if (!directory || !report || !/^[1-9]\d*$/.test(rounds)) throw Error('Usage: node measure-desktop.mjs STAGING REPORT.json [ROUNDS]');
const staging = resolve(directory);
await verifyPreview(staging);
const {bundleId} = JSON.parse(await readFile(resolve(staging, 'installation-launch.json')));
const browser = await launchChromium();
const server = createGameServer(staging);
const result = {bundleId, browser: browser.version(), start: new Date().toISOString(), installMs: 0,
  offlineReloadMs: 0, runs: [], errors: [], schedulerWarnings: []};
try {
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const page = await browser.newPage({viewport: {width: 960, height: 640}});
  const session = await page.context().newCDPSession(page);
  await page.addInitScript(() => {
    window.m11Tasks = [];
    new PerformanceObserver(list => {
      for (const {startTime, duration} of list.getEntries()) window.m11Tasks.push({startTime,duration});
    }).observe({type:'longtask'});
  });
  page.on('console', m => {
    if (m.type() === 'warning' && m.text().includes('[adventure-map]')) result.schedulerWarnings.push(m.text());
  });
  page.on('pageerror', e => result.errors.push(e.message));
  const ready = id => page.waitForFunction(id => {
    const d = document.querySelector('ms-viewport-frame')?.diagnostics();
    return d?.presentation?.state === 'ready' && d.transition.phase === 'idle' &&
      document.querySelector('ms-scene-view')?._data?.mapId === id;
  }, id, {timeout: 300000});
  const startup = async (mode, navigate) => {
    const start = performance.now();
    await navigate();
    await ready('910000000');
    await page.waitForFunction(mode => document.documentElement.dataset.loomrealmOffline === mode, mode);
    const installed = await page.evaluate(async () => {
      const request = r => new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.onupgradeneeded = () => r.transaction.abort();
      });
      const db = await request(indexedDB.open('loomrealm-pwa-installations-v4'));
      try {
        const id = window.__loomrealmPwa.installationId;
        const row = await request(db.transaction('installations').objectStore('installations').get(id));
        if (row.owner !== location.pathname) throw Error('Incorrect installation scope');
        return {id, bundleId: row.source.bundleId, state: row.state};
      } finally { db.close(); }
    });
    if (mode === 'confirmed') result.installationId = installed.id;
    assert.deepEqual(installed, {id:result.installationId,bundleId, state: 'complete'});
    return Math.round(performance.now() - start);
  };
  result.installMs = await startup('confirmed', () => page.goto('http://127.0.0.1:' + server.address().port + '/'));
  await page.context().setOffline(true);
  result.offlineReloadMs = await startup('local', () => page.reload());
  console.log('Install and offline reload (ms)', result.installMs, result.offlineReloadMs);
  result.environment = await page.evaluate(() => ({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,
    visibility:document.visibilityState,userAgent:navigator.userAgent}));
  for (let round = 1; round <= Number(rounds); round++) {
    for (const [spot, mapId] of [['0', '200000000'], ['13', '200020000']]) {
      await page.keyboard.press('Enter', {delay: 50});
      await page.locator('wt-basic-menu [data-key=map-router]').click({timeout: 5000});
      await chooseSpot(page, spot);
      const pressTime = await page.evaluate(() => performance.now());
      const start = performance.now();
      await page.keyboard.down('KeyZ');
      try { await ready(mapId); } finally { await page.keyboard.up('KeyZ'); }
      const holdToReadyMs = Math.round(performance.now() - start);
      // Retain the raw frame gaps. This is a stationary sample, not Worker or physical display timing.
      const {frames,tasks,startTime} = await page.evaluate(press => new Promise(resolve => {
        const times = [];
        function sample(t) {
          times.push(t);
          if (t - times[0] < 5000) requestAnimationFrame(sample);
          else resolve({frames:times.slice(1).map((v,i) => Math.round((v - times[i]) * 100) / 100),
            tasks:window.m11Tasks.filter(task => task.startTime >= press),startTime:times[0]});
        }
        requestAnimationFrame(sample);
      }),pressTime);
      const sorted = frames.toSorted((a,b) => a-b);
      const percentile = p => sorted[Math.ceil(p * sorted.length) - 1];
      const stats = {round, mapId, holdToReadyMs, count: frames.length, p50: percentile(.5),
        p95: percentile(.95), p99: percentile(.99), max: sorted.at(-1),
        over40: frames.filter(x => x > 40).length, over100: frames.filter(x => x > 100).length};
      const {usedSize:pageHeapUsed} = await session.send('Runtime.getHeapUsage');
      result.runs.push({...stats, pressTime, startTime, pageHeapUsed, tasks, frames});
      console.log(JSON.stringify(stats));
    }
  }
  assert.deepEqual(result.errors, []);
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  await writeFile(report, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
}
