import {HURRICANE,HURRICANE_PREPARE_MS,rainShots} from './bow.mjs';
import {crossbowSpray,ERUPTION,ICE_ARROW,PIERCE} from './crossbow.mjs';
import {aimAxis, projectileAim, rayContact} from './ray.mjs';
import {lineIntervalMs} from './skill-timing.mjs';

// The two flight calculations share the OpenMS coefficient. Its value in
// the 062 client is inferred. See docs/architecture/night-lord-projectiles-research.md.
const flightMs = distance => Math.trunc(distance * 1.5);
const boxes = receiver => receiver.hitBoxes ?? [receiver.body];
const direction = facing => facing === 'left' ? -1 : 1;
const same = (a,b) => a.key === b.key && a.spawnedAt === b.spawnedAt;
const overlap = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function pickRect(receivers, x, y, d, near, far, top, bottom, limit, {launch=near,alongRay=false}={}) {
  const rect = {left:x+(d>0 ? near : -far), right:x+(d>0 ? far : -near),top:y+top,bottom:y+bottom};
  // The part before the visible projectile hits on release. Check it within
  // each receiver so a wide or multi-box target still occupies just one lane.
  const close = launch > near && {...rect, [d>0 ? 'right' : 'left']:x+d*launch};
  const result = [];
  for (const receiver of receivers) {
    const parts = boxes(receiver);
    const early = close && parts.find(b=>b && overlap(close,b));
    let box = early;
    if (!early) for (const part of parts) {
      if (!part || !overlap(rect,part)) continue;
      if (!box || (d>0 ? part.left<box.left : part.right>box.right)) box=part;
      if (!alongRay) break;
    }
    if (!box || result.some(hit=>same(hit.receiver, receiver))) continue;
    const hit = early ? close : rect;
    const point = {x:aimAxis(hit.left,hit.right,box.left,box.right),
      y:aimAxis(rect.top,rect.bottom,box.top,box.bottom)};
    result.push({receiver,point,box,atRelease:Boolean(early)});
    if (!alongRay && result.length === limit) break;
  }
  if (alongRay) {
    // A light tap must hit the first body in the lane regardless of roster order.
    const nearEdge = ({box}) => d>0 ? Math.max(rect.left,box.left) : -Math.min(rect.right,box.right);
    return result.sort((a,b)=>nearEdge(a)-nearEdge(b)).slice(0,limit);
  }
  return result;
}

function pickSingle(receivers, spec, origin, facing) {
  let nearest, distance = Infinity;
  for (const receiver of receivers) {
    const hit = rayContact(origin.worldX,origin.worldY+spec.y,facing,spec.range,boxes(receiver),spec.start);
    if (hit && hit.distance < distance) {
      nearest = receiver;
      distance = hit.distance;
    }
  }
  if (!nearest) return [];
  const {point} = projectileAim({...spec,top:spec.y},origin,facing,boxes(nearest));
  return [{receiver:nearest,point}];
}

