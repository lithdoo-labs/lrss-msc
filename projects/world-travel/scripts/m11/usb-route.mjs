import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {directionTable} from '../../systems/game-settings/map-router/world-map-navigation.mjs';
import {stats,summarizeWorker} from './metrics.mjs';
import {focusMs,focusScenario,surfaceSample,surfaceTimeline} from './victoria-frames.mjs';
import {createVictoriaProbe} from './victoria-probe.mjs';
import {walkPortals} from './walk-portals.mjs';

function record(createProbe,diagnostic){
  const probe=createProbe?.(diagnostic);
  const frames=[],tasks=[],keys=[],snapshots=[],errors=[];
  const start=performance.timeOrigin+performance.now();
  const clock=()=>performance.timeOrigin+performance.now();
  const observer=new PerformanceObserver(list=>{
    for(const event of list.getEntries())tasks.push([event.startTime+performance.timeOrigin,event.duration]);
  });
  observer.observe({type:'longtask'});
  const key=e=>keys.push([clock(),e.type,e.code]);
  const error=e=>errors.push([clock(),e.type,e.message||document.visibilityState]);
  const watch=(op)=>{
    for(const name of ['keydown','keyup'])window[op](name,key,true);
    for(const name of ['error','unhandledrejection'])window[op](name,error);
    document[op]('visibilitychange',error);
  };
  watch('addEventListener');
  let id,last=0;
  const mobs=document.getElementsByTagName('ms-mob'),effects=document.getElementsByTagName('ms-effect'),
    damage=document.getElementsByTagName('ms-damage-number');
  const active=nodes=>Array.from(nodes).filter(e=>e.parentElement?.getAttribute('visible')==='true');
  const frame=t=>{
    frames.push(performance.timeOrigin+t);
    probe?.sample(performance.timeOrigin+t);
    if(t-last>=100){
      const a=document.querySelector('ms-world-item>ms-avatar,ms-world-item>ms-morph'),p=a?.parentElement;
      const visible=active(mobs);
      snapshots.push([t+performance.timeOrigin,p?.getAttribute('world-x'),p?.getAttribute('world-y'),a?.getAttribute('action'),
        mobs.length,visible.length,visible.filter(e=>/attack|skill/.test(e.getAttribute('action'))).length,
        active(effects).length,active(damage).length,document.querySelector('ms-scene-view')?._data?.mapId]);
      last=t;
    }
    id=requestAnimationFrame(frame);
  };
  id=requestAnimationFrame(frame);
  window.m11Finish=()=>{
    cancelAnimationFrame(id);observer.disconnect();watch('removeEventListener');delete window.m11Finish;
    return {start,end:clock(),frames,tasks,keys,snapshots,errors,visible:document.hasFocus()&&!document.hidden,
      probe:probe?.result()};
  };
}
export async function runTrial({c,adb,captureLayer,until,data}){
  const {ev,send}=c;
  const thermal=()=>adb('shell','dumpsys','thermalservice').match(/Thermal Status: (\d+)/)?.[1];
  const battery=()=>Number(adb('shell','dumpsys','battery').match(/temperature:\s*(-?\d+)/)?.[1])/10;
  const layers=()=>adb('shell','dumpsys','SurfaceFlinger','--list').split(/\r?\n/).filter(s=>/^com\.android\.chrome\/ChromeChildSurface#\d+$/.test(s));
  const key=(code,down)=>{
    const n=code.startsWith('Key')?code.charCodeAt(3):({Enter:13,Escape:27,ArrowUp:38,ArrowLeft:37,ArrowDown:40,ArrowRight:39})[code];
    return send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',code,
      key:code.startsWith('Key')?code.slice(3).toLowerCase():code,windowsVirtualKeyCode:n,nativeVirtualKeyCode:n});
  };
  async function press(code,ms=100,rest=200){
    await key(code,true);try{await wait(ms)}finally{await key(code,false)}await wait(rest);
  }
  const view=()=>ev('(()=>{const v=document.querySelector("wt-map-router")?.shadowRoot?.querySelector("wt-world-map");return [v?.data?.region?.spots,v?.cursor?.dataset.spotId]})()');
  const ready=id=>ev('(()=>{const d=document.querySelector("ms-viewport-frame")?.diagnostics();return !document.hidden&&document.hasFocus()&&d?.presentation?.state==="ready"&&d.transition.phase==="idle"&&document.querySelector("ms-scene-view")?._data?.mapId==="'+id+'"})()');
  async function travel(id,region){
    try {
      await press('Enter',130,450);
      // Wait for the menu to mount. The route is selected by its actual button,
      // so an input arriving before the menu exists cannot select a different item.
      await until('map button',()=>ev(`(()=>{
        const b=document.querySelector('wt-basic-menu')?.shadowRoot?.querySelector('[data-key="map-router"]');
        if(!b || b.disabled || !b.getClientRects().length)return false;
        b.click();return true;
      })()`),8000);
      await until('router',async()=>!!(await view())[1],8000);
    } catch(error) {
      data.blocked=await ev(`(()=>{
        const d=document.querySelector('ms-viewport-frame')?.diagnostics();
        return {map:document.querySelector('ms-scene-view')?._data?.mapId,phase:d?.transition,
          state:d?.presentation?.state,focus:document.hasFocus(),hidden:document.hidden,
          menu:!!document.querySelector('wt-basic-menu'),router:!!document.querySelector('wt-map-router'),
          failure:window.__loomrealmPwa?.failure};
      })()`);
      console.log('Blocked',data.blocked);
      throw error;
    }
    if (region) {
      assert.match(region,/^WorldMap0[1-4][0-2]$/u);
      await ev('document.querySelector("wt-map-router").shadowRoot.getElementById("'+region+'").click()');
    }
    if (region) await until('visible '+region,()=>ev('(()=>{const m=document.querySelector("wt-map-router");return m?.selected==="'+region+'" && m.ready && m.map.shown})()'),10000);
    else if (data.mode==='trial' && !data.trips.length) {
      // The initial spot can already be selected while the router is opening.
      await until('initial map visible',()=>ev('(()=>{const m=document.querySelector("wt-map-router");return m?.ready && m.map.shown})()'),10000);
      await wait(300);
    }
    const [spots,from]=await until('destination '+id,async()=>{
      const state=await view();
      return state[0]?.some(p=>p.action?.targetMapId===id) && state[0].some(p=>p.id===state[1]) && state;
    },5000);
    const to=spots.find(p=>p.action?.targetMapId===id)?.id;
    assert.ok(to,'Unmatched spot '+id);
    const table=directionTable(spots),paths=new Map([[from,[]]]);
    for(const [p,path] of paths){
      if(p===to)break;
      for(const [d,next] of Object.entries(table.get(p)))if(!paths.has(next))paths.set(next,[...path,[d,next]]);
    }
    for(const [direction,next] of paths.get(to)){
      await press('Arrow'+direction[0].toUpperCase()+direction.slice(1));
      assert.equal((await view())[1],next);
    }
    const start=Date.now();
    await key('KeyZ',true);
    try{await until('travel '+id,()=>ready(id),45000,60)}
    catch(error){
      data.blocked=await ev(`(()=>{
        const m=document.querySelector('wt-map-router');
        const d=document.querySelector('ms-viewport-frame')?.diagnostics();
        return {selected:m?.selected,ready:m?.ready,spot:m?.map?.cursor?.dataset.spotId,
          map:document.querySelector('ms-scene-view')?._data?.mapId,phase:d?.transition,
          state:d?.presentation?.state,failure:window.__loomrealmPwa?.failure};
      })()`);
      console.log('Blocked',data.blocked);
      throw error;
    }finally{await key('KeyZ',false)}
    const holdMs=Date.now()-start;
    console.log(id,holdMs);
    data.trips.push({id,from,to,holdMs});
    await wait(1250);
  }
  async function measure(label,work,focused=false,motion=false){
    const battle=label==='battle';
    const diagnostic=(focused||battle)&&process.env.M11_FRAME_TIMING==='1';
    // Draining a renderer trace takes seconds on this tablet. Keep the forest
    // idle -> E -> walk lead-in intact so incoming hits don't change the route.
    const traceMotion=motion && (label.endsWith('-right') || label.endsWith('-left') ||
      label==='focus-910000000-idle' || label==='focus-105090900-idle');
    const trace=focused && (traceMotion || label==='training-Q') && process.env.M11_RENDER_TRACE==='1';
    // Bracket Chrome's monotonic clock outside the input window. This is a
    // consistency check, not a guarantee of synchronization with SurfaceFlinger.
    async function marker(){
      const clock='performance.timeOrigin+performance.now()';
      await send('Performance.enable');
      try{
        const before=await ev(clock);
        const {metrics}=await send('Performance.getMetrics');
        const after=await ev(clock);
        const timestamp=metrics.find(m=>m.name==='Timestamp')?.value;
        return Number.isFinite(timestamp)?{before,after,monotonicMs:timestamp*1000}:null;
      }finally{await send('Performance.disable')}
    }
    const names=layers();
    assert.equal(names.length,1,'Expected one Chrome child surface');
    const channel=names[0],samples=[];
    const capture=async()=>{
      const lines=(await captureLayer("date +%s%3N; dumpsys SurfaceFlinger --latency '"+channel+"'; date +%s%3N")).split(/\r?\n/);
      const sample=surfaceSample(lines,focused);
      if(sample.times.length)samples.push(sample);
    };
    await capture();
    const markers=diagnostic?[await marker()]:null;
    if(trace)await c.startTrace(motion);
    const probeMode=motion?'motion':focused&&diagnostic;
    await ev('('+record+')('+(focused||battle?createVictoriaProbe:'null')+','+JSON.stringify(probeMode)+')');
    // A synchronous adb subprocess can delay key-up by hundreds of milliseconds
    // on a busy build host. Drain all outstanding samples before reordering.
    const pending=[];
    let error;
    const timer=setInterval(()=>pending.push(capture().catch(e=>{error=e})),1100);
    let page;
    try{await work()}finally{clearInterval(timer);page=await ev('m11Finish()')}
    await Promise.all([...pending,capture()]);
    samples.sort((a,b)=>a.start-b.start);
    if(error)throw error;
    assert.ok(samples.length,'No SurfaceFlinger data');
    const {offset,presented}=surfaceTimeline(samples,page);
    const result={label,page,channel,samples,offset,presented,raf:stats(page.frames),surface:stats(presented)};
    data.windows.push(result);
    if(trace && !motion)result.trace=await c.finishTrace();
    if(diagnostic){
      markers.push(await marker());
      result.markers=markers;
      result.worker=await c.workerTiming();
      if(battle){
        const {origin,log}=result.worker;
        const steps=result.steps=summarizeWorker(result.worker,page.start,page.end);
        assert.ok(steps.valid && origin+log[0].t<=page.start && origin+log.at(-1).t+log.at(-1).duration>=page.end,
          'Incomplete battle timing window');
        console.log('Battle Worker',steps);
      }
    }
    if(trace && motion)result.trace=await c.finishTrace();
    const trip=data.trips.at(-1);
    if(!page.snapshots.every(s=>s[9]===(trip.arrival??trip.id))){
      data.blocked=await ev(`(()=>{
        const v=document.querySelector('ms-viewport-frame');
        return {map:document.querySelector('ms-scene-view')?._data?.mapId,
          body:document.body.innerText.slice(-640),failure:window.__loomrealmPwa?.failure,
          presentation:v?.diagnostics()?.presentation,transition:v?.diagnostics()?.transition};
      })()`);
      console.log('Unexpected scene',JSON.stringify(data.blocked).slice(0,1100));
      assert.fail('Unexpected travel during '+label);
    }
    console.log(label,JSON.stringify({raf:result.raf,surface:result.surface,
      mobs:Math.max(...page.snapshots.map(s=>s[4])),damage:Math.max(...page.snapshots.map(s=>s[8]))}));
    assert.ok(page.visible && !page.errors.length);
    if(focused){
      // Sparse idle presentations are themselves evidence. Require time coverage,
      // not the sample count used for the longer mixed-input circuit.
      for(const times of [page.frames,presented])assert.ok(times.at(-1)-times[0]>=.9*(page.end-page.start),
        'Insufficient focus coverage');
    }else assert.ok(presented.length>100 && page.frames.length>100);
  }
  data.trips=[];data.windows=[];data.thermal=thermal();data.batteryC=battery();
  assert.equal(data.thermal,'0');
  await wait(1200);
  if(data.mode==='victoria'){
    const scenario = process.env.M11_SCENARIO ?? 'pilot';
    const main = ids => ids.map(id=>[id,'010']);
    const underground = ids => ids.map(id=>[id,'012']);
    const circuits = {
      towns:main(['101000000','101020000','102000000','103000000','104020000','104000000',
        '104020000','104040000','100000000','100010000','101000000']),
      training:main(['104040002','104040001','101010103','101030109','103030200','104040002']),
      // Original #106 input sequence, without the subsequent navigation circuit.
      'training-combat':main(['104040002']),
      swamp:main(['107000000','107000100','107000200','107000300','107000400','106010100','107000000']),
      dungeon:underground(['105040305','105040302','105050200','105090000','105090900','105040305']),
      coast:[...main(['110000000','110010000','110020000','110030000','110040000']),
        ['120000100','011'],['120000300','011'],['120010000','010'],['110000000','010']],
      links:[['104040002','010'],['211000100','020','market'],['103000000','010','subway'],
        ['120010000','010','dock'],['104040002','010']],
      pilot:[
        ['100000000','010'],['222000000','030'],['100000000','010'],
        ['100000100','010'],['100000200','010'],['200000000','020'],
        ['222000000','030'],['100000000','010'],
      ],
    };
    const focus=focusScenario(scenario);
    async function approach(){
      await wait(2200);
      for (const direction of ['ArrowRight','ArrowLeft']) {
        await key(direction,true);
        try { await press('KeyZ',150,900); } finally { await key(direction,false); }
        await wait(500);
      }
      await key('ArrowDown',true);
      try { await press('KeyZ',140,750); } finally { await key('ArrowDown',false); }
    }
    async function movement(id,phases){
      for(const phase of phases){
        const label='focus-'+id+'-'+phase;
        const {code}=focusScenario(label);
        await measure(label,()=>code ? press(code,focusMs,0) : wait(focusMs),true,true);
        if(phase!==phases.at(-1))await wait(1200);
      }
    }
    const dungeonMotion=scenario==='dungeon-motion';
    const circuit=focus ? [[focus.id,focus.region]] : dungeonMotion ? circuits.dungeon : circuits[scenario];
    if(scenario==='market-motion' || focus?.id==='910000000'){
      // The market is the boot map, not a destination on the navigation overlay.
      data.scenario=scenario;
      const id='910000000';
      assert.ok(await ready(id));
      data.trips.push({id,boot:true});
      await send('Emulation.setDeviceMetricsOverride',{width:640,height:427,deviceScaleFactor:1.5,
        mobile:true,screenWidth:640,screenHeight:427});
      try{
        await wait(2500);
        data.viewport=await ev('(()=>{const d=document.querySelector("ms-viewport-frame").diagnostics();return [innerWidth,innerHeight,devicePixelRatio,d.width,d.height,d.mode]})()');
        assert.deepEqual(data.viewport,[640,427,1.5,720,480,'uniform']);
        await movement(id,focus?[focus.phase]:['idle','right','left']);
      }finally{await send('Emulation.clearDeviceMetricsOverride')}
      data.endThermal=thermal();data.endBatteryC=battery();
      return;
    }
    assert.ok(circuit, 'Unknown Victoria scenario');
    data.scenario=scenario;
    async function visit([id,page,walk]){
      await travel(id,'WorldMap'+page);
      if(walk){
        const trip=data.trips.at(-1);
        trip.events=[];
        await walkPortals(walk,{ev,key,events:trip.events,
          ready:target=>until('walk '+target,()=>ready(target),45000,90)});
        id=trip.arrival=trip.events.at(-1).landing.id;
        await wait(1250);
      }
      const snap=await ev(`(()=>{
        const v=document.querySelector('ms-viewport-frame');
        const {refs,bytes,evictions,decodes,active,queued,entries,reads}=v.getRenderResourceService().diagnostics();
        const music=document.querySelector('ms-audio[group=bgm]');
        return {refs,bytes,evictions,decodes,active,queued,entries,reads,track:music?.dataset.track,
          audioState:music?.dataset.state,scenes:document.querySelectorAll('ms-scene-view').length,
          audio:document.querySelectorAll('ms-audio[group=bgm]').length,
          menu:document.querySelectorAll('wt-map-router,wt-basic-menu').length};
      })()`);
      data.trips.at(-1).snap=snap;
      assert.ok(snap.scenes===1 && snap.audio===1 && !snap.menu && snap.track);
      if(dungeonMotion){
        // Retain both visits and the pre-walk actions of #108. A direct
        // teleport or skipping E changes the starting position in the forest.
        if(id==='105040305' || id==='105090900')await movement(id,['idle','E','right']);
        return;
      }
      if(focus){
        if(focus.approach)await approach();
        await measure(scenario,()=>focus.code ? press(focus.code,focusMs,0) : wait(focusMs),true);
        return;
      }
      const measureHere=data.trips.length===1 || ['101020000','104000000','107000200','105050200','105090000','105090900','103000201','120000000'].includes(id);
      if(scenario!=='pilot' && measureHere){
        await measure(scenario+'-'+id,async()=>{
          await approach();
          for(const code of ['KeyQ','KeyE','KeyX'])await press(code,2300,600);
        });
      }
      if(scenario==='pilot' && data.trips.length===1)await measure('henesys',async()=>{
        await wait(2200);
        await press('ArrowLeft',3500,250);
        await press('ArrowRight',3500,250);
      });
    }
    for(const stop of circuit)await visit(stop);
    const tracks=data.trips.map(t=>t.snap.track);
    if(scenario==='pilot'){
      assert.notEqual(tracks[0],tracks[1]);
      assert.equal(tracks[0],tracks[2]);
    }
    assert.equal(tracks[0],tracks.at(-1));
    data.endThermal=thermal();data.endBatteryC=battery();
    return;
  }
  await travel('200000000');
  if(data.mode==='evict'){
    // Four other maps force eviction with the production three-inactive-map limit.
    // Compare the same origin and same cache set after one warm-up circuit.
    data.memory=[];
    for(let lap=0;lap<=5;lap++){
      for(const dest of ['200020000','200030000','200040000','200050000','200000000'])await travel(dest);
      await wait(2500);
      await send('HeapProfiler.collectGarbage');
      const heap=await send('Runtime.getHeapUsage');
      const workers=await c.workerHeaps();
      const snap=await ev(`(()=>{
        const service=document.querySelector('ms-viewport-frame').getRenderResourceService();
        const {refs,active,queued,entries,bytes,reads,evictions,decodes}=service.diagnostics();
        const music=document.querySelector('ms-audio[group=bgm]');
        return {refs,active,queued,entries,bytes,evictions,decodes,rawBytes:reads.bytes,rawEntries:reads.entries,
            track:music?.dataset.track,audioState:music?.dataset.state,
          rawActive:reads.active,rawQueued:reads.queued,
          map:document.querySelector('ms-scene-view')?._data?.mapId,
          scenes:document.querySelectorAll('ms-scene-view').length,audio:document.querySelectorAll('ms-audio[group=bgm]').length,
          menu:document.querySelectorAll('wt-map-router,wt-basic-menu').length,visible:!document.hidden&&document.hasFocus()};
      })()`);
      const row={lap,heap,workers,snap,holdMs:data.trips.at(-1).holdMs,thermal:thermal(),batteryC:battery()};
      data.memory.push(row);
      console.log('lap',lap,row.holdMs,heap.usedSize,snap.bytes,snap.rawBytes,
        workers.heaps.map(h=>h.usedSize),workers.errors);
      assert.ok(snap.visible && snap.map==='200000000' && snap.scenes===1 && snap.audio===1 &&
        snap.active===0 && snap.queued===0 && snap.rawActive===0 && snap.rawQueued===0);
      assert.equal(row.thermal,'0');
    }
    data.endThermal=thermal();data.endBatteryC=battery();
    return;
  }
  await measure('walk',async()=>{
    for(let i=0;i<2;i++){await press('ArrowRight',1250,260);await press('ArrowLeft',1250,260)}
  });
  await travel('200020000');
  await measure('battle',async()=>{
    await key('ArrowRight',true);
    try{await press('KeyZ',150,730)}finally{await key('ArrowRight',false)}
    await wait(1450);
    for(const [code,ms] of [['KeyQ',3770],['KeyE',2190],['KeyX',1950],['KeyV',600],['KeyQ',2750]]){
      await press(code,ms,700);
    }
  });
  await travel('200000000');
  await travel('200020000');
  data.endThermal=thermal();data.endBatteryC=battery();
  assert.equal(data.endThermal,'0');
}
