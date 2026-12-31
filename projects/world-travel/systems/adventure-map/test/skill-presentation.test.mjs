import assert from "node:assert/strict";
import test from "node:test";
import {
  admitSkill,
  attackClipAtSpeed,
  advancePresentation,
  allocateBodyKey,
  applyAdmission,
  AVATAR_BODY_KEY,
  buildSkillPresentationPlan,
  createPresentationState,
  crossMapBodyRoot,
  displayedBodyAction,
  displayedBodyOpacity,
  locomotionActionName,
  MORPH_BODY_KEY,
  markPresentationBodyReady,
  markTransformEffectReady,
  nextPresentationDelay,
  presentationPhase,
  setPresentationBody,
  tickMorph,
} from "../presentation/combat/skill-presentation.mjs";
import { movementIntentDuringSkillBody, movementIntentFromHeld } from "../../../../../src/simulation/movement/movement-intent.mjs";
import { DecodedResourceOwner } from "../../../../../src/presentation/components/ms-avatar/src/decoded-resource-owner.mjs";
import { createPaintCoordinator } from "../../../../../src/presentation/components/ms-avatar/src/paint-coordinator.mjs";

const version = `sha256:${"cd".repeat(32)}`;

function smokePlan() {
  const clip = { sourceFacing: "left", playback: { mode: "hold" },
    frames: Array.from({ length: 7 }, () => ({ durationMs: 100 })) };
  const effect = { clip, durationMs: 700, relation: "after" };
  return { ...plan(), transformEffects: { Transform: effect, TransformOnLadder: effect } };
}

test("smoke and fade start after both paints, finish independently, and never block locomotion", () => {
  const state = createPresentationState(3);
  const built = smokePlan();
  applyAdmission(state, { accepted: true, skillId: "5121003" }, built, { facing: "right", locomotion: "walk" });
  const effectKey = state.transformEffect.key;
  assert.equal(state.activeCast, null);
  assert.equal(state.transformEffect.name, "Transform");
  assert.equal(state.transformEffect.facing, "right");
  assert.equal(state.morphJumpBonus, 20, "the source skill metadata is still available");
  markPresentationBodyReady(state, { bodyKey: state.activeBody.key, sceneEpoch: 3 });
  advancePresentation(state, { deltaMs: 1000 });
  assert.equal(state.transformEffect.elapsedMs, 0);
  assert.equal(displayedBodyOpacity(state), 0);
  assert.equal(state.locomotionElapsedMs, 1000);
  assert.equal(markTransformEffectReady(state, { effectKey: "retired", sceneEpoch: 3 }), false);
  markTransformEffectReady(state, { effectKey, sceneEpoch: 3 });
  advancePresentation(state, { deltaMs: 500 });
  assert.equal(displayedBodyOpacity(state), 255);
  assert.equal(state.transformEffect.elapsedMs, 500);
  const phase = presentationPhase(state, { locomotion: "walk", plan: built });
  assert.deepEqual(phase.effects[0].presentation, {sceneEpoch: 3, effectKey});
  assert.equal(phase.effects[0].timing["frame-index"], "5");
  advancePresentation(state, { deltaMs: 199, climbing: true });
  assert.equal(state.transformEffect.elapsedMs, 699);
  advancePresentation(state, { deltaMs: 1, climbing: true });
  assert.equal(state.transformEffect, null);
  assert.equal(state.activeBody.kind, "morph");
  assert.equal(state.morphJumpBonus, 20);
});

test("manual cancellation, expiry on a rope, rapid toggles and failed smoke use isolated instances", () => {
  const state = createPresentationState(4);
  const built = smokePlan();
  const toggle = () => applyAdmission(state, { accepted: true, skillId: "5121003" }, built);
  toggle();
  const first = state.transformEffect.key;
  toggle();
  assert.equal(state.activeBody.kind, "avatar");
  assert.notEqual(state.transformEffect.key, first);
  assert.equal(markTransformEffectReady(state, { effectKey: first, sceneEpoch: 4 }), false);
  toggle();
  state.morphRemainingMs = 20;
  tickMorph(state, 20, { plan: built, locomotion: "climb", facing: "left" });
  assert.equal(state.activeBody.kind, "avatar");
  assert.equal(state.transformEffect.name, "TransformOnLadder");
  markPresentationBodyReady(state, { bodyKey: state.activeBody.key, sceneEpoch: 4 });
  markTransformEffectReady(state, { effectKey: state.transformEffect.key, sceneEpoch: 4 }, true);
  advancePresentation(state, { deltaMs: 500, climbing: true });
  assert.equal(state.transformEffect, null);
  assert.equal(displayedBodyOpacity(state), 255);
  assert.equal(createPresentationState(5).transformEffect, null);
});

