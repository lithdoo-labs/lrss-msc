import test from 'node:test';
import assert from 'node:assert/strict';
import {stats} from '../scripts/m11/metrics.mjs';
import {analyzeVictoria,focusScenario,surfaceSample,surfaceTimeline} from '../scripts/m11/victoria-frames.mjs';

const epoch=1_800_000_000_000;
const id='104040002';
function fixture(action='idle'){
  const mixed=action==='mixed';
  const scenario=mixed?'training':'focus-'+id+'-'+action;
  const duration=mixed?15000:5000;
  const presented=Array.from({length:duration/20+1},(_,i)=>i*20);
  const frames=presented.map(t=>epoch+t);
  const keys=[];
  function hold(code,a,b){
    keys.push([epoch+a,'keydown',code],[epoch+b,'keyup',code]);
  }
  if(mixed){
    for(const [code,t] of [['ArrowRight',2200],['ArrowLeft',3800],['ArrowDown',5400]]){
      hold(code,t,t+900);
      hold('KeyZ',t+10,t+160);
    }
    hold('KeyQ',6310,8610);
    hold('KeyE',9210,11510);
    hold('KeyX',12110,14410);
    keys.sort((a,b)=>a[0]-b[0]);
  }else if(action!=='idle')hold('Key'+action,10,4995);
  const snapshots=frames.filter((_,i)=>i%5===0).map(t=>[t,'2','3','stand',1,1,0,0,5,id]);
  const page={start:epoch,end:epoch+duration,keys,frames,tasks:[],visible:true,errors:[],snapshots};
  if(!mixed)page.probe={positions:frames.map(t=>[t,2,3,4,5]),hits:[]};
  const w={page,label:mixed?scenario+'-'+id:scenario,offset:epoch,raf:stats(frames)};
  setSurface(w,presented);
  return {mode:'victoria',v:{mode:'local',bundle:'sample'},n:1,scenario,windows:[w]};
}
function setSurface(w,times){
  const end=w.page.end;
  w.samples=[{start:end,end,period:16666667,times}];
  w.presented=times;
  w.surface=stats(times);
}

test('Victoria focus is opt-in and limits each visit to one map and input',()=>{
  assert.equal(focusScenario('towns'),null);
  assert.equal(focusScenario('training-combat'),null);
  assert.deepEqual(focusScenario('training-Q'),{id,region:'010',phase:'Q',code:'KeyQ',approach:true});
  assert.deepEqual(focusScenario('training-E'),{id,region:'010',phase:'E',code:'KeyE',approach:true});
  assert.deepEqual(focusScenario('focus-101000000-right'),{id:'101000000',phase:'right',region:'010',code:'ArrowRight'});
  assert.equal(focusScenario('focus-105090900-idle').code,null);
  assert.equal(focusScenario('focus-105040305-left').region,'012');
  assert.equal(focusScenario('focus-104040002-X').code,'KeyX');
  for(const invalid of ['105090000-Q','104040002-Q-E','101000000-toString','104040002-']){
    assert.throws(()=>focusScenario('focus-'+invalid),/Unknown focus/);
  }
});

function motionFixture(){
  const trial=fixture(),w=trial.windows[0],{page}=w;
  trial.scenario='market-motion';
  w.label='focus-910000000-idle';
  for(const snapshot of page.snapshots)snapshot[9]='910000000';
  setSurface(w,w.presented.filter(t=>t!==60 && t!==80));
  page.probe.motion={frames:page.frames.map(t=>[t,0]),applied:[[epoch,1,0,0,0],
    [epoch+29,2,0,0,0],[epoch+50,3,0,1,0]]};
  const main='ProxyMain::BeginMainFrame',swap='SwapEndToPresentationCompositorFrame';
  w.trace={ts:0,clock:epoch,events:[
    [18000,main],[21500,'noUpdate'],[25000,'submit',1],[26000,'receive',1],
    [38000,main],[40000,swap],[40000,'present',1],[42000,'LayerTreeHostImpl::FinishCommit'],
    [65000,'submit',1],[67500,'receive',1],[100000,swap],[100000,'present',1],
  ]};
  return trial;
}

