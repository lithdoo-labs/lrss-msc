import assert from "node:assert/strict";
import test from "node:test";
import { buildMapSimulationPlan, assertMapSimulationPlanHash, deriveMobMotionConfig } from "../content-build/map-simulation-plan-build.mjs";
import { buildAndAssertFootholdCollisionPlan } from "../content-build/foothold-collision-plan-build.mjs";
import { validateMapSimulationPlan, mobSpeed, groundPosition } from "../map/map-simulation-plan.mjs";
import { planInput, fixturePlan, stamp } from "./mob-plan-fixture.mjs";
import { buildCanonicalAdventureMapSimulationPlanContent as buildContent } from "../../../scripts/pwa/read-adventure-map-simulation-plan.mjs";
import { PUBLISHED_FIELD_PLAN_MAP_IDS, buildCanonicalAdventureFieldPlanContent } from "../../../scripts/pwa/read-adventure-field-plan.mjs";
import { captureSnapshot, createMapInstanceAllocator, createMapRuntime, restoreSnapshot, mobPosition } from "../map/map-runtime-state.mjs";
import { footholdYAtX } from "../../../../../src/simulation/movement/foothold-collision-plan.mjs";

test("monster terrain admits 2048 segments while an individual patrol stays bounded at 512", () => {
  const input = planInput();
  input.worldBounds.right = 2048;
  input.footholdCollisionPlan = buildAndAssertFootholdCollisionPlan(Array.from({length:2048}, (_,i) => ({
    layer:0, platform:0, x1:i, x2:i+1, y1:50, y2:50, id:i+1, prev:i, next:i === 2047 ? 0 : i+2,
  })));
  Object.assign(input.placements[0], {rx0:0, rx1:512, fh:26});
  input.placements[2].fh = 11;
  const plan = buildMapSimulationPlan(input);
  assert.equal(plan.routes[0].segments.length, 512);
  const excessive = structuredClone(plan);
  const rows = excessive.footholdCollisionPlan.segments;
  rows.push({...rows.at(-1), id: 2049});
  assert.throws(() => validateMapSimulationPlan(excessive), /collection exceeds contract limit/);
  input.placements[0].rx1 = 513;
  assert.throws(() => buildMapSimulationPlan(input), /collection exceeds contract limit/);
});

test("plan owns immutable business data and stable canonical identity, without presentation state", () => {
  const input = planInput(), plan = buildMapSimulationPlan(input);
  assertMapSimulationPlanHash(plan);
  input.worldBounds.left = -200; input.templateSources[0].frames[0].properties.origin[0] = 99;
  assert.equal(plan.worldBounds.left, -100); assert.equal(plan.templates[0].actions.stand.frames[0].origin[0], 5);
  assert.ok(Object.isFrozen(plan.templates[0].actions.stand.frames[0].origin));
  const reordered = planInput(); reordered.placements.reverse(); reordered.templateSources.reverse();
  reordered.footholdCollisionPlan = { ...reordered.footholdCollisionPlan, segments: [...reordered.footholdCollisionPlan.segments].reverse() };
  assert.equal(buildMapSimulationPlan(reordered).compatibilityStamp, plan.compatibilityStamp);
  assert.equal(plan.placements[1].depthAnchor.source, "derived-nearest");
  assert.equal(plan.placements[1].roamingBounds.left, -100);
  assert.equal(plan.routes[0].lengthPx, 80);
  assert.deepEqual(groundPosition(plan, plan.routes[0], 65), { worldX: 75, worldY: 75, supportId: 2 });
  for (const forbidden of ["root", "fieldState", "player", "camera", "sceneEpoch"]) assert.equal(forbidden in plan, false);
});

test("content, geometry, environment, motion and resource changes invalidate compatibility", () => {
  const original = fixturePlan();
  for (const mutate of [
    (p) => { p.worldBounds.left--; }, (p) => { p.mapEnvironment.swim = 1; },
    (p) => { p.motionConfig.air.goalLeaseMs++; }, (p) => { p.placements[0].rx0++; },
    (p) => { p.templateSources[0].contentStamp = stamp("2"); },
    (p) => { p.templateSources[0].resources.get("mob/1000000/move/0").contentVersion = stamp("2"); },
    (p) => { p.templateSources[0].frames[0].properties.delay++; },
  ]) {
    const input = planInput(); mutate(input);
    assert.notEqual(buildMapSimulationPlan(input).compatibilityStamp, original.compatibilityStamp);
  }
  const corrupt = structuredClone(original); corrupt.worldBounds.left--;
  assert.throws(() => assertMapSimulationPlanHash(corrupt), /compatibilityStamp/);
});

