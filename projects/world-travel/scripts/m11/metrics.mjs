import assert from 'node:assert/strict';

export const percentile = (values,p) => values.toSorted((a,b)=>a-b)[Math.ceil(values.length*p)-1];
// Compare like-for-like, uninstrumented launches and trips. Time is measured
// in whole milliseconds. Keep the 10% allowance exact at an integer boundary.
export function compareLoadTimes(reference, candidate) {
  const measure = values => {
    assert.ok(values.length >= 5 && values.every(v => Number.isSafeInteger(v) && v > 0),
      'Need at least five complete loading times');
    return [percentile(values, .5), percentile(values, .95)];
  };
  assert.equal(reference.length, candidate.length);
  const base = measure(reference), actual = measure(candidate);
  const limits = base.map(value => Math.floor(value * 11 / 10));
  return {base, limits, actual, passed: actual.every((v, i) => v <= limits[i])};
}
export function stats(stamps){
  const gaps=stamps.slice(1).map((t,i)=>+(t-stamps[i]).toFixed(2));
  return {n:gaps.length,p50:percentile(gaps,.5),p95:percentile(gaps,.95),p99:percentile(gaps,.99),
    max:Math.max(...gaps),over40:gaps.filter(g=>g>40).length,over100:gaps.filter(g=>g>100).length};
}
export function summarizeWorker({origin,log},start,end){
  const batches=log.filter(b=>origin+b.t>=start && origin+b.t+b.duration<=end);
  const ticks=batches.flatMap(b=>b.ticks);
  const valid=ticks.length>0 && ticks.every((t,i)=>Number.isFinite(t[2]) && t[2]>=0 &&
    (!i || (t[0]===ticks[i-1][0]+1 && t[1]>=ticks[i-1][1]))) &&
    batches.every(b=>b.after>=b.before && b.requested===b.ticks.length);
  const durations=ticks.map(t=>t[2]);
  return {batches:batches.length,ticks:ticks.length,valid,
    p99:percentile(durations,.99),max:Math.max(...durations),
    p99Batch:percentile(batches.map(b=>b.duration),.99),maxBatch:Math.max(...batches.map(b=>b.duration)),
    caughtUp:batches.filter(b=>b.requested>1).length,maxSteps:Math.max(...batches.map(b=>b.requested)),
    discarded:batches.reduce((n,b)=>n+b.discarded,0),publications:batches.reduce((n,b)=>n+b.after-b.before,0)};
}