test("body swaps clear one-shot actions and fade independently of locomotion in both directions", () => {
  const state = createPresentationState(1);
  assert.equal(displayedBodyOpacity(state), 255);
  state.activeCast = { body: { action: "attack" } };
  assert.equal(setPresentationBody(state, "morph", "1001"), true);
  assert.equal(state.activeCast, null);
  assert.equal(displayedBodyOpacity(state), 0);
  advancePresentation(state, { deltaMs: 1000 });
  assert.equal(displayedBodyOpacity(state), 0, "cold decoding cannot consume the fade");
  state.locomotionElapsedMs = 0;
  const ready = () => ({ sceneEpoch: state.sceneEpoch, bodyKey: state.activeBody.key });
  assert.equal(markPresentationBodyReady(state, { ...ready(), sceneEpoch: 0 }), false);
  assert.equal(markPresentationBodyReady(state, { ...ready(), bodyKey: "retired" }), false);
  assert.equal(markPresentationBodyReady(state, ready()), true);
  advancePresentation(state, { deltaMs: 250 });
  assert.equal(displayedBodyOpacity(state), 128);
  assert.equal(markPresentationBodyReady(state, ready()), false);
  assert.equal(state.locomotionElapsedMs, 250);
  const key = state.activeBody.key;
  assert.equal(setPresentationBody(state, "morph", "1001"), false);
  assert.equal(state.activeBody.key, key);
  assert.equal(displayedBodyOpacity(state), 128);
  // A paused climbing pose must not pause the fade clock.
  advancePresentation(state, { deltaMs: 250, climbing: true, climbStepMs: 0 });
  assert.equal(state.locomotionElapsedMs, 250);
  assert.equal(displayedBodyOpacity(state), 255);
  assert.equal(state.bodyFade, null);
  state.morphRemainingMs = 30;
  state.activeCast = { body: { action: "attack" } };
  assert.equal(tickMorph(state, 30), true);
  assert.equal(state.activeBody.kind, "avatar");
  assert.equal(state.activeCast, null);
  assert.equal(displayedBodyOpacity(state), 0);
  markPresentationBodyReady(state, ready());
  advancePresentation(state, { deltaMs: 500 });
  assert.equal(displayedBodyOpacity(state), 255);
  // Rapid toggles cancel the old fade and keep the intended opacity target.
  state.bodyOpacity = 180;
  setPresentationBody(state, "morph", "1001");
  markPresentationBodyReady(state, ready());
  advancePresentation(state, { deltaMs: 100 });
  setPresentationBody(state, "avatar");
  assert.equal(displayedBodyOpacity(state), 0);
  markPresentationBodyReady(state, ready());
  advancePresentation(state, { deltaMs: 500 });
  assert.equal(displayedBodyOpacity(state), 180);
});

function row(action, index, delay = 150) {
  return {
    action,
    frame: String(index),
    width: 4,
    height: 4,
    properties: { origin: [1, 2], delay: delay ?? (action === "snatch" ? 720 : 150) },
    resource: `morph/1001/${action}/${index}`,
  };
}

function plan() {
  const morphFrames = ["stand", "walk", "jump", "prone", "fly", "sit", "ladder", "rope", "snatch", "demolition"]
    .flatMap((action) => action === "snatch"
      ? Array.from({ length: 11 }, (_, i) => row(action, i, 90))
      : action === "demolition" ? Array.from({ length: 11 }, (_, i) => row(action, i, i === 3 ? 1620 : 150))
      : [row(action, 0, action === "jump" ? 90 : 150), row(action, 1, action === "jump" ? 600000 : 150)]);
  const effect = (skillId, count, delay) => Array.from({ length: count }, (_, index) => ({
    path: "effect",
    frame: String(index),
    width: 1,
    height: 1,
    properties: { origin: [0, 0], delay },
    resource: `skill/${skillId}/effect/${index}`,
  }));
  return buildSkillPresentationPlan({
    morphFrames,
    effectFrames: { 5121005: effect("5121005", 10, 90).map((frame, i) => ({ ...frame, properties: { ...frame.properties, delay: i === 0 ? 270 : 90 } })), 5121004: effect("5121004", 1, 60) },
    contentVersionFor: () => version,
  });
}

