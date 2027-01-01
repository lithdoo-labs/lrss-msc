/** Shared, browser-safe assertions for the private M8.2 business contracts. */
export class MobContractError extends TypeError {}
export function requireMob(condition, message) {
  if (!condition) throw new MobContractError(message);
}
const noOptionalFields = Object.freeze([]);
export function record(value, keys, optional = noOptionalFields) {
  requireMob(value !== null && typeof value === "object", "expected plain record");
  const prototype = Object.getPrototypeOf(value);
  requireMob(prototype === Object.prototype || prototype === null, "expected plain record");
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) throw new MobContractError(`missing field: ${keys.join(",")}`);
  }
  // Check enumerable own strings without allocating a key array per record.
  // Only unfamiliar names need a second ownership check for inherited fields.
  for (const key in value) {
    if (!keys.includes(key) && !optional.includes(key) && Object.hasOwn(value, key)) {
      throw new MobContractError("unknown field");
    }
  }
  return value;
}
export function number(value, low = 0, high = Number.MAX_SAFE_INTEGER, integer = false) {
  requireMob(Number.isFinite(value) && value >= low && value <= high
    && (!integer || Number.isSafeInteger(value)), "number outside contract range");
  return value;
}
export function id(value) {
  requireMob(typeof value === "string" && value.length > 0 && value.length <= 256
    && !["__proto__", "constructor", "prototype"].includes(value), "invalid identity");
  return value;
}
export function stamp(value) {
  requireMob(typeof value === "string" && /^sha256:[0-9a-f]{64}$/u.test(value), "invalid SHA-256 identity");
  return value;
}
export function oneOf(value, allowed) {
  if (!allowed.includes(value)) throw new MobContractError(`expected one of ${allowed.join(",")}`);
  return value;
}
export function list(value, max) {
  requireMob(Array.isArray(value) && value.length <= max, "collection exceeds contract limit");
  return value;
}
export function rect(value) {
  record(value, ["left", "top", "right", "bottom"]);
  for (const edge of Object.values(value)) number(edge, -1_000_000, 1_000_000);
  requireMob(value.left <= value.right && value.top <= value.bottom, "inverted bounds");
  return value;
}
export function contains(bounds, x, y) {
  return Number.isFinite(x) && Number.isFinite(y) && x >= bounds.left && x <= bounds.right
    && y >= bounds.top && y <= bounds.bottom;
}
export function uniqueBy(values, key) {
  const result = new Map();
  for (const value of values) {
    requireMob(value !== null && typeof value === "object" && Object.hasOwn(value, key), `missing ${key}`);
    if (result.has(value[key])) throw new MobContractError(`duplicate ${key}`);
    result.set(value[key], value);
  }
  return result;
}
// Return the existing record so the derived class installs its native private
// field directly on it, even when the record was already shallow-frozen.
// This avoids registering every tick's feedback in the same WeakSet as map
// plans. Neither a spread nor a structured clone carries the proof across.
class ExistingRecord {
  constructor(record) { return record; }
}
class DeepFreezeProof extends ExistingRecord {
  #complete;
  static has(record) { return #complete in record; }
}
export function isDeeplyFrozen(value) {
  return value !== null && typeof value === "object" && DeepFreezeProof.has(value);
}
export function freezeDeep(value) {
  if (value && typeof value === "object" && !DeepFreezeProof.has(value)) {
    for (const child of Object.values(value)) freezeDeep(child);
    Object.freeze(value);
    // A getter can complete a nested traversal of this record first.
    if (!DeepFreezeProof.has(value)) new DeepFreezeProof(value);
  }
  return value;
}
