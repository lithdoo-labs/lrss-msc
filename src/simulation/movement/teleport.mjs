import {footholdYAtX} from './foothold-collision-plan.mjs';
import {physicalBoundsFromFootholds} from './movement-dynamics.mjs';

// No swept contacts, portal offsets or momentum survive an instantaneous landing.
export function teleport(state, intent, range, {footholdCollisionPlan, mapEnvironment = {}}) {
  if (!state.grounded || state.seat || state.ropeContact || !['stand','walk','prone'].includes(state.mode) ||
      mapEnvironment.swim || (mapEnvironment.fieldLimit & 2) || !Number.isSafeInteger(range) || range <= 0) return null;
  const dx = Number(!!intent.right) - Number(!!intent.left);
  const dy = dx ? 0 : Number(!!intent.down) - Number(!!intent.up);
  if (!dx && !dy) return null;
  const {segments} = footholdCollisionPlan;
  const bounds = physicalBoundsFromFootholds(segments);
  const x = state.worldX + dx * range;
  if (!bounds || x < bounds.left || x > bounds.right) return null;
  let best;
  for (const segment of segments) {
    if (segment.x1 >= segment.x2) continue;
    const y = footholdYAtX(segment, x);
    if (y === null || y < bounds.top || y > bounds.bottom) continue;
    const delta = y - state.worldY;
    if (dx ? Math.abs(delta) > 80 : delta * dy <= 0 || delta * dy > range ||
        segment.id === state.contact?.footholdId) continue;
    const distance = Math.abs(delta - dy * range);
    if (!best || distance < best.distance) best = {segment, y, distance};
  }
  if (!best) return null;
  const {layer, platform, id:footholdId} = best.segment;
  const movement = {...state, worldX:x, worldY:best.y, layer, platform, velocityX:0, velocityY:0,
    facing:dx ? dx > 0 ? 'right' : 'left' : state.facing, mode:'stand', locomotion:'stand',
    fallLanding:null, contact:{layer, platform, footholdId}};
  return {movement};
}
