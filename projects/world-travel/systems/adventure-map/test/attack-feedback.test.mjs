import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { built, content, feedbackWorld, start, tick, until } from "../../../test/m84-feedback-fixture.mjs";
import { clearAttackFeedback, commitAttackFeedback, advanceAttackFeedback } from "../combat/player/attack-feedback.mjs";
import { stepMapAttackTick } from "../combat/map-attack-runtime.mjs";
import { stepMobSimulation } from "../combat/mob/mob-simulation.mjs";
import { createAttackFeedbackProjection, withAttackResources } from "../presentation/combat/attack-feedback-projection.mjs";
import { layoutDamageNumber } from "../presentation/combat/damage-number-projection.mjs";
import { glyphPlan, numberOutcome } from "../../../test/m83-number-fixture.mjs";
import { validateDamageNumberData } from "../../../../../src/presentation/components/ms-skill-visual/src/damage-number-contract.mjs";
import { SkillResourceCache } from "../../../../../src/presentation/components/ms-skill-visual/src/skill-resource-cache.mjs";
import { mobOpacity, mobActionDuration, createMapRuntime, createMapInstanceAllocator } from "../map/map-runtime-state.mjs";
import { buildCanonicalAdventureMapSimulationPlanContent } from "../../../scripts/pwa/read-adventure-map-simulation-plan.mjs";
import { validateMobAttrs } from "../../../../../src/presentation/components/ms-mob/src/validate.mjs";

test("empty feedback advances the clock without traversing mobs, preserving immutable queues", () => {
  const {feedback, runtime} = feedbackWorld([1]);
  const empty = {...runtime, get mobs() { throw Error("unexpected population traversal"); }};
  const next = advanceAttackFeedback(feedback, empty, feedback.atMs + 20);
  assert.equal(next.atMs, feedback.atMs + 20);
  for (const key of ['hits', 'numbers', 'markers']) assert.equal(next[key], feedback[key]);
  const batch = {outcomes: [], reactions: [], state: {}};
  assert.equal(commitAttackFeedback(next, empty, batch), next);
  assert.throws(() => advanceAttackFeedback(next, empty, next.atMs), /exactly/);
});

test("Attack wind-up does not sample mob geometry before a target is needed", () => {
  const world = feedbackWorld();
  start(world);
  const {runtime,attack} = world;
  stepMobSimulation(runtime);
  const mob = runtime.mobs[0], action = mob.action;
  let reads = 0;
  Object.defineProperty(mob, "action", {get() { reads++; return action; }});
  const result = stepMapAttackTick(runtime, attack, {sceneEpoch:0,mapGeneration:runtime.instanceGeneration,
    atMs:20,player:{worldX:110,worldY:50},cancel:null,eventSequence:0,numberSlots:8});
  assert.equal(result.kind, "stepped");
  assert.equal(result.state.atMs, 20);
  assert.equal(reads, 0);
});

test("Moving and retiring a volley without impact does not index the population", () => {
  const {feedback, runtime} = feedbackWorld();
  const empty = {...runtime, get mobs() { throw Error("unexpected population traversal"); }};
  const volleys = {pending:[],shots:[{index:0,worldY:30}]};
  const batch = {outcomes:[],reactions:[],state:{volleys}};
  const next = commitAttackFeedback(feedback, empty, batch);
  assert.equal(next.volleys, volleys);
  const retired = commitAttackFeedback(next, empty, {...batch,state:{}});
  assert.equal(retired.volleys, undefined);
  assert.equal(retired.lastEventSequence, feedback.lastEventSequence);
});

test("X first positive starts one Hit; later positives reset marker only; death clears targets and keeps frozen lethal numbers", () => {
  const w = feedbackWorld(Array(8).fill(1), 1, 2); start(w); until(w, 540);
  const first = w.feedback.hits[0], numberAnchor = w.feedback.numbers[0].outcome.numberAnchor;
  assert.equal(first.ageMs, 0); assert.equal(w.feedback.markers[0].ageMs, 0);
  until(w, 720); assert.equal(w.feedback.hits.length, 1); assert.equal(w.feedback.hits[0].key, first.key);
  assert.equal(w.feedback.hits[0].ageMs, 180); assert.equal(w.feedback.markers[0].ageMs, 0);
  const projection = createAttackFeedbackProjection(content).project(w.feedback, w.runtime);
  assert.ok(projection.nodes.some(n => n.tag === "ms-effect" && n.attrs["frame-index"] === "2"));
  until(w, 900); assert.equal(w.runtime.mobs[0].combat.life, "alive");
  assert.deepEqual(w.feedback.numbers[0].outcome.numberAnchor, numberAnchor);
  until(w, 1800); assert.equal(w.runtime.mobs[0].combat.life, "dying");
  assert.equal(w.feedback.hits.length, 0); assert.equal(w.feedback.markers.length, 0); assert.equal(w.feedback.numbers.length, 6);
  until(w, 2700); assert.equal(w.runtime.mobs[0].combat.life, "retired"); assert.equal(w.feedback.numbers.length, 1);
  until(w, 2800); assert.equal(w.feedback.numbers.length, 0); assert.equal(w.runtime.attackRngState.cursor, 8);
});