test('Motion preserves raw gaps, pairs reused compositor IDs and separates unchanged frames from movement',()=>{
  const trial=motionFixture();
  const map=analyzeVictoria(trial).maps['910000000'];
  const w=map.windows[0],gap=w.events.find(e=>e.stream==='surface');
  assert.equal(w.surface.max,60);
  assert.equal(w.surface.over40,1);
  assert.equal(w.surface.over100,0);
  assert.deepEqual(map.surface.gapMovement,{changed:0,unchanged:0,unknown:0});
  assert.equal(w.pipeline.renderer.noUpdate,1);
  assert.equal(w.pipeline.renderer.unchangedFieldAndPosition,1);
  assert.equal(gap.pipeline.basis,'submit');
  assert.equal(gap.pipeline.submitIntervalMs,40);
  assert.equal(gap.pipeline.intervalMs.receive,41.5);
  assert.equal(gap.pipeline.submitToPresentChangeMs,20);
  assert.equal(gap.pipeline.playerChanges,2);
  assert.equal(gap.pipeline.cameraChanges,1);
  assert.equal(gap.pipeline.workerPublications,null);
});

test('Missing trace, conflicting presentations or missing samples cannot prove a no-update',()=>{
  const trial=motionFixture(),w=trial.windows[0];
  const read=()=>analyzeVictoria(trial).maps['910000000'].windows[0];
  const gap=()=>read().events.find(e=>e.stream==='surface').pipeline;
  w.trace.events.push([100000,'present',2]);
  assert.equal(gap().basis,'present');
  assert.equal(gap().submitIntervalMs,null);
  w.trace.events=w.trace.events.filter(([t,name])=>t!==40000 || name==='present');
  assert.equal(gap(),null);
  delete w.trace;
  assert.equal(read().pipeline.renderer,null);
  assert.equal(gap().noUpdate,null);
  w.page.probe.motion.frames.pop();
  assert.equal(analyzeVictoria(trial).rejected.length,1);
});

test('Motion accepts duplicate stage reports only for the same buffer and timing',()=>{
  const trial=motionFixture(),w=trial.windows[0];
  const read=()=>analyzeVictoria(trial).maps['910000000'].windows[0];
  const gap=()=>read().events[0].pipeline;
  w.samples[0].ready=w.presented.map(t=>t===100?93:null);
  w.trace.events.push([66000,'startDraw',1],[89000,'swapStart',1],[93000,'bufferReady',1]);
  const duplicate=w.trace.events.filter(([t,name])=>t>=65000 && name!=='SwapEndToPresentationCompositorFrame')
    .map(([t,n])=>[t,n,2]);
  w.trace.events.push(...duplicate);
  w.trace.events.sort((a,b)=>a[0]-b[0]);
  w.page.probe.motion.frames[3][1]=10;
  assert.equal(read().pipeline.renderer.readyMatched,1);
  assert.equal(gap().drawToSwapMs,23);
  assert.equal(gap().paintsBeforeSubmit,10);
  w.samples[0].ready[w.presented.indexOf(100)]=90;
  assert.equal(read().pipeline.renderer.readyMatched,0);
  assert.equal(gap().drawToSwapMs,null);
});

test('Surface samples align ready fences only with valid presentations in focused runs',()=>{
  const lines=['10','16666667','0 0 0','1 9223372036854775807 0','  3\t50000000\t41234567',
    '2 60000000 9223372036854775807','4 70000000 71000000','5 80000000 0','20'];
  const base={start:10,end:20,period:16666667,times:[50,60,70,80]};
  assert.deepEqual(surfaceSample([...lines],false),base);
  assert.deepEqual(surfaceSample([...lines],true),{...base,ready:[41.234567,null,null,null]});
});

