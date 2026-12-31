/** Distinguish paired release samples from matched Worker timing builds.
 * node usb-summary.mjs .work/m11-0/usb [--timing] [--first N] [--solo] [--csv NEW_FILE]
 */
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {stats,percentile,summarizeWorker,compareLoadTimes} from './metrics.mjs';

const {positionals,values}=parseArgs({allowPositionals:true,options:{
  timing:{type:'boolean'},solo:{type:'boolean',default:false},
  first:{type:'string',default:'1'},csv:{type:'string'}
}});
assert.equal(positionals.length,1,'Expected a USB evidence directory');
const [dir]=positionals;
const {timing:probe,csv,solo}=values;
const first=Number(values.first);
assert.ok(Number.isSafeInteger(first) && first>0);
const names=['original','candidate'].map(n=>(probe?'timing-':'')+n);
const files=readdirSync(dir);
const read=name=>JSON.parse(readFileSync(join(dir,name),'utf8'));
const releases=new Map();
const installs=new Map();
let browser;
for(const name of names){
  const version=name.replace(/^timing-/,'');
  const parent=process.env['M11_'+version.toUpperCase()+'_DIR'] ?? join(dir,'..',version);
  const record=probe?read(name+'.json'):null;
  const installed=record?.stagingDir??parent;
  const get=(base,kind)=>JSON.parse(readFileSync(join(base,'installation-'+kind+'.json'),'utf8'));
  const launch=get(installed,'launch');
  releases.set(name,launch);
  const initial=files.filter(f=>f.startsWith(name+'-install-') && f.endsWith('.json'));
  assert.equal(initial.length,1,'Expected one isolated installation of '+name);
  const {v,local}=read(initial[0]);
  assert.ok(v.id && v.sw && v.browser && v.mode==='confirmed');
  assert.equal(v.bundle,launch.bundleId);
  assert.equal(v.sha,launch.index.sha256);
  assert.equal(v.id,local.id);
  assert.equal(local.mode,'local');
  browser??=v.browser;
  assert.equal(v.browser,browser);
  installs.set(name,v);
  if(!probe)continue;
  assert.equal(record.bundleId,launch.bundleId);
  const original=get(parent,'index'),timing=get(installed,'index');
  assert.deepEqual(timing.content,original.content);
  const worker='subsystems/adventure-map.mjs';
  const remaining=index=>index.executables.filter(e=>e.logicalModule!==worker).map(e=>[e.logicalModule,e.contentVersion]);
  assert.deepEqual(remaining(original),remaining(timing));
  assert.equal(timing.executables.find(e=>e.logicalModule===worker).contentVersion,record.sourceHash);
}
const list=[];
const rows=['版本,组别,安装包ID,地图,场景,离线重载ms,按键至就绪ms,折返按键至就绪ms,时长ms,页面采样数,页面P50,页面P95,页面P99,页面最大,页面超过40,页面超过100,呈现采样数,呈现P50,呈现P95,呈现P99,呈现最大,呈现超过40,呈现超过100,首次按键,模拟步数,单步P99,单步最大,批次P99,批次最大,丢弃步数,提交次数,热状态始,热状态终,本地文件'];
if(solo)rows[0]+=',启动方式,电池温度始C,电池温度终C,单步P50,单步P95,单步超过40,单步超过100,最慢步开始ms';
let last=0;
for(let n=first;n<first+5;n++)for(const name of names){
  const valid=files.filter(f=>f.startsWith('trial-'+name+'-'+n+'-')).filter(f=>!read(f).failure);
  assert.equal(valid.length,1,'Need one complete sample for '+name+' '+n);
  const file=valid[0],r=read(file);
  const manifest=releases.get(name);
  assert.equal(r.v.bundle,manifest.bundleId);
  assert.equal(r.v.sha,manifest.index.sha256);
  assert.equal(r.v.id,installs.get(name).id);
  assert.equal(r.v.sw,installs.get(name).sw);
  assert.equal(r.v.browser,browser);
  assert.ok(r.v.ready && !r.v.error && r.v.map==='910000000');
  assert.equal(r.n,n);
  assert.equal(r.name,name);
  assert.ok(r.start>last,'Samples are not alternating');last=r.start;
  assert.deepEqual(JSON.parse(r.v.settings),{loadout:'marksman',speed:140,jump:123});
  assert.ok(r.v.visible && r.v.mode==='local' && r.v.installed==='complete');
  assert.deepEqual(r.v.view,[640,325,1.5]);
  assert.ok(r.thermal==='0' && r.endThermal==='0');
  assert.equal(!!r.solo,solo,'Cannot mix reload and single-tab launches');
  if(solo)assert.ok(r.solo && Number.isFinite(r.batteryC) && Number.isFinite(r.endBatteryC));
  assert.deepEqual(r.trips.map(t=>t.id),['200000000','200020000','200000000','200020000']);
  assert.deepEqual(r.windows.map(w=>w.label),['walk','battle']);
  for(const [i,w] of r.windows.entries()){
    const {page,samples}=w;
    assert.ok(page.visible && !page.errors.length);
    assert.ok(samples.every((s,j)=>Math.abs(s.period-16666667)<1000&&(!j||samples[j-1].times.some(t=>s.times.includes(t)))),'Surface ring buffer discontinuity');
    assert.ok((w.presented.at(-1)-w.presented[0])/(page.end-page.start)>=.9,'Surface window coverage below 90%');
    assert.deepEqual(stats(page.frames),w.raf);
    assert.deepEqual(stats(w.presented),w.surface);
    assert.ok(w.raf.n>300 && w.surface.n>300);
    assert.ok(new Set(page.snapshots.map(a=>a[1])).size>1);
    if(i)assert.ok(page.snapshots.some(a=>a[4]===29)&&page.snapshots.some(a=>a[8]>0),'Missing enemies or damage');
    const keys=page.keys.filter(k=>k[1]==='keydown');
    assert.deepEqual(keys.map(k=>k[2]),i?['ArrowRight','KeyZ','KeyQ','KeyE','KeyX','KeyV','KeyQ']:['ArrowRight','ArrowLeft','ArrowRight','ArrowLeft']);
    const gaps=[];
    for(const [stream,times] of [['page',page.frames],['surface',w.presented.map(t=>t+w.offset)]]){
      for(let k=1;k<times.length;k++){
        const t=times[k],gap=+(t-times[k-1]).toFixed(2);
        if(gap<=100)continue;
        const key=keys.findLast(a=>a[0]<=t);
        const overlapping=w.worker?.log.filter(b=>b.t+w.worker.origin<=t&&b.t+b.duration+w.worker.origin>=t-gap);
        gaps.push({stream,ms:+gap.toFixed(1),key:key?.[2],fromKeyMs:key&&Math.round(t-key[0]),
          tasks:page.tasks.filter(([at,d])=>at<t&&at+d>t-gap).length,
          steps:overlapping?.reduce((n,b)=>n+b.ticks.length,0),
          maxBatch:overlapping?.length?+Math.max(...overlapping.map(b=>b.duration)).toFixed(1):undefined});
      }
    }
    if(gaps.length)console.log(name,n,w.label,JSON.stringify(gaps));
    if(probe){
      assert.deepEqual(w.steps,summarizeWorker(w.worker,page.start,page.end));
      assert.ok(w.steps.valid && w.steps.ticks>200);
      const {origin,log}=w.worker;
      const steps=log.filter(b=>origin+b.t>=page.start && origin+b.t+b.duration<=page.end).flatMap(b=>b.ticks);
      const durations=steps.map(t=>t[2]);
      w.steps.p50=percentile(durations,.5);
      w.steps.p95=percentile(durations,.95);
      w.steps.over40=durations.filter(v=>v>40).length;
      w.steps.over100=durations.filter(v=>v>100).length;
      w.steps.slowest=Math.round(origin+steps.find(t=>t[2]===w.steps.max)[1]-page.start);
    }
    const fields=x=>[x.n,x.p50,x.p95,x.p99,x.max,x.over40,x.over100];
    rows.push([name,n,r.v.bundle,r.trips[i].id,w.label,r.startupMs,r.trips[i].holdMs,r.trips[i+2].holdMs,
      Math.round(page.end-page.start),...fields(w.raf),...fields(w.surface),keys[0][2],w.steps?.ticks,
      ...['p99','max','p99Batch','maxBatch'].map(k=>w.steps?.[k]?.toFixed(2)),w.steps?.discarded,w.steps?.publications,
      r.thermal,r.endThermal,file,...(solo?['冷开标签',r.batteryC,r.endBatteryC,
        w.steps?.p50.toFixed(2),w.steps?.p95.toFixed(2),w.steps?.over40,w.steps?.over100,w.steps?.slowest]:[])].join(','));
  }
  list.push(r);
}
const summary=values=>[percentile(values,.5),percentile(values,.95),Math.max(...values)].map(x=>+x.toFixed(2));
const warnings=[];
const baselineWarnings=[];
if(solo && !probe){
  for(const [i,label] of ['coldTab','city','park','warmCity','warmPark'].entries()){
    const [old,next]=names.map(name=>list.filter(r=>r.name===name).map(r=>i?r.trips[i-1].holdMs:r.startupMs));
    const result=compareLoadTimes(old,next);
    console.log('ms',label,JSON.stringify(result));
    if(!result.passed)warnings.push([label,result]);
  }
}
for(const name of names){
  const samples=list.filter(r=>r.name===name);
  const metrics={[samples[0].solo?'coldTab':'reload']:summary(samples.map(r=>r.startupMs)),trips:samples[0].trips.map((_,i)=>summary(samples.map(r=>r.trips[i].holdMs)))};
  console.log(name,JSON.stringify(metrics));
  for(const label of ['walk','battle']){
    const windows=samples.map(r=>r.windows.find(w=>w.label===label));
    const sum=f=>windows.reduce((n,w)=>n+f(w),0);
    for(const kind of ['raf','surface']){
      const parts=windows.map(w=>w[kind]);
      const group={count:sum(w=>w[kind].n),duration:Math.round(sum(w=>w.page.end-w.page.start)),over40:sum(w=>w[kind].over40),
        over100:sum(w=>w[kind].over100)};
      for(const key of ['p50','p95','p99','max'])group[key]=summary(parts.map(x=>x[key]));
      console.log(name,label,kind,JSON.stringify(group));
      // Additional instrumentation changes page workload. Only sealed, uninstrumented
      // runs qualify the presentation. Preserve absolute misses in the control.
      if(probe)continue;
      const issues=name===names[0]?baselineWarnings:warnings;
      if(kind==='raf'&&label==='walk'&&group.p95[0]>20)issues.push(name+' walk P95');
      if(kind==='raf'&&label==='battle'&&group.p99[0]>33.4)issues.push(name+' battle P99');
      if(name===names[1])for(const key of ['p95','p99']){
        const old=summary(list.filter(r=>r.name===names[0]).map(r=>r.windows.find(w=>w.label===label)[kind][key]))[0];
        if(group[key][0]>old*1.1)warnings.push([name,label,kind,key,old,group[key][0]]);
      }
    }
    if(probe){
      const detail={discarded:sum(w=>w.steps.discarded)};
      for(const k of ['ticks','p50','p95','p99','max','p99Batch','maxBatch','caughtUp','maxSteps','publications'])detail[k]=summary(windows.map(w=>w.steps[k]));
      for(const k of ['over40','over100'])detail[k]=sum(w=>w.steps[k]);
      console.log(name,label,'steps',JSON.stringify(detail));
      const issues=name===names[0]?baselineWarnings:warnings;
      if(detail.p99[0]>20||detail.discarded||detail.over100)issues.push(name+' '+label+' Worker');
      if(name===names[1])for(const key of ['p95','p99']){
        const old=summary(list.filter(r=>r.name===names[0]).map(r=>r.windows.find(w=>w.label===label).steps[key]))[0];
        if(detail[key][0]>old*1.1)warnings.push([name,label,'worker',key,old,detail[key][0]]);
      }
    }
  }
}
if(csv)writeFileSync(csv,rows.join('\n')+'\n',{flag:'wx'});
if(baselineWarnings.length)console.error('Existing control misses',JSON.stringify(baselineWarnings));
if(warnings.length){console.error('Investigate',JSON.stringify(warnings));process.exitCode=1}
