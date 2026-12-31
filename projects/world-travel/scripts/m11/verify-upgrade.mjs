/** M11 P09. Run two sealed builds on one temporary loopback origin.
 * Never write to either product. Simulate a rollback with a higher release
 * number on the original launch response, preserving its generation and packs.
 */
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {wire, packPath} from '../../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {loadRelease} from '../../../../tools/pwa/offline-release.mjs';
import {executablePath} from '../../../../src/presentation/components/cms-actor/test/harness.mjs';
import {createGameServer, prefix} from '../test-hub/serve.mjs';

const {chromium} = createRequire(new URL('../../../../frameworks/loom-realm/package.json', import.meta.url))('playwright');
const [oldRoot, newRoot, output] = process.argv.slice(2);
if (!oldRoot || !newRoot || !output) throw Error('Usage: node verify-upgrade.mjs ORIGINAL CANDIDATE REPORT.json');
async function release(root) {
  const read = name => readFile(join(resolve(root), name));
  const {index, launch} = await loadRelease({read, basePath:prefix, appId:'adventure-island'});
  return {index, launch, serve:createGameServer(root).listeners('request')[0], read};
}
const original = await release(oldRoot);
const candidate = await release(newRoot);
assert.ok(original.launch.offlineRelease.release < candidate.launch.offlineRelease.release);
assert.notEqual(original.launch.bundleId, candidate.launch.bundleId);
const sameShell = original.launch.offlineRelease.generation === candidate.launch.offlineRelease.generation;
if (!sameShell) assert.deepEqual(original.index.content, candidate.index.content);
const rollback = structuredClone(original.launch);
rollback.offlineRelease.release = candidate.launch.offlineRelease.release + 1;
const reissue = structuredClone(candidate.launch);
reissue.offlineRelease.release = rollback.offlineRelease.release + 1;
let reupgrading = false;
const oldPacks = new Set(original.index.packs.map(p => p.hash));
const newPacks = new Set(candidate.index.packs.map(p => p.hash));
const restore = original.index.packs.filter(p => !newPacks.has(p.hash));
const delta = candidate.index.packs.filter(p => !oldPacks.has(p.hash));
assert.ok(delta.length && (sameShell || delta.length < oldPacks.size));
const target = packPath(delta[0].hash);
const invalid = await candidate.read(target);
invalid[0] ^= 1;
let context, active, fault, requests, attempts, paths;
const report = {original:original.launch.bundleId, candidate:candidate.launch.bundleId, sameShell, delta, runs:[]};
const settings = {loadout:'marksman',speed:140,jump:123};
const serve = createServer((req,res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/observer') return res.writeHead(200,{'content-type':'text/html'}).end('<title>Upgrade</title>');
  if (path.startsWith(prefix+'packs/')) { requests++; paths.push(path); }
  if (path === prefix+target && fault === 'missing') return res.writeHead(404).end();
  if (path === prefix+target && fault === 'transport') return res.writeHead(503).end();
  if (path === prefix+target && fault === 'corrupt') {
    return res.writeHead(200, {'content-type':'application/octet-stream','content-length':invalid.length,
      'cache-control':'no-cache'}).end(invalid);
  }
  if (path === prefix+'installation-launch.json' && (active === rollback || reupgrading)) {
    const text = wire(reupgrading ? reissue : rollback);
    return res.writeHead(200, {'content-type':'application/json','content-length':Buffer.byteLength(text),
      'cache-control':'no-cache'}).end(text);
  }
  return (active === candidate ? candidate : original).serve(req,res);
});
const profile = await mkdtemp(join(tmpdir(),'m11-upgrade-'));
const listen = port => new Promise((ok,fail) => serve.once('error',fail).listen(port,'127.0.0.1',ok));
const stop = async () => {
  if (!serve.listening) return;
  serve.closeAllConnections();
  await new Promise(ok => serve.close(ok));
};
const errors = {quota:/quota/i, missing:/HTTP 404/, transport:/download retries exhausted/i, corrupt:/digest mismatch/i};
try {
  await listen(0);
  const port = serve.address().port, origin = 'http://127.0.0.1:'+port;
  const filename = executablePath();
  async function visit(label, version, mode, expectedId) {
    const offline = mode === 'local';
    fault = errors[mode] ? mode : null;
    active = version;
    requests = attempts = 0;
    paths=[];
    if (offline) await stop();
    else if (!serve.listening) await listen(port);
    context = await chromium.launchPersistentContext(profile, {headless:true, offline,
      ...(filename ? {executablePath:filename} : {})});
    context.on('request', req => { if (req.url().startsWith(origin+prefix+'packs/')) attempts++; });
    const page = context.pages()[0];
    const warnings = [];
    page.on('console', message => {
      if (message.text().includes('Update deferred')) warnings.push(message.text());
    });
    const session = await context.newCDPSession(page);
    const usage = async () => (await session.send('Storage.getUsageAndQuota', {origin})).usage;
    if (sameShell && fault === 'quota') {
      // Open the existing installation before applying the per-origin quota.
      // A fresh Chromium process may not have mounted its existing storage yet.
      await stop();
      await context.setOffline(true);
      await page.goto(origin+prefix, {waitUntil:'domcontentloaded',timeout:60000});
      await page.waitForFunction(()=>['ready','failed'].includes(document.documentElement.dataset.loomrealmProduct),
        null,{timeout:60000});
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.loomrealmOffline),'local');
      assert.equal(await page.evaluate(()=>window.__loomrealmPwa.installationId),expectedId);
      await listen(port);
      await context.setOffline(false);
    }
    const before = await usage();
    let peak = before;
    // Only the disposable profile and this isolated origin get a quota override.
    if (fault === 'quota') await session.send('Storage.overrideQuotaForOrigin', {origin,quotaSize:before + 32*1024**2});
    const timer = setInterval(() => usage().then(size => {peak = Math.max(peak,size);}).catch(()=>{}), 250);
    const start = performance.now();
    try {
      const navigation={waitUntil:'domcontentloaded',timeout:60000};
      if (sameShell && fault==='quota') await page.reload(navigation);
      else await page.goto(origin+prefix,navigation);
      await page.waitForFunction(() => document.documentElement.dataset.loomrealmProduct === 'failed' ||
        document.documentElement.dataset.loomrealmProduct === 'ready' &&
        document.querySelector('ms-viewport-frame')?.diagnostics()?.presentation?.state === 'ready' &&
        document.querySelector('ms-avatar')?.getAttribute('data-render-state') === 'ready',
        null, {timeout:180000});
      const update = !sameShell && (fault || mode === 'download');
      const retained=version===rollback && await page.evaluate(async bundle=>{
        const get=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
        const db=await get(indexedDB.open('loomrealm-pwa-installations-v3'));
        try {
          const rows=await get(db.transaction('installations').objectStore('installations').getAll());
          return rows.find(r=>r.state==='complete' && r.sourceV2?.bundleId===bundle)?.installationId??null;
        }finally{db.close()}
      },original.launch.bundleId);
      if (update) {
        const button = page.locator('body > button').filter({hasText:/下载更新|重试更新|更新已下载/});
        await button.click({timeout:15000});
        await page.waitForFunction(() => [...document.querySelectorAll('body > button')].some(b =>
          /重试更新|更新已下载/.test(b.textContent)), null, {timeout:120000});
        const text = await button.textContent();
        assert.match(text,fault ? /重试更新/ : /更新已下载/,warnings.join(' '));
      }
      const ms = Math.round(performance.now()-start);
      const state = await page.evaluate(async ({first,settings}) => {
        const key='adventure-island:world-travel:settings:v1';
        if(first) localStorage.setItem(key,JSON.stringify(settings));
        const {installationId, failure, sessionEpoch} = window.__loomrealmPwa ?? {};
        const {loomrealmOffline, loomrealmProduct} = document.documentElement.dataset;
        const request = r => new Promise((ok, fail) => {r.onsuccess=()=>ok(r.result); r.onerror=()=>fail(r.error);});
        const db = await request(indexedDB.open('loomrealm-pwa-installations-v3'));
        if (!db.objectStoreNames.contains('installations')) throw Error('No installation store after '+failure);
        try {
          const rows = await request(db.transaction('installations').objectStore('installations').getAll());
          const completed = rows.filter(r => r.state === 'complete');
          return {installationId, failure, started:!!sessionEpoch, mode:loomrealmOffline, status:loomrealmProduct,
            settings:JSON.parse(localStorage.getItem(key)),
            mapId:document.querySelector('ms-scene-view')?._data?.mapId,
            bundleId:completed.find(r => r.installationId === installationId)?.sourceV2?.bundleId,
            ids:Object.fromEntries(completed.map(r=>[r.sourceV2?.bundleId,r.installationId])),
            complete:completed.map(r => r.sourceV2?.bundleId)};
        } finally { db.close(); }
      }, {first:label==='install',settings});
      const removedMap = candidate.index.content.some(r=>r.key==='map120000000') &&
        !original.index.content.some(r=>r.key==='map120000000');
      if (removedMap && label==='candidate-cold') {
        // Travel persists the character settings only. Exercise a legacy blob
        // carrying an unknown location without inventing a location store.
        await page.evaluate(values=>localStorage.setItem('adventure-island:world-travel:settings:v1',
          JSON.stringify({...values,mapId:'120000000'})),settings);
        report.legacyLocation='120000000';
      }
      if (removedMap && (version===rollback || reupgrading)) {
        const {mapId,...known}=state.settings;
        assert.ok(mapId===undefined || mapId==='120000000');
        assert.deepEqual(known,settings);
      } else assert.deepEqual(state.settings,settings);
      const after = await usage();
      const result = {label,ms,requests,attempts,before,peak:Math.max(peak,after),after,...state,warnings,
        ...(version===rollback && {retained,paths})};
      report.runs.push(result);
      console.log(JSON.stringify(result));
      if (sameShell && fault) {
        assert.match(state.failure,errors[mode]);
        assert.deepEqual(state.complete,[original.launch.bundleId]);
        if (fault!=='quota') assert.equal(paths.filter(p=>p===prefix+target).length,fault==='transport'?4:1);
        return;
      }
      assert.equal(state.status,'ready');
      assert.equal(state.mode,update ? 'local' : mode);
      assert.equal(state.mapId,'910000000');
      assert.ok(state.started && state.installationId);
      if (expectedId) assert.equal(state.installationId,expectedId);
      if (sameShell) {
        const expected = version===rollback ? original.launch : version.launch;
        assert.equal(state.bundleId,expected.bundleId);
        if (offline) assert.equal(attempts,0);
        const permitted = label==='install'? original.index.packs :
          offline? [] : version===rollback ? restore : delta;
        const allowed=new Set(permitted.map(p=>prefix+packPath(p.hash)));
        for (const path of paths) assert.ok(allowed.has(path),path);
        assert.equal(new Set(paths).size,paths.length);
        if (label==='install') assert.equal(paths.length,allowed.size);
        return state.installationId;
      }
      if (fault) {
        assert.equal(state.bundleId,original.launch.bundleId);
        assert.match(warnings.join(' '), errors[mode]);
        assert.deepEqual(state.complete, [original.launch.bundleId]);
        if (fault === 'quota') assert.equal(requests,0);
        else assert.ok(requests>0);
        return;
      }
      const targetLaunch = version === rollback ? rollback : version.launch;
      if (update) {
        assert.equal(state.bundleId,version === rollback ? candidate.launch.bundleId : original.launch.bundleId);
        assert.ok(state.complete.includes(targetLaunch.bundleId));
        await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting?.state === 'installed');
        const observer = await context.newPage();
        await observer.goto(origin+'/observer');
        await session.send('Network.clearBrowserCache');
        await page.close();
        await observer.waitForFunction(async ({prefix,generation}) => {
          const {active,waiting} = await navigator.serviceWorker.getRegistration(prefix);
          if (waiting || active?.state !== 'activated') return false;
          const {port1,port2} = new MessageChannel();
          const ready = new Promise(ok => {
            const timer = setTimeout(() => {port1.close(); ok(false);},500);
            port1.onmessage = ({data}) => {clearTimeout(timer); port1.close(); ok(data.generation === generation);};
          });
          active.postMessage({type:'loomrealm.pwa.sw-hello',version:1},[port2]);
          return ready;
        }, {prefix,generation:targetLaunch.offlineRelease.generation}, {timeout:20000,polling:150});
      } else assert.equal(state.bundleId,targetLaunch.bundleId);
      const expected = update && version === candidate ? delta.length : label === 'install' ? oldPacks.size :
        update && version===rollback && !retained ? restore.length : 0;
      assert.equal(requests,expected);
      assert.equal(attempts,expected);
      if (version===rollback && update) {
        const id=state.ids[original.launch.bundleId];
        assert.ok(id && id!==expectedId);
        if(retained)assert.equal(id,retained);
        else assert.deepEqual(paths.toSorted(),restore.map(p=>prefix+packPath(p.hash)).sort());
        return id;
      }
      return state.installationId;
    } finally {
      clearInterval(timer);
      if (!page.isClosed()) await session.send('Network.clearBrowserCache');
      await context.close();
      context = undefined;
    }
  }
  const oldId = await visit('install', original, 'confirmed');
  await visit('original-cold', original, 'local', oldId);
  const failures = sameShell ? ['missing','corrupt','transport','quota'] : Object.keys(errors);
  for (const error of failures) {
    await visit(error, candidate, error, oldId);
    await visit(error+'-recovery', original, 'local', oldId);
  }
  if (!sameShell) await visit('retry', candidate, 'download', oldId);
  const newId = await visit('activate', candidate, 'confirmed');
  assert.notEqual(newId,oldId);
  await visit('candidate-cold', candidate, 'local', newId);
  const restoredId=sameShell ? await visit('rollback',rollback,'confirmed')
    : await visit('rollback', rollback, 'download', newId);
  await visit('reactivate', rollback, 'confirmed', restoredId);
  await visit('rollback-cold', rollback, 'local', restoredId);
  if (sameShell && report.legacyLocation) {
    reupgrading = true;
    const finalId = await visit('reupgrade', candidate, 'confirmed');
    assert.notEqual(finalId,restoredId);
    await visit('reupgrade-cold', candidate, 'local', finalId);
  }
  report.passed = true;
} finally {
  await context?.close();
  await stop();
  await rm(profile,{recursive:true,force:true,maxRetries:4});
  await writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}
