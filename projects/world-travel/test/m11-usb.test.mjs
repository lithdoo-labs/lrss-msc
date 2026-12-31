import test from 'node:test';
import assert from 'node:assert/strict';
import {stats,percentile,summarizeWorker,compareLoadTimes} from '../scripts/m11/metrics.mjs';

test('USB load checks use complete pairs and test both median and tail without rounding up',()=>{
  const old=[100,95,101,200,110];
  assert.deepEqual(compareLoadTimes(old,[108,110,111,220,113]),{
    base:[101,200],limits:[111,220],actual:[111,220],passed:true,
  });
  assert.equal(compareLoadTimes(old,[100,101,112,112,180]).passed,false);
  assert.equal(compareLoadTimes(old,[90,100,100,180,221]).passed,false);
  assert.throws(()=>compareLoadTimes(old,old.slice(1)));
  assert.throws(()=>compareLoadTimes([50],[55]));
  assert.throws(()=>compareLoadTimes(old,[100,101,0,120,181]));
});

test('USB percentiles use nearest rank per run and strict long-frame thresholds',()=>{
  const sample=[33.4,49.8,33.3,33.4,49.9];
  assert.equal(percentile(sample,.5),33.4);
  assert.equal(percentile(sample,.95),49.9);
  assert.deepEqual(sample,[33.4,49.8,33.3,33.4,49.9]);
  assert.deepEqual(stats([0,16.7,56.7,96.8,196.8,297]),{
    n:5,p50:40.1,p95:100.2,p99:100.2,max:100.2,over40:3,over100:1,
  });
});

test('Worker measurements count only complete batches, actual steps and publications',()=>{
  const log=[
    {t:1,duration:12,requested:1,ticks:[[1,1,10]],discarded:0,before:0,after:1},
    {t:20,duration:5,requested:1,ticks:[[2,21,3]],discarded:0,before:1,after:2},
    {t:60,duration:14,requested:2,ticks:[[3,60,4],[4,65,7]],discarded:2,before:2,after:3},
    {t:80,duration:10,requested:1,ticks:[[5,80,9]],discarded:0,before:3,after:4},
  ];
  const measured=()=>summarizeWorker({origin:1000,log},1010,1085);
  assert.deepEqual(measured(),{
    batches:2,ticks:3,valid:true,p99:7,max:7,p99Batch:14,maxBatch:14,
    caughtUp:1,maxSteps:2,discarded:2,publications:2,
  });
  log[2].ticks[1][0]=6;
  assert.equal(measured().valid,false);
  log[2].ticks.pop();
  assert.equal(measured().valid,false);
  assert.equal(summarizeWorker({origin:0,log},200,500).valid,false);
});
