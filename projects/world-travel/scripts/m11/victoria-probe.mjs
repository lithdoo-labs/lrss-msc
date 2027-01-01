// Sent to the page as function source. No imports, layout queries or pixel reads.
export function createVictoriaProbe(diagnostic=false){
  const positions=[],poses=[],hits=[],seen=new Set();
  const numbers=document.getElementsByTagName('ms-damage-number');
  let scene,player;
  function coordinate(node,name){
    const value=node?.getAttribute(name);
    return value && Number.isFinite(Number(value)) ? Number(value) : null;
  }
  function observeNumbers(time){
    for(const node of numbers){
      // diagnostics() exposes cache state only. The frozen row identifies the
      // event and the leading glyph distinguishes outgoing damage from Miss
      // and incoming (NoViolet) rows. A line is not a simulation tick or cast.
      const data=node._data;
      const {sceneEpoch,eventId}=data?.presentation ?? {};
      if(!Number.isSafeInteger(sceneEpoch) || sceneEpoch<0 || typeof eventId!=='string' || !eventId)continue;
      const key=sceneEpoch+':'+eventId;
      if(seen.has(key))continue;
      // Exclude every pre-existing row, even one still waiting on a sprite.
      if(time===undefined){seen.add(key);continue;}
      const glyph=data.glyphs?.[0]?.resource;
      if(glyph?.namespace!=='resource.Effect' || !/^basic\/NoRed1\/[1-9]$/.test(glyph.key))continue;
      // Retired canvases can still say "ready". Only count live painted rows.
      if(node.parentElement!==scene || scene.getAttribute('visible')!=='true' ||
        node.getAttribute('visible')!=='true' || node.getAttribute('data-render-state')!=='ready' ||
        node._painted!==data || !/^\d{1,3}$/.test(node.getAttribute('elapsed-ms')))continue;
      seen.add(key);
      hits.push([time,sceneEpoch,eventId]);
    }
  }
  observeNumbers();

  function startTiming(){
    const effects=document.getElementsByTagName('ms-effect'),slots=new WeakMap();
    const resources=document.querySelector('ms-viewport-frame')?.getRenderResourceService?.();
    const frames=[],bindings=[],origin=performance.timeOrigin;
    let nextSlot=0,observer,loaf=null;
    // A rebind may zero the old backing store and paint again before the
    // next rAF. Observe that transition on this diagnostic page only.
    const proto=document.defaultView?.customElements?.get('ms-effect')?.prototype;
    const receive=proto?.receiveRenderData;
    const own=proto && Object.getOwnPropertyDescriptor(proto,'receiveRenderData');
    let clears=0,bindMs=0;
    function observeBinding(data){
      const canvas=this._canvas,hadPixels=canvas?.width>0 && canvas.height>0;
      const start=performance.now();
      try{return receive.call(this,data)}
      finally{
        bindMs+=performance.now()-start;
        if(hadPixels && !canvas.width && !canvas.height)clears++;
      }
    }
    if(receive)proto.receiveRenderData=observeBinding;
    function collect(entries){
      for(const e of entries)loaf.push({start:origin+e.startTime,duration:e.duration,
        blockingDuration:e.blockingDuration,renderStart:e.renderStart?origin+e.renderStart:0,
        styleAndLayoutStart:e.styleAndLayoutStart?origin+e.styleAndLayoutStart:0});
    }
    if(typeof PerformanceObserver==='function' &&
      PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')){
      loaf=[];
      observer=new PerformanceObserver(list=>collect(list.getEntries()));
      observer.observe({type:'long-animation-frame'});
    }
    let lastDecodes=resources?.decodes,lastSkill=resources?.decodesByNamespace?.['resource.Skill']??0;
    function observe(raf,callback){
      const row={raf,callback,slots:effects.length,visible:0,ready:0,offscreen:0,
        arrows:0,arrowHosts:0,arrowBatches:0,created:0,rebound:0,draws:0,resizes:0,
        arrowDraws:0,canvasPixels:0,imageDraws:0,decodes:null,skillDecodes:null};
      if(receive){
        row.clears=clears;
        row.bindMs=bindMs;
        clears=bindMs=0;
      }
      if(resources){
        const skill=resources.decodesByNamespace?.['resource.Skill']??0;
        row.decodes=resources.decodes-lastDecodes;
        row.skillDecodes=skill-lastSkill;
        lastDecodes=resources.decodes;
        lastSkill=skill;
      }
      for(let i=0;i<row.slots;i++){
        const node=effects[i],data=node._data,identity=data?.presentation;
        const epoch=identity?.sceneEpoch,key=identity?.effectKey;
        const resource=data?.clip?.frames[0]?.resource?.key;
        const arrow=resource==='skill/3211004/special/0/0';
        let old=slots.get(node);
        if(!old){
          old={slot:nextSlot++,draws:0,resizes:0};
          slots.set(node,old);
          row.created++;
        }else if(old.epoch!==epoch || old.key!==key)row.rebound++;
        if(!old.seen || old.epoch!==epoch || old.key!==key || old.resource!==resource){
          const binding=[raf,old.slot,epoch??null,key??null,resource??null];
          if(arrow)binding.push(coordinate(node,'world-x'),coordinate(node,'world-y'),node.getAttribute('instances'));
          bindings.push(binding);
          old.seen=true;
          old.epoch=epoch;
          old.key=key;
          old.resource=resource;
        }
        // Counters belong to the reusable host. A draw is one component commit,
        // not one drawImage. Backing area and path use the last observed binding.
        const draws=node._draws-old.draws;
        row.draws+=draws;
        row.resizes+=node._resizes-old.resizes;
        old.draws=node._draws;
        old.resizes=node._resizes;
        if(draws){
          if(arrow)row.arrowDraws+=draws;
          const canvas=node._canvas;
          if(canvas?._spriteImage)row.imageDraws+=draws;
          else if(canvas)row.canvasPixels+=draws*canvas.width*canvas.height;
        }
        // Dormant slots stay in the scene. Visible, ready and culled can overlap.
        if(node.getAttribute('visible')!=='true' || node.parentElement?.getAttribute('visible')!=='true')continue;
        row.visible++;
        if(node.getAttribute('data-render-state')==='ready')row.ready++;
        if(node._offscreen)row.offscreen++;
        if(!arrow)continue;
        row.arrowHosts++;
        const instances=node.getAttribute('instances');
        if(instances!==old.instances){
          old.instances=instances;
          old.count=1;
          if(instances){
            try { old.count=JSON.parse(instances).length || 1; }
            catch { old.count=null; }
          }
        }
        if(old.count>1)row.arrowBatches++;
        if(old.count===null)row.arrows=null;
        else if(row.arrows!==null)row.arrows+=old.count;
      }
      if(raf!==null)frames.push(row);
    }
    // Baseline existing effects before the first key. Null time identifies
    // bindings already present at the start and excludes their earlier draws.
    observe(null,null);
    return {observe,finish(){
      if(proto?.receiveRenderData===observeBinding){
        if(own)Object.defineProperty(proto,'receiveRenderData',own);
        else delete proto.receiveRenderData;
      }
      if(observer){
        collect(observer.takeRecords());
        observer.disconnect();
        observer=null;
      }
      return {frames,bindings,loaf};
    }};
  }
  // Observe coordinate *application* separately from rAF sampling. Multiple
  // updates can reach the page between callbacks. These are microtask times,
  // not message delivery times or evidence of presentation.
  function startMotion(){
    const frames=[],applied=[];
    const field=document.querySelectorAll('ms-map-object,ms-map-back');
    let trackedScene,host;
    const clock=()=>performance.timeOrigin+performance.now();
    function changes(){
      const values=[coordinate(host,'world-x'),coordinate(host,'world-y'),
        coordinate(trackedScene,'camera-x'),coordinate(trackedScene,'camera-y')];
      const last=applied.at(-1);
      if(!last || values.some((v,i)=>v!==last[i+1]))applied.push([clock(),...values]);
    }
    const observer=new MutationObserver(changes);
    function sample(){
      if(scene!==trackedScene || host!==player?.parentElement){
        observer.disconnect();
        trackedScene=scene;
        host=player?.parentElement;
        if(scene)observer.observe(scene,{attributes:true,attributeFilter:['camera-x','camera-y']});
        if(host)observer.observe(host,{attributes:true,attributeFilter:['world-x','world-y']});
        changes();
      }
      let paints=0;
      for(const node of field)paints+=node._animationPaints??0;
      frames.push([clock(),paints]);
    }
    return {sample,finish(){observer.disconnect();return {frames,applied}}};
  }
  const motion=diagnostic==='motion'?startMotion():null;
  const timing=diagnostic===true?startTiming():null;
  function sample(time){
    const callback=timing?performance.timeOrigin+performance.now():null;
    if(!scene?.isConnected){
      scene=document.querySelector('ms-scene-view');
      player=null;
    }
    if(!player?.isConnected)player=scene?.querySelector('ms-world-item>ms-avatar,ms-world-item>ms-morph');
    const host=player?.parentElement;
    motion?.sample();
    positions.push([time,coordinate(host,'world-x'),coordinate(host,'world-y'),
      coordinate(scene,'camera-x'),coordinate(scene,'camera-y')]);
    // Published by ms-avatar after drawing. Count changes, not paint requests.
    const action=player?.getAttribute('data-action'),frame=player?.getAttribute('data-frame');
    const expression=player?.getAttribute('data-expression-frame')??null;
    const last=poses.at(-1);
    if(action && frame!=null && (!last || action!==last[1] || frame!==last[2] || expression!==last[3])){
      poses.push([time,action,frame,expression]);
    }
    observeNumbers(time);
    timing?.observe(time,callback);
  }
  return {sample,result:()=>({positions,poses,hits,...(timing && {timing:timing.finish()}),
    ...(motion && {motion:motion.finish()})})};
}
