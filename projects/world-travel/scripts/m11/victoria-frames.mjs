/** Offline diagnostics only. Never substitute a partial trial for delivery evidence. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {percentile,stats,summarizeWorker} from './metrics.mjs';
import {motionTimeline} from './motion-timeline.mjs';

const regions=new Map([['101000000','010'],['104040002','010'],['105040305','012'],['105090900','012'],['910000000',null]]);
const codes={idle:null,right:'ArrowRight',left:'ArrowLeft',Q:'KeyQ',E:'KeyE',X:'KeyX'};
export const focusMs=5000;
export function focusScenario(name){
  if(name==='training-Q' || name==='training-E'){
    const phase=name.slice(-1);
    return {id:'104040002',region:'010',phase,code:codes[phase],approach:true};
  }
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

// Compute ΔP = ΔR + ΔW in the native layer clock. Round each term only once.
function waits(ready,previous,current){
  const a=ready.get(previous),b=ready.get(current);
  const round=ms=>+ms.toFixed(2);
  return {
    readyToPresentMs:b==null?null:round(current-b),
    previousWaitMs:a==null?null:round(previous-a),
    readyIntervalMs:a==null||b==null?null:round(b-a),
    waitChangeMs:a==null||b==null?null:round((current-b)-(previous-a)),
  };
}

// Preserve the original bracketed result. Changes crossing either edge
// cannot establish motion strictly inside the gap.
function movement(rows,start,end,column){
  const before=rows.findLast(s=>s[0]<=start),after=rows.find(s=>s[0]>=end);
  const inner=rows.filter(s=>start<s[0] && s[0]<end);
  function changed(samples){
    if(samples.length<2 || samples.some(s=>s?.[column]==null || s[column+1]==null))return null;
    return samples.some(s=>s[column]!==samples[0][column] || s[column+1]!==samples[0][column+1]);
  }
  const edges=[changed([before,inner[0]]),changed([inner.at(-1),after])];
  return {any:changed([before,...inner,after]),inside:changed(inner),
    boundary:edges.includes(true)?true:edges.includes(null)?null:false};
}

function effectSummary(frames){
  if(!frames.length)return null;
  const known=key=>frames.every(f=>Number.isFinite(f[key]));
  const peak=key=>known(key)?Math.max(...frames.map(f=>f[key])):null;
  const result={samples:frames.length,peakSlots:peak('slots'),peakVisible:peak('visible'),
    peakReady:peak('ready'),peakOffscreen:peak('offscreen'),peakArrows:peak('arrows'),
    peakArrowHosts:peak('arrowHosts'),peakArrowBatches:peak('arrowBatches')};
  for(const key of ['draws','arrowDraws','resizes','created','rebound','clears','bindMs','canvasPixels','imageDraws','decodes','skillDecodes']){
    result[key]=known(key)?frames.reduce((n,f)=>n+f[key],0):null;
  }
  return result;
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

// Only aggregate fully contained batches. A truncated ring must not certify
// a fast run by silently dropping the beginning of the input window.
function workerSummary({worker,page}){
  const {origin,log,projection}=worker;
  const {start,end}=page;
  const summary=summarizeWorker(worker,start,end);
  const batches=log.filter(b=>origin+b.t>=start && origin+b.t+b.duration<=end);
  const covered=origin+log[0]?.t<=start &&
    origin+log.at(-1)?.t+log.at(-1)?.duration>=end-20;
  const revisions=projection.filter(r=>r[1]>batches[0]?.revBefore && r[1]<=batches.at(-1)?.revAfter);
  const stages={};
  for(const key of ['prepareMs','stageMs','publishMs','commitMs']){
    const costs=batches.map(b=>b[key]);
    stages[key]=costs.length?{p99:percentile(costs,.99),max:Math.max(...costs)}:null;
  }
  const failed=batches.filter(b=>!b.success).length;
  return {...summary,valid:summary.valid && covered && !failed,covered,failed,stages,
    zeroPatches:revisions.length===batches.at(-1)?.revAfter-batches[0]?.revBefore
      ?revisions.filter(row=>row[2]===0).length:null,
    damage:batches.filter(b=>b.hits).map(b=>({startMs:Math.round(origin+b.t-start),
      duration:b.duration,hits:b.hits,shots:b.shots,shotNodes:b.shotNodes,revision:b.revAfter}))};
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
  const timing=probe?.timing?.frames;
  const ready=new Map();
  for(const sample of samples)sample.ready?.forEach((t,i)=>{
    const actual=sample.times[i];
    if(!Number.isFinite(t) || t<=0 || t>actual)return;
    // Overlapping ring reads can fill a pending fence. Conflicting signals
    // for the same presentation remain unknown even after another read.
    ready.set(actual,ready.has(actual) && ready.get(actual)!==t?null:t);
  });
  const worker=w.worker?.projection ? workerSummary(w) : null;
  const timeline=probe?.motion ? motionTimeline(w,worker?.valid && worker.zeroPatches!=null,ready) : null;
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
      const threshold=name==='raf' || timeline ? 40 : 100;
      if(ms<=threshold)continue;
      const player=movement(positions,start,end,1),camera=probe?movement(positions,start,end,3):null;
      events.push({stream:name,phase,startMs:Math.round(start-page.start),ms,
        ...(name==='surface' && waits(ready,times[i-1],times[i])),
        ...(name==='surface' && timeline && {pipeline:timeline.gap(times[i-1],times[i])}),
        moved:player.any,movedInside:player.inside,movedAtBoundary:player.boundary,
        cameraMoved:camera?.any??null,cameraMovedInside:camera?.inside??null,cameraMovedAtBoundary:camera?.boundary??null,
        ...(timing && {effects:effectSummary(timing.filter(f=>start<f.raf && f.raf<=end))}),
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
    ...(worker && {worker}),
    ...(timeline && {pipeline:timeline.summary}),
    ...(timing && {effects:effectSummary(timing)}),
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
  const motion=['market-motion','dungeon-motion'].includes(trial.scenario),maps={},rejected=[];
  for(const [index,w] of trial.windows.entries()){
    try{
      const focus=focusScenario(motion?w.label:trial.scenario);
      const id=focus?.id??w.label.slice(-9);
      if(motion){
        const market=trial.scenario==='market-motion';
        assert.ok(focus && (market ? id==='910000000' : ['105040305','105090900'].includes(id)) &&
          w.page?.probe?.motion,'Invalid movement window');
      }else{
        if(!regions.has(id))continue;
        assert.equal(w.label,focus ? trial.scenario : trial.scenario+'-'+id,'Unexpected window label');
      }
      const window=analyzeWindow(w,id,focus);
      (maps[id]??={windows:[]}).windows.push({index,...(motion&&{phase:focus.phase}),...window});
    }catch(error){
      if(!(error instanceof assert.AssertionError))throw error;
      rejected.push({index,label:w.label,reason:error.message.split('\n')[0]});
    }
  }
  for(const map of Object.values(maps)){
    map.raf=summarize(map.windows,'raf');
    map.surface=summarize(map.windows,'surface');
    const gaps=map.windows.flatMap(w=>w.events.filter(e=>e.stream==='surface' && e.ms>100));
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
