import assert from "node:assert/strict";
import test from "node:test";
import { staticWorldOrderKey as staticKey, mobWorldOrderKey, playerWorldOrderKey, attachedEffectOrderKey, compareWorldOrder } from "../../../../../src/content/map/world-order.mjs";
import { planPaintUnits, DEFAULT_BUDGET } from "../../../../../src/presentation/projection/map-adapter/batch-planner.mjs";
import { planWorldRanks, worldRankPatches, stableChildren, applyWorldRankPlan } from "../presentation/field/world-rank-plan.mjs";
import { validateWorldDepthPlan, reachableMobOrderKeys, mobDynamicOrderKeys, playerDynamicOrderKey, bindStaticDepthUnits } from "../presentation/field/world-depth-plan.mjs";
import { fixturePlan } from "./mob-plan-fixture.mjs";
import { createMapRuntime, createMapInstanceAllocator, captureSnapshot } from "../map/map-runtime-state.mjs";
import { createMobVisualAllocator } from "../presentation/field/mob-visual-identity.mjs";
import { buildMobProjection } from "../presentation/field/mob-render-projection.mjs";
import { buildCanonicalAdventureMapSimulationPlanContent as buildMob } from "../../../scripts/pwa/read-adventure-map-simulation-plan.mjs";
import { buildCanonicalAdventureFieldPlanContent as buildField, PUBLISHED_FIELD_PLAN_MAP_IDS } from "../../../scripts/pwa/read-adventure-field-plan.mjs";
import { validateFieldPlan } from "../map/field-plan-model.mjs";
import { validateFieldTree } from "../../../../../src/presentation/components/ms-field/src/validate.mjs";

const placement = { placementId: "placement:15", sourceOrder: 15, depthAnchor: { layer: 0, platform: 0 } };
const mobKey = mobWorldOrderKey(placement);
const drawable = (order, primary = mobKey.primary) => {
  const resource = { namespace: "resource.Map", key: "test/image", contentVersion: `sha256:${"a".repeat(64)}` };
  return { stableId: `static:${order}`, sourceKind: "tile", sourceGroup: "tile", sourceOrder: order, tieKey: order,
    mapId: "222000000", sortKey: primary, orderIndex: order, updateClass: "static", worldX: 0, worldY: 0,
    flip: false, opacity: 255, bounds: { x: 0, y: 0, width: 8, height: 8 },
    resource, frames: [{ resource, width: 8, height: 8, origin: [0, 0] }], placement: {} };
};
const unit = (d) => ({ key: d.stableId, firstOrderKey: staticKey(d), lastOrderKey: staticKey(d) });

test("full comparison splits static A/Mob/B at equal primary; same source static precedes Mob", () => {
  const items = [drawable(10), drawable(20)], scene = { mapId: "222000000", insertionPoints: [] };
  assert.equal(planPaintUnits(items, scene).length, 1);
  const split = planPaintUnits(items, scene, {}, { worldInsertionKeys: [mobKey] });
  assert.equal(split.length, 2); assert.ok(split.every((p) => p.budgetCompliance.ok));
  assert.ok(compareWorldOrder(split[0].lastOrderKey, mobKey) < 0);
  assert.ok(compareWorldOrder(mobKey, split[1].firstOrderKey) < 0);
  assert.ok(compareWorldOrder(staticKey(drawable(15)), mobKey) < 0);
  assert.equal(planPaintUnits([drawable(1), drawable(2)], scene, {}, { worldInsertionKeys: [mobKey] }).length, 1);
  assert.equal(planPaintUnits(items, scene, { maxPlacements: 1 }, { worldInsertionKeys: [] }).length, 2);
  const oversized = drawable(0); oversized.bounds.width = DEFAULT_BUDGET.maxEdge + 1;
  assert.ok(planPaintUnits([oversized], scene, {}, { worldInsertionKeys: [mobKey] })[0].budgetCompliance.exceeded.includes("maxEdge"));
});