test('Surface ring keeps unique native times and rounds before comparing strict thresholds',()=>{
  const page={start:epoch,end:epoch+200};
  const sample=times=>({start:epoch+times.at(-1),end:epoch+times.at(-1),times});
  assert.deepEqual(surfaceTimeline([sample([-1,0,40]),sample([40,80,201])],page),
    {offset:epoch,presented:[0,40,80]});
  const trial=fixture(),w=trial.windows[0];
  setSurface(w,[0,40.00495,80.011,180.01595,280.022,...w.presented.filter(t=>t>=300)]);
  const {surface}=analyzeVictoria(trial).maps[id];
  assert.equal(surface.byPhase.idle.over40,3);
  assert.equal(surface.over100,1);
  assert.equal(surface.max,100.01);
  assert.equal(surface.perMinute100,12);
});

test('Interrupted trials preserve complete windows, separate transitions and never infer hits from old labels',()=>{
  const trial=fixture('mixed'),w=trial.windows[0];
  trial.failure='later trip interrupted';
  const ranges=[[500,640],[2200,2340],[6260,6420],[7000,7120],[8620,8760],[9400,9540],[14500,14640]];
  setSurface(w,w.presented.filter(t=>!ranges.some(([a,b])=>a<t && t<b)));
  w.page.snapshots.find(s=>s[0]===epoch+7000)[1]='7';
  w.page.snapshots[5][1]=null;
  w.page.frames=w.page.frames.filter(t=>!(t>epoch+8640 && t<epoch+8720));
  w.raf=stats(w.page.frames);
  const invalid=structuredClone(w);
  invalid.page.keys.pop();
  trial.windows.push(invalid);
  const report=analyzeVictoria(trial),map=report.maps[id];
  assert.equal(report.interrupted,true);
  assert.equal(report.rejected[0].index,1);
  assert.equal(map.windows.length,1);
  const {events,hits}=map.windows[0];
  assert.equal(hits,null);
  assert.equal(events[0].poseChanges,null);
  assert.equal('effects' in events[0],false);
  assert.equal(events.find(e=>e.stream==='surface').readyToPresentMs,null);
  assert.equal(events.find(e=>e.stream==='raf').phase,'after-Q');
  assert.deepEqual(events.filter(e=>e.stream==='surface').map(e=>e.phase),
    ['idle','right','transition','Q','after-Q','E','after-X']);
  assert.deepEqual(map.surface.gapMovement,{changed:1,unchanged:5,unknown:1});
  assert.equal(map.surface.over100,7);
  assert.equal(Object.values(map.surface.byPhase).reduce((n,p)=>n+p.n,0),w.surface.n);
});

test('Focused sparse presentations correlate per-frame motion, tasks and newly painted lines',()=>{
  const trial=fixture('Q'),w=trial.windows[0],{positions,hits}=w.page.probe;
  setSurface(w,[0,20,200,5000]);
  w.samples[0].ready=[null,15,181.333,null];
  positions[5][1]=12;
  positions[8][3]=null;
  hits.push([epoch+20,0,'a'],[epoch+200,0,'b']);
  w.page.probe.poses=[[epoch+40,'shoot','0',null],[epoch+200,'shoot','1',null]];
  w.page.tasks.push([epoch+10,70],[epoch+200,50]);
  const {windows:[{events,motion,poseChanges}],surface}=analyzeVictoria(trial).maps[id];
  assert.equal(surface.over100,2);
  assert.equal(poseChanges,1);
  assert.deepEqual(events[0],{stream:'surface',phase:'Q',startMs:20,ms:180,
    moved:true,movedInside:true,movedAtBoundary:false,
    cameraMoved:null,cameraMovedInside:null,cameraMovedAtBoundary:false,
    readyToPresentMs:18.67,previousWaitMs:5,readyIntervalMs:166.33,waitChangeMs:13.67,
    poseChanges:1,hits:1,longTasks:1});
  assert.equal(events[1].poseChanges,0);
  assert.equal(events[1].readyToPresentMs,null);
  assert.equal(events[1].readyIntervalMs,null);
  assert.equal(events[1].waitChangeMs,null);
  assert.equal(motion.player.changed,2);
  assert.equal(motion.camera.unknown,2);
});

