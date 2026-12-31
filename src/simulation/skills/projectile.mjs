import {RAY_START, projectileAim, rayContact} from './ray.mjs';
import {directedTrace} from '../movement/directed-trace.mjs';
import {advanceOrb, launchOrb} from './brawler-combat.mjs';

// Include one pixel of truncation per axis in the single-slot check.
export function projectileLifetimeBound({range, speed, mode, top, bottom, hop, limit}, tickMs) {
  const distance = mode === 'chain' ? Math.hypot(range,(bottom-top)/2)+(limit-1)*Math.hypot(hop,hop)
    : mode === 'locked' ? Math.hypot(range - RAY_START + 1, range / 4 + 1) : range;
  return Math.ceil(distance * 1000 / speed / tickMs) * tickMs;
}

function same(a,b) {
  return a.key === b.key && a.spawnedAt === b.spawnedAt;
}

// A single moving blade with a fixed roster. Aim is the first intersecting
// box's centre, not the near edge used to rank the widening search strips.
export function lockBlade(spec,origin,facing,receivers) {
  const locks = [], seen = new Set();
  for (const receiver of receivers) {
    const {key,spawnedAt} = receiver;
    if (seen.has(key) || receiver.invincible || receiver.fault || receiver.active===false || receiver.alive===false ||
        (receiver.allowedSkills?.length && !receiver.allowedSkills.includes('11101004'))) continue;
    const contact = rayContact(origin.worldX,origin.worldY+spec.top,facing,spec.range,receiver.hitBoxes ?? [receiver.body],0);
    if (!contact) continue;
    seen.add(key);
    const {box,distance} = contact;
    const aim = Math.min(spec.range,Math.abs(Math.trunc((box.left+box.right)/2)-origin.worldX));
    locks.push({key,...(spawnedAt!==undefined && {spawnedAt}),distance,atMs:Math.floor(Math.max(0,aim-spec.start)*1.5)});
  }
  return locks.sort((a,b)=>a.distance-b.distance).slice(0,spec.limit).map((lock,lane)=>({...lock,lane}));
}

export function launchBlade(spec,cast,origin,facing,locks,receivers) {
  const eligible = locks.filter(lock=>receivers.some(r=>same(r,lock) && r.active!==false && r.alive!==false &&
    !r.invincible && !r.fault && (!r.allowedSkills?.length || r.allowedSkills.includes(cast.id))));
  return {spec,id:cast.id,serial:cast.serial,dawn:cast,facing,originX:origin.worldX,originY:origin.worldY,
    worldX:origin.worldX+(facing==='left'?-spec.start:spec.start),worldY:origin.worldY+spec.top,
    elapsedMs:0,locks:eligible};
}

// Keep the birth-time box and aim together. Never acquire a replacement
// during wind-up. The two products provide different receiver identities.
export function lockProjectile(spec,origin,facing,lock,receivers) {
  if (spec?.mode !== 'locked' || !lock) return null;
  const target = receivers.find(t=>same(t,lock));
  const aim = target && projectileAim(spec,origin,facing,target.hitBoxes ?? [target.body]);
  return aim ? {...lock,aim,parentX:target.worldX,parentY:target.worldY} : null;
}

// 007AB955 tests from the player. 007AB965 draws from 50 px ahead.
// A terrain policy is only supplied in differential tests until the actor
// filter is identified. A truncated or empty shot still has a visual life.
export function launchProjectile(spec, id, serial, facing, origin, lock, receivers = [], eligibleSegments) {
  const direction = facing === 'left' ? -1 : 1;
  const x = origin.worldX, y = origin.worldY + (spec.top + spec.bottom) / 2;
  const shot = {spec, id, serial, facing, originX:x, originY:origin.worldY,
    worldX:x, worldY:y, lock:null, elapsedMs:0, distance:0, hits:[]};
  if (spec.mode === 'chain') return launchOrb(shot,receivers);
  if (spec.mode !== 'locked') return shot;
  const saved = lock?.aim ? lock : lockProjectile(spec,origin,facing,lock,receivers);
  const intended = saved?.aim.point ?? {x:x + direction*spec.range,y};
  const trace = directedTrace({x,y},intended,eligibleSegments ?? []);
  const startX = x + direction*RAY_START;
  const length = Math.hypot(trace.end.x-startX,trace.end.y-y);
  const parent = saved && !trace.clipped && receivers.find(t=>same(t,saved));
  return flightPosition({...shot,flight:{startX,length,trace},lock:parent ? saved : null},parent,0);
}

