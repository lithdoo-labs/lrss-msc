import {readInstallation} from '../../../../tools/pwa/offline-release.mjs';
import {Readable} from 'node:stream';
/** Exercise the real installer with two content releases on one origin and shell. */
import assert from 'node:assert/strict';
import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {once} from 'node:events';
import {pipeline} from 'node:stream/promises';
import {createGameServer} from '../test-hub/serve.mjs';
import {pwaBundleId} from '../../../../frameworks/loom-realm/apps/pwa/scripts/pwa-bundle-id.mjs';

const {chromium}=createRequire(new URL('../../../../frameworks/loom-realm/package.json',import.meta.url))('playwright');
const [, ,previous,root='dist/staging/adventure-island']=process.argv;
assert.ok(previous,'Usage: node scripts/m10/verify-versions.mjs previous247.json [staging]');
const {generation}=JSON.parse(await readFile(join(root,'generation.json'),'utf8'));
async function release(path,maps) {
  const {bundleId,...payload}=JSON.parse(Buffer.isBuffer(path) ? path : await readFile(path,'utf8'));
  assert.equal(pwaBundleId(generation,payload),bundleId);
  assert.equal(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan'&&e.key!=='bootstrap').length,maps);
  return {path,maps,launch:{bundleId,presentation:payload.presentation}};
}
const old=await release(previous,247);
const current=await release(await readInstallation(root),271);
// This fixture exercises the original unsealed 247/271-map installation protocol.
// Sealed releases and forward recovery are covered by tests/delivery/offline-products.test.mjs.
const {offlineRelease,...core}=JSON.parse(await readFile(join(root,'installation-launch.json'),'utf8'));
assert.deepEqual(current.launch,core);
const shell=createGameServer(root);
const prefix='/pwa/v2/world-travel/';
let active,interrupt,downloads;
const server=createServer((req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname;
  if (route===prefix+'installation-launch.json') {
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-cache'});
    res.end(JSON.stringify(active.launch)+'\n');
  } else if (route===prefix+'installation-bundle.json') {
    downloads++;
    res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
    // Simulate a response truncated before the browser receives a complete JSON document.
    const stream=Buffer.isBuffer(active.path) ? Readable.from(interrupt ? active.path.subarray(0,65536) : active.path) : createReadStream(active.path,interrupt?{end:65535}:undefined);
    pipeline(stream,res).catch(error=>res.destroy(error));
  } else shell.emit('request',req,res);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port+prefix;
let browser;
try {
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext();
  const ids=new Map();
  async function check(step,release,fault=null) {
    active=release;
    downloads=0;
    interrupt=fault==='truncated';
    const page=await context.newPage();
    const start=Date.now();
    const cdp=await context.newCDPSession(page);
    const origin=new URL(url).origin;
    console.log('Starting',step);
    try {
      // Enforce a quota on this isolated Chromium origin without filling the host disk.
      if (fault==='quota') await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:300*1024*1024});
      await page.addInitScript(()=>{
        window.sampledUsage=0;
        setInterval(async()=>{
          const {usage}=await navigator.storage.estimate();
          window.sampledUsage=Math.max(window.sampledUsage,usage??0);
        },500);
      });
      await page.goto(url,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>{
        const d=document.querySelector('ms-viewport-frame')?.diagnostics?.();
        const status=document.documentElement.dataset.loomrealmProduct;
        return status==='failed'||window.__loomrealmPwa?.failure||
          status==='ready'&&d?.presentation?.state==='ready'&&d.transition?.phase==='idle'&&
          document.querySelector('ms-avatar')?.getAttribute('data-render-state')==='ready'&&
          document.querySelectorAll('ms-npc[data-render-state=ready]').length===6;
      },null,{timeout:360000});
      const state=await page.evaluate(async()=>{
        const app=window.__loomrealmPwa;
        return {status:document.documentElement.dataset.loomrealmProduct,error:app?.failure,
          installation:app?.installationId,map:document.querySelector('ms-scene-view')?._data?.mapId,
          keys:Object.entries(localStorage).filter(([k])=>k.startsWith('loomrealm-pwa-installation-v1:')),
          sampledUsage:window.sampledUsage,usage:(await navigator.storage.estimate()).usage};
      });
      const keyFor=id=>state.keys.find(([k])=>k.endsWith(':'+id))?.[1];
      const id=release.launch.bundleId;
      console.log(JSON.stringify({step,maps:release.maps,downloads,ms:Date.now()-start,...state}));
      for (const [bundle,installation] of ids) assert.equal(keyFor(bundle),installation);
      assert.equal(downloads,ids.has(id)?0:1);
      if (fault) {
        assert.equal(state.status,'failed');
        assert.match(String(state.error),fault==='quota'?/quota/i:/json/i);
        assert.equal(keyFor(id),undefined);
        return;
      }
      assert.equal(state.status,'ready');
      assert.equal(state.map,'910000000');
      assert.ok(state.installation);
      assert.equal(keyFor(id),state.installation);
      if (!ids.has(id)) assert.ok(![...ids.values()].includes(state.installation));
      ids.set(id,state.installation);
    } finally {
      if (fault==='quota') await cdp.send('Storage.overrideQuotaForOrigin',{origin});
      await page.close();
    }
  }
  await check('baseline',old);
  await check('truncated',current,'truncated');
  await check('recover',old);
  await check('quota',current,'quota');
  await check('recoverQuota',old);
  await check('upgrade',current);
  await check('rollback',old);
  await check('resume',current);
  // Evict only the temporary origin's installation data. Keep the stale localStorage keys.
  const control=await context.newPage();
  const cdp=await context.newCDPSession(control);
  await cdp.send('Storage.clearDataForOrigin',{
    origin:new URL(url).origin,storageTypes:'indexeddb,file_systems',
  });
  await control.close();
  const expired=new Set(ids.values());
  ids.clear();
  await check('reinstall',current);
  assert.ok(!expired.has(ids.get(current.launch.bundleId)));
} finally {
  await browser?.close();
  server.close();
}
