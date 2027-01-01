import assert from 'node:assert/strict';
import {percentile} from './metrics.mjs';

const round=n=>+n.toFixed(2);
const inside=(times,a,b)=>times.filter(t=>t>a && t<=b);
function cadence(times){
  if(!times)return null;
  const gaps=times.slice(1).map((t,i)=>round(t-times[i]));
  return {count:times.length,maxMs:gaps.length?Math.max(...gaps):null,over40:gaps.filter(x=>x>40).length};
}

// Each clock stays in milliseconds. Worker and DOM readings share timeOrigin
// + now(), Chromium and Android are joined only at matched presentations.
// Count actual changes. A held direction alone can mean pushing on a wall.
export function motionTimeline(w,workerValid,ready){
  const {page,trace,worker,presented}=w;
  const {start,end,probe:{motion:{frames,applied}}}=page;
  assert.ok(frames.length===page.frames.length && frames.length>0 &&
    frames.every(([t,n],i)=>t>=start && t<=end && (!i || t>=frames[i-1][0]) && Number.isFinite(n)),
    'Missing callback or field paint data');
  assert.ok(applied.length && applied.every((row,i)=>row.length===5 && row.every(Number.isFinite) &&
    row[0]>=start && row[0]<=end && (!i || row[0]>=applied[i-1][0])),'Missing applied coordinates');
  const changed=col=>applied.slice(1).filter((row,i)=>row[col]!==applied[i][col] ||
    row[col+1]!==applied[i][col+1]).map(row=>row[0]);
  const player=changed(1),camera=changed(3);
  // Projection rows are observations at the producer, not acknowledgments.
  // Count all non-empty patches, including those without a player update.
  const publications=workerValid && worker.projection.every(row=>!row[2] || row[10]>=0)
    ? worker.projection.filter(row=>row[2]>0)
    .map(row=>worker.origin+row[10]).filter(t=>t>=start && t<=end):null;
  const summary={fps:round(presented.length*1000/(end-start)),workerPublications:cadence(publications),
    player:cadence(player),camera:cadence(camera),renderer:null};
  const shift=trace?trace.clock-trace.ts/1000:w.offset;
  const events=trace?.events??[];
  const stamps=name=>events.filter(row=>row[1]===name).map(row=>row[0]/1000);
  const main=stamps('ProxyMain::BeginMainFrame'),empty=stamps('noUpdate');
  const commits=stamps('LayerTreeHostImpl::FinishCommit'),draws=stamps('DrawFrame');
  const swaps=stamps('SwapEndToPresentationCompositorFrame');
  const unchanged=[];
  const matched=t=>swaps.some(s=>Math.abs(t-s)<=.02);
  const inWindow=times=>inside(times,start-shift,end-shift);
  if(trace){
    assert.ok(Number.isFinite(shift) && main.length && swaps.length,'Missing renderer timing');
    // Cross-check Chromium's explicit reason against the same main frame.
    // Coordinates or field paint counters alone can't classify a skipped frame.
    const callbacks=frames.map(([t])=>t-shift);
    let unchangedField=0;
    for(let i=0;i<main.length-1;i++){
      const a=main[i],b=main[i+1];
      const skipped=inside(empty,a,b);
      if(a<start-shift || a>end-shift || skipped.length!==1 || inside(commits,a,b).length)continue;
      const k=callbacks.findIndex(t=>t>=a-.15);
      if(k>0 && callbacks[k]<b-.15 && !(callbacks[k+1]<b-.15) && frames[k][1]===frames[k-1][1]){
        unchangedField++;
        if(!inside(player,frames[k-1][0],frames[k][0]).length &&
          !inside(camera,frames[k-1][0],frames[k][0]).length)unchanged.push(skipped[0]);
      }
    }
    summary.renderer={main:inWindow(main).length,noUpdate:inWindow(empty).length,
      unchangedField,unchangedFieldAndPosition:unchanged.length,otherAbort:inWindow(stamps('otherAbort')).length,
      commits:cadence(inWindow(commits)),draws:cadence(inWindow(draws)),
      matched:presented.filter(matched).length,presented:presented.length};
  }
  // Async trace IDs are reused. Pair each end with a single open begin,
  // then match the native presentation, never the nearest preceding draw.
  const pending=new Map(),links=[];
  for(const [time,name,id] of events){
    if(name==='submit')pending.set(id,pending.has(id)?null:{submit:time/1000});
    else if(pending.get(id) && ['receive','startDraw','swapStart','available','bufferReady','latch','swapEnd'].includes(name)){
      pending.get(id)[name]=time/1000;
    }
    if(name==='present'){
      links.push([time/1000,pending.get(id)]);
      pending.delete(id);
    }
  }
  function submission(t){
    const rows=links.filter(([p])=>Math.abs(t-p)<=.02);
    // A single displayed buffer can have several latency reporters. Merge
    // only exact duplicates, never distinct submissions with the same end.
    const frame=rows[0]?.[1];
    if(!frame || frame.submit>=t || !rows.every(([p,f])=>p===rows[0][0] && f &&
      Object.keys(f).length===Object.keys(frame).length && Object.keys(frame).every(k=>frame[k]===f[k])))return null;
    if(frame.bufferReady!=null && ready.get(t)!=null && Math.abs(frame.bufferReady-ready.get(t))>.02)return null;
    return frame;
  }
  const pairs=new Map(presented.map(t=>[t,submission(t)]));
  const drawMs=f=>f && f.swapStart>=f.startDraw ? round(f.swapStart-f.startDraw) : null;
  // Attribute counter deltas by callback sample, not by assumed pixel
  // identity. One refresh before submission is a correlation window.
  const refreshMs=w.samples[0].period/1e6;
  function fieldPaints(t){
    const until=t+shift,from=until-refreshMs;
    const before=frames.findLast(row=>row[0]<=from),after=frames.findLast(row=>row[0]<=until);
    return before && after && after[0]>from && after[1]>=before[1]?after[1]-before[1]:null;
  }
  if(trace){
    const latency=Array.from(pairs.values(),drawMs).filter(Number.isFinite);
    const paints=Array.from(pairs.values(),f=>f && fieldPaints(f.submit)).filter(Number.isFinite);
    summary.renderer.paintsBeforeSubmit=paints.length?{n:paints.length,p50:percentile(paints,.5),
      p95:percentile(paints,.95),max:Math.max(...paints)}:null;
    summary.renderer.readyMatched=presented.filter(t=>pairs.get(t)?.bufferReady!=null && ready.get(t)!=null).length;
    summary.renderer.drawToSwapMs=latency.length?{n:latency.length,p50:percentile(latency,.5),
      p95:percentile(latency,.95),max:Math.max(...latency)}:null;
  }
  function gap(previous,current){
    const linked=trace && matched(previous) && matched(current);
    if(trace && !linked)return null;
    const first=pairs.get(previous),last=pairs.get(current);
    const paired=first!=null && last!=null && last.submit>first.submit;
    // Context for the gap between the two submissions, or between the two
    // presentations if either endpoint is ambiguous. Never infer a drop from
    // an unchanged position or attribute an unpaired commit to a given buffer.
    const a=paired?first.submit:previous,b=paired?last.submit:current;
    const count=times=>times?inside(times,a+shift,b+shift).length:null;
    return {basis:paired?'submit':linked?'present':'estimated',
      submitIntervalMs:paired?round(b-a):null,
      submitToPresentChangeMs:paired?round((current-b)-(previous-a)):null,
      previousDrawToSwapMs:paired?drawMs(first):null,drawToSwapMs:paired?drawMs(last):null,
      paintsBeforeSubmit:paired?fieldPaints(b):null,
      // Adjacent timestamps for the same stage. Missing steps are unknown.
      ...(paired && {intervalMs:Object.fromEntries(Object.keys(first).filter(key=>
        key!=='submit' && Number.isFinite(last[key])).map(key=>[key,round(last[key]-first[key])]))}),
      workerPublications:count(publications),playerChanges:count(player),cameraChanges:count(camera),
      unchangedFieldAndPosition:linked?inside(unchanged,a,b).length:null,
      noUpdate:linked?inside(empty,a,b).length:null,commits:linked?inside(commits,a,b).length:null,
      draws:linked?inside(draws,a,b).length:null};
  }
  return {summary,gap};
}
