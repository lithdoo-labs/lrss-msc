import {resolveSimulationTiming} from '../timing/simulation-timing.mjs';

// Predict a complete foot-point trajectory before committing takeoff. Positive Y
// points down. A failed trace leaves the actor on its original foothold.
export function traceMobJump({x, y, vx, jumpSpeed, gravityAcc, fallSpeed, segments, bounds, stepMs, timing}) {
  const {fixedStepMs, fixedStepSeconds: dt} = resolveSimulationTiming(timing);
  // A legacy stepMs may confirm the session clock, never override it.
  if (stepMs !== undefined && stepMs !== fixedStepMs) throw new RangeError('jump stepMs must match simulation.fixedStepMs');
  if (![x, y, vx, jumpSpeed, gravityAcc, fallSpeed].every(Number.isFinite) ||
      Math.min(jumpSpeed, gravityAcc, fallSpeed) <= 0) throw new RangeError('invalid jump parameters');
  let vy = -jumpSpeed;
  const path = [{x, y}];
  // Fixed limit protects maps with no support beneath the jump.
  for (let i = 1; i <= 150; i++) {
    const speed = Math.min(fallSpeed, vy + gravityAcc * dt);
    const dx = vx * dt, dy = (vy + speed) * dt / 2;
    let first = Infinity, landing;
    for (const s of segments) {
      const sx = s.x2 - s.x1, sy = s.y2 - s.y1;
      if (Math.max(x, x + dx) < Math.min(s.x1, s.x2) || Math.min(x, x + dx) > Math.max(s.x1, s.x2) ||
          Math.max(y, y + dy) < Math.min(s.y1, s.y2) || Math.min(y, y + dy) > Math.max(s.y1, s.y2)) continue;
      // Floors are one-way. The reverse winding denotes a ceiling.
      const cross = sx * dy - sy * dx;
      if (sx === 0 ? cross === 0 : cross <= 0) continue;
      const fraction = (sx * (s.y1 - y) - sy * (s.x1 - x)) / cross;
      const along = ((x - s.x1) * dy - (y - s.y1) * dx) / cross;
      if (fraction < 0 || fraction > 1 || along < 0 || along > 1 || fraction > first) continue;
      // A foot at the joint of a wall and its floor may depart along the
      // floor. Do not drop zero-time contacts on the outside of the wall.
      if (i === 1 && fraction === 0 && sx === 0 && y === Math.max(s.y1, s.y2) &&
          segments.some(f => f.x2 > f.x1 && f.layer === s.layer && f.platform === s.platform &&
            (dx > 0 ? f.x1 === x && f.y1 === y && f.prev === s.id
                    : f.x2 === x && f.y2 === y && f.next === s.id))) continue;
      if (fraction === first && landing?.x2 <= landing?.x1) continue;
      first = fraction;
      landing = s;
    }
    x += dx * Math.min(first, 1);
    y += dy * Math.min(first, 1);
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
    path.push({x, y});
    if (landing) {
      if (landing.x2 <= landing.x1 || dy <= 0) return null;
      return {path, supportId: landing.id};
    }
    vy = speed;
  }
  return null;
}