test("rank allocation uses full order, unique effects and stable static gaps", () => {
  const statics = [unit(drawable(10)), unit(drawable(20))];
  const player = { ...playerWorldOrderKey({ layer: 0, zM: 0 }), primary: mobKey.primary };
  const dynamics = [{ key: "mob", orderKey: mobKey }, { key: "player", orderKey: player },
    { key: "fx2", orderKey: attachedEffectOrderKey(player, { relation: "after", castSerial: 2 }) },
    { key: "fx1", orderKey: attachedEffectOrderKey(player, { relation: "after", castSerial: 1 }) }];
  const initial = planWorldRanks({ staticUnits: statics, dynamics });
  assert.equal(initial.capacity, 4);
  assert.deepEqual(initial.orderedKeys, ["static:10", "mob", "static:20", "player", "fx1", "fx2"]);
  assert.equal(new Set(Object.values(initial.ranks)).size, 6);
  assert.equal(planWorldRanks({ staticUnits: statics, dynamics, previous: initial }), initial, "unchanged depth skips sorting");
  const grown = planWorldRanks({ staticUnits: statics, dynamics: [...dynamics,
    { key: "before", orderKey: attachedEffectOrderKey(player, { relation: "before", castSerial: 3 }) }], previous: initial });
  assert.equal(grown.capacity, 8); assert.notEqual(initial.ranks["static:10"], grown.ranks["static:10"]);
  const shrunk = planWorldRanks({ staticUnits: statics, dynamics: dynamics.slice(0, 2), previous: grown });
  assert.equal(shrunk.capacity, 8); assert.equal(shrunk.ranks["static:10"], grown.ranks["static:10"]);
  const moved = planWorldRanks({ staticUnits: statics, dynamics: [{ key: "mob", orderKey: { ...mobKey, primary: mobKey.primary + 1 } }, ...dynamics.slice(1)], previous: initial });
  assert.equal(moved.ranks["static:10"], initial.ranks["static:10"]);
  const patches = worldRankPatches(initial.ranks, moved);
  assert.ok(patches.every((p) => !p.key.startsWith("static:") && !p.data));
});

test("unsplit intervals, unknown duplicate depth and CSS overflow fail before publishing", () => {
  const wide = { key: "batch", firstOrderKey: staticKey(drawable(10)), lastOrderKey: staticKey(drawable(20)) };
  assert.throws(() => planWorldRanks({ staticUnits: [wide], dynamics: [{ key: "m", orderKey: mobKey }] }), /unsplit/);
  assert.throws(() => planWorldRanks({ staticUnits: [], dynamics: [{ key: "a", orderKey: mobKey }, { key: "b", orderKey: mobKey }] }), /unique/);
  assert.throws(() => planWorldRanks({ staticUnits: [unit(drawable(10))], dynamics: [], minimumCapacity: 2 ** 30 }), /CSS/);
  assert.throws(() => planWorldRanks({ staticUnits: [], dynamics: [], minimumCapacity: 3 }), /power/);
  assert.throws(() => attachedEffectOrderKey(mobKey, { relation: "after" }), /effect order/);
});

test("stable children take latest values, append new nodes, and preserve retained ordering", () => {
  const old = [{ key: "a", attrs: { x: "old" }, data: {} }, { key: "b", attrs: {}, data: {} }, { key: "gone" }];
  const newestA = { ...old[0], attrs: { x: "latest" } }, c = { key: "c", attrs: {}, data: {} };
  const desired = new Map([["b", old[1]], ["c", c], ["a", newestA]]);
  const stable = stableChildren(old, desired, ["c"]);
  assert.deepEqual(stable.map((n) => n.key), ["a", "b", "c"]); assert.equal(stable[0], newestA);
  assert.throws(() => stableChildren(old, desired, []), /cover/);
  const rank = planWorldRanks({ staticUnits: [], dynamics: [
    { key: "a", orderKey: { ...mobKey, sourceOrder: 30 } }, { key: "b", orderKey: { ...mobKey, sourceOrder: 10 } },
    { key: "c", orderKey: { ...mobKey, sourceOrder: 20 } }] });
  const result = applyWorldRankPlan([...desired.values()], rank, old);
  assert.deepEqual(result.map((n) => n.key), ["a", "b", "c"]); assert.equal(result[0].attrs.x, "latest");
  assert.equal(result[0].data, old[0].data); assert.equal(result[1].attrs["stack-rank"], "1");
});

