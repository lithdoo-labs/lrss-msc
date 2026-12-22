// One player, one equipped area skill. Advance only on committed simulation ticks.
// The check cadence follows OpenMS. The 2 s refresh window is a project rule.
const FIRST_CHECK = 2500, CHECK_INTERVAL = 2000, STATUS_MS = 2000, PERIOD = 1000;

export function areaRoll(source, target, check) {
  // Keyed by incarnation, never the roster order or the product's damage RNG.
  const key = JSON.stringify([source.id, source.serial, target.key, target.spawnedAt, check]);
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 16)) >>> 0) % 100;
}

function intersects({origin, spec}, target) {
  const {worldX:x, worldY:y} = origin;
  const {lt, rb} = spec;
  return (target.hitBoxes ?? [target.body]).some(b => b.left < x + rb[0] && b.right > x + lt[0] &&
    b.top < y + rb[1] && b.bottom > y + lt[1]);
}

const eligible = (t, id) => !t.invincible && !t.fault && (!t.allowedSkills?.length || t.allowedSkills.includes(id));

// Receivers are live instances. Projectiles enter only after a positive direct hit.
// At a shared deadline, pay the old tick before refreshing or expiring a status.
export function stepAreas(previous, {receivers, placement, impacts = [], roll = areaRoll, delta = 20}) {
  if (delta !== 20 && delta !== 0) throw new RangeError('expected one 20 ms simulation step');
  if (!delta) return {state:previous, pulses:[]};
  const live = new Map(receivers.map(t => [t.key, t]));
  const zones = [];
  for (const zone of previous?.zones ?? []) {
    const ageMs = zone.ageMs + delta;
    if (ageMs < zone.spec.durationMs) zones.push({...zone, ageMs});
  }
  if (placement) {
    // Preserve each live instance's presentation lane across unrelated expiries.
    const used = new Set(zones.map(z => z.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    zones.push({...placement, lane, ageMs:0, nextCheck:FIRST_CHECK});
  }

  const statuses = new Map(), batches = new Map();
  const index = (id, key) => id + ':' + key;
  for (const old of previous?.statuses ?? []) {
    const {id, key, spawnedAt, serial} = old, target = live.get(key);
    if (!target || target.spawnedAt !== spawnedAt || (old.fromZone && !zones.some(z => z.serial === serial && z.id === id))) continue;
    const status = {...old, ageMs:old.ageMs + delta, remainingMs:old.remainingMs - delta};
    if (status.ageMs % PERIOD === 0 && eligible(target, id)) {
      const batch = batches.get(serial) ?? {id, serial, facing:old.facing, origin:old.origin, targets:[]};
      batch.targets.push({key, spawnedAt, distance:0});
      batches.set(serial, batch);
    }
    statuses.set(index(id,key), status);
  }
  function apply(source, target, check, fromZone) {
    const {id, serial, origin, facing, spec} = source;
    if (!eligible(target,id) || roll(source,target,check) >= spec.chance) return;
    const slot = index(id,target.key);
    const current = statuses.get(slot);
    const remainingMs = fromZone ? STATUS_MS : spec.durationMs;
    if (current) {
      current.remainingMs = remainingMs;
      // Overlapping sources refresh a single status without restarting its damage clock.
      if (fromZone) Object.assign(current, {serial, origin, facing});
    }
    else statuses.set(slot, {id, serial, origin, facing, fromZone, key:target.key,
      spawnedAt:target.spawnedAt, ageMs:0, remainingMs});
  }
  for (const zone of zones) {
    if (zone.ageMs !== zone.nextCheck) continue;
    for (const target of live.values()) if (intersects(zone,target)) apply(zone,target,zone.ageMs,true);
    zone.nextCheck += CHECK_INTERVAL;
  }
  for (const hit of impacts) {
    const target = live.get(hit.key);
    if (target && target.spawnedAt === hit.spawnedAt) apply(hit,target,0,false);
  }
  const active = [...statuses.values()].filter(s => s.remainingMs > 0);
  return {state:zones.length || active.length ? {zones, statuses:active} : null, pulses:[...batches.values()]};
}