function cast(state, built, button, overrides = {}) {
  const admission = admitSkill(state, { button, plan: built, locomotion: "stand", facing: "right", ...overrides });
  applyAdmission(state, admission, built);
  return admission;
}

test("attack admission requires the exact form and prepared clips; ground/field/repeat policies are explicit", () => {
  const built = plan(), state = createPresentationState(2);
  assert.equal(cast(state, built, "north").code, "requires-super-transform");
  cast(state, built, "west");
  state.activeBody.morphId = "1000";
  assert.equal(cast(state, built, "east").code, "requires-super-transform");
  state.activeBody.morphId = "1001";
  assert.equal(cast(state, built, "north", { repeat: true }).code, "repeat");
  assert.equal(cast(state, built, "north", { locomotion: "climb" }).code, "climb");
  for (const locomotion of ["jump", "fall", "swim", "sit"]) {
    assert.equal(cast(state, built, "north", { locomotion }).code, "ground-only");
  }
  assert.equal(cast(state, built, "north", { fieldLimit: 2 }).code, "field-limit");
  assert.equal(cast(state, { ...built, effects: {} }, "north").code, "missing-plan");
  assert.equal(cast(state, built, "east", { fieldLimit: 2 }).accepted, true);
  assert.equal(cast(state, built, "west").code, "busy");
});

test("snatch body ends before its tail; demolition can start while that tail retains its own facing and clock", () => {
  const built = plan(), state = createPresentationState(2);
  cast(state, built, "west");
  const key = state.activeBody.key, fade = state.bodyFade;
  assert.equal(cast(state, built, "north").accepted, true);
  assert.equal(state.activeCast.body.action, "snatch");
  assert.equal(state.activeBody.key, key);
  assert.equal(state.bodyFade, fade, "attack must not restart the morph fade");
  assert.equal(state.reuseDeadlineBySkill["5121005"], 1490, "explicit provisional body+500 policy");
  advancePresentation(state, { deltaMs: 269 });
  assert.equal(presentationPhase(state, { locomotion: "stand", plan: built }).effects[0].timing["frame-index"], "0");
  advancePresentation(state, { deltaMs: 1 });
  assert.equal(presentationPhase(state, { locomotion: "stand", plan: built }).effects[0].timing["frame-index"], "1");
  advancePresentation(state, { deltaMs: 730 });
  assert.equal(state.activeCast, null);
  assert.equal(state.locomotionElapsedMs, 10, "late advance preserves post-body remainder");
  assert.equal(cast(state, built, "north").code, "reuse");
  const tailKey = state.effects[0].key;
  assert.equal(cast(state, built, "east", { facing: "left" }).accepted, true);
  assert.equal(state.effects.length, 2);
  assert.equal(state.effects[0].key, tailKey);
  assert.equal(state.effects[0].facing, "right");
  assert.equal(state.activeCast.facing, "left");
  advancePresentation(state, { deltaMs: 60 });
  assert.deepEqual(state.effects.map((effect) => effect.key), [tailKey]);
  advancePresentation(state, { deltaMs: 20 });
  assert.equal(state.effects.length, 0);
  assert.equal(state.activeCast.body.action, "demolition");
});

test("demolition's long small-frame phase is not held back by paints, effects, or eight invented hit clips", () => {
  const built = plan(), state = createPresentationState(1);
  cast(state, built, "west");
  cast(state, built, "east");
  const phase = () => presentationPhase(state, { locomotion: "walk", plan: built });
  advancePresentation(state, { deltaMs: 450 });
  assert.equal(phase().frameIndex, 3);
  assert.equal(state.effects.length, 0);
  advancePresentation(state, { deltaMs: 1619 });
  assert.equal(phase().frameIndex, 3);
  advancePresentation(state, { deltaMs: 1 });
  assert.equal(phase().frameIndex, 4);
  advancePresentation(state, { deltaMs: 1051 });
  assert.equal(state.activeCast, null);
  assert.equal(phase().action, "walk");
  assert.equal(state.locomotionElapsedMs, 1);
  assert.equal(cast(state, built, "east").code, "reuse");
  advancePresentation(state, { deltaMs: 899 });
  assert.equal(cast(state, built, "east").accepted, true);
  state.morphRemainingMs = 1;
  tickMorph(state, 1, { plan: built });
  assert.equal(state.activeCast, null);
  assert.deepEqual(state.effects, []);
  assert.equal(state.activeBody.kind, "avatar");
  const deadline = state.reuseDeadlineBySkill["5121004"];
  cast(state, built, "west");
  assert.equal(state.reuseDeadlineBySkill["5121004"], deadline, "form toggles cannot bypass reuse");
  assert.equal(cast(state, built, "east").code, "reuse");
  const nextMap = createPresentationState(2);
  assert.equal(nextMap.activeCast, null);
  assert.deepEqual(nextMap.effects, []);
});

