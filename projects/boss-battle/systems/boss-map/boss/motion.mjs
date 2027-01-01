import {advanceOnGround} from '../../../../../src/simulation/skills/ground-motion.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';
// The transaction owns its random state: retrying a failed publication replays the same draws.
const salts = {choice:0x51a1,damage:0x215b,jitter:0xa223,visual:0xe011,control:0x7a85,motion:0x986b,summon:0xac71};
export function roll(state, count, stream='control') {
  if (state.streams) {
    const previous = state.streams[stream];
    const seed = (Math.imul(previous?.seed ?? (state.seed ^ salts[stream]),1664525)+1013904223) >>> 0;
    state.streams = {...state.streams,[stream]:{seed,cursor:(previous?.cursor ?? 0)+1}};
    return Math.floor(seed*count/4294967296);
  }
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return Math.floor(state.seed * count / 4294967296);
}

const bound = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const approach = (v, goal, change) => v + bound(goal - v, -change, change);

// OpenMS free-flight target offsets, intent bands and midpoint integration.
export function fly(m, state, field, player, info, timing) {
  const {fixedStepSeconds: dt} = resolveSimulationTiming(timing);
  const {flyForce, flySpeed} = field.boss;
  const map = field.root.data.bounds.sourceBounds;
  const limitBox = m.capabilities?.bounds ?? map;
  const left = Math.max(map.left,limitBox.left), right = Math.min(map.right,limitBox.right);
  const top = Math.max(map.top,limitBox.top), bottom = Math.min(map.bottom,limitBox.bottom);
  if (!m.goal || Math.abs(m.goal.x - m.worldX) < 11 && Math.abs(m.goal.y - m.worldY) < 11 ||
      Math.abs(player.worldX - m.goal.x) > 150 || Math.abs(player.worldY - m.goal.y) > 150) {
    m.goal = {x: Math.trunc(player.worldX) + roll(state, 240,'motion') - 120,
      y: Math.trunc(player.worldY) + roll(state, 80,'motion') - 40};
  }
  if (m.capabilities) {
    m.goal = {x:bound(m.goal.x,left,right),y:bound(m.goal.y,top,bottom)};
  }
  const dx = m.goal.x - m.worldX, dy = m.goal.y - m.worldY;
  const limit = flySpeed * (100 + (info.flySpeed ?? 0)) / 100;
  const accel = flyForce / 100 * dt;
  const horizontal = Math.abs(dx) < 10 ? 0 : Math.sign(dx);
  const vx = approach(m.vx, horizontal * limit, horizontal ? accel : field.movementConfig.floatDrag1 / 100 * dt);
  if (dy <= -10) m.vy = -limit;
  const target = Math.abs(dy) < 10 ? limit * 0.3 : limit;
  const vy = approach(m.vy, target, target < limit && m.vy < target ? accel / 2 : accel);
  m.worldX = bound(m.worldX + (vx + m.vx) * (dt / 2), left, right);
  m.worldY = bound(m.worldY + (vy + m.vy) * (dt / 2), top, bottom);
  m.vx = vx;
  m.vy = vy;
  if (horizontal) m.facing = horizontal < 0 ? 'left' : 'right';
}

// Rush is bounded by the remaining reach, not by the HP damage threshold.
export function advanceSummonPush(m,field,idle,timing) {
  const {fixedStepMs} = resolveSimulationTiming(timing);
  const {remaining,age,duration = 270} = m.push;
  const dx = Math.sign(remaining)*Math.min(Math.abs(remaining),Math.ceil(Math.abs(remaining)*fixedStepMs/(duration-age)));
  if (idle === 'fly') {
    const {left,right} = field.root.data.bounds.sourceBounds;
    m.worldX = bound(m.worldX+dx,left,right);
    m.vx = 0;
  } else {
    const segments = field.footholdCollisionPlan.segments;
    let next = {...m,grounded:true};
    if (m.push.magnet) {
      // A strong pull can cover more than one ledge in a tick. Require support
      // along the full path, including short gaps between level platforms.
      next = advanceOnGround(next,segments,0,8);
      if (!next) { m.push = null; return; }
      for (let walked = 0; walked < Math.abs(dx); walked++) {
        const distance = Math.sign(dx) * Math.min(1,Math.abs(dx)-walked);
        const step = advanceOnGround(next,segments,distance,8);
        if (!step) { m.push = null; break; }
        next = step;
      }
    } else next = advanceOnGround(next,segments,dx,8);
    if (!next) { m.push = null; return; }
    m.worldX = next.worldX;
    m.worldY = next.worldY;
    m.layer = next.layer;
  }
  m.push = !m.push || dx === remaining || age+fixedStepMs >= duration ? null : {...m.push,remaining:remaining-dx,age:age+fixedStepMs};
}

export function pursueGround(m,field,player,timing) {
  // Preserve the original divisions when integrating ground speed and falls.
  const stepsPerSecond = 1000 / resolveSimulationTiming(timing).fixedStepMs;
  const segments = field.footholdCollisionPlan.segments;
  const {speed,bounds,footOffset=0} = m.capabilities;
  const goal = bounds ? bound(player.worldX,bounds.left,bounds.right) : player.worldX;
  const delta = bound(goal-m.worldX,-speed/stepsPerSecond,speed/stepsPerSecond);
  const grounded = {...m,grounded:true};
  const support = advanceOnGround(grounded,segments,0,8);
  if (!support) {
    // Never substitute the former Y for a missing foothold. Fall until support is found.
    m.vy = Math.min(m.vy + 2000 / stepsPerSecond,670);
    m.worldY += m.vy/stepsPerSecond;
    m.airborne = true;
    return false;
  }
  const next = advanceOnGround(support,segments,delta,8) ?? support;
  const moved = next.worldX !== m.worldX;
  m.worldX = next.worldX;
  m.worldY = next.worldY + footOffset;
  m.vy = 0;
  m.airborne = false;
  m.layer = next.layer;
  m.platform = next.platform;
  if (delta) m.facing = delta < 0 ? 'left' : 'right';
  return moved;
}
