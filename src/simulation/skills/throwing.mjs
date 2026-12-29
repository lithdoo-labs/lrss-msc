import {aimAxis, projectileAim, rayContact} from './ray.mjs';
import {lineIntervalMs} from './skill-timing.mjs';

// The two flight calculations share the OpenMS coefficient. Its value in
// the 062 client is inferred. See docs/architecture/night-lord-projectiles-research.md.
const flightMs = distance => Math.trunc(distance * 1.5);
const boxes = receiver => receiver.hitBoxes ?? [receiver.body];
const direction = facing => facing === 'left' ? -1 : 1;
const same = (a,b) => a.key === b.key && a.spawnedAt === b.spawnedAt;
const overlap = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function pickRect(receivers, x, y, d, near, far, top, bottom, limit, launch = near) {
  const rect = {left:x+(d>0 ? near : -far), right:x+(d>0 ? far : -near),top:y+top,bottom:y+bottom};
  // The part before the visible projectile hits on release. Check it within
  // each receiver so a wide or multi-box target still occupies just one lane.
  const close = launch > near && {...rect, [d>0 ? 'right' : 'left']:x+d*launch};
  const result = [];
  for (const receiver of receivers) {
    const parts = boxes(receiver);
    const early = close && parts.find(b => b && overlap(close,b));
    const box = early || parts.find(b => b && overlap(rect,b));
    if (!box || result.some(hit=>same(hit.receiver, receiver))) continue;
    const hit = early ? close : rect;
    const point = {x:aimAxis(hit.left,hit.right,box.left,box.right),
      y:aimAxis(rect.top,rect.bottom,box.top,box.bottom)};
    result.push({receiver,point,atRelease:Boolean(early)});
    if (result.length === limit) break;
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
  const single = spec.mode === 'single';
  const gun = spec.weapon === 'gun';
  if (!melee) selected = single ? pickSingle(receivers,gun ? {...spec,start:spec.hitStart} : spec,origin,facing)
    : pickRect(receivers,x,y,d,spec.hitStart ?? spec.start,spec.range,spec.top,spec.bottom,spec.limit,spec.start);
  const startY = y+spec.y;
  const end = !melee && single && selected.length ? selected[0].point : {x:x+d*spec.range,y:startY};
  // A target inside the muzzle is hit on release. Never shoot backwards to it.
  const startX = x+d*(gun && single ? Math.min(spec.start, Math.abs(end.x-x)) : spec.start);
  const locks = selected.map(({receiver,point,atRelease},lane) => ({
    key:receiver.key, ...(receiver.spawnedAt !== undefined && {spawnedAt:receiver.spawnedAt}), lane,
    x:point.x, y:point.y, parentX:receiver.worldX, parentY:receiver.worldY,
    dueMs:melee || atRelease ? 0 : flightMs(Math.abs(point.x-startX)),
  }));
  const action = melee?.action ?? spec.actions[index % spec.actions.length];
  // Freeze the copy operation at admission. The second origin is not the moving
  // shadow sprite. Both groups keep the base spread, flight time and target locks.
  const baseCount = melee ? 1 : spec.count;
  const extra = !gun && partner?.remainingMs > 0 && {partnerPercent:melee ? partner.x : partner.y,
    partnerRank:partner.rank, partnerX:startX-30*d};
  return {id,action,facing,originX:x,originY:y,startX,startY,end,locks,
    ...(gun && {gun:true}), ...(melee && {melee}), follow:!melee && single, baseCount, count:extra ? baseCount*2 : baseCount, ...extra,
    durationMs:melee ? 0 : flightMs(Math.hypot(end.x-startX,end.y-startY))};
}

export function enqueueThrow(previous, plan, serial, releaseMs) {
  const pending = [...(previous?.pending ?? []),{...plan,serial,ageMs:-(plan.melee?.atMs ?? releaseMs)}];
  return {pending, shots:previous?.shots ?? [], cues:[]};
}

// Flight time uses the distance to the unsplit aim. Impact time uses each
// target's horizontal distance. The per-line interval is added only by feedback.
export function stepThrows(queue, delta, live) {
  const pending = [], shots = [], cues = [], impacts = [];
  for (const row of queue.pending) {
    const ageMs = row.ageMs + delta;
    const lock = row.follow && row.locks[0];
    const parent = lock && live.find(r=>same(r,lock));
    const due = row.locks.filter(r => row.ageMs < r.dueMs && ageMs >= r.dueMs);
    if (due.length) impacts.push({row,locks:due});
    if (!row.gun && row.ageMs < 0 && ageMs >= 0) cues.push({clip:'clawAttack',serial:row.serial});
    if (row.melee) {
      if (ageMs < 0) pending.push({...row,ageMs});
      continue;
    }
    const interval = lineIntervalMs(row.id);
    for (let i=0; i<row.count; i++) {
      const offset = i * interval, elapsedMs = ageMs-offset;
      if (elapsedMs < 0) continue;
      if (!row.gun && row.ageMs < offset) cues.push({clip:'clawAttack2',serial:row.serial+':'+i});
      if (elapsedMs >= row.durationMs) continue;
      const t = elapsedMs / row.durationMs, spread = 7*(2*i+1-row.baseCount);
      const sx = i < row.baseCount ? row.startX : row.partnerX;
      const dx = parent ? parent.worldX-lock.parentX : row.dx ?? 0;
      const dy = parent ? parent.worldY-lock.parentY : row.dy ?? 0;
      shots.push({id:row.id, serial:row.serial, index:i, facing:row.facing, elapsedMs,
        worldX:Math.round(sx + (row.end.x-sx)*t + dx),
        worldY:Math.round(row.startY + (row.end.y+spread-row.startY)*t + dy)});
    }
    if (ageMs < row.durationMs+(row.count-1)*interval) {
      pending.push({...row,ageMs,...(parent && {dx:parent.worldX-lock.parentX,dy:parent.worldY-lock.parentY})});
    }
  }
  return {next:pending.length || cues.length ? {pending,shots,cues} : null, impacts};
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
