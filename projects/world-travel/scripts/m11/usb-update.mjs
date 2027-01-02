/** P09. A disposable origin, the shipped update button and real offline tabs.
 * Only the test responses are varied. No device-wide network or quota changes.
 */
import assert from 'node:assert/strict';
import {verifyFieldKeys} from './scope.mjs';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {readReleaseIndex} from '../../../../tools/pwa/offline-release.mjs';
import {createGameServer,prefix} from '../test-hub/serve.mjs';
import {packPath,wire} from '../../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';

export async function runUpdate({spec,install,connect,boot,sample,verify,until,adb,out,target,resume}){
  assert.equal(target,'candidate');
  const old=spec('update'),next={...spec(target),url:old.url,port:old.port};
  assert.notEqual(old.bundleId,next.bundleId);
  assert.ok(old.offlineRelease.release<next.offlineRelease.release);
  const settings={loadout:'marksman',speed:140,jump:123};
  const verifySettings=v=>{
    const values=JSON.parse(v.settings);
    if (report.legacyLocation && values.mapId===report.legacyLocation) delete values.mapId;
    assert.deepEqual(values,settings);
  };
  const errors={missing:'failed',corrupt:'invalid-data',interrupted:'network',quota:'quota'};
  const origin=new URL(old.url).origin;
  const read=(s,name)=>readFileSync(join(s.dir,name));
  const previousIndex=await readReleaseIndex(name=>read(old,name));
  const nextIndex=await readReleaseIndex(name=>read(next,name));
  for (const index of [previousIndex,nextIndex]) {
    verifyFieldKeys(index.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>e.key));
  }
  const hashes=index=>new Set(index.packs.map(p=>p.hash));
  const previous=hashes(previousIndex),updatedPacks=hashes(nextIndex);
  const delta=[...updatedPacks].filter(h=>!previous.has(h));
  const restore=[...previous].filter(h=>!updatedPacks.has(h));
  assert.ok(delta.length,'Need a new pack for P09 fault injection');
  const path=packPath(delta[0]);
  const broken=read(next,path);broken[0]^=1;
  const rollback=JSON.parse(read(old,'installation-launch.json'));
  rollback.offlineRelease.release=next.offlineRelease.release+1;
  const reissue=JSON.parse(read(next,'installation-launch.json'));
  reissue.offlineRelease.release=rollback.offlineRelease.release+1;
  let reupgrading=false;
  const handlers=[old,next].map(s=>createGameServer(s.dir).listeners('request')[0]);
  const report={original:old.bundleId,candidate:next.bundleId,start:Date.now(),resume,origin,delta,restore,runs:[]};
  let version=1,fault,c,requests=0,reversed=false,paths=[];
  const server=createServer((req,res)=>{
    const url=new URL(req.url,origin).pathname;
    if(url=== '/observer')return res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'}).end('<title>M11</title>');
    if(url.startsWith(prefix+'packs/')){requests++;paths.push(url)}
    if(url===prefix+path){
      if(fault==='missing')return res.writeHead(404).end();
      if(fault==='corrupt')return res.writeHead(200,{'content-type':'application/octet-stream',
        'content-length':broken.length,'cache-control':'no-cache'}).end(broken);
      if(fault==='interrupted')return res.writeHead(503).end();
    }
    if((version===0 || reupgrading) && url===prefix+'installation-launch.json'){
      const data=wire(reupgrading?reissue:rollback);
      return res.writeHead(200,{'content-type':'application/json','content-length':Buffer.byteLength(data),
        'cache-control':'no-cache'}).end(data);
    }
    handlers[version](req,res);
  });
  async function online(enabled){
    if(enabled&&!server.listening)await new Promise((ok,no)=>server.once('error',no).listen(old.port,'127.0.0.1',ok));
    if(!enabled&&server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok))}
  }
  async function reopen(expected,label,network,expectedId){
    if(c)await c.closeTestPage();
    await wait(1300);
    await online(network);
    requests=0;
    const start=Date.now();
    adb('shell','am','start','-a','android.intent.action.VIEW','-d',old.url,'com.android.chrome');
    await wait(900);c=await connect(old);
    const v=await boot(c,expected);
    verifySettings(v);
    if(expectedId)assert.equal(v.id,expectedId);
    assert.equal(v.mode,network?'confirmed':'local');
    assert.equal(requests,0);
    const ms=Date.now()-start;
    report.runs.push({label,v,ms,requests});
    console.log(label,ms,v.id,v.storage.usage);
    return v.id;
  }
  // The old game must keep running during a V3 download, regardless of generation.
  const sameShell=old.offlineRelease.generation===next.offlineRelease.generation;
  report.sameShell=sameShell;
  async function download(kind,from,to,id){
    await online(true);
    const before=await sample(c);
    verify(before,from);
    await c.send('Page.reload');
    const active=await boot(c,from,before.time);
    verifySettings(active);
    assert.equal(active.mode,'local');
    assert.equal(active.id,id);
    const offer=()=>c.ev('window.loomrealmPwa.getState()');
    const click=()=>c.ev('document.querySelector("#product-update [data-action=update]").click()');
    const release=reupgrading?reissue.offlineRelease.release:version?next.offlineRelease.release:rollback.offlineRelease.release;
    await until('update offer',async()=>{
      const state=await offer();
      return state.activity==='idle' && state.update?.release===release && state.update.status==='available';
    },30000);
    fault=kind;requests=0;paths=[];
    const retained=(await sample(c)).ids[to.bundleId]??null;
    const usage=()=>c.send('Storage.getUsageAndQuota',{origin}).then(v=>v.usage);
    const initial=await usage();
    let peak=initial;
    if(kind==='quota')await c.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:initial+1024**2});
    const started=Date.now();
    try{
      await click();
      const state=await until('finish update',async()=>{
        const current=await offer();
        peak=Math.max(peak,await usage());
        return current.activity==='idle' && (current.failure||current.update?.status==='downloaded') && current;
      },240000,400);
      const v=await sample(c);
      verify(v,from);assert.equal(v.id,id);
      const row={label:kind??(reupgrading?'reupgrade':version?'upgrade':'rollback'),
        ms:Date.now()-started,requests,paths,retained,before:initial,peak,after:await usage(),v,
        updateError:state.failure,completed:Object.keys(v.ids).sort()};
      row.peak=Math.max(peak,row.after);
      console.log(row.label,row.requests,row.ms,state.failure?.code??state.update.status,row.peak);
      report.runs.push(row);
      if(kind){
        assert.equal(state.failure?.code,errors[kind],JSON.stringify(state.failure));
        assert.deepEqual(row.completed,[from.bundleId]);
        if(kind!=='quota')assert.ok(paths.filter(p=>p===prefix+path).length>=(kind==='interrupted'?2:1));
        return;
      }
      assert.equal(state.update.status,'downloaded',JSON.stringify(state.failure));
      assert.ok(row.completed.includes(to.bundleId));
      const allowed=new Set((version?delta:restore).map(h=>prefix+packPath(h)));
      for(const url of paths)assert.ok(allowed.has(url),'Unexpected request '+url);
      assert.equal(paths.length,new Set(paths).size);
      if(retained)assert.equal(v.ids[to.bundleId],retained);
      const at=Date.now();
      requests=0;
      await click();
      if(!sameShell){
        await until('approval',async()=> (await offer()).update?.status==='waiting-for-close');
        await until('Service Worker waiting',()=>c.ev('(async()=> (await navigator.serviceWorker.getRegistration()).waiting?.state==="installed")()'));
        await c.send('Page.navigate',{url:origin+'/observer'});
        await wait(1100);
        const activated=async({scope,generation})=>{
          const {active,waiting}=await navigator.serviceWorker.getRegistration(scope);
          if(waiting||active?.state!=='activated')return false;
          const {port1,port2}=new MessageChannel();
          const reply=new Promise(ok=>{
            const timer=setTimeout(()=>{port1.close();ok(false)},700);
            port1.onmessage=({data})=>{clearTimeout(timer);port1.close();ok(data.generation===generation)};
          });
          active.postMessage({type:'loomrealm.pwa.sw-hello',version:1},[port2]);
          return reply;
        };
        await until('activate new shell',()=>c.ev('('+activated+')('+JSON.stringify({scope:prefix,generation:to.offlineRelease.generation})+')'));
        await c.send('Page.navigate',{url:old.url+'?lr-trial=1'});
      }
      await wait(900);
      const v2=await boot(c,to,v.time);
      assert.equal(v2.id,v.ids[to.bundleId]);
      verifySettings(v2);
      assert.equal(v2.mode,'confirmed');assert.equal(requests,0);
      report.runs.push({label:reupgrading?'reactivated':version?'activated':'restored',ms:Date.now()-at,requests,v:v2});
      return v2.id;
    }finally{
      fault=null;
      if(kind==='quota')await c.send('Storage.overrideQuotaForOrigin',{origin});
    }
  }
  try{
    if(!resume)await install(old);
    const port='tcp:'+old.port;
    adb('reverse','--no-rebind',port,port);reversed=true;
    c=await connect(old);const installed=await sample(c);verify(installed,old);
    await c.ev('localStorage.setItem("adventure-island:world-travel:settings:v1",'+JSON.stringify(JSON.stringify(settings))+')');
    const id=await reopen(old,'original-cold',false,installed.id);
    const failures=Object.keys(errors);
    for(const kind of failures){
      await download(kind,old,next,id);
      await reopen(old,kind+'-recovery',false,id);
      assert.ok(!(await sample(c)).ids[next.bundleId],'Incomplete candidate was committed');
    }
    const updated=await download(null,old,next,id);
    assert.notEqual(id,updated);
    await reopen(next,'candidate-cold',false,updated);
    const hasDock=index=>index.content.some(e=>
      e.namespace==='struct.AdventureFieldPlan' && e.key==='map120000000');
    if(sameShell && hasDock(nextIndex) && !hasDock(previousIndex)){
      report.legacyLocation='120000000';
      const legacy=JSON.stringify({...settings,mapId:report.legacyLocation});
      await c.ev('localStorage.setItem("adventure-island:world-travel:settings:v1",'+JSON.stringify(legacy)+')');
    }
    version=0;
    const restored=await download(null,next,old,updated);
    assert.notEqual(restored,updated);
    await reopen(old,'rollback-cold',false,restored);
    if(sameShell && report.legacyLocation){
      version=1;
      reupgrading=true;
      const finalId=await download(null,old,next,restored);
      assert.notEqual(finalId,restored);
      await reopen(next,'reupgrade-cold',false,finalId);
    }
    report.passed=true;
    await c.closeTestPage();
  }catch(e){report.failure=e.stack;throw e}
  finally{
    c?.close();await online(false);
    if(reversed)adb('reverse','--remove','tcp:'+old.port);
    writeFileSync(join(out,'update-'+report.start+'.json'),JSON.stringify(report,null,2),{flag:'wx'});
  }
}