test("attack speed scales each body frame with truncation and never mutates source durations", () => {
  const source = plan().morph.actions.snatch;
  const scaled = attackClipAtSpeed(source, 3);
  assert.equal(scaled.frames[0].durationMs, 73);
  assert.equal(scaled.frames.reduce((sum, frame) => sum + frame.durationMs, 0), 803);
  assert.equal(source.frames[0].durationMs, 90);
  assert.throws(() => attackClipAtSpeed(source, 11), /2..10/);
});

test("walk timing returns to frame 0 at 900ms and a facing change is not a new body", () => {
  const built = plan();
  const state = createPresentationState(1);
  applyAdmission(state, admitSkill(state, { button: "west", locomotion: "walk", plan: built }), built);
  state.locomotionElapsedMs = 899;
  assert.equal(nextPresentationDelay(state, built.morph.actions.walk) <= 150, true);
  const before = state.activeBody.key;
  advancePresentation(state, { deltaMs: 1 });
  assert.equal(state.activeBody.key, before);
});

test("climb refuses morph in both directions", () => {
  const built = plan();
  const avatar = createPresentationState(0);
  assert.equal(admitSkill(avatar, { button: "west", locomotion: "climb", plan: built }).code, "climb");
  applyAdmission(avatar, admitSkill(avatar, { button: "west", locomotion: "stand", plan: built }), built);
  assert.equal(admitSkill(avatar, { button: "west", locomotion: "climb", plan: built }).code, "climb");
});

test("a repeated selection does not decode again and a stale completion cannot commit", async () => {
  let decodes = 0;
  const owner = new DecodedResourceOwner({
    isConnected: () => true,
    readResource: async () => ({ bytes: new Uint8Array([1]), mime: "image/png", contentVersion: version }),
    covers: () => true,
    decodeBitmap: async () => {
      decodes += 1;
      return { width: 1, height: 1, close() {} };
    },
    rememberFailures: true,
  });
  const declared = { width: 1, height: 1, resource: { namespace: "resource.Skill", key: "a", contentVersion: version } };
  const first = owner.acquire(declared);
  await first.promise;
  owner.unpin(first);
  const second = owner.acquire(declared);
  await second.promise;
  owner.unpin(second);
  assert.equal(decodes, 1);

  const coordinator = createPaintCoordinator();
  let committed = 0;
  coordinator.request(() => {
    const epoch = coordinator.revision;
    coordinator.invalidate();
    if (coordinator.matches(epoch)) committed += 1;
  });
  await new Promise((resolve) => queueMicrotask(resolve));
  assert.equal(committed, 0);
});

test("C opens a 120s form, a second press restores the avatar, and expiry does too", () => {
  const built = plan();
  const state = createPresentationState(4);
  applyAdmission(state, admitSkill(state, { button: "west", locomotion: "walk", plan: built }), built);
  const morphKey = state.activeBody.key;
  assert.equal(state.activeBody.kind, "morph");
  assert.equal(morphKey, `${MORPH_BODY_KEY}:e4:b2`);
  assert.equal(state.morphRemainingMs, 120000);
  assert.equal(state.morphJumpBonus, 20);
  state.morphRemainingMs = 1000;
  applyAdmission(state, admitSkill(state, { button: "west", locomotion: "walk", plan: built }), built);
  assert.equal(state.activeBody.kind, "avatar");
  assert.equal(state.activeBody.key, `${AVATAR_BODY_KEY}:e4:b3`);
  assert.notEqual(state.activeBody.key, AVATAR_BODY_KEY);
  assert.equal(state.morphRemainingMs, 0);
  assert.equal(state.morphJumpBonus, 0);
  applyAdmission(state, admitSkill(state, { button: "west", locomotion: "walk", plan: built }), built);
  assert.notEqual(state.activeBody.key, morphKey);
  tickMorph(state, 120000);
  assert.equal(state.activeBody.kind, "avatar");
  assert.equal(state.activeBody.key, `${AVATAR_BODY_KEY}:e4:b5`);
  const phase = presentationPhase(state, {
    locomotion: "walk",
    avatarAction: "walk1",
    avatarClip: null,
    plan: built,
  });
  assert.equal(phase.action, "walk1");
});

