import {directedTrace} from './directed-trace.mjs';
import {footholdYAtX} from './foothold-collision-plan.mjs';
import {physicalBoundsFromFootholds} from './movement-dynamics.mjs';

// No swept contacts, portal offsets or momentum survive an instantaneous landing.
export function teleport(state, intent, range, field, readyAt = 0, now) {
  const result = resolveTeleport(state, intent, range, field, readyAt, now);
  return result.reason ? null : result;
}

// Callers publish movement, lock and flash only after the same successful query.
// Use the owner's clock when a portal can rebuild movement during a cooldown.
export function resolveTeleport(state, intent, range, {footholdCollisionPlan, mapEnvironment = {}},
  readyAt = 0, now = state.simulationTimeMs ?? 0) {
  if (now < readyAt) return {reason:'reuse'};
  if (!state.grounded || state.seat || state.ropeContact || !['stand','walk','prone'].includes(state.mode))
    return {reason:'unsupported'};
  if (mapEnvironment.swim || (mapEnvironment.fieldLimit & 2)) return {reason:'field-limit'};
  if (!Number.isSafeInteger(range) || range <= 0) return {reason:'invalid-range'};
  const dx = Number(!!intent.right) - Number(!!intent.left);
  const dy = dx ? 0 : Number(!!intent.down) - Number(!!intent.up);
  if (!dx && !dy) return {reason:'no-direction'};
  const {segments} = footholdCollisionPlan;
  const bounds = physicalBoundsFromFootholds(segments);
  const x = state.worldX + dx * range;
  if (!bounds || x < bounds.left || x > bounds.right) return {reason:'no-landing'};
  let best, below;
  for (const segment of segments) {
    if (segment.x1 >= segment.x2) continue;
    const y = footholdYAtX(segment, x);
    if (y === null || y < bounds.top || y > bounds.bottom) continue;
    const delta = y - state.worldY;
    // 007AD053 and 007AD187. Horizontal bounds are open. The lower
    // fallback is a second query, never a competitor to the first result.
    if (dx) {
      if (Math.abs(delta) >= 80) continue;
    } else {
      if (delta * dy <= 0 || segment.id === state.contact?.footholdId) continue;
      if (delta * dy > range) {
        if (dy > 0 && delta < 2 * range && (!below || y < below.y)) below = {segment,y};
        continue;
      }
    }
    const distance = Math.abs(delta - dy * range);
    if (!best || distance < best.distance || (dx && distance === best.distance && y > best.y))
      best = {segment, y, distance};
  }
  best ??= below;
  if (!best) return {reason:'no-landing'};
  const {layer, platform, id:footholdId} = best.segment;
  const movement = {...state, worldX:x, worldY:best.y, layer, platform, velocityX:0, velocityY:0,
    facing:dx ? dx > 0 ? 'right' : 'left' : state.facing, mode:'stand', locomotion:'stand',
    fallLanding:null, contact:{layer, platform, footholdId}};
  return {movement, readyAt:now + 600}; // 007A5D59, committed by the scene owner on success.
}

// 007AD132 differential probe only. A cut preserves the candidate, never
// substitute the trace intersection for the subsequent support query.
export function upwardCandidate(x, originalY, candidateY, eligibleSegments) {
  const trace = directedTrace({x,y:candidateY-1},{x,y:originalY-1},eligibleSegments);
  return {trace, y:trace.clipped ? candidateY : originalY};
}
