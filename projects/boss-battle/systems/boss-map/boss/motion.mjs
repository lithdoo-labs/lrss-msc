import {advanceOnGround} from '../../../../../src/simulation/skills/ground-motion.mjs';
// The transaction owns its random state: retrying a failed publication replays the same draws.
export function roll(state, count) {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return Math.floor(state.seed * count / 4294967296);
}

const bound = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const approach = (v, goal, change) => v + bound(goal - v, -change, change);

// OpenMS free-flight target offsets, intent bands and midpoint integration, sampled every 20ms.
export function fly(m, state, field, player, info) {
  const {flyForce, flySpeed} = field.boss;
  const {left, right, top, bottom} = field.root.data.bounds.sourceBounds;
  if (!m.goal || Math.abs(m.goal.x - m.worldX) < 11 && Math.abs(m.goal.y - m.worldY) < 11 ||
      Math.abs(player.worldX - m.goal.x) > 150 || Math.abs(player.worldY - m.goal.y) > 150) {
    m.goal = {x: Math.trunc(player.worldX) + roll(state, 240) - 120,
      y: Math.trunc(player.worldY) + roll(state, 80) - 40};
  }
  const dx = m.goal.x - m.worldX, dy = m.goal.y - m.worldY;
  const limit = flySpeed * (100 + info.flySpeed) / 100;
  const accel = flyForce / 100 * 0.02;
  const horizontal = Math.abs(dx) < 10 ? 0 : Math.sign(dx);
  const vx = approach(m.vx, horizontal * limit, horizontal ? accel : field.movementConfig.floatDrag1 / 100 * 0.02);
  if (dy <= -10) m.vy = -limit;
  const target = Math.abs(dy) < 10 ? limit * 0.3 : limit;
  const vy = approach(m.vy, target, target < limit && m.vy < target ? accel / 2 : accel);
  m.worldX = bound(m.worldX + (vx + m.vx) * 0.01, left, right);
  m.worldY = bound(m.worldY + (vy + m.vy) * 0.01, top, bottom);
  m.vx = vx;
  m.vy = vy;
  if (horizontal) m.facing = horizontal < 0 ? 'left' : 'right';
}

// Rush is bounded by the remaining reach, not by the HP damage threshold.
export function advanceSummonPush(m,field,idle) {
  const {remaining,age,duration = 270} = m.push;
  const dx = Math.sign(remaining)*Math.min(Math.abs(remaining),Math.ceil(Math.abs(remaining)*20/(duration-age)));
  if (idle === 'fly') {
    const {left,right} = field.root.data.bounds.sourceBounds;
    m.worldX = bound(m.worldX+dx,left,right);
    m.vx = 0;
  } else {
    const next = advanceOnGround({...m,grounded:true},field.footholdCollisionPlan.segments,dx,8);
    if (!next) { m.push = null; return; }
    m.worldX = next.worldX;
    m.worldY = next.worldY;
    m.layer = next.layer;
  }
  m.push = dx === remaining || age+20 >= duration ? null : {...m.push,remaining:remaining-dx,age:age+20};
}