test("V MISS has a number only; six-target mixed results have independent hits/markers and natural expiry", () => {
  const w = feedbackWorld([0, 1, 100, 101, 200, 50], 6); start(w, "5121005"); until(w, 280);
  assert.equal(w.feedback.numbers.length, 6); assert.equal(w.feedback.hits.length, 5); assert.equal(w.feedback.markers.length, 5);
  assert.ok(!w.feedback.hits.some(e => e.targetInstanceId === w.runtime.mobs[0].instanceId));
  const key = w.feedback.markers[0].key;
  until(w, 540); assert.equal(w.feedback.hits[0].ageMs, 260);
  until(w, 560); assert.equal(w.feedback.hits.length, 0); assert.equal(w.feedback.markers[0].key, key);
  until(w, 600); const nodes = createAttackFeedbackProjection(content).project(w.feedback, w.runtime).nodes;
  assert.ok(nodes.filter(n => n.tag === "ms-effect").every(n => n.attrs["frame-index"] === "0"));
  until(w, 880); assert.equal(w.feedback.markers.length, 0); assert.equal(w.feedback.numbers.length, 6);
  until(w, 1280); assert.equal(w.feedback.numbers.length, 0);
});

test("a new marker lifetime never reuses the consumed Render key after natural expiry", () => {
  const w=feedbackWorld([1,1]);start(w,"5121005");until(w,280);const key=w.feedback.markers[0].key;
  until(w,1500);assert.equal(w.feedback.markers.length,0);start(w,"5121005");until(w,1780);
  assert.equal(w.feedback.markers.length,1);assert.notEqual(w.feedback.markers[0].key,key);
});

test("anchors follow current mirrored main bounds; source-missing frame holds last anchor; markers and Hit use distinct anchors", () => {
  const w = feedbackWorld([101]); start(w, "5121005"); until(w, 280);
  const birth = w.feedback.hits[0].anchor, marker = w.feedback.markers[0].anchor, number = w.feedback.numbers[0].outcome.numberAnchor;
  assert.equal(birth.worldY, 40); assert.equal(marker.worldY, 18); tick(w);
  assert.ok(w.feedback.hits[0].anchor.worldX < birth.worldX); assert.equal(w.feedback.numbers[0].outcome.numberAnchor.worldX, number.worldX);
  // The selector remains defensive for a later missing frame; no bitmap rectangle substitute.
  const plan = structuredClone(w.runtime.plan); plan.templates[0].contact.actions.hit1[0].mainRect = null;
  const previous = w.feedback.hits[0].anchor;
  const next = advanceAttackFeedback(w.feedback, { ...w.runtime, plan }, w.feedback.atMs + 20);
  assert.deepEqual(next.hits[0].anchor, previous);
});

test("feedback rejects duplicate/stale outcomes and capacity atomically; clear never permits replay or restarts old tails", () => {
  const w = feedbackWorld([1]); start(w, "5121005"); until(w, 280); const before = w.feedback;
  assert.throws(() => commitAttackFeedback(before, w.runtime, w.last), /range/);
  assert.throws(() => advanceAttackFeedback(before, w.runtime, before.atMs), /exactly/);
  const morph = clearAttackFeedback(before);
  assert.equal(morph.hits.length, 0); assert.equal(morph.numbers.length, 1);
  const portal = clearAttackFeedback(morph, { numbers: true }); assert.equal(portal.numbers.length, 0);
  assert.throws(() => commitAttackFeedback(portal, w.runtime, w.last));
  let filled = before;
  // Synthetic valid MISS events isolate the bounded preflight; the owner still has to enforce real cast admission.
  for (let i = 2; i <= 8; i++) {
    const o = { ...w.last.outcomes[0], eventId: `0:${i}`, kind: "miss", amount: 0, jitter: [], countBefore: 1, countAfter: 1 };
    filled = commitAttackFeedback(filled, w.runtime, { outcomes: [o], reactions: [] });
  }
  const full = filled;
  assert.throws(() => commitAttackFeedback(full, w.runtime, { outcomes: [{ ...w.last.outcomes[0], eventId: "0:9" }], reactions: [{ ...w.last.reactions[0], eventId: "0:9" }] }), /capacity/);
  assert.equal(full.numbers.length, 8); assert.equal(full.lastEventSequence, 8);
  assert.equal(before.numbers.length, 1);
});

