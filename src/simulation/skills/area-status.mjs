import {resolveSimulationTiming} from '../timing/simulation-timing.mjs';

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

const index = (id, key) => id + ':' + key;

// Cast order is stable even when presentation lanes are recycled.
function coveringZone(zones, id, target) {
  return zones.find(z => z.id === id && intersects(z, target));
}

// Zone deadlines admit new targets. After the first attempt, the target owns
// the cadence, including misses and handoffs between staggered placements.
// Keep the pending checks in deadline order and reuse them between events.
function checkAreas(zones, pending, now, live, apply) {
  if (!zones.length) return [];
  const due = [];
  for (const zone of zones) {
    if (zone.ageMs !== zone.nextCheck) continue;
    zone.nextCheck += CHECK_INTERVAL;
    // The same skill has fixed bounds. An identical older rectangle already
    // covers every candidate, so this cast cannot admit any new targets.
    const first = zones.find(z => z.id === zone.id && z.origin.worldX === zone.origin.worldX &&
      z.origin.worldY === zone.origin.worldY);
    if (zone === first) due.push(zone);
  }
  if (!due.length && pending[0]?.atMs !== now) return pending;

  const next = new Map();
  function attempt(zone, target, slot) {
    // Reserve the next opportunity even when this roll fails.
    next.set(slot, {id:zone.id, key:target.key, spawnedAt:target.spawnedAt, atMs:now + CHECK_INTERVAL});
    apply(zone, target, zone.ageMs, true);
  }
  for (const check of pending) {
    if (check.atMs > now) next.set(index(check.id, check.key), check);
  }
  for (const check of pending) {
    if (check.atMs > now) break;
    const target = live.get(check.key);
    if (!target || target.spawnedAt !== check.spawnedAt || !eligible(target, check.id)) continue;
    const zone = coveringZone(zones, check.id, target);
    if (zone) attempt(zone, target, index(check.id, check.key));
  }
  for (const zone of due) {
    for (const target of live.values()) {
      if (!intersects(zone, target) || !eligible(target, zone.id)) continue;
      const slot = index(zone.id, target.key);
      const scheduled = next.get(slot);
      if (scheduled && scheduled.spawnedAt === target.spawnedAt) continue;
      if (coveringZone(zones, zone.id, target) !== zone) continue;
      if (scheduled) next.delete(slot); // New incarnation goes at the end.
      attempt(zone, target, slot);
    }
  }
  return [...next.values()];
}

// Receivers are live instances. Projectiles enter only after a positive direct hit.
// At a shared deadline, pay the old tick before refreshing or expiring a status.
export function stepAreas(previous, {receivers, placement, impacts = [], roll = areaRoll, delta, canAttach, timing}) {
  const {fixedStepMs}=resolveSimulationTiming(timing);
  if (delta === undefined) delta = fixedStepMs;
  if (delta !== fixedStepMs && delta !== 0) throw new RangeError(`expected one ${fixedStepMs} ms simulation step`);
  if (!delta) return {state:previous, pulses:[]};
  const live = new Map(receivers.map(t => [t.key, t]));
  const zones = [];
  const now = (previous?.elapsedMs ?? 0) + delta;
  for (const zone of previous?.zones ?? []) {
    const ageMs = zone.ageMs + delta;
    if (ageMs < zone.spec.durationMs) zones.push({...zone, ageMs});
  }
  const expired = zones.length < (previous?.zones.length ?? 0);
  if (placement) {
    // Preserve each live instance's presentation lane across unrelated expiries.
    const used = new Set(zones.map(z => z.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    zones.push({...placement, lane, ageMs:0, nextCheck:FIRST_CHECK});
  }

  // Most simulation ticks only advance clocks. Build a status lookup only
  // when a zone or projectile actually applies a status on this tick.
  const statuses = [], batches = new Map();
  let byTarget;
  for (const old of previous?.statuses ?? []) {
    const {id, key, spawnedAt} = old, target = live.get(key);
    if (!target || target.spawnedAt !== spawnedAt) continue;
    const status = {...old, ageMs:old.ageMs + delta, remainingMs:old.remainingMs - delta};
    if (expired && old.fromZone && !zones.some(z => z.serial === old.serial && z.id === id)) {
      const source = coveringZone(zones, id, target);
      if (!source) continue;
      status.serial = source.serial;
      status.origin = source.origin;
      status.facing = source.facing;
    }
    if (status.ageMs % PERIOD === 0 && eligible(target, id)) {
      const {serial, origin, facing} = status;
      const batch = batches.get(serial) ?? {id, serial, facing, origin, targets:[]};
      batch.targets.push({key, spawnedAt, distance:0});
      batches.set(serial, batch);
    }
    statuses.push(status);
  }
  function apply(source, target, check, fromZone) {
    const {id, serial, origin, facing, spec} = source;
    // Block new applications and refreshes without changing the check schedule,
    // ownership transfer, or damage pulses of an already active status.
    if (canAttach && !canAttach(target,id)) return;
    if (roll(source,target,check) >= spec.chance) return;
    byTarget ??= new Map(statuses.map(s => [index(s.id,s.key), s]));
    const slot = index(id,target.key);
    const current = byTarget.get(slot);
    const remainingMs = fromZone ? STATUS_MS : spec.durationMs;
    if (current) {
      current.remainingMs = remainingMs;
      // Refresh without restarting the damage clock.
      if (fromZone) Object.assign(current, {serial, origin, facing});
    } else {
      const status = {id, serial, origin, facing, fromZone, key:target.key,
        spawnedAt:target.spawnedAt, ageMs:0, remainingMs};
      statuses.push(status);
      byTarget.set(slot, status);
    }
  }
  const checks = checkAreas(zones, previous?.checks ?? [], now, live, apply);
  for (const hit of impacts) {
    const target = live.get(hit.key);
    if (target && target.spawnedAt === hit.spawnedAt && eligible(target,hit.id)) apply(hit,target,0,false);
  }
  const active = statuses.filter(s => s.remainingMs > 0);
  return {state:zones.length || active.length ? {zones, statuses:active, checks, elapsedMs:now} : null,
    pulses:[...batches.values()]};
}
