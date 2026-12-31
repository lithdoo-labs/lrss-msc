import {findDropTarget, findLandingSegment} from '../../../../src/simulation/movement/movement-sim.mjs';
import {physicalBoundsFromFootholds} from '../../../../src/simulation/movement/movement-dynamics.mjs';
import {buildArrivalMovementState} from '../../../../src/simulation/map/portal.mjs';
import {isPunchMovement} from '../../../../src/simulation/skills/held-skill.mjs';

export const sealedWell = (field, id) => field.mapId === '200090010' && id === 19;

// Use the enabled BB doors only. The original ship's under00 leads back
// into the well. This is a local relocation, so keep the live session clock.
export function createFallRecovery(field) {
  const {footholdCollisionPlan: plan, mapEnvironment} = field;
  const bounds = physicalBoundsFromFootholds(plan.segments);
  return movement => {
    if (!bounds || mapEnvironment.swim || movement.ropeContact || movement.seat) return null;
    if (movement.grounded ? !sealedWell(field, movement.contact?.footholdId)
      : movement.worldY <= bounds.bottom) return null;
    let nearest = null, best = Infinity;
    for (const portal of field.portals) {
      const distance = Math.hypot(portal.x - movement.worldX, portal.y - movement.worldY);
      if (!Number.isFinite(distance) || distance >= best ||
          portal.x < bounds.left || portal.x > bounds.right) continue;
      const arrival = buildArrivalMovementState(portal, plan, {mapEnvironment, facing: movement.facing});
      if (arrival.worldY < bounds.top || arrival.worldY > bounds.bottom) continue;
      const floor = arrival.contact ?? findLandingSegment(arrival.worldX, arrival.worldY, bounds.bottom, plan.segments);
      if (!floor || sealedWell(field, floor.footholdId)) continue;
      nearest = arrival;
      best = distance;
    }
    return nearest && Object.freeze({...nearest, tickIndex: movement.tickIndex, simulationTimeMs: movement.simulationTimeMs});
  };
}

// The transport map forbids downward jumps and movement skills. Only this arena
// overrides those rules. Foothold 19 is the sealed well below the return portal.
export function deckDropLimit(field, movement) {
  const limit = field.mapEnvironment.fieldLimit ?? 0;
  if (field.mapId !== '200090010' || !movement.grounded || !movement.contact) return limit;
  const {worldX, worldY, contact} = movement;
  const floor = findDropTarget(worldX, worldY, field.footholdCollisionPlan.segments, contact.footholdId);
  if (!floor || sealedWell(field, floor.footholdId) || floor.surfaceY <= worldY) return limit | 0x20000;
  return limit & ~0x20000;
}

export function skillLimit(field, id) {
  const limit = field.mapEnvironment.fieldLimit ?? 0;
  return field.mapId === '200090010' && (id === '1321003' || id === '5121005' || id === '4211002' || id === '4221001' || id === '4111006' || id === '5201004' ||
    id === '3121003' || id === '3211003' || isPunchMovement(id))
    ? limit & ~2 : limit;
}