test("a map change while morphed does not reinsert the removed avatar key", () => {
  const built = plan();
  const state = createPresentationState(0);
  applyAdmission(state, admitSkill(state, { button: "west", locomotion: "stand", plan: built }), built);
  const avatar = {
    key: AVATAR_BODY_KEY,
    tag: "ms-avatar",
    attrs: { action: "stand1" },
    data: { presentation: { bodyKey: AVATAR_BODY_KEY, sceneEpoch: 0 } },
    children: [{
      key: "player:adventure:action:stand1",
      tag: "ms-action",
      attrs: { name: "stand1" },
      data: {},
      children: [],
    }],
  };
  const root = {
    key: "scene",
    children: [{
      key: "player:adventure",
      tag: "ms-world-item",
      data: { presentation: { bodyKey: AVATAR_BODY_KEY, sceneEpoch: 0 } },
      children: [avatar],
    }],
  };
  const kept = crossMapBodyRoot(root, AVATAR_BODY_KEY, 1);
  assert.equal(kept, root);
  const moved = crossMapBodyRoot(root, state.activeBody.key, 1);
  const body = moved.children[0].children[0];
  assert.equal(body.key, `${AVATAR_BODY_KEY}:e1:b1`);
  assert.equal(body.children[0].key, `${AVATAR_BODY_KEY}:e1:b1:action:stand1`);
  assert.equal(body.data.presentation.bodyKey, body.key);
  assert.equal(moved.children[0].data.presentation.bodyKey, body.key);
  assert.equal(moved.children[0].data.presentation.sceneEpoch, 1);
  assert.equal(allocateBodyKey(createPresentationState(1), "morph").endsWith(":b2"), true);
});

test("morph climb selects ladder or rope consistently and pauses the selected clip when still", () => {
  const built = structuredClone(plan());
  // Different boundaries catch selecting ladder attrs with rope timing.
  built.morph.actions.ladder.frames[0].durationMs = 80;
  built.morph.actions.rope.frames[0].durationMs = 200;
  for (const [ropeLadder, action, frameIndex] of [[true, "ladder", 1], [false, "rope", 0]]) {
    const state = createPresentationState();
    setPresentationBody(state, "morph", "1001");
    const context = { locomotion: "climb", ropeLadder, plan: built };
    assert.equal(locomotionActionName("climb", ropeLadder), action);
    assert.equal(displayedBodyAction({ kind: "morph", ...context }), action);
    advancePresentation(state, { deltaMs: 120, climbing: true, climbStepMs: 120 });
    const phase = presentationPhase(state, context);
    assert.equal(phase.action, action);
    assert.equal(phase.frameIndex, frameIndex);
    assert.deepEqual(phase.timing, { "frame-index": String(frameIndex), "elapsed-ms": "120" });
    advancePresentation(state, { deltaMs: 1000, climbing: true, climbStepMs: 0 });
    assert.deepEqual(presentationPhase(state, context).timing, phase.timing);
    assert.equal(displayedBodyAction({ kind: "avatar", ...context, avatarAction: action }), action);
    assert.equal(displayedBodyAction({ kind: "morph", ...context, skillAction: "snatch" }), "snatch");
  }
  assert.equal(locomotionActionName("climb"), "rope", "omitted ladder context preserves rope default");
});

test("one action mapper keeps morph stand apart from avatar stand1", () => {
  assert.equal(displayedBodyAction({
    kind: "morph",
    locomotion: "stand",
    ropeLadder: false,
    avatarAction: "stand1",
    skillAction: null,
  }), "stand");
  assert.equal(displayedBodyAction({
    kind: "avatar",
    locomotion: "walk",
    ropeLadder: false,
    avatarAction: "walk1",
    skillAction: null,
  }), "walk1");
  assert.equal(displayedBodyAction({
    kind: "morph",
    locomotion: "stand",
    ropeLadder: false,
    avatarAction: "stand1",
    skillAction: "snatch",
  }), "snatch");
  const locked = movementIntentDuringSkillBody(movementIntentFromHeld(["left", "south"]), "right");
  assert.equal(locked.left, false);
  assert.equal(locked.jump, false);
  assert.equal(locked.facing, "right");
});
