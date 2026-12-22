// World-space shots belong to a scene, independently of the current body action.
// Both games provide immutable receiver identities and current world rectangles.
export function launchProjectile(spec, id, serial, facing, origin, lock) {
  return {spec, id, serial, facing, originX:origin.worldX, originY:origin.worldY,
    worldX:origin.worldX, worldY:origin.worldY + (spec.top + spec.bottom) / 2,
    lock:spec.mode === 'locked' ? lock ?? null : null, elapsedMs:0, distance:0, hits:[]};
}

function same(a,b) {
  return a.key === b.key && a.spawnedAt === b.spawnedAt;
}

// Sweep the entire distance travelled this step. One receiver can own several
// disjoint rectangles. Use its nearest actual edge and preserve order on ties.
export function advanceProjectile(shot, deltaMs, receivers) {
  const {spec, originX, originY, lock} = shot;
  const direction = shot.facing === 'left' ? -1 : 1;
  const elapsedMs = shot.elapsedMs + deltaMs;
  const distance = Math.min(spec.range, spec.speed * elapsedMs / 1000);
  const contacts = [];
  for (const receiver of receivers) {
    if (spec.mode === 'locked' && (!lock || !same(receiver, lock))) continue;
    if (shot.hits.some(h => same(h,receiver))) continue;
    let nearest = Infinity;
    for (const box of receiver.hitBoxes ?? [receiver.body]) {
      if (box.bottom < originY + spec.top || box.top > originY + spec.bottom) continue;
      const x1 = direction * (box.left - originX), x2 = direction * (box.right - originX);
      if (Math.max(x1,x2) < shot.distance) continue;
      nearest = Math.min(nearest, Math.max(shot.distance, Math.min(x1,x2)));
    }
    if (nearest <= distance) contacts.push({key:receiver.key, spawnedAt:receiver.spawnedAt, distance:nearest});
  }
  contacts.sort((a,b) => a.distance - b.distance);
  const impacts = [], hits = [...shot.hits];
  for (const contact of contacts) {
    if (hits.some(h => same(h, contact))) continue;
    impacts.push({...contact, lane:hits.length});
    hits.push(contact);
    if (hits.length === spec.limit) break;
  }
  const next = distance >= spec.range || hits.length >= spec.limit ? null :
    {...shot, hits, elapsedMs, distance, worldX:originX + direction * distance};
  return {next, impacts};
}

export function projectileFrame(shot, durationMs) {
  return {facing:shot.facing, worldX:shot.worldX, worldY:shot.worldY, elapsedMs:shot.elapsedMs % durationMs};
}
