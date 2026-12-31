import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { buildMapProjection } from "../../../../../src/presentation/projection/map-adapter/build.node.mjs";
import { assertFootholdCollisionPlanHash, buildFootholdCollisionPlan } from "../content-build/foothold-collision-plan-build.mjs";
import {
  FOOTHOLD_COLLISION_PLAN_MAX_SEGMENTS,
  footholdYAtX,
  validateFootholdCollisionPlan,
} from "../../../../../src/simulation/movement/foothold-collision-plan.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("canonical 222000000 foothold plan is bounded and hash-stable", async () => {
  const map = await buildMapProjection({ mapId: "222000000", gameRoot: repoRoot });
  assert.ok(map.scene.footholds.length <= FOOTHOLD_COLLISION_PLAN_MAX_SEGMENTS);
  const plan = buildFootholdCollisionPlan(map.scene.footholds);
  validateFootholdCollisionPlan(plan);
  assertFootholdCollisionPlanHash(plan);
  const again = buildFootholdCollisionPlan(map.scene.footholds);
  assert.equal(plan.hash, again.hash);
  assert.equal(footholdYAtX(plan.segments.find((s) => s.id === 163), -92), 243);
});

test("only the reviewed tower geometry can use compacted wall chains", () => {
  const rows = Array.from({length:798}, (_, i) => ({
    id:i + 1, layer:4, platform:0, x1:265, x2:265, y1:i, y2:i+1,
    prev:i, next:i===797 ? 0 : i+2,
  }));
  assert.equal(buildFootholdCollisionPlan(rows).segments.length, rows.length);
  assert.equal(buildFootholdCollisionPlan(rows, "221022300").segments.length, rows.length);
  assert.throws(() => buildFootholdCollisionPlan(rows, "221022200"), /Unreviewed toy tower/);
});

test("full terrain admits 2048 segments in both build and movement validation", () => {
  const rows = Array.from({length: 2049}, (_, i) => ({
    id: i + 1, layer: 0, platform: 0, x1: i, x2: i + 1, y1: 0, y2: 0, prev: 0, next: 0,
  }));
  const plan = buildFootholdCollisionPlan(rows.slice(0, 2048));
  assert.equal(validateFootholdCollisionPlan(plan).segments.length, 2048);
  assert.throws(() => buildFootholdCollisionPlan(rows), /exceeds cap/);
  assert.throws(() => validateFootholdCollisionPlan({...plan, segments: rows}), /exceeds segment cap/);
});

test("vertical footholds never become one-pixel-wide ground", () => {
  assert.equal(footholdYAtX({ x1: 10, y1: 0, x2: 10, y2: 100 }, 10), null);
});
