import {findDropTarget} from '../../../../src/simulation/movement/movement-sim.mjs';

// The transport map forbids downward jumps and movement skills. Only this arena
// overrides those rules. Foothold 19 is the sealed well below the return portal.
export function deckDropLimit(field, movement) {
  const limit = field.mapEnvironment.fieldLimit ?? 0;
  if (field.mapId !== '200090010' || !movement.grounded || !movement.contact) return limit;
  const {worldX, worldY, contact} = movement;
  const floor = findDropTarget(worldX, worldY, field.footholdCollisionPlan.segments, contact.footholdId);
  if (!floor || floor.footholdId === 19 || floor.surfaceY <= worldY) return limit | 0x20000;
  return limit & ~0x20000;
}

export function skillLimit(field, id) {
  const limit = field.mapEnvironment.fieldLimit ?? 0;
  return field.mapId === '200090010' && (id === '1321003' || id === '5121005') ? limit & ~2 : limit;
}
