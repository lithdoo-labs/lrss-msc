/** M8.2 PRODUCT-DECISION total world order. Browser-safe; no DOM or locale sorting. */
import { DEPTH_BASE, avatarSortKey } from "./depth.mjs";

const fields = ["primary", "lane", "sourceOrder", "kindOrder", "stableOwnerId", "attachmentOrder", "effectOrder"];
const sortFields = fields.slice(0, -1);
// Within the same owner and side, independent producers must never share
// a counter. Order classes back to front, then instances and their tracks.
const effectClasses = ['summon', 'cast', 'projectile', 'ordinary', 'hit', 'reaction', 'status', 'area'];
function trackClass(branch) {
  if (branch === 'tile') return 'area';
  if (branch === 'mob') return 'status';
  if (branch === 'hit' || branch === 'hit0' || branch === 'hit1') return 'hit';
  return branch === 'ball' ? 'projectile' : 'cast';
}
const validated = new WeakSet();
export function validateWorldOrderKey(key) {
  if (validated.has(key)) return key;
  if (!key || Object.keys(key).length !== fields.length + (Object.hasOwn(key, "partition") ? 1 : 0) || !fields.every((f) => Object.hasOwn(key, f))) throw new TypeError("invalid world order fields");
  for (const f of ["primary", "sourceOrder"]) if (!Number.isSafeInteger(key[f])) throw new TypeError(`invalid world order ${f}`);
  if (![0, 1].includes(Object.hasOwn(key, "partition") ? key.partition : 0) || key.sourceOrder < 0 || ![0, 1].includes(key.lane) || ![0, 1].includes(key.kindOrder)
    || ![-1, 0, 1].includes(key.attachmentOrder)) throw new TypeError("invalid world order lane/kind/attachment");
  if (typeof key.stableOwnerId !== "string" || !key.stableOwnerId || key.stableOwnerId.length > 256) throw new TypeError("invalid world owner");
  // Keep the serialized static map/body format. Only live attachments carry
  // [class, cast serial, event sequence, component].
  const order = key.effectOrder;
  if (!Array.isArray(order) || order.length !== (key.attachmentOrder ? 4 : 2)
    || (key.attachmentOrder && order[0] >= effectClasses.length)) throw new TypeError("invalid effect order");
  for (const n of order) if (!Number.isSafeInteger(n) || n < 0) throw new TypeError("invalid effect order");
  return key;
}
function make(primary, lane, sourceOrder, kindOrder, stableOwnerId, attachmentOrder = 0, effectOrder = [0, 0], partition = 0) {
  const key = Object.freeze(validateWorldOrderKey({ ...(partition ? { partition } : {}), primary, lane, sourceOrder, kindOrder, stableOwnerId,
    attachmentOrder, effectOrder: Object.freeze(effectOrder) }));
  validated.add(key);
  return key;
}
export function compareWorldOrder(a, b) {
  if ((a.partition ?? 0) !== (b.partition ?? 0)) return (a.partition ?? 0) < (b.partition ?? 0) ? -1 : 1;
  for (const field of sortFields) {
    if (a[field] !== b[field]) return a[field] < b[field] ? -1 : 1;
  }
  for (let i = 0; i < a.effectOrder.length; i++) if (a.effectOrder[i] !== b.effectOrder[i]) return a.effectOrder[i] < b.effectOrder[i] ? -1 : 1;
  return 0;
}
export function staticWorldOrderKey(drawable) {
  if (drawable.tieKey !== drawable.sourceOrder) throw new TypeError("static tieKey must preserve sourceOrder");
  return make(drawable.sortKey, 0, drawable.sourceOrder, 0, drawable.stableId);
}
export function mobWorldOrderKey(placement, anchor = placement.depthAnchor) {
  // GMS062 005c6499 and OpenMS controller 3 share this aerial depth.
  if (placement.kind === "free" && placement.aerialPlane === true)
    return make(DEPTH_BASE + 270100, 0, placement.sourceOrder, 1, placement.placementId);
  return make(DEPTH_BASE + 29991 + 10 * (anchor.layer * 3000 - anchor.platform), 0, placement.sourceOrder, 1, placement.placementId);
}
export function dropWorldOrderKey({layer,platform}, serial, key, blast = false) {
  return make(DEPTH_BASE + (blast ? 398500 : 29999 + 10 * (layer * 3000 - platform)), 0, serial, 1, key);
}
export function npcWorldOrderKey(p) {
  return validateWorldOrderKey({ primary: DEPTH_BASE + 29995 + 10 * (p.layer * 3000 - p.platform),
    partition: 0, lane: 0, sourceOrder: p.sourceOrder, kindOrder: 1, stableOwnerId: p.placementId,
    attachmentOrder: 0, effectOrder: [0, 0] });
}
export function playerWorldOrderKey(player) {
  return make(avatarSortKey(player.layer, player.zM, player.controllerFlag), 1, 0, 0, "player:adventure");
}
// WT publishes individual instances and BB reserves concurrent tracks up front.
export function projectedEffectOrderKey(owner, effect) {
  return effect.summonOrder ?? attachedEffectOrderKey(owner, {
    relation:effect.relation, castSerial:effect.orderSerial, componentIndex:effect.componentIndex,
    effectClass:effect.effectClass, eventSequence:effect.eventSequence,
    skillId:effect.skillId, branch:effect.branch, particle:effect.particle ?? effect.clip?.particles, clip:effect.clip,
  });
}

// Keep stationary areas on the same EFFECT_LAYER as Flame Gear (OpenMS 07994de)
// when the caster changes platforms. WT passes the skill id, BB the track id.
const fixedAreaTiles = new Set(['12111005', 'tile12111005/0', '2111003', 'tile2111003/0']);
function usesEffectLayer(skillId, branch, particle, clip) {
  if (branch === 'tile') return fixedAreaTiles.has(skillId);
  if (skillId !== '2111002') return false;
  const path = clip?.frames?.[0]?.resource?.key;
  return !!particle || branch === 'prepare' || branch === 'effect' ||
    (!branch && /^skill\/2111002\/(prepare|effect)\//.test(path));
}
export function attachedEffectOrderKey(owner, { relation, castSerial, componentIndex = 0, skillId, branch, particle, clip,
  effectClass = trackClass(branch), eventSequence = 0 }) {
  validateWorldOrderKey(owner);
  if ((owner.partition ?? 0) !== 0 || owner.attachmentOrder !== 0 || owner.effectOrder.some((n) => n !== 0)
    || !["before", "after"].includes(relation)) throw new TypeError("effect requires a body owner and explicit relation");
  const primary = usesEffectLayer(skillId, branch, particle, clip) ? DEPTH_BASE + 398500 : owner.primary;
  return make(primary, owner.lane, owner.sourceOrder, owner.kindOrder, owner.stableOwnerId,
    relation === "before" ? -1 : 1, [effectClasses.indexOf(effectClass), castSerial, eventSequence, componentIndex]);
}

/** Dedicated foreground partition: never use birth height or a magic maximum rank. */
export function damageNumberWorldOrderKey(outcome) {
  const parts = outcome.eventId?.split(':');
  const sequence = Number(parts?.[1]);
  if (parts?.length !== 2 || parts[0] !== String(outcome.sceneEpoch) || !/^[1-9][0-9]*$/.test(parts[1])
    || !Number.isSafeInteger(sequence) || !Number.isSafeInteger(outcome.sceneEpoch) || outcome.sceneEpoch < 0) throw new TypeError('invalid damage event order');
  return make(outcome.sceneEpoch, 0, sequence, 0, outcome.eventId, 0, [0,0], 1);
}