test("explicit empty population differs from a missing plan; unknown data is rejected", () => {
  const input = planInput(); input.placements = []; input.templateSources = [];
  const empty = buildMapSimulationPlan(input); assert.equal(empty.placements.length, 0);
  assert.throws(() => validateMapSimulationPlan(undefined));
  assert.throws(() => buildMapSimulationPlan({ ...input, placements: undefined }));
  for (const mutate of [
    (p) => { p.root = {}; }, (p) => { p.motionConfig.air.ready = true; },
    (p) => { p.placements[0].depthAnchor.actorVisualId = "old"; },
    (p) => { p.templates[0].actions.stand.frames[0].resource.url = "file.png"; },
  ]) { const copy = structuredClone(fixturePlan()); mutate(copy); assert.throws(() => validateMapSimulationPlan(copy)); }
});

test("source errors cannot silently exclude an ordinary ground or fly placement", () => {
  for (const mutate of [
    (p) => { p.placements[0].fh = 999; }, (p) => { p.placements[1].id = "9999999"; },
    (p) => { p.placements[1].x = 999; }, (p) => { p.placements[0].rx0 = 95; },
    (p) => { p.placements[0].type = "unknown"; }, (p) => { p.placements[0].rx1 = -1; },
    (p) => { p.templateSources[1].frames = []; },
    (p) => { p.templateSources[0].frames[0].properties.delay = 0; },
    (p) => { p.templateSources[1].record.info.flySpeed = NaN; },
    (p) => { p.placements[1].roamingBounds = { left: 150, right: 180, top: 150, bottom: 180 }; },
    (p) => { p.placements[1].sourceIndex = 0; },
    (p) => { p.templateSources[0].frames[0].width = 11; },
  ]) { const input = planInput(); mutate(input); assert.throws(() => buildMapSimulationPlan(input)); }
});

test("hidden placement exclusion, noFlip and missing delay preserve explicit policies", () => {
  const input = planInput(); input.placements[1].hide = 1;
  input.templateSources[0].record.info = { speed: 0, noFlip: 1, boss: 1, removeAfter: 10 };
  delete input.templateSources[0].frames[0].properties.delay;
  const plan = buildMapSimulationPlan(input);
  assert.equal(plan.excludedPlacements[0].reason, "hidden"); assert.equal(plan.templates.length, 2);
  assert.equal(plan.templates[0].mirroring, "fixed");
  assert.equal(plan.templates[0].actions.stand.playback.mode, "freeze-first");
  assert.equal(plan.templates[0].actions.stand.frames[0].durationMs, null);
  assert.deepEqual(plan.templates[0].diagnostics, ["boss-behavior-disabled", "remove-after-disabled"]);
});

test("route links stop at discontinuities and zero intervals become stationary", () => {
  const input = planInput(); input.placements[0].rx0 = input.placements[0].rx1 = 25;
  const plan = buildMapSimulationPlan(input);
  assert.equal(plan.placements[0].kind, "stationary"); assert.equal(plan.routes.length, 0);
  const broken = planInput(); broken.footholdCollisionPlan = structuredClone(broken.footholdCollisionPlan);
  broken.footholdCollisionPlan.segments[1].prev = 0;
  assert.equal(buildMapSimulationPlan(broken).routes[0].lengthPx, 40);
  const reversed = planInput(); reversed.footholdCollisionPlan = structuredClone(reversed.footholdCollisionPlan);
  Object.assign(reversed.footholdCollisionPlan.segments[1], { x1: 100, y1: 100, x2: 50, y2: 50 });
  assert.equal(buildMapSimulationPlan(reversed).routes[0].lengthPx, 80);
});

test("stationary authored support determines height in air and water, independently of motion", () => {
  for (const swim of [0, 1]) for (const [x, fh, expectedY] of [[10, 1, 50], [75, 2, 75]]) {
    const input = planInput(); input.mapEnvironment.swim = swim;
    Object.assign(input.placements[2], { x, y: 30, cy: 999, fh });
    // An authored depth anchor does not ground a free flyer/swimmer.
    input.placements[1].fh = 1;
    const plan = buildMapSimulationPlan(input), p = plan.placements[2];
    assert.equal(p.kind, "stationary"); assert.equal(p.worldY, expectedY);
    assert.equal(plan.placements[1].worldY, 10);
    const active = createMapRuntime(plan, createMapInstanceAllocator());
    const restored = restoreSnapshot(plan, captureSnapshot(active)).runtime;
    assert.deepEqual(mobPosition(plan, restored.mobs[2]), { worldX: x, worldY: expectedY });
    const floating = structuredClone(plan); floating.placements[2].worldY--;
    assert.throws(() => validateMapSimulationPlan(floating), /stationary.*support/);
  }
  const unsupported = planInput();
  Object.assign(unsupported.placements[2], { fh: 0, y: 30 });
  assert.equal(buildMapSimulationPlan(unsupported).placements[2].worldY, 30,
    "nearest depth anchor alone is not physical support");
  const outside = planInput(); outside.placements[2].x = 75;
  assert.throws(() => buildMapSimulationPlan(outside), /stationary.*support/);
});

