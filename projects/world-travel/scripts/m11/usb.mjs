/** M11 dedicated USB test origins. Never touches an existing app or its profile. */
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {join, resolve} from 'node:path';
import {readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {createGameServer, prefix, staging, verifyPreview} from '../test-hub/serve.mjs';
import {runTrial} from './usb-route.mjs';

const [mode,...args]=process.argv.slice(2);
const root=resolve(process.env.M11_ROOT ?? '.work/m11');
const out=join(root,'usb');
const settings={loadout:'marksman',speed:140,jump:123};
const configure=c=>c.ev('localStorage.setItem("adventure-island:world-travel:settings:v1",'+JSON.stringify(JSON.stringify(settings))+')');
mkdirSync(out,{recursive:true});
const adbPath=process.env.ADB ?? join(process.env.USERPROFILE,'platform-tools/adb.exe');
const adbOptions={encoding:'utf8',windowsHide:true,timeout:15000};
const adb=(...args)=>execFileSync(adbPath,['-d',...args],adbOptions).trim();
const captureLayer=async command=>(await promisify(execFile)(adbPath,['-d','shell',command],adbOptions)).stdout.trim();
assert.equal(adb('shell','getprop','ro.product.model').replaceAll('_','-'),'GT78-VN');
// Use a fresh origin for each update trial. Do not overwrite another ADB mapping.
const portValue=(value)=>{
  const n=Number(value);
  assert.ok(Number.isInteger(n) && n>=1024 && n<=65535,'Invalid test port');
  return n;
};
const cdp=portValue(process.env.M11_CDP_PORT ?? 62793);
const ports=new Map([['original',portValue(process.env.M11_ORIGINAL_PORT ?? 45280)],['candidate',portValue(process.env.M11_CANDIDATE_PORT ?? 45281)],
  ['update',portValue(process.env.M11_UPDATE_PORT ?? 45292)]]);
assert.equal(new Set([...ports.values(),cdp]).size,4,'Test ports must be distinct');
const spec=name=>{
  assert.ok(ports.has(name),'Expected original, candidate or update');
  const port=ports.get(name);
  const version=name==='update'?'original':name;
  const override=version==='candidate' ? process.env.M11_CANDIDATE_DIR : process.env.M11_ORIGINAL_DIR;
  const dir=override ? resolve(override) : version==='candidate' ? staging : join(root,version);
  return {name,port,url:'http://127.0.0.1:'+port+prefix,dir,...JSON.parse(readFileSync(join(dir,'installation-launch.json')))};
};
async function until(label,fn,ms=30000,interval=180){
  const start=Date.now();
  do{const r=await fn(); if(r)return r; await wait(interval)}while(Date.now()-start<ms);
  throw Error('Timeout '+label);
}
// Optional pacing between isolated runs. Never modify the handset's power
// settings or try to dismiss a lock screen to continue an unattended test.
async function coolDown(){
  if(!process.env.M11_START_C)return;
  const ceiling=Number(process.env.M11_START_C);
  assert.ok(Number.isFinite(ceiling));
  await until('battery cooldown',()=>{
    const status=adb('shell','dumpsys','window','policy');
    assert.ok(!/\b(?:showing|mIsShowing)=true/.test(status),'Device locked');
    const c=Number(adb('shell','dumpsys','battery').match(/temperature:\s*(-?\d+)/)?.[1])/10;
    assert.ok(Number.isFinite(c),'Missing device battery measurement');
    console.log('Battery',c,'C',new Date().toISOString());
    return c<=ceiling;
  },1800000,60000);
}
// Browser compositor stages are nested under the same async trace ID.
const motionStages=new Map([
  ['SubmitCompositorFrameToPresentationCompositorFrame',{b:'submit',e:'present'}],
  ['SubmitToReceiveCompositorFrame',{e:'receive'}],
  ['StartDrawToSwapStart',{b:'startDraw',e:'swapStart'}],
  ['SwapStartToBufferAvailable',{e:'available'}],
  ['BufferAvailableToBufferReady',{e:'bufferReady'}],
  ['LatchToSwapEnd',{b:'latch'}],
  ['SwapEndToPresentationCompositorFrame',{b:'swapEnd',e:'SwapEndToPresentationCompositorFrame'}],
]);
async function connect(s){
  const target=await until(s.url,async()=>{
    const list=await fetch('http://127.0.0.1:'+cdp+'/json/list',{signal:AbortSignal.timeout(4000)}).then(r=>r.json()).catch(()=>[]);
    return list.find(p=>p.type==='page' && p.url===s.url);
  },15000,400);
  const ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail});
  let n=0;
  const pending=new Map();
  const warnings=[];
  const dedicated=new Map();
  let trace;
  ws.onmessage=e=>{
    const {id,result,error,method,params,sessionId}=JSON.parse(e.data);
    if(trace && method==='Tracing.dataCollected'){
      for(const event of params.value){
        const {name,pid,tid,ts,dur,ph}=event;
        if(name===trace.mark){trace.pid=pid;trace.tid=tid;trace.ts=ts}
        if(trace.motion){
          // Renderer only. Keep the specific Chromium early-out reason, never
          // serialize arbitrary trace arguments, frame contents or URLs.
          if(pid!==trace.pid || ts<trace.ts)continue;
          if(ph==='X' && name==='Scheduler::BeginMainFrameAborted'){
            const empty=event.args?.reason==='CommitEarlyOutReason::kFinishedNoUpdates';
            trace.events.push([ts,empty?'noUpdate':'otherAbort']);
          }else if(ph==='b' || ph==='e'){
            const stage=motionStages.get(name)?.[ph];
            if(!stage)continue;
            const id=event.id2?.local??event.id2?.global??event.id;
            if(id!=null)trace.events.push([ts,stage,id]);
          }else if(ph==='I' && name==='DrawFrame' ||
            ph==='X' && (name==='LayerTreeHostImpl::FinishCommit' || name==='ProxyMain::BeginMainFrame')){
            trace.events.push([ts,name,dur??0]);
          }else if(ph==='X' && dur>=4000 && /^(RunTask|HandlePostMessage|FireAnimationFrame|MinorGC|MajorGC|FunctionCall|Layout|PrePaint|Paint|Layerize|RasterTask|UpdateLayoutTree)$/.test(name)){
            trace.events.push([ts,name,dur,tid===trace.tid?'main':tid]);
          }
          continue;
        }
        // Keep only native event names and timings. No arguments, URLs,
        // script text, screenshots or unrelated renderer data in the report.
        if(ph==='X' && dur>=100 && /^(?:UpdateLayoutTree|Layout|PrePaint|Paint|Commit|CompositeLayers|Layerize|RasterTask|FunctionCall|RunTask|HandlePostMessage|ThreadControllerImpl::RunTask|V8\.GC[\w.]*|EventDispatch|FireAnimationFrame|RunMicrotasks|TimerFire|HitTest|MinorGC|MajorGC|Decode Image|ImageDecodeTask|PaintImage|DrawFrame|UpdateLayer|ActivateLayerTree|BeginMainThreadFrame|[\w:]+::(?:Draw|DrawLayers|Commit|Paint|Composite|BeginMainFrame|Raster|UpdateLayers))$/.test(name)){
          trace.events.push([pid,tid,ts,dur,name,event.tdur]);
        }
      }
    }
    if(trace && method==='Tracing.tracingComplete'){
      trace.complete=true;
      trace.lost=params.dataLossOccurred;
    }
    if(method==='Target.attachedToTarget' && params.targetInfo.type==='worker'){
      const url=params.targetInfo.url.split('?')[0];
      if(url===s.url+'session-worker.js'||url===s.url+'worker-runner.js'){
        dedicated.set(params.sessionId,url);
      }
    }
    if(method==='Target.detachedFromTarget')dedicated.delete(params.sessionId);
    if(method==='Runtime.consoleAPICalled' && params.args[0]?.value==='Update deferred'){
      warnings.push(params.args[1]?.description??params.args[1]?.value??'unknown');
    }
    if(!pending.has(id))return;
    const {ok,fail,timer}=pending.get(id);clearTimeout(timer);pending.delete(id);
    if(error)fail(Error(error.message));else ok(result);
  };
  const send=(method,params={},sessionId)=>new Promise((ok,fail)=>{
    const id=++n;
    const timeout=35000;
    pending.set(id,{ok,fail,timer:setTimeout(()=>{pending.delete(id);fail(Error('CDP timeout '+method))},timeout)});
    ws.send(JSON.stringify({method,params,id,sessionId}));
  });
  // Only auto-attach to dedicated children of this verified test tab.
  // Never enumerate unrelated Worker heaps or change origin-wide state.
  const attached=new Set();
  async function attach(sessionId){
    if(attached.has(sessionId))return;
    await send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,
      flatten:true,filter:[{type:'worker'}]},sessionId);
    attached.add(sessionId);
  }
  // Attach only after the measured window. No heap walk or forced GC in timing runs.
  const workerTiming=async()=>{
    await attach();
    return until('adventure-map timing probe',async()=>{
      for(const [sessionId,url] of dedicated){
        if(url.endsWith('/session-worker.js'))await attach(sessionId);
        else{
          const {result,exceptionDetails}=await send('Runtime.evaluate',{
            expression:"self.name==='loomrealm-adventure-map' && globalThis.__wtFrameTiming?.snapshot()",
            returnByValue:true},sessionId);
          if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
          if(result.value)return result.value;
        }
      }
    },3500);
  };
  const workerHeaps=async()=>{
    const heaps=[],errors=[];
    const tryAttach=sessionId=>attach(sessionId).catch(e=>errors.push(e.message));
    await tryAttach();
    for(const [sessionId,url] of dedicated){
      if(url.endsWith('/session-worker.js'))await tryAttach(sessionId);
      try{
        const {result}=await send('Runtime.evaluate',{expression:'self.name',returnByValue:true},sessionId);
        await send('HeapProfiler.collectGarbage',{},sessionId);
        const heap={name:result.value,...await send('Runtime.getHeapUsage',{},sessionId)};
        heaps.push(heap);
      }catch(e){errors.push(e.message)}
    }
    return {heaps,errors};
  };
  const ev=async(expression)=>{
    const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  };
  const closeTestPage=async()=>{
    assert.equal(await ev('location.href'),s.url);
    const response=await fetch('http://127.0.0.1:'+cdp+'/json/close/'+encodeURIComponent(target.id));
    assert.ok(response.ok,'Failed to close the isolated test page');
    ws.close();
  };
  const startTrace=async(motion=false)=>{
    trace={mark:'wt-m11-'+Date.now(),events:[],motion};
    const categories='-*,blink.user_timing,devtools.timeline,disabled-by-default-devtools.timeline.frame,cc,'+
      (motion?'benchmark,toplevel':'toplevel,disabled-by-default-devtools.timeline,v8');
    await send('Tracing.start',{categories,transferMode:'ReportEvents'});
    trace.clock=await ev('performance.timeOrigin+performance.mark('+JSON.stringify(trace.mark)+').startTime');
  };
  const finishTrace=async()=>{
    await send('Tracing.end');
    await until('target renderer trace',()=>trace.complete,30000,100);
    assert.ok(trace.pid && trace.tid && trace.ts,'No target renderer marker');
    const {pid,tid,ts,clock,events,motion,lost}=trace;
    trace=null;
    if(motion){
      assert.ok(!lost,'Incomplete renderer trace');
      // Native microseconds. The marker pairs Chrome's clock with page time.
      return {clock,ts,events:events.sort((a,b)=>a[0]-b[0])};
    }
    return {clock,events:events.filter(row=>row[0]===pid).map(([,thread,time,duration,name,cpu])=>
      [thread===tid?'main':thread,(time-ts)/1000,duration/1000,name,cpu==null?null:cpu/1000])};
  };
  return {ev,send,closeTestPage,warnings,workerHeaps,workerTiming,startTrace,finishTrace,close:()=>ws.close()};
}
async function state(){
  const doc=document.documentElement.dataset,v=document.querySelector('ms-viewport-frame')?.diagnostics();
  const id=window.__loomrealmPwa?.installationId;
  const status={id,mode:doc.loomrealmOffline,visible:!document.hidden&&document.hasFocus(),
    ready:v?.presentation?.state==='ready'&&v.transition?.phase==='idle',
    phase:doc.loomrealmProduct,map:document.querySelector('ms-scene-view')?._data?.mapId,
    view:[innerWidth,innerHeight,devicePixelRatio],error:window.__loomrealmPwa?.failure,
    progress:document.querySelector('[data-map-startup]')?.innerText?.slice(-100),time:performance.timeOrigin,
    settings:localStorage.getItem('adventure-island:world-travel:settings:v1')};
  if(!id||!status.ready)return status;
  const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);r.onupgradeneeded=()=>r.transaction.abort()});
  const db=await req(indexedDB.open('loomrealm-pwa-installations-v4'));
  try{
    const rows=await req(db.transaction('installations').objectStore('installations').index('owner').getAll(location.pathname));
    const record=rows.find(r=>r.installationId===id);
    const ids=Object.fromEntries(rows.filter(r=>r.state==='complete').map(r=>[r.source?.bundleId,r.installationId]));
    return {...status,bundle:record.source.bundleId,sha:record.source.indexDigest,installed:record.state,
      ids,sw:navigator.serviceWorker.controller?.scriptURL,storage:await navigator.storage.estimate(),browser:navigator.userAgent};
  }finally{db.close()}
}
const sample=c=>c.ev('('+state+')()');
function verify(v,s){
  assert.ok(v.ready && v.visible && v.id && !v.error);
  assert.equal(v.sw,s.url+'service-worker.js');
  assert.equal(v.installed,'complete');
  assert.equal(v.bundle,s.bundleId);
  assert.equal(v.sha,s.index.sha256);
}
async function boot(c,s,previous){
  let last=0;
  const v=await until('boot '+s.name,async()=>{
    const v=await sample(c).catch(()=>null);
    if(v?.error)throw Error(v.error);
    if(Date.now()-last>15000){last=Date.now();console.log(s.name,v?.progress,v?.mode,v?.phase,v?.visible)}
    return v && v.time!==previous && ['confirmed','local'].includes(v.mode) && v.ready && v.visible && v.map==='910000000' && v;
  },300000,300);
  verify(v,s);return v;
}
async function install(s,prepare=false){
  await verifyPreview(s.dir);
  const server=createGameServer(s.dir);
  let reversed=false,c;
  try{
    await new Promise((ok,fail)=>server.once('error',fail).listen(s.port,'127.0.0.1',ok));
    const port='tcp:'+s.port;
    adb('reverse','--no-rebind',port,port);reversed=true;
    const start=Date.now();
    adb('shell','am','start','-a','android.intent.action.VIEW','-d',s.url,'com.android.chrome');
    await wait(1100);
    c=await connect(s);
    const v=await boot(c,s);
    const ms=Date.now()-start;
    assert.equal(v.mode,'confirmed');
    console.log('Installed',s.name,ms,v.id,v.view);
    server.closeAllConnections();await new Promise(ok=>server.close(ok));
    const reload=Date.now();
    await c.send('Page.reload');
    const local=await boot(c,s,v.time);
    const offlineMs=Date.now()-reload;
    assert.equal(local.id,v.id);assert.equal(local.mode,'local');
    writeFileSync(join(out,s.name+'-install-'+start+'.json'),JSON.stringify({start,ms,offlineMs,v,local},null,2),{flag:'wx'});
    console.log('Offline',s.name,offlineMs,local.id);
    if(prepare){
      await configure(c);
      await c.closeTestPage();
    }
  }finally{
    c?.close();
    if(reversed)adb('reverse','--remove','tcp:'+s.port);
    server.closeAllConnections();server.close();
  }
}
async function main(){
  if(mode==='close'){
    for(const name of args){
      const s=spec(name),c=await connect(s);
      try{
        // Android suspends scripts in background tabs. Identity must be rechecked
        // after foregrounding, even if Chrome restored a discarded page.
        await c.send('Page.bringToFront');
        const current=await until('verify test tab '+name,()=>c.ev(
          'window.__loomrealmPwa?.installationId && ({id:window.__loomrealmPwa.installationId})'
        ).catch(()=>false),30000);
        const owned=readdirSync(out).filter(f=>f.startsWith(name+'-install-') && f.endsWith('.json'))
          .some(f=>JSON.parse(readFileSync(join(out,f))).v.id===current.id);
        assert.ok(owned && current.id,'Expected the recorded test installation');
        await c.closeTestPage();
        console.log('Closed',name);
      }finally{c.close()}
    }
    return;
  }
  if(mode==='reopen'){
    const s=spec(args[0]);
    const files=readdirSync(out).filter(f=>f.startsWith(s.name+'-install-') && f.endsWith('.json'));
    assert.equal(files.length,1);
    const id=JSON.parse(readFileSync(join(out,files[0]))).v.id;
    adb('shell','am','start','-a','android.intent.action.VIEW','-d',s.url,'com.android.chrome');
    await wait(900);
    const c=await connect(s);
    try{
      const v=await boot(c,s);
      assert.equal(v.id,id);
      assert.equal(v.mode,'local');
    }finally{c.close()}
    return;
  }
  if(mode==='idle'){
    const s=spec(args[0]),c=await connect(s);
    try{
      const current=await sample(c);
      verify(current,s);
      assert.equal(await c.ev('location.href'),s.url);
      await c.send('Page.navigate',{url:'about:blank'});
      await until('idle',()=>c.ev('location.href==="about:blank"').catch(()=>false),5000);
    }finally{c.close()}
    return;
  }
  if(mode==='install'||mode==='prepare'){
    for(const name of args){
      if(mode==='prepare')await coolDown();
      await install(spec(name),mode==='prepare');
    }
    return;
  }
  if(mode==='update'){
    await coolDown();
    const {runUpdate}=await import('./usb-update.mjs');
    await runUpdate({spec,install,connect,boot,sample,verify,until,adb,out,
      target:args[0]??'candidate',resume:args.includes('--resume')});
    return;
  }
  if(mode==='trial'||mode==='evict'||mode==='victoria'){
    const solo=args.includes('--solo');
    const [start,stop,...versions]=args.filter(a=>a!=='--solo');
    assert.ok(Number(start)>0 && Number(stop)>=Number(start) && versions.length);
    for(let n=Number(start);n<=Number(stop);n++) for(const name of versions){
      const s=spec(name);
      if(solo)await coolDown();
      let start=Date.now(),id;
      if(solo){
        const records=readdirSync(out).filter(f=>f.startsWith(name+'-install-') && f.endsWith('.json'));
        assert.equal(records.length,1);
        id=JSON.parse(readFileSync(join(out,records[0]))).v.id;
        adb('shell','am','start','-a','android.intent.action.VIEW','-d',s.url,'com.android.chrome');
        await wait(900);
      }
      const c=await connect(s);
      try{
        let previous;
        if(!solo){
          await c.send('Page.bringToFront');
          await until('foreground '+name,()=>c.ev('!document.hidden && document.hasFocus()'),5000);
          const old=await sample(c);
          if(old.ready)verify(old,s);
          previous=old.time;
          await configure(c);
          start=Date.now();
          await c.send('Page.reload');
        }
        const v=await boot(c,s,previous);
        if(solo)assert.equal(v.id,id);
        assert.equal(v.mode,'local');
        assert.deepEqual(JSON.parse(v.settings),settings);
        const startupMs=Date.now()-start;
        const data={name,n,start,startupMs,v,mode,solo};
        console.log(mode,name,n,startupMs,v.view);
        await c.ev('navigator.wakeLock.request("screen").then(lock=>{window.m11Lock=lock;return true})');
        try{await runTrial({c,adb,captureLayer,until,data})}
        catch(e){data.failure=e.stack;throw e}
        finally{
          writeFileSync(join(out,mode+'-'+name+'-'+n+'-'+start+'.json'),JSON.stringify(data),{flag:'wx'});
          await c.ev('window.m11Lock?.release()').catch(()=>{});
          if(solo)await c.closeTestPage();
        }
      }finally{c.close()}
    }
    return;
  }
  for(const name of args){
    const s=spec(name),c=await connect(s);
    try{console.log(await sample(c))}finally{c.close()}
  }
}
adb('forward','--no-rebind','tcp:'+cdp,'localabstract:chrome_devtools_remote');
try{await main()}finally{adb('forward','--remove','tcp:'+cdp)}
