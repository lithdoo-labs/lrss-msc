// Sent to the page as function source. Read attributes only, never layout or pixels.
export function createVictoriaProbe(){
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
  function sample(time){
    if(!scene?.isConnected){
      scene=document.querySelector('ms-scene-view');
      player=null;
    }
    if(!player?.isConnected)player=scene?.querySelector('ms-world-item>ms-avatar,ms-world-item>ms-morph');
    const host=player?.parentElement;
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
  }
  return {sample,result:()=>({positions,poses,hits})};
}
