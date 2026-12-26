import {footholdYAtX} from '../movement/foothold-collision-plan.mjs';
import {physicalBoundsFromFootholds} from '../movement/movement-dynamics.mjs';

import {resolveTeleport} from '../movement/teleport.mjs';

function wallBlocks(state, segments, dx) {
  const x = state.worldX + dx;
  return segments.some(segment => segment.x1 === segment.x2 && segment.layer === state.layer &&
    (segment.x1 - state.worldX) * Math.sign(dx) > 0 && (x - segment.x1) * Math.sign(dx) >= 0 &&
    state.worldY > Math.min(segment.y1, segment.y2) && state.worldY <= Math.max(segment.y1, segment.y2));
}

// Assaulter shares the horizontal support search, but never the mage cooldown.
// The caller must lock a live target at the old position before committing.
export function assaultLanding(state, field, range, fieldLimit = field.mapEnvironment?.fieldLimit) {
  const result = resolveTeleport(state, {[state.facing]:true}, range,
    {...field,mapEnvironment:{...field.mapEnvironment,fieldLimit}});
  if (!result.movement || wallBlocks(state,field.footholdCollisionPlan.segments,
    result.movement.worldX - state.worldX)) return null;
  return result.movement;
}

export function advanceOnGround(state, segments, dx, tolerance) {
  const x = state.worldX + dx;
  const bounds = physicalBoundsFromFootholds(segments);
  if (!state.grounded || !bounds || x < bounds.left || x > bounds.right || wallBlocks(state,segments,dx)) return null;
  let nearest = null;
  for (const segment of segments) {
    if (segment.x1 >= segment.x2) continue;
    const y = footholdYAtX(segment, x);
    if (y === null) continue;
    const distance = Math.abs(y - state.worldY);
    if (distance <= tolerance && (!nearest || distance < nearest.distance)) nearest = {distance, segment, y};
  }
  if (!nearest) return null;
  const {layer, platform, id: footholdId} = nearest.segment;
  return {...state, worldX: x, worldY: nearest.y, velocityX: 0, velocityY: 0, layer, platform,
    mode: 'stand', locomotion: 'stand', contact: {layer, platform, footholdId}};
}