test('Surface readiness uses adjacent native times and preserves conflicting ring reads as unknown',()=>{
  const trial=fixture('Q'),w=trial.windows[0];
  setSurface(w,[0,40,200,400,5000]);
  const sample=w.samples[0];
  sample.ready=[null,10,180,350,4987];
  w.samples.push({...sample,ready:[null,null,180,348,4987]},structuredClone(sample));
  const [a,b,c]=analyzeVictoria(trial).maps[id].windows[0].events;
  assert.equal(a.readyIntervalMs,170);
  assert.equal(a.previousWaitMs,30);
  assert.equal(a.readyToPresentMs,20);
  assert.equal(a.waitChangeMs,-10);
  assert.equal(b.previousWaitMs,20);
  assert.equal(b.readyToPresentMs,null);
  assert.equal(c.previousWaitMs,null);
  assert.equal(c.readyToPresentMs,13);
  for(const event of [b,c]){
    assert.equal(event.readyIntervalMs,null);
    assert.equal(event.waitChangeMs,null);
  }
});

test('Focused timing separates boundary motion and counts logical arrows and actual draws in (start,end]',()=>{
  const trial=fixture('Q'),w=trial.windows[0];
  setSurface(w,[0,20,200,5000]);
  w.page.probe.positions[1][1]=9;
  w.page.probe.timing={frames:w.page.frames.map((raf,i)=>({
    raf,slots:25,visible:8,arrows:i===1?12:9,arrowHosts:3,arrowBatches:2,
    draws:i===1?10:i===10?4:0,arrowDraws:i===10?3:0,canvasPixels:i===10?6060:0,
  }))};
  const {events:[gap],effects}=analyzeVictoria(trial).maps[id].windows[0];
  assert.equal(gap.moved,true);
  assert.equal(gap.movedInside,false);
  assert.equal(gap.movedAtBoundary,true);
  assert.equal(effects.peakArrows,12);
  assert.equal(effects.draws,14);
  assert.equal(gap.effects.samples,9);
  assert.equal(gap.effects.peakSlots,25);
  assert.equal(gap.effects.peakVisible,8);
  assert.equal(gap.effects.peakArrows,9);
  assert.equal(gap.effects.peakArrowHosts,3);
  assert.equal(gap.effects.draws,4);
  assert.equal(gap.effects.arrowDraws,3);
  assert.equal(gap.effects.canvasPixels,6060);
  assert.equal(gap.effects.decodes,null);
});

test('Focused Worker timing separates empty commits and rejects incomplete coverage',()=>{
  const trial=fixture('Q'),w=trial.windows[0];
  const log=w.page.frames.map((time,i)=>({t:time-epoch,requested:1,executed:1,
    duration:6,ticks:[[i,time-epoch,2]],discarded:0,before:i,after:i+1,
    revBefore:i,revAfter:i+1,success:true,prepareMs:3,stageMs:2,publishMs:1,commitMs:0}));
  const projection=log.map((_,i)=>[Number(id),i+1,i===4?0:3]);
  w.worker={origin:epoch,log,projection};
  const read=()=>analyzeVictoria(trial).maps[id].windows[0].worker;
  const worker=read();
  assert.equal(worker.valid,true);
  assert.equal(worker.zeroPatches,1);
  assert.equal(worker.stages.stageMs.p99,2);
  log.shift();
  assert.equal(read().valid,false);
  assert.equal(read().covered,false);
});

test('Unreliable Victoria evidence never contributes a passing or zero-gap window',()=>{
  const trial=fixture('E');
  const mutations=[
    w=>{w.page.visible=false},
    w=>{w.page.errors.push([epoch,'error'])},
    w=>{w.page.snapshots[0][9]='105090000'},
    w=>{w.page.keys[1][0]=epoch+1000},
    w=>{w.samples.unshift({...w.samples[0],times:[-1]})},
    w=>{w.samples[0].period=8333333},
    w=>{w.offset+=10},
    w=>{w.raf.max=999},
    w=>{w.page.probe.positions.pop()},
    w=>{setSurface(w,[1000,5000])},
  ];
  trial.windows=mutations.map(mutate=>{
    const w=structuredClone(trial.windows[0]);
    mutate(w);
    return w;
  });
  const report=analyzeVictoria(trial);
  assert.deepEqual(report.maps,{});
  assert.equal(report.rejected.length,mutations.length);
});
