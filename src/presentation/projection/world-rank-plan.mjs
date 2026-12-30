/** Pure rank and structure planning. Never sort retained DOM children by rank. */
import { compareWorldOrder, validateWorldOrderKey } from "../../content/map/world-order.mjs";
import { FIELD_INPUT_LIMITS } from "../components/ms-field/src/limits.mjs";
import { number, record, id, list, requireMob, uniqueBy, freezeDeep } from "../../simulation/contact/mob-contract.mjs";
const rankPlans = new WeakSet();

// The frozen field plan is reused by every dynamic rank change. Mutable
// adapter inputs still go through all validation on every call.
const staticIndexes = new WeakMap();
const fixedKey = k => Object.isFrozen(k) && Object.isFrozen(k.effectOrder);
function staticIndex(staticUnits) {
  const cached = staticIndexes.get(staticUnits);
  if (cached) return cached;
  list(staticUnits, 8192); uniqueBy(staticUnits, "key");
  const allIds = new Set();
  for (const unit of staticUnits) {
    record(unit, ["key", "firstOrderKey", "lastOrderKey"]); id(unit.key);
    validateWorldOrderKey(unit.firstOrderKey); validateWorldOrderKey(unit.lastOrderKey);
    requireMob(compareWorldOrder(unit.firstOrderKey, unit.lastOrderKey) <= 0, "reversed static interval"); allIds.add(unit.key);
  }
  for (let i = 1; i < staticUnits.length; i++) requireMob(compareWorldOrder(staticUnits[i - 1].lastOrderKey, staticUnits[i].firstOrderKey) < 0, "static intervals must be disjoint and ordered");
  const index = {ids:allIds, json:JSON.stringify(staticUnits)};
  if (Object.isFrozen(staticUnits) && staticUnits.every(u => Object.isFrozen(u) &&
      fixedKey(u.firstOrderKey) && fixedKey(u.lastOrderKey))) staticIndexes.set(staticUnits,index);
  return index;
}

// Retain feasible old anchors. Between them leave room for future attachments.
// A saturated interval falls back to consecutive integers, never to equal ranks.
function assignBucket(keys, base, width, prior, ranks) {
  let start = 0, low = base;
  for (let i = 0; i <= keys.length; i++) {
    const end = i === keys.length;
    const high = end ? base + width : Number(prior?.[keys[i]]);
    if (!end && (!Number.isSafeInteger(high) || high - low <= i - start ||
        base + width - high < keys.length - i)) continue;
    for (let j = start; j < i; j++) {
      ranks[keys[j]] = String(low + Math.floor((high-low) * (j-start+1) / (i-start+1)));
    }
    if (!end) ranks[keys[i]] = String(high);
    low = high;
    start = i + 1;
  }
}

