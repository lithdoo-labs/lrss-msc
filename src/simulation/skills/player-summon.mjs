import {advanceOnGround} from './ground-motion.mjs';
import {resolveSimulationTiming} from '../timing/simulation-timing.mjs';
import {phoenixAttack,phoenixImpact} from './phoenix.mjs';
import {footholdYAtX} from '../movement/foothold-collision-plan.mjs';

// Follow distances and walking speed are project tuning. The authored clock
// and attack rectangle come from summon/attack1, independent of player actions.
// 062 0067BA26 / 00653317. The active Ice Beast branch requires > 3000 ms
// since creation or attack start, independent of the current pose.
const ATTACK_INTERVAL_MS = 3000;
const OFFSET = 64, STRIDE = 3, LEASH = 300;
const permitted = (segment,mapId) => segment.x1 < segment.x2 &&
  !(String(mapId) === '200090010' && segment.id === 19);

function beside(player,segments,mapId,flight,previous) {
  const floor = segments.find(s => s.id === player.footholdId && permitted(s,mapId));
  if (flight) {
    const layer = floor?.layer ?? previous?.layer ?? player.layer;
    const platform = floor?.platform ?? previous?.platform ?? player.platform;
    if (layer == null || platform == null) return null;
    return {worldX:player.worldX + (player.facing === 'left' ? flight.offset : -flight.offset),
      worldY:player.worldY-(flight.height ?? 0), layer,platform,footholdId:floor?.id ?? previous?.footholdId};
  }
  if (!floor) return null;
  const x = Math.max(floor.x1,Math.min(floor.x2,player.worldX + (player.facing === 'left' ? OFFSET : -OFFSET)));
  const y = footholdYAtX(floor,x);
  if (y === null) return null;
  return {worldX:x,worldY:y,layer:floor.layer,platform:floor.platform,footholdId:floor.id};
}

function distance(entity,box,facing,range) {
  const {worldX:x,worldY:y} = entity, {lt,rb} = range;
  const left = facing === 'left' ? lt[0] : -rb[0], right = facing === 'left' ? rb[0] : -lt[0];
  if (box.right <= x+left || box.left >= x+right || box.bottom <= y+lt[1] || box.top >= y+rb[1]) return Infinity;
  return Math.hypot(Math.max(0,box.left-x,x-box.right),Math.max(0,box.top-y,y-box.bottom));
}

export function summonPriority(raw) {
  if (raw == null) return 0;
  const id = String(raw);
  if (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) throw new TypeError('Invalid summon priority');
  return Number(id);
}

// 005D53ED: compare source matches within the capped group before headcount.
function score(group, spec) {
  let matches = 0;
  const count = Math.min(group.length,spec.mobCount);
  if (spec.priority) for (let i=0; i<count; i++) {
    if (group[i].priorityMatch) matches++;
  }
  return matches * 65536 + count;
}

function candidates(entity,spec,receivers,facing) {
  const selected = new Map();
  for (const t of receivers) {
    if (t.active === false || t.alive === false || t.invincible || t.fault ||
        (t.allowedSkills?.length && !t.allowedSkills.includes(entity.id))) continue;
    const d = Math.min(...(t.hitBoxes ?? [t.body]).map(b=>distance(entity,b,facing,spec.range)));
    if (d < (selected.get(t.key)?.distance ?? Infinity)) {
      selected.set(t.key,{key:t.key,spawnedAt:t.spawnedAt,distance:d,
        ...(spec.priority && t.statusSourceId === spec.priority && {priorityMatch:true})});
    }
  }
  return [...selected.values()].sort((a,b)=>a.distance-b.distance || (a.key < b.key ? -1 : 1));
}

function pose(entity,action) {
  return {...entity,action,elapsedMs:0,targets:[]};
}

function follow(entity,player,segments,mapId,flight,fixedStepMs) {
  if (flight) {
    const spot = beside(player,segments,mapId,flight,entity);
    const dx = spot.worldX-entity.worldX, dy = spot.worldY-entity.worldY;
    const distance = Math.hypot(dx,dy), stride = flight.speed*fixedStepMs/1000;
    if (distance <= stride) return poseIfChanged({...entity,...spot,facing:player.facing},'stand');
    return poseIfChanged({...entity,worldX:entity.worldX+dx*stride/distance,worldY:entity.worldY+dy*stride/distance,
      facing:dx ? (dx < 0 ? 'left' : 'right') : entity.facing},'fly');
  }
  // Compare with the same absolute endpoints used by beside(). Subtracting
  // fractional world coordinates can otherwise leave an unwalkable subpixel gap.
  const left = player.worldX - OFFSET, right = player.worldX + OFFSET;
  const target = Math.max(left, Math.min(right, entity.worldX));
  const dx = target - entity.worldX;
  if (dx === 0) return poseIfChanged(entity,'stand');
  const next = advanceOnGround({...entity,grounded:true},segments,Math.max(-STRIDE,Math.min(STRIDE,dx)),8);
  if (!next || (String(mapId) === '200090010' && next.contact.footholdId === 19)) {
    const spot = beside(player,segments,mapId);
    return poseIfChanged(spot ? {...entity,...spot} : entity,'stand');
  }
  const {worldX,worldY,layer,platform,contact} = next;
  return poseIfChanged({...entity,worldX,worldY,layer,platform,footholdId:contact.footholdId,
    facing:dx < 0 ? 'left' : 'right'},'move');
}

