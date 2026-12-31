/** node scripts/m11/summarize-victoria.mjs INPUT.json OUTPUT.json */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {percentile,stats} from './metrics.mjs';

const [input,output]=process.argv.slice(2);
const trial=JSON.parse(await readFile(input,'utf8'));
assert.ok(!trial.failure && trial.mode==='victoria' && trial.v.mode==='local');
const groups=new Map();
const quantiles=xs=>({n:xs.length,p50:percentile(xs,.5),p95:percentile(xs,.95),p99:percentile(xs,.99),max:Math.max(...xs)});
for (const w of trial.windows) {
  assert.ok(w.page.visible && !w.page.errors.length);
  const values=groups.get(w.label) ?? [];
  groups.set(w.label,values);
  const gaps=[];
  for(let i=1;i<w.presented.length;i++) {
    const end=w.presented[i]+w.offset, start=w.presented[i-1]+w.offset;
    const lengthMs=+(w.presented[i]-w.presented[i-1]).toFixed(2);
    if(lengthMs<=100)continue;
    const before=w.page.snapshots.findLast(s=>s[0]<=start);
    const after=w.page.snapshots.find(s=>s[0]>=end);
    const samples=w.page.snapshots.filter(s=>s[0]>=start && s[0]<=end);
    const movement=before && after ?
      new Set([before,...samples,after].map(s=>s[1]+'/'+s[2])).size>1 : null;
    const key=w.page.keys.findLast(k=>k[0]<=end);
    const frames=w.page.frames.filter(t=>t>=start && t<=end);
    gaps.push({startMs:Math.round(start-w.page.start),lengthMs,
      key:key?.slice(1)??[],movement,poses:[...new Set(samples.map(s=>s[3]))],
      callbacks:frames.length,actions:samples.filter(s=>s[6]||s[7]||s[8]).length});
  }
  const elapsedMs=w.page.end-w.page.start;
  const metrics=stamps=>{
    const m=stats(stamps);
    return {...m,perMinute40:m.over40*60000/elapsedMs,perMinute100:m.over100*60000/elapsedMs};
  };
  values.push({elapsedMs,page:metrics(w.page.frames),surface:metrics(w.presented),gaps,
    mobs:Math.max(...w.page.snapshots.map(s=>s[4])),damage:Math.max(...w.page.snapshots.map(s=>s[8]))});
}
const windows={};
for (const [key,measurements] of groups) {
  const summary={};
  for(const stream of ['page','surface']){
    const samples=measurements.map(x=>x[stream]);
    const sum=k=>samples.reduce((n,s)=>n+s[k],0);
    summary[stream]={intervals:sum('n'),over40:sum('over40'),over100:sum('over100')};
    for(const k of ['p50','p95','p99','max']){
      const values=samples.map(s=>s[k]);
      summary[stream][k]={median:percentile(values,.5),worst:Math.max(...values)};
    }
  }
  const gaps=measurements.flatMap(m=>m.gaps);
  assert.equal(gaps.length,summary.surface.over100);
  summary.surface.gapMovement={changed:gaps.filter(g=>g.movement).length,
    unchanged:gaps.filter(g=>g.movement===false).length,unknown:gaps.filter(g=>g.movement===null).length};
  windows[key]={summary,measurements};
}
const report={bundleId:trial.v.bundle,scenario:trial.scenario,
  trips:trial.trips.length,loads:quantiles(trial.trips.map(t=>t.holdMs)),
  audioStates:[...new Set(trial.trips.map(t=>t.snap.audioState))],windows};
await writeFile(output,JSON.stringify(report,null,2));
console.log({scenario:trial.scenario,trips:report.trips,windows:Object.keys(windows)});
