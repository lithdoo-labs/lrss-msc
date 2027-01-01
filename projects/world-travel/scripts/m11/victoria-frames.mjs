/** Offline diagnostics only. Never substitute a partial trial for delivery evidence. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {percentile,stats} from './metrics.mjs';

const regions=new Map([['101000000','010'],['104040002','010'],['105040305','012'],['105090900','012']]);
const codes={idle:null,right:'ArrowRight',left:'ArrowLeft',Q:'KeyQ',E:'KeyE',X:'KeyX'};
export const focusMs=5000;
export function focusScenario(name){
  if(!name.startsWith('focus-'))return null;
  const [,id,phase,...extra]=name.split('-');
  assert.ok(!extra.length && regions.has(id) && Object.hasOwn(codes,phase),'Unknown focus map or input');
  return {id,region:regions.get(id),phase,code:codes[phase]};
}

// AOSP FrameTracker::dumpStats writes desired, actual, ready (nanoseconds).
// Pending fences use INT64_MAX. Keep missing times distinct from instant work.
export function surfaceSample(lines,focused){
  const start=+lines.shift(),end=+lines.pop(),period=+lines.shift();
  const times=[],ready=[];
  const valid=t=>t>0 && t<9e11;
  for(const line of lines){
    const [,actual,available]=line.trim().split(/\s+/);
    const presented=Number(actual)/1e6,signal=Number(available)/1e6;
    if(!valid(presented))continue;
    times.push(presented);
    if(focused)ready.push(valid(signal) && signal<=presented ? signal : null);
  }
  return {start,end,period,times,...(focused && {ready})};
}

// The latency ring uses device uptime. Convert only for selection and correlation,
// keeping the native timestamps for rounding at the strict 40/100 ms cutoffs.
export function surfaceTimeline(samples,page){
  const offset=Math.min(...samples.map(s=>(s.start+s.end)/2-Math.max(...s.times)));
  const all=[...new Set(samples.flatMap(s=>s.times))].sort((a,b)=>a-b);
  return {offset,presented:all.filter(t=>t+offset>=page.start&&t+offset<=page.end)};
}

function inputPhases({keys,start,end},focus){
  const pair=code=>[['keydown',code],['keyup',code]];
  const expected=focus ? (focus.code ? pair(focus.code) : []) : [
    ...['ArrowRight','ArrowLeft','ArrowDown'].flatMap(code=>[['keydown',code],...pair('KeyZ'),['keyup',code]]),
    ...['KeyQ','KeyE','KeyX'].flatMap(pair),
  ];
  assert.ok(keys.length===expected.length && keys.every(([t,type,code],i)=>
    t>=(i?keys[i-1][0]:start) && t<=end && type===expected[i][0] && code===expected[i][1]),
  'Incomplete or unexpected input sequence');
  if(focus){
    const held=focus.code ? keys[1][0]-keys[0][0] : end-start;
    assert.ok(held>=focusMs-100,'Truncated focus window');
  }else{
    assert.ok(keys[0][0]-start>=2100 && end-keys.at(-1)[0]>=500,'Truncated mixed window');
  }
  // Z is nested in a direction. Keep the run/jump together. A gap crossing a
  // primary press or release is counted once, never split into shorter frames.
  return keys.filter(k=>k[2]!=='KeyZ').map(([t,type,code])=>{
    const phase=code.startsWith('Key') ? code.slice(3) : code.slice(5).toLowerCase();
    return {t,phase:type==='keydown'?phase:'after-'+phase};
  });
}

function changed(rows,start,end,column){
  const left=rows.findLastIndex(s=>s[0]<=start),right=rows.findIndex(s=>s[0]>=end);
  if(left<0 || right<0)return null;
  const samples=rows.slice(left,right+1);
  if(samples.some(s=>s[column]==null || s[column+1]==null))return null;
  return samples.some(s=>s[column]!==samples[0][column] || s[column+1]!==samples[0][column+1]);
}

// Holding a direction against a wall is not evidence of continuous movement.
function motion(rows,column){
  const counts={changed:0,unchanged:0,unknown:0};
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i];
    if([a[column],a[column+1],b[column],b[column+1]].some(x=>x==null))counts.unknown++;
    else if(a[column]!==b[column] || a[column+1]!==b[column+1])counts.changed++;
    else counts.unchanged++;
  }
  return counts;
}

function analyzeWindow(w,id,focus){
  const {page,samples,presented,offset}=w;
  assert.ok(page && [page.frames,page.keys,page.errors,page.tasks,page.snapshots,samples,presented].every(Array.isArray)
    && Number.isFinite(offset),'Incomplete window');
  const elapsedMs=page.end-page.start;
  assert.ok(page.visible && !page.errors.length && elapsedMs>0,'Invalid foreground window');
  assert.ok(page.snapshots.length && page.snapshots.every(s=>s[9]===id),'Missing or unexpected scene');
  assert.ok(samples.length && samples.every((s,i)=>s.times.length && Math.abs(s.period-16666667)<1000 &&
    (!i || samples[i-1].times.some(t=>s.times.includes(t)))),'Surface ring discontinuity');
  assert.deepEqual(surfaceTimeline(samples,page),{offset,presented},'Surface timestamps disagree with raw samples');
  const phases=inputPhases(page,focus);
  const {probe}=page;
  if(focus)assert.ok(Array.isArray(probe?.hits) && probe.positions?.length===page.frames.length &&
    probe.positions.every((s,i)=>s[0]===page.frames[i]),'Missing per-frame probe');
  const positions=probe?.positions??page.snapshots;
  const ready=new Map();
  for(const sample of samples)sample.ready?.forEach((t,i)=>{
    if(Number.isFinite(t) && t>0 && t<=sample.times[i])ready.set(sample.times[i],t);
  });
  const events=[];
  function stream(name,times,shift){
    assert.ok(times.at(-1)-times[0]>=.9*elapsedMs &&
      times.every((t,i)=>Number.isFinite(t) && (!i || t>times[i-1])),'Insufficient '+name+' coverage');
    const metrics=stats(times);
    assert.deepEqual(metrics,w[name],'Inconsistent '+name+' metrics');
    const byPhase={};
    for(let i=1;i<times.length;i++){
      const start=times[i-1]+shift,end=times[i]+shift;
      const ms=+(times[i]-times[i-1]).toFixed(2);
      const phase=phases.some(k=>k.t>start && k.t<end) ? 'transition' :
        phases.findLast(k=>k.t<=start)?.phase??'idle';
      const row=byPhase[phase]??={n:0,over40:0,over100:0,max:0};
      row.n++;
      if(ms>40)row.over40++;
      if(ms>100)row.over100++;
      row.max=Math.max(row.max,ms);
      if(ms<=(name==='raf'?40:100))continue;
      const signal=name==='surface'?ready.get(times[i]):undefined;
      events.push({stream:name,phase,startMs:Math.round(start-page.start),ms,
        ...(name==='surface' && {readyToPresentMs:signal==null?null:+(times[i]-signal).toFixed(2)}),
        moved:changed(positions,start,end,1),cameraMoved:probe?changed(positions,start,end,3):null,
        // The first sample establishes the pose, not a change. These counts
        // describe the page and do not imply a pixel reached the display.
        poseChanges:probe?.poses?.length?probe.poses.filter(([t],i)=>i>0 && start<t && t<=end).length:null,
        hits:probe?probe.hits.filter(([t])=>start<t && t<=end).length:null,
        longTasks:page.tasks.filter(([t,d])=>t<end && t+d>start).length});
    }
    return {...metrics,byPhase};
  }
  const raf=stream('raf',page.frames,0),surface=stream('surface',presented,offset);
  return {elapsedMs,raf,surface,events,hits:probe?.hits.length??null,
    poseChanges:probe?.poses?.length ? probe.poses.length-1 : null,
    motion:probe?{player:motion(positions,1),camera:motion(positions,3)}:null};
}

function summarize(windows,name){
  const streams=windows.map(w=>w[name]);
  const elapsedMs=windows.reduce((n,w)=>n+w.elapsedMs,0);
  const total=k=>streams.reduce((n,s)=>n+s[k],0);
  const byPhase={};
  for(const stream of streams)for(const [phase,row] of Object.entries(stream.byPhase)){
    const sum=byPhase[phase]??={n:0,over40:0,over100:0,max:0};
    for(const k of ['n','over40','over100'])sum[k]+=row[k];
    sum.max=Math.max(sum.max,row.max);
  }
  return {n:total('n'),medianP99:percentile(streams.map(s=>s.p99),.5),max:Math.max(...streams.map(s=>s.max)),
    over40:total('over40'),over100:total('over100'),perMinute100:total('over100')*60000/elapsedMs,byPhase};
}

export function analyzeVictoria(trial){
  assert.ok(trial.mode==='victoria' && trial.v.mode==='local','Expected offline Victoria data');
  const focus=focusScenario(trial.scenario),maps={},rejected=[];
  for(const [index,w] of trial.windows.entries()){
    const id=focus?.id??w.label.slice(-9);
    if(!regions.has(id))continue;
    try{
      assert.equal(w.label,focus ? trial.scenario : trial.scenario+'-'+id,'Unexpected window label');
      const window=analyzeWindow(w,id,focus);
      (maps[id]??={windows:[]}).windows.push({index,...window});
    }catch(error){
      if(!(error instanceof assert.AssertionError))throw error;
      rejected.push({index,label:w.label,reason:error.message.split('\n')[0]});
    }
  }
  for(const map of Object.values(maps)){
    map.raf=summarize(map.windows,'raf');
    map.surface=summarize(map.windows,'surface');
    const gaps=map.windows.flatMap(w=>w.events.filter(e=>e.stream==='surface'));
    map.surface.gapMovement={changed:gaps.filter(e=>e.moved).length,
      unchanged:gaps.filter(e=>e.moved===false).length,unknown:gaps.filter(e=>e.moved===null).length};
  }
  return {scenario:trial.scenario,run:trial.n,bundleId:trial.v.bundle,interrupted:!!trial.failure,rejected,maps};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const inputs=process.argv.slice(2);
  assert.ok(inputs.length,'Usage: node scripts/m11/victoria-frames.mjs INPUT.json [...]');
  for(const input of inputs)console.log(JSON.stringify(analyzeVictoria(JSON.parse(await readFile(input,'utf8')))));
}