test("Cloud Park flowers stand on all 22 authored footholds, including the reported bottom platform", async () => {
  const { plan } = await buildContent({ mapId: "200030000" });
  const flowers = plan.placements.filter((p) => ["4230105", "4230122"].includes(p.templateId));
  assert.equal(flowers.length, 22);
  for (const p of flowers) {
    const s = plan.footholdCollisionPlan.segments.find((s) => s.id === p.depthAnchor.footholdId);
    assert.equal(p.worldY, footholdYAtX(s, p.worldX), p.placementId);
  }
  for (const x of [-626, -451, -270]) assert.equal(flowers.find((p) => p.worldX === x).worldY, 83);
});

test("free maps without terrain require an explicit depth policy and allow degenerate bounds", () => {
  const input = planInput(); input.placements = [input.placements[1]];
  input.footholdCollisionPlan = { formatVersion: 1, hash: stamp(), segments: [] };
  assert.throws(() => buildMapSimulationPlan(input), /explicit Mob depth/);
  input.explicitDepthAnchor = { layer: 3, platform: 2 };
  input.worldBounds = { left: 30, right: 30, top: 10, bottom: 10 };
  const plan = buildMapSimulationPlan(input);
  assert.equal(plan.placements[0].depthAnchor.source, "explicit-map-policy");
  assert.equal(plan.placements[0].roamingBounds.left, plan.placements[0].roamingBounds.right);
});

test("source physics is explicitly converted and bounded for both media", () => {
  const plan = fixturePlan();
  assert.equal(mobSpeed(plan, plan.templates[0], "air"), 60);
  assert.equal(mobSpeed(plan, plan.templates[0], "water"), 54);
  assert.equal(mobSpeed(plan, plan.templates[1], "air"), 100);
  assert.equal(mobSpeed(plan, plan.templates[1], "water"), 70);
  assert.equal(plan.motionConfig.air.maxAccelerationPxPerSec2, 1200);
  assert.throws(() => deriveMobMotionConfig({}, stamp()));
  const input = planInput(); input.templateSources[1].record.info.flySpeed = 1000;
  assert.throws(() => buildMapSimulationPlan(input));
  const bad = structuredClone(plan); bad.motionConfig.air.responseTimeSec = 0;
  assert.throws(() => validateMapSimulationPlan(bad));
});

test("content budgets reject populations and full action image sets before runtime", () => {
  const input = planInput(); input.placements = Array.from({ length: 129 }, (_, sourceIndex) => ({ ...input.placements[0], sourceIndex }));
  assert.throws(() => buildMapSimulationPlan(input), /collection/);
  const plan = structuredClone(fixturePlan());
  plan.templates[0].actions.stand.frames[0].width = 4096; plan.templates[0].actions.stand.frames[0].height = 4096;
  assert.throws(() => validateMapSimulationPlan(plan), /budget/);
});

test("all 122 published maps produce valid plans and restorable populations", async () => {
  const counts = { ground: 0, free: 0, stationary: 0 }; let empty = 0, imagesMax = 0, bytesMax = 0;
  const allocator = createMapInstanceAllocator();
  for (const mapId of PUBLISHED_FIELD_PLAN_MAP_IDS) {
    const { plan, entry } = await buildContent({ mapId });
    assertMapSimulationPlanHash(plan); assert.deepEqual(JSON.parse(entry.bytes), plan);
    for (const p of plan.placements) counts[p.kind]++;
    if (!plan.placements.length) empty++;
    const frames = new Map(plan.templates.flatMap((t) => Object.values(t.actions).flatMap((a) => a.frames.map((f) => [f.resource.key, f]))));
    imagesMax = Math.max(imagesMax, frames.size);
    bytesMax = Math.max(bytesMax, [...frames.values()].reduce((n, f) => n + f.width * f.height * 4, 0));
    const snapshot = captureSnapshot(createMapRuntime(plan, allocator));
    assert.deepEqual(captureSnapshot(restoreSnapshot(plan, snapshot).runtime), snapshot);
    if (mapId === "230040410") {
      const existing = (await buildCanonicalAdventureFieldPlanContent({ mapId })).plan;
      assert.deepEqual(plan.worldBounds, existing.sourceBounds);
      assert.equal(existing.effectiveBounds.top, existing.effectiveBounds.bottom);
      assert.ok(plan.worldBounds.top < plan.worldBounds.bottom); assert.equal(plan.placements.length, 7);
    }
    if (mapId === "230040200") {
      const action = plan.templates.find((t) => t.templateId === "8141300").actions.stand;
      assert.equal(action.frames.length, 10); assert.match(action.frames[8].resource.key, /\/10$/);
    }
  }
  assert.equal(PUBLISHED_FIELD_PLAN_MAP_IDS.length, 122); assert.equal(empty, 35);
  assert.deepEqual(counts, { ground: 1824, free: 164, stationary: 145 });
  assert.equal(imagesMax, 92); assert.equal(bytesMax, 5846492);
});