test("Mob free depth is spawn-fixed; ground support and player controller/rope depth are checked", () => {
  const plan = fixturePlan(), state = createMapRuntime(plan, createMapInstanceAllocator());
  const scene = createMobVisualAllocator().createScene(), bindings = scene.prepareBindings(state.mobs.map((m) => m.instanceId)).bindings;
  const depthPlan = { reachableOrderKeys: reachableMobOrderKeys(plan), playerOrderKeys: [
    playerWorldOrderKey({ layer: 0, zM: 0 }), playerWorldOrderKey({ layer: 2, zM: 0, controllerFlag: true })] };
  const before = mobDynamicOrderKeys(plan, captureSnapshot(state), depthPlan, bindings);
  state.mobs[1].motion.worldX = 150; state.mobs[1].motion.goalY = 100;
  assert.deepEqual(mobDynamicOrderKeys(plan, captureSnapshot(state), depthPlan, bindings), before);
  assert.equal(playerDynamicOrderKey({ layer: 2, zM: 0, controllerFlag: true }, depthPlan).primary, depthPlan.playerOrderKeys[1].primary);
  assert.throws(() => playerDynamicOrderKey({ layer: 2, zM: 0, controllerFlag: false }, depthPlan), /reachability/);
  assert.throws(() => mobDynamicOrderKeys(plan, captureSnapshot(state), { reachableOrderKeys: {} }, bindings), /reachability/);
});