// Interpolate in the original target's local space. A change of animation
// frame must not move the parent, change the deadline or select a new box.
function flightPosition(shot,parent,distance) {
  const {flight:{startX,length,trace:{start,end}},lock} = shot;
  const t = length ? distance/length : 0;
  const dx = parent ? parent.worldX-lock.parentX : 0;
  const dy = parent ? parent.worldY-lock.parentY : 0;
  return {...shot,distance,worldX:startX+Math.trunc((end.x-startX)*t)+dx,
    worldY:start.y+Math.trunc((end.y-start.y)*t)+dy};
}

function advanceLocked(shot,elapsedMs,receivers) {
  const {flight:{length},lock,spec} = shot;
  const parent = lock && receivers.find(t=>same(t,lock));
  if (lock && !parent) return {next:null,impacts:[]};
  const distance = spec.speed * elapsedMs / 1000;
  if (distance < length) {
    return {next:flightPosition({...shot,elapsedMs},parent,distance),impacts:[]};
  }
  return {next:null, impacts:parent ? [{key:lock.key,spawnedAt:lock.spawnedAt,distance:length,lane:0}] : []};
}

// Sweep the entire distance travelled this step. One receiver can own several
// disjoint rectangles. Use its nearest actual edge and preserve order on ties.
export function advanceProjectile(shot, deltaMs, receivers) {
  const {spec, originX, originY} = shot;
  if (spec.mode === 'chain') return advanceOrb(shot,deltaMs,receivers);
  const direction = shot.facing === 'left' ? -1 : 1;
  const elapsedMs = shot.elapsedMs + deltaMs;
  if (spec.mode==='blade') {
    const impacts = shot.locks.filter(lock=>lock.atMs<=elapsedMs && receivers.some(r=>same(lock,r)));
    const locks = shot.locks.filter(lock=>lock.atMs>elapsedMs);
    const distance = spec.start + elapsedMs * spec.speed / 1000;
    return {next:distance>=spec.range ? null : {...shot,locks,elapsedMs,worldX:originX+direction*Math.trunc(distance)},impacts};
  }
  if (shot.flight) return advanceLocked(shot,elapsedMs,receivers);
  const end = spec.range;
  const distance = Math.min(end, spec.speed * elapsedMs / 1000);
  const contacts = [];
  for (const receiver of receivers) {
    if (shot.hits.some(h => same(h,receiver))) continue;
    let nearest = Infinity;
    for (const box of receiver.hitBoxes ?? [receiver.body]) {

      const x1 = direction * (box.left - originX), x2 = direction * (box.right - originX);
      const from = Math.max(shot.distance, Math.min(x1,x2)), to = Math.min(distance, Math.max(x1,x2));
      if (box.bottom < originY + spec.top || box.top > originY + spec.bottom) continue;
      if (from <= to) nearest = Math.min(nearest, from);
    }
    if (nearest <= distance) contacts.push({key:receiver.key, spawnedAt:receiver.spawnedAt, distance:nearest});
  }
  contacts.sort((a,b) => a.distance - b.distance);
  const impacts = [], hits = [...shot.hits];
  for (const contact of contacts) {
    if (hits.some(h => same(h, contact))) continue;
    impacts.push({...contact, lane:hits.length});
    hits.push(contact);
    if (hits.length === spec.limit) break;
  }
  const next = distance >= end || hits.length >= spec.limit ? null :
    {...shot, hits, elapsedMs, distance, worldX:originX + direction * distance,
      worldY:originY + (spec.top + spec.bottom)/2};
  return {next, impacts};
}

export function projectileFrame(shot, durationMs) {
  return {facing:shot.facing, worldX:shot.worldX, worldY:shot.worldY, elapsedMs:shot.elapsedMs % durationMs};
}