// Choose the pose once per accepted attack. Keep cosmetic choices off both
// products' damage RNG streams and make retries reproduce the same action.
export function planThrow(id,spec,origin,facing,receivers,prone=false, index=0, partner) {
  const {worldX:x,worldY:y} = origin, d = direction(facing);
  let selected, melee;
  const poses = spec.melee.filter(pose=>(pose.action === 'proneStab') === prone);
  for (let i=0;i<poses.length;i++) {
    const pose = poses[(index+i) % poses.length];
    const near = -pose.rb[0], far = prone ? -pose.lt[0] : Math.min(-pose.lt[0],spec.start);
    selected = pickRect(receivers,x,y,d,near,far,pose.lt[1],pose.rb[1],1);
    if (selected.length || prone) { melee=pose; break; }
  }
  const gun = spec.weapon === 'gun';
  const ice = id===ICE_ARROW && !melee, rising = id===ERUPTION;
  const single = spec.mode === 'single' || ice;
  if (!melee) selected = single ? pickSingle(receivers,gun ? {...spec,start:spec.hitStart} : spec,origin,facing)
    : pickRect(receivers,x,y,d,spec.hitStart ?? spec.start,spec.range,spec.top,spec.bottom,spec.limit,
      {launch:spec.start,alongRay:id===PIERCE});
  if (ice && selected.length && spec.limit>1) {
    const {receiver,point} = selected[0], {lt,rb} = spec.splash;
    selected.push(...pickRect(receivers.filter(r=>!same(r,receiver)),point.x,point.y,1,
      lt[0],rb[0],lt[1],rb[1],spec.limit-1));
  }
  const rain = spec.rain;
  const startY = y+spec.y;
  const end = !melee && single && selected.length ? selected[0].point : {x:x+d*spec.range,y:startY};
  // Single-target guns may hit inside the muzzle. A vertical attack starts at the actor.
  const launch = gun && single ? Math.min(spec.start, Math.abs(end.x-x)) : spec.start;
  const startX = x+d*(rain || rising ? 0 : launch);
  const firstMs = ice && flightMs(Math.abs(end.x-startX));
  const locks = selected.map(({receiver,point,box,atRelease},lane) => ({
    key:receiver.key, ...(receiver.spawnedAt !== undefined && {spawnedAt:receiver.spawnedAt}), lane,
    x:point.x, y:point.y, parentX:receiver.worldX, parentY:receiver.worldY,
    ...(rising && {baseY:box.bottom-5,span:Math.max(0,75-Math.floor((box.right-box.left)/2))*2+box.right-box.left,
      x:Math.trunc((box.left+box.right)/2)}),
    ...(ice && lane===0 && {baseY:point.y,span:spec.splash.rb[0]-spec.splash.lt[0]}),
    dueMs:melee || atRelease ? 0 : rising ? 400 : rain ? rain.impactMs :
      ice ? firstMs+(lane ? 120+30*lane : 0) : flightMs(Math.abs(point.x-startX)),
  }));
  const action = melee?.action ?? spec.actions[index % spec.actions.length];
  // Freeze the copy operation at admission. The second origin is not the moving
  // shadow sprite. Both groups keep the base spread, flight time and target locks.
  const baseCount = melee ? 1 : spec.count;
  const extra = !gun && partner?.active && {partnerPercent:melee ? partner.x : partner.y,
    partnerRank:partner.rank, partnerX:startX-30*d};
  return {id,action,facing,originX:x,originY:y,startX,startY,end,locks,
    ...(gun && {gun:true}),
    ...((spec.weapon==='bow' || spec.weapon==='crossBow') && {weapon:spec.weapon,intervalMs:spec.intervalMs}),
    ...(spec.spray && !melee && {spray:spec.spray}),
    ...(rain && {rain,range:spec.range}), ...(!melee && spec.periodMs && {channel:spec}),
    ...(melee && {melee}), follow:!melee && single, baseCount, count:extra ? baseCount*2 : baseCount, ...extra,
    durationMs:melee ? 0 : flightMs(Math.hypot(end.x-startX,end.y-startY))};
}

export function enqueueThrow(previous, plan, serial, releaseMs) {
  const queue = {pending:previous?.pending ?? [],shots:previous?.shots ?? [],cues:[]};
  if (plan.channel) {
    return {...queue,channel:{spec:plan.channel,id:plan.id,serial,age:0,pulse:0,facing:plan.facing}};
  }
  const row = {...plan,serial,ageMs:-(plan.melee?.atMs ?? releaseMs)};
  if (plan.id===ICE_ARROW && plan.spray && plan.locks.length) {
    // A distant impact can still be visible when a second shot lands up close.
    const prior = queue.pending.findLast(r=>r.id===ICE_ARROW && r.spray && r.locks.length);
    if (prior) row.sprayBase = ((prior.sprayBase ?? 0) + 20) % 30;
  }
  const pending = [...queue.pending,row];
  return {...queue,pending,...(previous?.channel && {channel:previous.channel})};
}

// One fixed-step owner per hold. Releasing stops emission before this tick,
// but leaves existing missiles in flight. A fresh press has its own serial.
function advanceChannel(queue, delta, live, {player,held}, shots) {
  const hold = queue.channel;
  const {spec,id,serial,facing} = hold;
  const age = hold.age+delta, released = held !== serial;
  const tail = hold.tail === undefined ? 0 : hold.tail+delta;
  if (released && tail >= 280) return {rows:queue.pending};
  const channel = {...hold,age,...(released && {tail})};
  const loopAge = age - (id === HURRICANE ? HURRICANE_PREPARE_MS : 0);
  if (released || loopAge >= 0) {
    shots.push({id,serial,facing,index:0,phase:released?'keydownend':'keydown',elapsedMs:released?tail:loopAge,
      worldX:player.worldX,worldY:player.worldY});
  }
  if (released || age < (hold.pulse+1)*spec.periodMs) return {channel,rows:queue.pending};
  const pulse = ++channel.pulse;
  const candidates = live.filter(t=>t.active!==false && t.alive!==false && !t.invincible && !t.fault &&
    (!t.allowedSkills?.length || t.allowedSkills.includes(id)));
  const arrow = planThrow(id,{...spec,melee:[],periodMs:0},player,facing,candidates);
  const taken = new Set(queue.pending.filter(r=>r.id===id).map(r=>r.slot));
  let slot = 0;
  while (taken.has(slot)) slot++;
  return {channel,rows:[...queue.pending,{...arrow,serial,pulse,slot,ageMs:hold.age-pulse*spec.periodMs}]};
}