function poseIfChanged(entity,action) {
  return entity.action === action ? entity : pose(entity,action);
}

// A map owns exactly one incarnation, including its non-attacking exit.
// No state is written to the previous snapshot or to the session's toggle.
export function stepSummon(previous,{toggle,spec,player,segments,mapId,receivers,timing}) {
  const {fixedStepMs}=resolveSimulationTiming(timing);
  if (!toggle) {
    if (!previous) return {entity:null};
    const exit = previous.action === 'die' ? {...previous,elapsedMs:previous.elapsedMs+fixedStepMs} : pose(previous,'die');
    return {entity:exit.elapsedMs >= spec.durations.die ? null : exit};
  }
  if (!previous || previous.serial !== toggle.serial || previous.action === 'die') {
    const spot = beside(player,segments,mapId,spec.flight);
    return {entity:spot && pose({...toggle,...spot,facing:player.facing,ownerX:player.worldX,round:0,attackAgeMs:0},'summoned')};
  }
  let entity = {...previous,elapsedMs:previous.elapsedMs+fixedStepMs,ownerX:player.worldX,
    attackAgeMs:previous.attackAgeMs+fixedStepMs};
  if (Math.abs(player.worldX-previous.ownerX) >= 120 || Math.abs(player.worldX-entity.worldX) > LEASH ||
      (player.footholdId != null && (player.layer !== entity.layer ||
        Math.abs(player.worldY-(spec.flight?.height ?? 0)-entity.worldY)>80))) {
    const spot = beside(player,segments,mapId,spec.flight,entity);
    if (spot) {
      entity = {...entity,...spot,facing:player.facing};
      if (entity.action !== 'summoned') entity = pose(entity,'stand');
    }
  }
  const impactAt = spec.attackAfter + (spec.phoenix ? 120 : 0);
  if (entity.action === 'attack1' && entity.elapsedMs >= impactAt && previous.elapsedMs < impactAt) {
    if (spec.phoenix) return phoenixImpact(entity,spec,receivers);
    const current = candidates(entity,spec,receivers,entity.facing);
    const targets = entity.targets.filter(t=>current.some(c=>c.key===t.key && c.spawnedAt===t.spawnedAt));
    return {entity, strike:targets.length ? {id:entity.id,serial:entity.serial,round:entity.round,
      facing:entity.facing,origin:{worldX:entity.worldX,worldY:entity.worldY},targets} : null};
  }
  const duration = spec.durations[entity.action];
  if (entity.action === 'summoned' || entity.action === 'attack1') {
    if (entity.elapsedMs < duration) return {entity};
    entity = pose(entity,'stand');
  } else entity.elapsedMs %= duration;
  if (entity.attackAgeMs <= ATTACK_INTERVAL_MS) return {entity:follow(entity,player,segments,mapId,spec.flight,fixedStepMs)};
  if (spec.phoenix) {
    const aim = phoenixAttack(entity,spec,player,receivers);
    if (!aim) return {entity:follow(entity,player,segments,mapId,spec.flight,fixedStepMs)};
    const {iceTile,...ready} = entity;
    return {entity:{...pose(ready,'attack1'),...aim,attackAgeMs:0,round:entity.round+1}};
  }
  const facing = entity.facing, opposite = facing === 'left' ? 'right' : 'left';
  const front = candidates(entity,spec,receivers,facing), back = candidates(entity,spec,receivers,opposite);
  if (front.length || back.length) {
    const turn = score(back,spec) > score(front,spec);
    return {entity:{...pose(entity,'attack1'),attackAgeMs:0,facing:turn ? opposite : facing,round:entity.round+1,
      targets:(turn ? back : front).slice(0,spec.mobCount)}};
  }
  return {entity:follow(entity,player,segments,mapId,spec.flight,fixedStepMs)};
}
