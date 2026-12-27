import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');

test('core preloader retries, rejects corrupt resources and releases every lease on replacement and exit', async () => {
  const bundle = JSON.parse(await readFile(new URL('../dist/installation-bundle.json', import.meta.url)));
  const script = bundle.content.find(e => e.key === 'core-preload/core-preload.browser.js');
  const png = bundle.content.find(e => e.key.startsWith('mob/8800000/attack1/effect/'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({content: Buffer.from(script.body, 'base64').toString()});
    const result = await page.evaluate(async png => {
      const bytes = Uint8Array.from(atob(png.body), c => c.charCodeAt(0));
      const header = new DataView(bytes.buffer);
      const events = [], reads = {};
      let finish;
      const pending = [];
      const client = {async resource(db, ns, key, version) {
        reads[key] = (reads[key] ?? 0) + 1;
        if (key === 'timeout') await new Promise(resolve=>pending.push(resolve));
        if (key === 'slow') await new Promise(resolve => { finish = resolve; });
        if (key === 'retry' && reads[key] === 1) throw Error('transient read error');
        return {mime: 'image/png', bytes, contentVersion: key === 'corrupt' ? 'wrong' : version};
      }};
      const root = document.createElement('bb-core-preload');
      root.receiveRenderContext({resources: client, emitCustomEvent(name, data, routing) {
        events.push([name, data.token, data.ready, routing.broadcast]);
      }});
      document.body.append(root);
      const load = key => root.receiveRenderData({request: {token: key, resources: [{
        width: header.getUint32(16), height: header.getUint32(20),
        resource: {namespace: 'resource.Mob', key, contentVersion: 'sha256:' + 'a'.repeat(64)},
      }]}});
      async function waitFor(predicate) {
        for (let i = 0; i < 200 && !predicate(); i++) await new Promise(resolve => setTimeout(resolve, 5));
        if (!predicate()) throw Error('preload did not settle');
      }
      load('slow');
      await waitFor(() => finish);
      load('retry');
      finish();
      await waitFor(() => events.length === 1);
      const service = globalThis[Symbol.for('adventure-island.render-resources.v1')].clients.get(client);
      const refs = [service.diagnostics().refs];
      // The underlying byte pool may coalesce reads or retain a corrupt response.
      // Count leases to observe actual attempts by the component.
      const attempts = {};
      const acquire = service.acquire.bind(service);
      service.acquire = (resource,options)=>{
        attempts[resource.key]=(attempts[resource.key] ?? 0)+1;
        return acquire(resource,options);
      };
      load('corrupt');
      await waitFor(() => events.length === 2);
      refs.push(service.diagnostics().refs);
      load('next');
      await waitFor(() => events.length === 3);
      load('timeout');
      // The other lane must complete while the first one holds a pending decode.
      const peer=document.createElement('bb-core-preload'), replies=[];
      peer.receiveRenderContext({resources:client,emitCustomEvent(name,data) {replies.push(data);}});
      document.body.append(peer);
      const timeout = service.config.prepareTimeoutMs;
      const start = performance.now();
      await waitFor(()=>pending.length>0);
      peer.receiveRenderData({request:{token:'left',resources:[{
        width:header.getUint32(16),height:header.getUint32(20),
        resource:{namespace:'resource.Mob',key:'peer',contentVersion:'sha256:'+'a'.repeat(64)}
      }]}});
      await waitFor(()=>replies.length===1);
      if (events.length!==3) throw Error('other lane waited for timeout');
      while (events.length < 4 && performance.now()-start < timeout*2+5000) {
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      const elapsed = performance.now()-start;
      for (const resolve of pending) resolve();
      await new Promise(resolve=>setTimeout(resolve,60));
      root.remove();
      if (service.diagnostics().refs!==1) throw Error('timeout released peer lease');
      peer.remove();
      refs.push(service.diagnostics().refs);
      return {events,refs,reads,attempts,timeout,elapsed,replies};
    }, png);
    assert.equal(result.reads.retry, 2);
    assert.ok(result.elapsed >= result.timeout*2-50);
    assert.deepEqual(result.attempts,{corrupt:2,next:1,timeout:2,peer:1});
    assert.deepEqual(result.replies,[{token:'left',ready:true}]);
    assert.equal(result.reads.corrupt,1);
    assert.equal(result.timeout,30000);
    assert.deepEqual(result.events, [['action.prepared', 'retry', true, false],
      ['action.prepared', 'corrupt', false, false], ['action.prepared', 'next', true, false],
      ['action.prepared','timeout',false,false]]);
    assert.deepEqual(result.refs, [1, 0, 0]);
  } finally { await browser.close(); }
});
