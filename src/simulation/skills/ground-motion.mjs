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

// A single punch step can span several short footholds. Require uninterrupted
// support so a landing on the far side of a narrow gap cannot skip the edge.
function continuousSupport(state, segments, x) {
  let row = segments.find(s => s.x1<s.x2 && s.x1<=state.worldX && s.x2>=state.worldX &&
    (state.contact ? state.contact.footholdId===s.id : Math.abs(footholdYAtX(s,state.worldX)-state.worldY)<1));
  while (row && (x < row.x1 || x > row.x2)) {
    const left = x < row.x1, link = left ? row.prev : row.next;
    row = segments.find(s=>s.x1<s.x2 && s.layer===row.layer && (link ? s.id===link : s.platform===row.platform) &&
      (left ? s.x2===row.x1 && s.y2===row.y1 : s.x1===row.x2 && s.y1===row.y2));
  }
  return row;
}

export function advanceOnGround(state, segments, dx, tolerance, continuous=false) {
  const x = state.worldX + dx;
  const bounds = physicalBoundsFromFootholds(segments);
  if (!state.grounded || !bounds || x < bounds.left || x > bounds.right || wallBlocks(state,segments,dx)) return null;
  let nearest = null;
  const support = continuous && continuousSupport(state,segments,x);
  if (continuous && !support) return null;
  for (const segment of support ? [support] : segments) {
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