// Flight time uses the distance to the unsplit aim. Impact time uses each
// target's horizontal distance. The per-line interval is added only by feedback.
export function stepThrows(queue, delta, live, control) {
  const pending = [], shots = [], cues = [], impacts = [];
  const {rows,channel} = queue.channel && control
    ? advanceChannel(queue,delta,live,control,shots) : {rows:queue.pending};
  for (const row of rows) {
    const ageMs = row.ageMs + delta;
    const lock = row.follow && row.locks[0];
    const parent = lock && live.find(r=>same(r,lock));
    const due = row.locks.filter(r => row.ageMs < r.dueMs && ageMs >= r.dueMs);
    if (due.length) impacts.push({row,locks:due});
    const voice = row.weapon==='bow' ? 'bow' : row.weapon==='crossBow' ? 'cBow' : 'claw';
    const serial = row.pulse ? row.serial+':'+row.pulse : row.serial;
    if (!row.gun && row.ageMs < 0 && ageMs >= 0) cues.push({clip:voice+'Attack',serial});
    if (row.rain) {
      if (row.locks.length) rainShots(shots,row,ageMs);
      if (ageMs < Math.max(row.rain.impactMs,row.rain.duration+row.rain.fall)) pending.push({...row,ageMs});
      continue;
    }
    if (row.melee) {
      if (ageMs < 0) pending.push({...row,ageMs});
      continue;
    }
    // Special canvases can outlive the projectile and the actor. A target
    // receives just one impact even when several waves remain on screen.
    let until = row.durationMs;
    if (row.spray && row.locks.length) {
      crossbowSpray(shots,row,ageMs);
      const {duration,fall} = row.spray;
      until = Math.max(until,row.locks[0].dueMs+duration+fall);
    }
    if (row.id===ERUPTION) {
      if (ageMs<until) pending.push({...row,ageMs});
      continue;
    }
    const interval = row.intervalMs ?? lineIntervalMs(row.id);
    for (let i=0; i<row.count; i++) {
      const offset = i * interval, elapsedMs = ageMs-offset;
      if (elapsedMs < 0) continue;
      if (!row.gun && row.ageMs < offset) cues.push({clip:voice+'Attack2',serial:serial+':'+i});
      if (elapsedMs >= row.durationMs) continue;
      const t = elapsedMs / row.durationMs, spread = 7*(2*i+1-row.baseCount);
      const sx = i < row.baseCount ? row.startX : row.partnerX;
      const dx = parent ? parent.worldX-lock.parentX : row.dx ?? 0;
      const dy = parent ? parent.worldY-lock.parentY : row.dy ?? 0;
      shots.push({id:row.id, serial:row.serial, index:row.slot ?? i, ...(row.pulse && {emission:row.pulse}), facing:row.facing,
        elapsedMs:row.id===PIERCE ? Math.min(499,elapsedMs) : elapsedMs,
        worldX:Math.round(sx + (row.end.x-sx)*t + dx),
        worldY:Math.round(row.startY + (row.end.y+spread-row.startY)*t + dy)});
    }
    if (ageMs < until+(row.count-1)*interval) {
      pending.push({...row,ageMs,...(parent && {dx:parent.worldX-lock.parentX,dy:parent.worldY-lock.parentY})});
    }
  }
  return {next:pending.length || cues.length || channel ? {pending,shots,cues,...(channel && {channel})} : null, impacts};
}

// Restrict only the flash to the current hit box. Never bend a projectile
// toward the clipped point, or change the independently placed damage numbers.
export function throwHit(lock, line, count) {
  return {dx:lock.x-lock.parentX, dy:lock.y-lock.parentY + 7*(2*line+1-count)};
}

export function throwAnchor(hit, x, y, box) {
  return {worldX:Math.round(Math.max(box.left,Math.min(box.right,x+hit.dx))),
    worldY:Math.round(Math.max(box.top,Math.min(box.bottom,y+hit.dy)))};
}
