import { mobPlacement } from "../../combat/mob/mob-placement.mjs";
/** Sidecar depth contract: content keys, never scene-epoch keys or renderer objects. */
import { compareWorldOrder, mobWorldOrderKey, playerWorldOrderKey, staticWorldOrderKey, validateWorldOrderKey } from "../../../../../../src/content/map/world-order.mjs";
import { record, id, stamp, list, requireMob, freezeDeep, uniqueBy } from "../../combat/mob/mob-contract.mjs";
import { validateMapSimulationPlan } from "../../map/map-simulation-plan.mjs";
import { activeMobs, copyMapRuntimeSnapshot, mobPosition } from "../../map/map-runtime-state.mjs";
import { validateNpcMapPlan,npcWorldOrderKey } from '../../npc/npc-plan.mjs';

export function reachableMobOrderKeys(inputPlan) {
  const plan = validateMapSimulationPlan(inputPlan), result = {};
  for (const p of plan.placements) {
    const anchors = p.kind === "ground" ? plan.routes.find((r) => r.routeId === p.routeId).segments
      .map((s) => plan.footholdCollisionPlan.segments.find((f) => f.id === s.supportId)) : [p.depthAnchor];
    const keys = new Map(anchors.map((anchor) => { const key = mobWorldOrderKey(p, anchor); return [JSON.stringify(key), key]; }));
    result[p.placementId] = [...keys.values()].sort(compareWorldOrder);
  }
  return freezeDeep(result);
}

export function validateWorldDepthPlan(value, inputMobPlan, { root, mapProjectionHash, playerPoints,npcPlan } = {}) {
  const mobPlan = validateMapSimulationPlan(inputMobPlan);
  record(value, ["formatVersion", "mapId", "mobCompatibilityStamp", "staticProjectionHash", "staticUnits", "reachableOrderKeys", "playerOrderKeys",...(npcPlan?['npcCompatibilityStamp','npcOrderKeys']:[])]);
  requireMob(value.formatVersion === (npcPlan?2:1) && value.mapId === mobPlan.mapId && value.mobCompatibilityStamp === mobPlan.compatibilityStamp, "incompatible WorldDepthPlan");
  let npcKeys=[];
  if(npcPlan){validateNpcMapPlan(npcPlan);requireMob(npcPlan.mapId===mobPlan.mapId&&value.npcCompatibilityStamp===npcPlan.compatibilityStamp,'NPC depth stamp');
    npcKeys=npcPlan.placements.filter(p=>!p.hidden).map(npcWorldOrderKey);record(value.npcOrderKeys,npcKeys.map(k=>k.stableOwnerId));
    for(const k of npcKeys){validateWorldOrderKey(value.npcOrderKeys[k.stableOwnerId]);requireMob(compareWorldOrder(k,value.npcOrderKeys[k.stableOwnerId])===0,'NPC depth key');}}
  stamp(value.staticProjectionHash);
  if (mapProjectionHash !== undefined) requireMob(value.staticProjectionHash === mapProjectionHash, "static projection stamp mismatch");
  const expected = reachableMobOrderKeys(mobPlan);
  record(value.reachableOrderKeys, Object.keys(expected));
  for (const placementId of Object.keys(expected)) {
    const keys = list(value.reachableOrderKeys[placementId], 512);
    keys.forEach(validateWorldOrderKey);
    requireMob(keys.length === expected[placementId].length
      && keys.every((k, i) => compareWorldOrder(k, expected[placementId][i]) === 0), "wrong reachable Mob depth");
  }
  list(value.playerOrderKeys, 2048).forEach((key) => {
    validateWorldOrderKey(key);
    requireMob((key.partition ?? 0) === 0 && key.lane === 1 && key.kindOrder === 0 && key.sourceOrder === 0 && key.stableOwnerId === "player:adventure"
      && key.attachmentOrder === 0 && key.effectOrder.every((n) => n === 0), "invalid player depth");
  });
  for (let i = 1; i < value.playerOrderKeys.length; i++) requireMob(compareWorldOrder(value.playerOrderKeys[i - 1], value.playerOrderKeys[i]) < 0, "duplicate/unordered player depths");
  if (playerPoints) {
    const keys = new Map(playerPoints.flatMap((p) => [false, true].map((controllerFlag) => {
      const key = playerWorldOrderKey({ ...p, controllerFlag }); return [JSON.stringify(key), key];
    })));
    const expectedPlayer = [...keys.values()].sort(compareWorldOrder);
    requireMob(expectedPlayer.length === value.playerOrderKeys.length
      && expectedPlayer.every((key, i) => compareWorldOrder(key, value.playerOrderKeys[i]) === 0), "incomplete player foothold/rope reachability");
  }
  const allKeys = [...Object.values(expected).flat(), ...value.playerOrderKeys,...npcKeys];
  const units = list(value.staticUnits, 8192); uniqueBy(units, "planKey");
  for (let i = 0; i < units.length; i++) {
    const u = units[i]; record(u, ["planKey", "firstOrderKey", "lastOrderKey"]); id(u.planKey);
    validateWorldOrderKey(u.firstOrderKey); validateWorldOrderKey(u.lastOrderKey);
    for (const key of [u.firstOrderKey, u.lastOrderKey]) requireMob((key.partition ?? 0) === 0 && key.lane === 0 && key.kindOrder === 0
      && key.attachmentOrder === 0 && key.effectOrder.every((n) => n === 0), "invalid static interval endpoint");
    requireMob(compareWorldOrder(u.firstOrderKey, u.lastOrderKey) <= 0, "reversed static order interval");
    if (i) requireMob(compareWorldOrder(units[i - 1].lastOrderKey, u.firstOrderKey) < 0, "overlapping static order intervals");
    requireMob(!allKeys.some((k) => compareWorldOrder(u.firstOrderKey, k) < 0 && compareWorldOrder(k, u.lastOrderKey) < 0), "unsplit dynamic insertion inside a static batch");
  }
  if (root) {
    const nodes = root.children.filter((n) => n.tag !== "ms-world-item" && n.tag !== "ms-effect" && n.tag !== "ms-damage-number");
    requireMob(nodes.length === units.length && new Set(nodes.map((n) => n.key)).size === nodes.length
      && units.every((u) => nodes.some((n) => n.key === u.planKey)), "static tree does not match WorldDepthPlan");
    for (const unit of units) {
      const node = nodes.find((n) => n.key === unit.planKey);
      const keys = node.tag === "ms-map-batch" ? [node.data.placements[0], node.data.placements.at(-1)].map((p) =>
        staticWorldOrderKey({ sortKey: p.order.depth, sourceOrder: p.provenance.sourceOrder, tieKey: p.order.tieOrder, stableId: p.placementId }))
        : [0, 1].map(() => staticWorldOrderKey({ sortKey: node.data.provenance.sortKey,
          sourceOrder: node.data.provenance.sourceOrder, tieKey: node.data.provenance.sourceOrder, stableId: node.key }));
      requireMob(compareWorldOrder(keys[0], unit.firstOrderKey) === 0 && compareWorldOrder(keys[1], unit.lastOrderKey) === 0, "static interval does not match node content");
    }
  }
  return freezeDeep(structuredClone(value));
}

