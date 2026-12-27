// The menu passes a point identity only. Resolve a fresh candidate from the
// installed plan before admitting it to the normal cross-field transaction.
export function worldMapCandidate(plan, {regionId, spotId}, currentMapId) {
  if (plan?.version !== 2) return null;
  const spots = plan.regions?.[regionId]?.spots;
  if (!Array.isArray(spots)) return null;
  const matches = spots.filter(spot => spot?.id === spotId);
  if (matches.length !== 1) return null;
  const {mapIds, action} = matches[0];
  if (action?.kind !== 'field' || Object.keys(action).length !== 3) return null;
  const {targetMapId, spawnSourceOrder} = action;
  if (typeof targetMapId !== 'string' || !/^\d{9}$/u.test(targetMapId) ||
      targetMapId === currentMapId || !Array.isArray(mapIds) || !mapIds.includes(targetMapId) ||
      !Number.isSafeInteger(spawnSourceOrder) || spawnSourceOrder < 0) return null;
  return Object.freeze({kind: 'world-map', name: regionId + '/' + spotId,
    targetMap: targetMapId, spawnSourceOrder});
}

export function worldMapLanding(plan, candidate) {
  const index = plan.portalLogicalIndex;
  if (candidate.targetMap !== plan.mapId || plan.mapId !== index?.mapId) return null;
  const spawns = index.entries.filter(p => p.type === 0 && p.name === 'sp' &&
    p.sourceOrder === candidate.spawnSourceOrder);
  return spawns.length === 1 ? spawns[0] : null;
}
