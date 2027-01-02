/** Check and export complete same-origin recovery and eviction records. */
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {staging, verifyPreview} from '../test-hub/serve.mjs';
import {readReleaseIndex} from '../../../../tools/pwa/offline-release.mjs';
import {packPath} from '../../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {percentile,compareLoadTimes} from './metrics.mjs';

const [dir,mode,version,output]=process.argv.slice(2);
assert.ok(dir && ['evict','update','install'].includes(mode) && version==='candidate',
  'Usage: node usb-lifecycle.mjs DIR install|evict|update candidate [NEW_FILE.csv]');
const files=readdirSync(dir);
const read=file=>JSON.parse(readFileSync(join(dir,file),'utf8'));
// The audit must use the same sealed locations selected by usb.mjs.
const stage=name=>name==='candidate' ? process.env.M11_CANDIDATE_DIR || staging : process.env.M11_ORIGINAL_DIR || join(dir,'..',name);
const launch=name=>JSON.parse(readFileSync(join(stage(name),'installation-launch.json'),'utf8'));
const settings={loadout:'marksman',speed:140,jump:123};
const check=(state,name)=>{
  const expected=launch(name);
  assert.equal(state.bundle,expected.bundleId);
  assert.equal(state.sha,expected.index.sha256);
  assert.ok(state.visible && state.ready && state.id && !state.error);
  assert.equal(state.installed,'complete');
  assert.deepEqual(state.view,[640,325,1.5]);
  assert.equal(state.map,'910000000');
};
const one=(pattern,filter=()=>true)=>{
  const matches=files.filter(file=>pattern.test(file)).map(file=>[file,read(file)]).filter(([,r])=>!r.failure && filter(r));
  assert.equal(matches.length,1,'Expected one complete record for '+pattern);
  return matches[0];
};
const rows=[],warnings=[];
const names=['original',version];
for (const name of names) await verifyPreview(stage(name));
if(mode==='install'){
  rows.push(['版本','安装ID','包ID','索引SHA256','外壳代次','发布序号','新装ms','离线重载ms','新装占用B','重载占用B','证据']);
  for(const name of names){
    const [file,{v,local,ms,offlineMs}]=one(new RegExp('^'+name+'-install-[0-9]+[.]json$'));
    check(v,name);check(local,name);
    assert.equal(local.id,v.id);
    assert.equal(v.mode,'confirmed');assert.equal(local.mode,'local');
    const {generation,release}=launch(name).offlineRelease;
    rows.push([name,v.id,v.bundle,v.sha,generation,release,ms,offlineMs,v.storage.usage,local.storage.usage,file]);
    console.log(name,ms,offlineMs);
  }
}
if(mode==='update'){
  rows.push(['阶段','启动模式','安装ID','包ID','地图','耗时ms','服务端分片请求','写入前B','采样峰值B','写入后或启动后B','完成安装数','证据']);
  const [file,report]=one(/^update-[0-9]+[.]json$/,r=>r.passed && r.candidate===launch(version).bundleId);
  assert.equal(report.original,launch('original').bundleId);
  const fault={missing:'failed',corrupt:'invalid-data',interrupted:'network',quota:'quota'};
  const labels=['original-cold',...Object.keys(fault).flatMap(k=>[k,k+'-recovery']),
    'upgrade','activated','candidate-cold','rollback','restored','rollback-cold'];
  if(report.legacyLocation)labels.push('reupgrade','reactivated','reupgrade-cold');
  assert.deepEqual(report.runs.map(r=>r.label),labels);
  const hashes=async name=>{
    const index=await readReleaseIndex(file=>readFileSync(join(stage(name),file)));
    return new Set(index.packs.map(p=>p.hash));
  };
  const oldPacks=await hashes('original'),newPacks=await hashes(version);
  const delta=[...newPacks].filter(h=>!oldPacks.has(h));
  const restore=[...oldPacks].filter(h=>!newPacks.has(h));
  assert.deepEqual(report.delta,delta);
  assert.deepEqual(report.restore,restore);
  const old=report.runs[0].v.id,current=report.runs.find(r=>r.label==='activated').v.id;
  const rollback=report.runs.find(r=>r.label==='rollback');
  const restored=rollback.v.ids[report.original];
  assert.ok(restored && restored!==current);
  if(rollback.retained)assert.equal(restored,old);
  assert.notEqual(old,current);
  for(const r of report.runs){
    const {v,label}=r;
    const repeat=['reactivated','reupgrade-cold'].includes(label);
    const upgraded=repeat || ['activated','candidate-cold','rollback'].includes(label);
    check(v,upgraded?version:'original');
    const reinstalled=report.runs.find(row=>row.label==='reupgrade')?.v.ids[report.candidate];
    assert.equal(v.id,repeat?reinstalled:upgraded?current:['restored','rollback-cold','reupgrade'].includes(label)?restored:old);
    const values=JSON.parse(v.settings);
    if (report.legacyLocation && values.mapId===report.legacyLocation) delete values.mapId;
    assert.deepEqual(values,settings);
    assert.equal(v.mode,['activated','restored','reactivated'].includes(label)?'confirmed':'local');
    if(Object.hasOwn(fault,label)){
      assert.equal(r.paths.length,r.requests);
      assert.equal(r.updateError.code,fault[label]);
      if(label!=='quota')assert.ok(r.paths.some(path=>path.endsWith(packPath(delta[0]))));
      assert.deepEqual(r.completed,[report.original]);
    } else if (['upgrade','rollback','reupgrade'].includes(label)) {
      assert.equal(r.requests,r.paths.length);
      const allowed=label==='rollback'?restore:delta;
      for(const path of r.paths)assert.ok(allowed.some(hash=>path.endsWith(packPath(hash))));
      assert.equal(new Set(r.paths).size,r.requests);
    } else assert.equal(r.requests,0);
    if(r.before!=null)assert.ok(r.peak>=r.before && r.peak>=r.after);
    rows.push([label,v.mode,v.id,v.bundle,v.map,r.ms,r.requests,r.before,r.peak,r.after??v.storage.usage,r.completed?.length,file]);
    console.log(label,r.ms,r.requests,r.peak??v.storage.usage);
  }
}
if(mode==='evict'){
  rows.push(['版本','安装ID','轮次','重进ms','页面堆B','解码B','原始B','解码条目','原始条目','引用数','场景数','音乐数',
    '热状态','证据','Worker数','Worker总堆B','累计驱逐','累计解码','曲目','音频状态','菜单数','电池温度C']);
  const workerSize=m=>m.workers.heaps.reduce((sum,h)=>sum+h.usedSize,0);
  const route=['200020000','200030000','200040000','200050000','200000000'];
  const reentry=[];
  for(const name of names){
    const [file,r]=one(new RegExp('^evict-'+name+'-[0-9]+-[0-9]+[.]json$'));
    check(r.v,name);
    const [,installed]=one(new RegExp('^'+name+'-install-[0-9]+[.]json$'));
    assert.equal(r.v.id,installed.v.id);
    assert.equal(r.v.browser,installed.v.browser);
    assert.ok(r.solo && r.endThermal==='0');
    assert.deepEqual(JSON.parse(r.v.settings),settings);
    assert.equal(r.v.mode,'local');
    assert.deepEqual(r.trips.map(t=>t.id),['200000000',...Array(6).fill(route).flat()]);
    assert.equal(r.memory.length,6);
    const hasWorkers=r.memory.every(m=>m.workers.heaps.length>0 && !m.workers.errors.length);
    for(const [i,m] of r.memory.entries()){
      const {lap,snap,heap,holdMs,thermal}=m;
      assert.equal(lap,i);
      assert.equal(thermal,'0');
      assert.equal(holdMs,r.trips[(i+1)*5].holdMs);
      assert.ok(snap.visible && snap.scenes===1 && snap.audio===1 && snap.map==='200000000');
      for(const key of ['active','queued','rawActive','rawQueued'])assert.equal(snap[key],0);
      assert.equal(snap.track,r.memory[0].snap.track);
      assert.equal(snap.menu,r.memory[0].snap.menu);
      if(hasWorkers)assert.deepEqual(m.workers.heaps.map(h=>h.name).sort(),r.memory[0].workers.heaps.map(h=>h.name).sort());
      rows.push([name,r.v.id,i,holdMs,heap.usedSize,snap.bytes,snap.rawBytes,snap.entries,snap.rawEntries,
        snap.refs,snap.scenes,snap.audio,thermal,file,m.workers.heaps.length,hasWorkers?workerSize(m):'',
        snap.evictions,snap.decodes,snap.track,snap.audioState,snap.menu,m.batteryC]);
    }
    const times=r.memory.slice(1).map(m=>m.holdMs);
    reentry.push(times);
    console.log(name,'re-entry',percentile(times,.5),percentile(times,.95),Math.max(...times));
    const metrics={page:m=>m.heap.usedSize,decoded:m=>m.snap.bytes,raw:m=>m.snap.rawBytes};
    if(hasWorkers)metrics.workers=workerSize;
    else console.warn(name,'Dedicated Worker heap unavailable');
    for(const [key,select] of Object.entries(metrics)){
      const list=r.memory.map(select);
      assert.ok(list.every(v=>Number.isFinite(v) && v>=0));
      const increasing=list.every((v,i)=>!i || v>list[i-1]);
      if(list.at(-1)>list[0]*1.1 || increasing){
        if(name==='original')console.warn('Existing control misses',name,key);
        else warnings.push([name,key]);
      }
      console.log(name,key,list.join(','),list[0]?((list.at(-1)/list[0]-1)*100).toFixed(2)+'%':'empty');
    }
  }
  const result=compareLoadTimes(...reentry);
  console.log('ms','re-entry',JSON.stringify(result));
  if(!result.passed)warnings.push(['re-entry',result]);
}
if(output)writeFileSync(output,rows.map(row=>row.join(',')).join('\n')+'\n',{flag:'wx'});
if(warnings.length){console.error('Investigate',warnings);process.exitCode=1}
