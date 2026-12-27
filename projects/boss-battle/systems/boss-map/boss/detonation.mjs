import {cancelPlan} from './core-action.mjs';
import {living} from './roster.mjs';

// The area is independent of the death clip, parent lifetime and subsequent slot reuse.
export function armArea(state,m,index,field,reason) {
  const settings = m.capabilities?.explosion;
  if (!settings || !living(m)) return;
  const {range,delayMs} = settings;
  const {worldX:x,worldY:y} = m;
  const serial = state.areaSerial = (state.areaSerial ?? 0)+1;
  const area = {reason,serial,areaId:m.key+':area'+serial,sceneEpoch:field.sceneEpoch,
    ...(settings.hitSound && {hitSound:settings.hitSound}),
    sourcePlacementId:m.slotKey,sourceInstanceId:m.key,sourceOrder:index,generation:m.generation,
    sourcePoint:{worldX:x,worldY:y},at:state.time,due:state.time+delayMs,templateId:m.templateId,
    rect:{left:x+range.lt[0],right:x+range.rb[0],top:y+range.lt[1],bottom:y+range.rb[1]}};
  state.pendingAreas = [...(state.pendingAreas ?? []),area];
  Object.assign(m,{detonating:area.areaId,action:'die1',elapsedMs:0,frameIndex:0,vx:0,vy:0,body:null});
  cancelPlan(m,'detonation');
  for (const key of ['impact','hit','ball','zone','push','planned','pendingSpell','buffs','freezeMs','hitTimes']) delete m[key];
}

export function checkProximity(state,field,player) {
  for (const [i,m] of state.mobs.entries()) {
    const distance = m.capabilities?.explosion?.proximity;
    if (distance && living(m) && state.time>m.spawnedAt &&
        Math.abs(m.worldX-player.worldX)<=distance.x && Math.abs(m.worldY-player.worldY)<=distance.y) {
      armArea(state,m,i,field,'proximity');
    }
  }
}

export function releaseAreas(state) {
  const pending = state.pendingAreas ?? [];
  state.releasedAreas = pending.filter(a=>a.due<=state.time);
  state.pendingAreas = pending.filter(a=>a.due>state.time);
}