/** Ground follows current support. Free mobs use the admitted aerial or legacy anchor policy. */
export function mobDynamicOrderKeys(plan, snapshot, depthPlan, bindings) {
  const state = copyMapRuntimeSnapshot(plan, snapshot);
  return activeMobs(state).map((mob) => {
    const p = mobPlacement(plan,mob), support = mob.motion.kind === "ground"
      ? plan.footholdCollisionPlan.segments.find((s) => s.id === mobPosition(plan, mob).supportId) : p.depthAnchor;
    const orderKey = mobWorldOrderKey(p, support);
    requireMob(mob.summon ? (p.kind === 'free' && mob.summon.kind === 'successor') ||
      plan.routes.find(r=>r.routeId===p.routeId)?.segments.some(s=>s.supportId===support.id)
      : depthPlan.reachableOrderKeys[p.placementId]?.some((k) => compareWorldOrder(k, orderKey) === 0), "Mob depth outside declared reachability");
    requireMob(bindings[mob.instanceId], "missing live Mob binding");
    return { key: bindings[mob.instanceId].hostKey, orderKey };
  });
}

export function playerDynamicOrderKey(player, depthPlan) {
  const key = playerWorldOrderKey(player);
  requireMob(depthPlan.playerOrderKeys.some((k) => compareWorldOrder(k, key) === 0), "player depth outside declared reachability");
  return key;
}

/** Explicit raw planKey -> epoch key map; do not suffix cached visual trees. */
export function bindStaticDepthUnits(depthPlan, keyByPlanKey) {
  record(keyByPlanKey, depthPlan.staticUnits.map((u) => u.planKey));
  const units = depthPlan.staticUnits.map((u) => ({ key: id(keyByPlanKey[u.planKey]), firstOrderKey: u.firstOrderKey, lastOrderKey: u.lastOrderKey }));
  uniqueBy(units, "key"); return freezeDeep(units);
}