test("all actual NoRed layouts fit existing bounds; red/violet mixing and incomplete family manifests are rejected", () => {
  let count = 0, width = 0, height = 0;
  for (let amount = 1; amount <= 200; amount++) for (let mask = 0; mask < 2 ** String(amount).length; mask++) {
    const data = layoutDamageNumber(numberOutcome(amount, 1, Array.from(String(amount), (_, i) => mask >> i & 1)), content.glyphs);
    assert.ok(data.glyphs.every(g => g.resource.key.startsWith("basic/NoRed")));
    width = Math.max(width, data.bounds.width); height = Math.max(height, data.bounds.height); count++;
  }
  assert.deepEqual([count, width, height], [1186, 77, 43]);
  assert.equal(layoutDamageNumber(numberOutcome(0), content.glyphs).glyphs[0].resource.key, "basic/NoRed0/Miss");
  const mixed = structuredClone(layoutDamageNumber(numberOutcome(100), content.glyphs));
  mixed.glyphs[1].resource.key = mixed.glyphs[1].resource.key.replace("NoRed", "NoViolet");
  assert.throws(() => validateDamageNumberData(mixed), /mixed/);
  const cache = new SkillResourceCache({ resource() { throw new Error("no reads expected"); } });
  const violet = cache.createLease({ manifest: true }), red = cache.createLease({ manifest: true }), consumer = cache.createLease();
  violet.retain(glyphPlan); assert.throws(() => consumer.assertDamageManifest(content.glyphs), /21/);
  red.retain(content.glyphs.slice(1)); assert.throws(() => consumer.assertDamageManifest(content.glyphs), /21/);
  red.retain(content.glyphs); consumer.assertDamageManifest(content.glyphs); consumer.assertDamageManifest(glyphPlan);
  red.close(); assert.throws(() => consumer.assertDamageManifest(content.glyphs), /21/);
  consumer.assertDamageManifest(glyphPlan); consumer.close(); violet.close();
});

test("shared preparation adds 32 target frames and 21 red glyphs once; no second resource owner or raised limits", () => {
  const resources = built.entries.filter(e => e.kind === "resource" && !e.key.startsWith("basic/NoRed")
    && !/skill\/512100[45]\/(hit|mob)\//.test(e.key)).map(e => ({ resource: { namespace: e.namespace, key: e.key, contentVersion: `sha256:${createHash('sha256').update(e.bytes).digest('hex')}` },
      width: e.bytes.readUInt32BE(16), height: e.bytes.readUInt32BE(20) }));
  const base = { key: "player:adventure:skill-resources", tag: "ms-skill-resources", attrs: {}, data: { resources }, children: [] };
  const next = withAttackResources(base, content); assert.equal(next.key, base.key);
  assert.equal(next.data.resources.length, 186); assert.equal(base.data.resources.length, 133);
  assert.deepEqual(withAttackResources(next, content), next);
  assert.equal(next.data.resources.reduce((n, f) => n + f.width * f.height * 4, 0), 7055636);
});

test("source alpha uses local frame phase, restores opacity at the next frame and once rejects wrapped or inconsistent age", () => {
  const w = feedbackWorld([1]); start(w, "5121005"); until(w, 280);
  const m = w.runtime.mobs[0]; assert.equal(mobOpacity(w.runtime.plan, m), 255);
  until(w, 420); assert.equal(mobOpacity(w.runtime.plan, m), 136);
  until(w, 580); assert.equal(mobOpacity(w.runtime.plan, m), 255);
  const data = { presentation: { sceneEpoch: 0, bodyKey: "body" }, mirroring: "directional", actions: w.runtime.plan.templates[0].actions };
  const attrs = { action: "hit1", facing: "left", "frame-index": "1", "elapsed-ms": "300", opacity: "255" };
  validateMobAttrs(attrs, data);
  assert.throws(() => validateMobAttrs({ ...attrs, "elapsed-ms": "600" }, data), /ended/);
  assert.throws(() => validateMobAttrs({ ...attrs, "frame-index": "0" }, data), /disagrees/);
});

test("real source die alpha is sampled without adding alpha or combat fields to component data", async () => {
  const { plan } = await buildCanonicalAdventureMapSimulationPlanContent({ mapId: "211040101" });
  const runtime = createMapRuntime(plan, createMapInstanceAllocator()); let checked = 0;
  for (const mob of runtime.mobs) {
    const t = plan.templates.find(t => t.templateId === mob.templateId);
    for (const [i, endpoints] of t.attack.alpha.die1.entries()) if (endpoints) {
      const start = t.actions.die1.frames.slice(0, i).reduce((n, f) => n + f.durationMs, 0);
      mob.action = "die1"; mob.combat = { life: "dying", skillHitCount: 3, pose: "die", reactionFacing: "left", recoil: null };
      mob.actionElapsedMs = start + t.actions.die1.frames[i].durationMs / 2;
      assert.equal(mobOpacity(plan, mob), Math.floor((endpoints.a0 + endpoints.a1) / 2)); checked++;
      assert.ok(mob.actionElapsedMs < mobActionDuration(t.actions.die1));
    }
  }
  assert.ok(checked > 0);
});
