import {decimalAttr} from '../render-attribute.mjs';
/** Pure Movement -> RenderNode projection helpers (no simulation or DOM). */
import { staticWorldOrderKey, playerWorldOrderKey, attachedEffectOrderKey } from "../../../../../../src/content/map/world-order.mjs";
import { planWorldRanks } from "./world-rank-plan.mjs";
import { applyProjectionPatches } from "../render-node-patches.mjs";
import { projectFieldViewUpdates } from "../../../../../../src/presentation/projection/field-view.mjs";
import { playerSortKey } from "../../../../../../src/presentation/components/ms-field/src/player-node.mjs";
import {
  PLAYER_AVATAR_KEY,
  PLAYER_WORLD_ITEM_KEY,
  projectAvatarLocomotionAttrs,
  projectPlayerWorldAttrs,
} from "../../avatar/avatar-locomotion.mjs";

function childSortKey(node) {
  const provenance = node.data?.provenance;
  if (provenance && Number.isFinite(provenance.sortKey)) return provenance.sortKey;
  const interval = node.data?.depthInterval;
  if (interval && Number.isFinite(interval.min)) return interval.min;
  return Number.POSITIVE_INFINITY;
}


function playerProvenance(player) {
  return Object.freeze({
    sortKey: playerSortKey(player),
    layer: Number(player.layer ?? 0),
    zM: Number(player.zM ?? 0),
    controllerFlag: Boolean(player.controllerFlag),
  });
}

/** Compatibility adapter for the existing player-only runtime; Mob uses WorldDepthPlan. */
export function playerStackRankPlan(children, player, effect = null, minimumCapacity = 0, numbers = []) {
  if (!Array.isArray(children)) throw new TypeError("children must be an array");
  if (!children.some((n) => n.key === PLAYER_WORLD_ITEM_KEY)) throw new TypeError("player world item is missing");
  const effects = Array.isArray(effect) ? effect : effect ? [effect] : [];
  const effectKeys = new Set([...effects,...numbers].map((item) => item.key));
  const statics = children.filter((n) => n.key !== PLAYER_WORLD_ITEM_KEY && !effectKeys.has(n.key));
  const staticUnits = statics.map((n, index) => {
    const primary = childSortKey(n), last = n.data?.depthInterval?.max ?? primary;
    const make = (sortKey) => staticWorldOrderKey({ sortKey, sourceOrder: index, tieKey: index, stableId: n.key });
    return { key: n.key, firstOrderKey: make(primary), lastOrderKey: make(last) };
  });
  // A retained static rank exposes the previous spacing. Explicit capacity also
  // covers scenes without static units and structural replacement candidates.
  const firstRank = Number(statics[0]?.attrs?.["stack-rank"]);
  const inferred = firstRank - 1;
  if (inferred >= 4 && Number.isInteger(Math.log2(inferred))) minimumCapacity = Math.max(minimumCapacity, inferred);
  const owner = playerWorldOrderKey({ layer: player.layer ?? 0, zM: player.zM ?? 0, controllerFlag: player.controllerFlag });
  const dynamics = [{ key: PLAYER_WORLD_ITEM_KEY, orderKey: owner }, ...effects.map((item) => ({
    key: item.key, orderKey: attachedEffectOrderKey(owner, { relation: item.relation,
      castSerial: item.orderSerial, explosionSparks: item.skillId === '2111002' && !!item.clip?.particles, componentIndex: item.componentIndex ?? 0 }),
  })), ...numbers];
  const plan = planWorldRanks({ staticUnits, dynamics, minimumCapacity });
  return Object.freeze(Object.assign(plan.orderedKeys.map((key) => Object.freeze({ key, rank: plan.ranks[key] })), { capacity: plan.capacity }));
}

/** Build the first authoritative snapshot before the Domain becomes visible. */
export function projectInitialMovementRoot(root, fieldState, camera) {
  const positioned = applyProjectionPatches(root.children, projectFieldViewUpdates(root.children, camera));
  const rankPlan = playerStackRankPlan(positioned, fieldState.player, fieldState.effectRank ?? null);
  const byKey = new Map(positioned.map((child) => [child.key, child]));
  const worldAttrs = projectPlayerWorldAttrs(fieldState.player);
  const avatarAttrs = projectAvatarLocomotionAttrs(fieldState);

  const children = rankPlan.map(({ key, rank }) => {
    const child = byKey.get(key);
    if (key !== PLAYER_WORLD_ITEM_KEY) {
      return Object.freeze({
        ...child,
        attrs: Object.freeze({ ...child.attrs, "stack-rank": rank }),
        children: child.children,
      });
    }
    const avatarChildren = child.children.map((avatar) => {
      if (avatar.key !== PLAYER_AVATAR_KEY) return avatar;
      return Object.freeze({
        ...avatar,
        attrs: Object.freeze({
          ...avatar.attrs,
          action: avatarAttrs.action,
          facing: avatarAttrs.facing,
          "frame-index": avatarAttrs["frame-index"],
          "elapsed-ms": avatarAttrs["elapsed-ms"],
        }),
        children: avatar.children,
      });
    });
    return Object.freeze({
      ...child,
      attrs: Object.freeze({ ...child.attrs, ...worldAttrs, "stack-rank": rank }),
      data: Object.freeze({
        ...child.data,
        provenance: playerProvenance(fieldState.player),
      }),
      children: Object.freeze(avatarChildren),
    });
  });

  return Object.freeze({
    ...root,
    attrs: Object.freeze({
      ...root.attrs,
      "camera-x": decimalAttr(camera.cameraX),
      "camera-y": decimalAttr(camera.cameraY),
    }),
    children: Object.freeze(children),
  });
}

/**
 * Existing-node update for a Player depth transition. Static Canvas data is
 * never resent. A node whose rank is already the stable value is left alone,
 * so a foothold change patches the player only.
 */
export function projectPlayerDepthUpdate(children, player, currentRanks, effect = null, minimumCapacity = 0) {
  const plan = playerStackRankPlan(children, player, effect, minimumCapacity);
  const nextRanks = new Map(plan.map(({ key, rank }) => [key, rank]));
  const nodes = [];
  for (const { key, rank } of plan) {
    if (currentRanks.get(key) === rank && key !== PLAYER_WORLD_ITEM_KEY) continue;
    const node = { key, attrs: { set: { "stack-rank": rank } } };
    if (key === PLAYER_WORLD_ITEM_KEY) {
      node.data = { set: { provenance: playerProvenance(player) } };
    }
    nodes.push(node);
  }
  return Object.freeze({ nodes: Object.freeze(nodes), nextRanks, capacity: plan.capacity });
}
