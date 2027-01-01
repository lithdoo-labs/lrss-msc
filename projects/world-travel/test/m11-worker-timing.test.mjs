import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkerFrameTiming,frameTiming} from '../systems/adventure-map/diagnostics/frame-timing.mjs';
import {summarizeWorker} from '../scripts/m11/metrics.mjs';

const root = {data:{mapId:'104040002'}};
const plan = {ticksToRun:1,discardedTicks:0,nextAccumulatorMs:5};
const hit = {kind:'damage',skillId:'3211004',castSerial:4,eventId:'7:2'};

function fixture(capacity) {
  let now = 0;
  const timer = createWorkerFrameTiming({timeOrigin:1000,now:()=>now},capacity);
  const probe = timer.scene(7);
  function prepare() {
    timer.startPrepare();
    now++;
    timer.startStep();
    now+=2;
    timer.endStep([hit,{kind:'miss'}]);
    timer.prepared();
    timer.projectiles(3);
    timer.layout(false);
    now+=4;
    timer.staged({volleys:{shots:Array(9)},numbers:[hit]});
  }
  function commit(revision, patches) {
    now+=5;
    timer.published();
    probe.record(root,revision,[],patches);
    now+=6;
    timer.committed();
  }
  return {timer,probe,prepare,commit};
}

test('Worker timing records committed ticks, stage costs and nonempty publications independently',()=>{
  assert.equal(frameTiming,null);
  const {timer,prepare,commit} = fixture();
  timer.drain({...plan,ticksToRun:2,discardedTicks:1},()=>{
    prepare();
    commit(1,[]);
    prepare();
    commit(2,[{data:{},attrs:{set:{'stack-rank':'4'}}}]);
  });
  const snapshot = timer.snapshot();
  const row = snapshot.log[0];
  assert.equal(snapshot.sceneEpoch,7);
  assert.deepEqual([row.success,row.requested,row.executed,row.attempted],[true,2,2,2]);
  assert.deepEqual([row.prepareMs,row.stageMs,row.publishMs,row.commitMs],[6,8,10,12]);
  assert.deepEqual(row.ticks,[[1,1,2],[2,19,2]]);
  assert.equal(row.duration,36);
  assert.deepEqual([row.shots,row.shotNodes,row.numbers,row.hits,row.rankChanges],[9,3,1,2,2]);
  assert.deepEqual(row.damage[0],[1,'3211004',4,'7:2']);
  assert.deepEqual([row.revBefore,row.revAfter,row.before,row.after],[0,2,0,1]);
  assert.equal(snapshot.projection[0][2],0);
  assert.deepEqual(snapshot.projection[1].slice(0,10),[104040002,2,1,0,0,1,1,1,2,-1]);
  const summary = summarizeWorker(snapshot,1000,1036);
  assert.equal(summary.valid,true);
  assert.deepEqual([summary.ticks,summary.p99,summary.publications,summary.discarded],[2,2,1,1]);
});

test('Worker timing keeps the opening volleys through a full Cloud Park battle',()=>{
  const {timer,prepare,commit} = fixture();
  // Include the time between entering the map and pressing the first key.
  for (let revision=1;revision<=1000;revision++) {
    timer.drain(plan,()=>{
      prepare();
      commit(revision,[]);
    });
  }
  const snapshot=timer.snapshot();
  assert.equal(snapshot.overwritten,0);
  assert.equal(snapshot.log[0].ticks[0][0],1);
  assert.equal(snapshot.log.at(-1).ticks[0][0],1000);
});

test('rank reasons and optional UTF-8 payload sizes distinguish updates from structural patches',()=>{
  const {timer,probe} = fixture(3);
  const nodes = [{key:'受击',attrs:{set:{'stack-rank':'3'}}}];
  const edits = [{op:'remove',key:'old'}];
  timer.measurePayloadBytes(true);
  timer.drain(plan,()=>{
    timer.layout(false,'sameOrder');
    timer.layout(false,'depth');
    timer.layout(true);
    probe.record(root,1,[],nodes);
    probe.record(root,2,edits,nodes);
    timer.measurePayloadBytes(false);
    probe.record(root,3,[],nodes);
  });
  const {projection,log} = timer.snapshot();
  assert.deepEqual(log[0].rankReasons,{sameOrder:1,depth:1});
  assert.deepEqual(projection.map(row=>row[9]),[
    Buffer.byteLength(JSON.stringify({nodes})),
    Buffer.byteLength(JSON.stringify({ops:[...edits,{op:'update',...nodes[0]}]})), -1,
  ]);
});

test('Worker timing excludes rejected ticks and damage, retains the retry and bounds the ring per scene',()=>{
  const {timer,probe,prepare,commit} = fixture(2);
  assert.throws(()=>timer.drain(plan,()=>{prepare();throw Error('rejected');}),/rejected/);
  timer.drain(plan,()=>{prepare();commit(1,[]);});
  const {log:[failure,retry]} = timer.snapshot();
  assert.deepEqual([failure.success,failure.attempted,failure.executed,failure.damage.length],[false,1,0,0]);
  assert.equal(failure.ticks.length,0);
  assert.equal(retry.ticks[0][0],1);
  assert.equal(retry.hits,1);
  timer.drain(plan,()=>{prepare();commit(2,[]);});
  assert.equal(timer.snapshot().overwritten,1);
  assert.deepEqual(timer.snapshot().log.map(row=>row.ticks[0][0]),[1,2]);
  timer.scene(8);
  probe.record(root,3,[],[]);
  assert.deepEqual(timer.snapshot(),{origin:1000,sceneEpoch:8,overwritten:0,log:[],projection:[]});
});
