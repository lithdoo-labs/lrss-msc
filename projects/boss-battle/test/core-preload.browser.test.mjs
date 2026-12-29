import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');

test('opening hints yield to real work, never authorize a cast, and keep the real MIME and size checks', async t=>{
  const bundle=JSON.parse(await readFile(new URL('../dist/installation-bundle.json', import.meta.url)));
  const script=bundle.content.find(e=>e.key==='core-preload/core-preload.browser.js');
  const png=bundle.content.find(e=>e.key.startsWith('mob/8510000/attack1/effect/'));
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.addScriptTag({content:Buffer.from(script.body,'base64').toString()});
  const result=await page.evaluate(async png=>{
    const bytes=Uint8Array.from(atob(png.body), c=>c.charCodeAt(0));
    const v=new DataView(bytes.buffer), version='sha256:'+'a'.repeat(64);
    const frame={resource:{namespace:'resource.Mob',key:png.key,contentVersion:version},
      width:v.getUint32(16),height:v.getUint32(20)};
    let idle,reads=0;
    const events=[];
    window.requestIdleCallback=fn=>{idle=fn;return 1;};
    window.cancelIdleCallback=()=>{idle=null;};
    const client={async resource(){reads++;return {bytes,mime:'image/png',contentVersion:version};}};
    const root=document.createElement('bb-core-preload');
    root.receiveRenderContext({resources:client,emitCustomEvent:(name,data)=>events.push(data)});
    root.receiveRenderData({request:null,warm:[frame,frame]});
    document.body.append(root);
    const service=globalThis[Symbol.for('adventure-island.render-resources.v1')].clients.get(client);
    async function until(predicate){
      for(let i=0;i<400;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,5));}
      throw Error('idle preparation did not finish');
    }
    idle({timeRemaining:()=>0});
    const busy=service.diagnostics().refs;
    idle({timeRemaining:()=>12});
    await until(()=>reads===1 && !service.diagnostics().refs);
    const early=[events.length,service.diagnostics().decodes];
    root.receiveRenderData({request:{token:'valid',resources:[frame]}});
    await until(()=>events.length===1);
    const warm=[reads,service.diagnostics().refs,!!idle];
    root.receiveRenderData({request:{token:'wrong',resources:[{...frame,width:frame.width+1}]}});
    await until(()=>events.length===2);
    root.remove();
    const other=document.createElement('bb-core-preload');
    other.receiveRenderContext({resources:client,emitCustomEvent:()=>events.push('unexpected')});
    document.body.append(other);
    service.configure({maxDecodedBytes:frame.width*frame.height*4});
    other.receiveRenderData({request:null,warm:[frame]});
    idle({timeRemaining:()=>20});
    const noHeadroom=service.diagnostics().refs;
    other.remove();
    return {busy,early,warm,events,noHeadroom,refs:service.diagnostics().refs,idle:!!idle};
  },png);
  assert.deepEqual(result,{busy:0,early:[0,1],warm:[1,1,false],
    events:[{token:'valid',ready:true},{token:'wrong',ready:false}],noHeadroom:0,refs:0,idle:false});
});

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