test("122 paired FieldPlans preserve validation, all authored Portal arrival depths and multi-actor ranks", { timeout: 600000 }, async (t) => {
  const { buildArrivalMovementState } = await import("../portal/logic/portal-arrival.mjs");
  const business = createMapInstanceAllocator(), visuals = createMobVisualAllocator(); let population = 0;
  for (const mapId of PUBLISHED_FIELD_PLAN_MAP_IDS) {
    const { plan: mobPlan } = await buildMob({ mapId }), { plan } = await buildField({ mapId, mobPlan });
    validateFieldPlan(plan);
    const snapshot = captureSnapshot(createMapRuntime(mobPlan, business)), scene = visuals.createScene();
    // Epoch values are not material to depth; bind raw static keys explicitly.
    const bindings = scene.prepareBindings(snapshot.mobs.map((m) => m.instanceId)).bindings;
    const depth = plan.worldDepthPlan, staticUnits = bindStaticDepthUnits(depth, Object.fromEntries(depth.staticUnits.map((u) => [u.planKey, u.planKey])));
    for (const portal of plan.portalLogicalIndex.entries) {
      const arrival = buildArrivalMovementState(portal, plan.footholdCollisionPlan, { mapEnvironment: plan.mapEnvironment });
      for (const controllerFlag of [false, true]) assert.doesNotThrow(() => {
        const orderKey = playerDynamicOrderKey({ layer: arrival.layer, zM: arrival.platform, controllerFlag }, depth);
        planWorldRanks({ staticUnits, dynamics: [{ key: "player:adventure", orderKey }] });
      }, `${mapId}/${portal.name}: arrival layer=${arrival.layer} platform=${arrival.platform}`);
    }
    const dynamics = [...mobDynamicOrderKeys(mobPlan, snapshot, depth, bindings),
      { key: "player:adventure", orderKey: playerDynamicOrderKey(plan.fieldState.player, depth) }];
    const ranked = planWorldRanks({ staticUnits, dynamics });
    const ranks = Object.fromEntries(snapshot.mobs.map((m) => [m.instanceId, Number(ranked.ranks[bindings[m.instanceId].hostKey])]));
    const mobs = buildMobProjection({ plan: mobPlan, snapshot, sceneEpoch: scene.sceneEpoch, bindings, ranks });
    const root = { ...plan.root, children: applyWorldRankPlan([...plan.root.children, ...mobs.nodes], ranked) };
    const validation = validateFieldTree(root);
    assert.equal(validation.ok, true, `${mapId}: ${JSON.stringify(validation)}`);
    assert.equal(validateFieldTree({ ...root, children: root.children.filter((n) => n.tag === "ms-world-item") }).ok, true);
    assert.equal(new Set(root.children.map((n) => n.attrs["stack-rank"])).size, root.children.length);
    population += mobs.nodes.length;
    for (const n of root.children.filter((n) => n.tag === "ms-map-batch")) {
      assert.ok(n.data.bounds.w <= DEFAULT_BUDGET.maxEdge && n.data.bounds.h <= DEFAULT_BUDGET.maxEdge);
      assert.ok(n.data.bounds.w * n.data.bounds.h <= DEFAULT_BUDGET.maxPixels);
    }
    if (mapId === "230040410") {
      const missing = { ...plan, worldDepthPlan: undefined }; assert.throws(() => validateFieldPlan(missing));
      const broken = structuredClone(depth); broken.staticUnits[0].firstOrderKey.sourceOrder++;
      assert.throws(() => validateWorldDepthPlan(broken, mobPlan, { root: plan.root, mapProjectionHash: plan.mapProjectionHash }));
      const badPlayer = structuredClone(plan); badPlayer.worldDepthPlan.playerOrderKeys.pop();
      assert.throws(() => validateFieldPlan(badPlayer), /reachability/);
      const wrongVersion = structuredClone(depth); wrongVersion.mobCompatibilityStamp = `sha256:${"0".repeat(64)}`;
      assert.throws(() => validateWorldDepthPlan(wrongVersion, mobPlan), /incompatible/);
    }
    if (!mobPlan.placements.length) {
      const legacy = (await buildField({ mapId })).plan;
      const flatten = (r) => r.children.filter((n) => n.tag !== "ms-world-item").flatMap((n) => n.data.placements?.map((p) => p.placementId) ?? [n.key]);
      assert.deepEqual(flatten(plan.root), flatten(legacy.root), "empty Mob maps preserve static content order");
    }
    scene.retire();
  }
  assert.equal(population, 2133);

});

test('frozen depth indexes and mutable inputs produce identical interleaved ranks', () => {
  const raw = [10,30,50,80].map(n => unit(drawable(n,n)));
  const fixed = Object.freeze(raw.map(u => Object.freeze({...u})));
  const dynamics = [100,12,55,1,15].map(n => ({key:'fx:'+n,orderKey:staticKey(drawable(n,n))}));
  const first = planWorldRanks({staticUnits:fixed,dynamics});
  assert.deepEqual(first.orderedKeys, ['fx:1','static:10','fx:12','fx:15','static:30','static:50','fx:55','static:80','fx:100']);
  assert.equal(first.signature,JSON.stringify({staticUnits:raw,dynamics}));
  assert.equal(planWorldRanks({staticUnits:fixed,dynamics,previous:first}),first);
  assert.deepEqual(planWorldRanks({staticUnits:raw,dynamics}),first);
  raw[1].lastOrderKey = staticKey(drawable(70,70));
  assert.throws(()=>planWorldRanks({staticUnits:raw,dynamics}),/static intervals/);
  assert.equal(planWorldRanks({staticUnits:fixed,dynamics,previous:first}),first);
});
