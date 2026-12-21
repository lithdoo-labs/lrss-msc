/** Pure rank and structure planning. Never sort retained DOM children by rank. */
import { compareWorldOrder, validateWorldOrderKey } from "../../content/map/world-order.mjs";
import { FIELD_INPUT_LIMITS } from "../components/ms-field/src/limits.mjs";
import { number, record, id, list, requireMob, uniqueBy, freezeDeep } from "../../simulation/contact/mob-contract.mjs";
const rankPlans = new WeakSet();

export function planWorldRanks({ staticUnits, dynamics, previous = null, minimumCapacity = 0 }) {
  requireMob(previous === null || rankPlans.has(previous), "previous must be a generated rank plan");
  number(minimumCapacity, 0, FIELD_INPUT_LIMITS.stackRankMax, true);
  requireMob(minimumCapacity === 0 || (minimumCapacity >= 4 && Number.isInteger(Math.log2(minimumCapacity))), "rank capacity must be zero or a power of two");
  list(staticUnits, 8192); list(dynamics, 1024); uniqueBy(staticUnits, "key"); uniqueBy(dynamics, "key");
  const allIds = new Set();
  for (const unit of staticUnits) {
    record(unit, ["key", "firstOrderKey", "lastOrderKey"]); id(unit.key);
    validateWorldOrderKey(unit.firstOrderKey); validateWorldOrderKey(unit.lastOrderKey);
    requireMob(compareWorldOrder(unit.firstOrderKey, unit.lastOrderKey) <= 0, "reversed static interval"); allIds.add(unit.key);
  }
  for (let i = 1; i < staticUnits.length; i++) requireMob(compareWorldOrder(staticUnits[i - 1].lastOrderKey, staticUnits[i].firstOrderKey) < 0, "static intervals must be disjoint and ordered");
  for (const dynamic of dynamics) {
    record(dynamic, ["key", "orderKey"]); id(dynamic.key); validateWorldOrderKey(dynamic.orderKey);
    requireMob(!allIds.has(dynamic.key), "duplicate dynamic/static node key"); allIds.add(dynamic.key);
  }
  const signature = JSON.stringify({ staticUnits, dynamics });
  if (previous?.signature === signature && minimumCapacity <= previous.capacity) return previous;
  const prior = Math.max(previous?.capacity ?? 0, minimumCapacity);
  number(prior, 0, FIELD_INPUT_LIMITS.stackRankMax, true);
  requireMob(prior === 0 || (prior >= 4 && Number.isInteger(Math.log2(prior))), "rank capacity must be zero or a power of two");
  let capacity = Math.max(4, prior);
  while (capacity < dynamics.length) capacity *= 2;
  const width = capacity + 1;
  requireMob(width * (staticUnits.length + 1) - 1 <= FIELD_INPUT_LIMITS.stackRankMax, "CSS stack rank capacity exceeded");
  const ordered = [...dynamics].sort((a, b) => compareWorldOrder(a.orderKey, b.orderKey));
  for (let i = 1; i < ordered.length; i++) requireMob(compareWorldOrder(ordered[i - 1].orderKey, ordered[i].orderKey) !== 0, "dynamic order keys must be unique");
  const ranks = {}, buckets = Array.from({ length: staticUnits.length + 1 }, () => []);
  for (const d of ordered) {
    let bucket = 0;
    while (bucket < staticUnits.length && compareWorldOrder(staticUnits[bucket].lastOrderKey, d.orderKey) < 0) bucket++;
    if (bucket < staticUnits.length) requireMob(compareWorldOrder(d.orderKey, staticUnits[bucket].firstOrderKey) < 0, "dynamic depth lies inside an unsplit static unit");
    buckets[bucket].push(d.key);
  }
  const orderedKeys = [];
  for (let j = 0; j < buckets.length; j++) {
    buckets[j].forEach((key, i) => { ranks[key] = String(width * j + i + 1); orderedKeys.push(key); });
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
