const directions = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};

// All distances are in the source image. A diagonal on the 45° boundary
// participates in both directions, independent of zoom and icon dimensions.
function neighbor(spots, current, [ux, uy]) {
  let best;
  for (const point of spots) {
    const dx = point.position[0] - current.position[0];
    const dy = point.position[1] - current.position[1];
    const forward = dx * ux + dy * uy, side = Math.abs(dx * uy - dy * ux);
    if (forward <= 0 || side > forward) continue;
    const distance = dx * dx + dy * dy;
    if (!best || distance < best.distance ||
        (distance === best.distance && (side < best.side ||
          (side === best.side && Number(point.id) < Number(best.id))))) {
      best = {id: point.id, distance, side};
    }
  }
  return best?.id ?? current.id;
}

export function directionTable(spots) {
  return new Map(spots.map(point => [point.id, Object.fromEntries(
    Object.entries(directions).map(([key, axis]) => [key, neighbor(spots, point, axis)]),
  )]));
}

// The cursor belongs to one navigation visit. Only a field action compares
// the destination with the paused map. A regional link may also contain it.
export function createWorldMapNavigation(plan, mapId) {
  const cursors = new Map();
  let active;
  function selection() {
    const spot = active?.points.get(active.id);
    if (!spot) return null;
    return {spotId: spot.id, name: spot.name, action: spot.action,
      here: spot.action?.kind === 'field' && spot.action.targetMapId === mapId};
  }
  function enter(regionId) {
    active = cursors.get(regionId);
    if (!active) {
      const spots = plan?.version === 2 ? plan.regions?.[regionId]?.spots : null;
      if (!spots?.length) return null;
      const point = spots.find(s => s.mapIds.includes(mapId)) ?? spots[0];
      active = {id: point.id, points: new Map(spots.map(s => [s.id, s])), table: directionTable(spots)};
      cursors.set(regionId, active);
    }
    return selection();
  }
  function move(key) {
    if (!active || !Object.hasOwn(directions, key)) return false;
    const id = active.table.get(active.id)[key];
    if (id === active.id) return false;
    active.id = id;
    return true;
  }
  return {enter, move, selection};
}