export function planWorldRanks({ staticUnits, dynamics, previous = null, minimumCapacity = 0, sparse = false }) {
  requireMob(previous === null || rankPlans.has(previous), "previous must be a generated rank plan");
  number(minimumCapacity, 0, FIELD_INPUT_LIMITS.stackRankMax, true);
  requireMob(minimumCapacity === 0 || (minimumCapacity >= 4 && Number.isInteger(Math.log2(minimumCapacity))), "rank capacity must be zero or a power of two");
  const index = staticIndex(staticUnits);
  list(dynamics, 1024); uniqueBy(dynamics, "key");
  for (const dynamic of dynamics) {
    record(dynamic, ["key", "orderKey"]); id(dynamic.key); validateWorldOrderKey(dynamic.orderKey);
    requireMob(!index.ids.has(dynamic.key), "duplicate dynamic/static node key");
  }
  const signature = (sparse ? 's:' : '') + '{"staticUnits":' + index.json + ',"dynamics":' + JSON.stringify(dynamics) + '}';
  if (previous?.signature === signature && minimumCapacity <= previous.capacity) return previous;
  const prior = Math.max(previous?.capacity ?? 0, minimumCapacity);
  number(prior, 0, FIELD_INPUT_LIMITS.stackRankMax, true);
  requireMob(prior === 0 || (prior >= 4 && Number.isInteger(Math.log2(prior))), "rank capacity must be zero or a power of two");
  let capacity = Math.max(4, prior);
  while (capacity < dynamics.length) capacity *= 2;
  // Only reserve gaps when the authored map fits the CSS rank budget.
  if (sparse && !previous) {
    const desired = Math.max(32, dynamics.length * 4);
    while (capacity < desired && (capacity * 2 + 1) * (staticUnits.length + 1) - 1 <= FIELD_INPUT_LIMITS.stackRankMax) capacity *= 2;
  }
  const width = capacity + 1;
  requireMob(width * (staticUnits.length + 1) - 1 <= FIELD_INPUT_LIMITS.stackRankMax, "CSS stack rank capacity exceeded");
  const ordered = [...dynamics].sort((a, b) => compareWorldOrder(a.orderKey, b.orderKey));
  for (let i = 1; i < ordered.length; i++) {
    const a = ordered[i-1], b = ordered[i];
    if (compareWorldOrder(a.orderKey, b.orderKey) === 0) {
      requireMob(false, `dynamic order keys must be unique: ${a.key} / ${b.key} on ${a.orderKey.stableOwnerId} [${a.orderKey.effectOrder}]`);
    }
  }
  const ranks = {}, buckets = Array.from({ length: staticUnits.length + 1 }, () => []);
  // Both inputs are sorted, so no later dynamic can move back a bucket.
  let bucket = 0;
  for (const d of ordered) {
    while (bucket < staticUnits.length && compareWorldOrder(staticUnits[bucket].lastOrderKey, d.orderKey) < 0) bucket++;
    if (bucket < staticUnits.length) requireMob(compareWorldOrder(d.orderKey, staticUnits[bucket].firstOrderKey) < 0, "dynamic depth lies inside an unsplit static unit");
    buckets[bucket].push(d.key);
  }
  const orderedKeys = [];
  for (let j = 0; j < buckets.length; j++) {
    const keys = buckets[j];
    if (sparse) assignBucket(keys, width * j, width, previous?.capacity === capacity ? previous.ranks : null, ranks);
    else keys.forEach((key, i) => { ranks[key] = String(width * j + i + 1); });
    orderedKeys.push(...keys);
    if (j < staticUnits.length) { const key = staticUnits[j].key; ranks[key] = String(width * (j + 1)); orderedKeys.push(key); }
  }
  const result = freezeDeep({ capacity, signature, ranks, orderedKeys }); rankPlans.add(result); return result;
}

/** Only ranks change: no Canvas data, positions or body payloads are resent. */
export function worldRankPatches(previousRanks, next) {
  return Object.freeze(next.orderedKeys.filter((key) => previousRanks[key] !== next.ranks[key])
    .map((key) => Object.freeze({ key, attrs: Object.freeze({ set: Object.freeze({ "stack-rank": next.ranks[key] }) }) })));
}

/** Existing siblings keep their relative order; new keys are appended in creation order. */
export function stableChildren(previousChildren, desiredByKey, newKeys) {
  uniqueBy(previousChildren, "key"); list(newKeys, 9216);
  requireMob(desiredByKey instanceof Map, "desiredByKey must be a Map of latest nodes");
  for (const [key, node] of desiredByKey) requireMob(key === node?.key, "desired node key mismatch");
  const retained = new Set(previousChildren.filter((n) => desiredByKey.has(n.key)).map((n) => n.key));
  const added = new Set();
  for (const key of newKeys) {
    requireMob(desiredByKey.has(key) && !retained.has(key) && !added.has(key), "invalid new node order"); added.add(key);
  }
  requireMob(retained.size + added.size === desiredByKey.size, "new node order must cover every new child");
  return Object.freeze([...previousChildren.filter((n) => retained.has(n.key)).map((n) => desiredByKey.get(n.key)),
    ...newKeys.map((key) => desiredByKey.get(key))]);
}

export function applyWorldRankPlan(desiredChildren, rankPlan, previousChildren = null) {
  const desired = uniqueBy(desiredChildren, "key");
  requireMob(desired.size === rankPlan.orderedKeys.length && rankPlan.orderedKeys.every((key) => desired.has(key)), "rank plan/node set mismatch");
  const ranked = new Map([...desired].map(([key, node]) => [key,
    Object.freeze({ ...node, attrs: Object.freeze({ ...node.attrs, "stack-rank": rankPlan.ranks[key] }) })]));
  if (previousChildren === null) return Object.freeze(rankPlan.orderedKeys.map((key) => ranked.get(key)));
  const previous = new Set(previousChildren.map((n) => n.key));
  return stableChildren(previousChildren, ranked, desiredChildren.filter((n) => !previous.has(n.key)).map((n) => n.key));
}
