import assert from "node:assert/strict";
import test from "node:test";
import { BodyVisualLease, BODY_DISPLAY_GRACE_MS } from "../src/body-visual-lease.mjs";
import { validateEffectData, validateMorphData, validateMorphAttrs } from "../src/validate.mjs";

const version = `sha256:${"ab".repeat(32)}`;

test("body opacity is an optional 0..255 display attribute", () => {
  const data = { actions: { stand: { frames: [frame()] } } };
  const attrs = { action: "stand", facing: "left", "frame-index": "0", "elapsed-ms": "0" };
  assert.equal(validateMorphAttrs(attrs, data).opacity, 255);
  for (const value of [0, 128, 255]) {
    assert.equal(validateMorphAttrs({ ...attrs, opacity: String(value) }, data).opacity, value);
  }
  for (const value of ["", "-1", "256", "NaN", "0.5"]) {
    assert.throws(() => validateMorphAttrs({ ...attrs, opacity: value }, data), /opacity/);
  }
});

function frame(width = 2, height = 2) {
  return {
    durationMs: 120,
    width,
    height,
    origin: [1, 2],
    resource: { namespace: "resource.Skill", key: "morph/1001/stand/0", contentVersion: version },
  };
}

test("morph data accepts a 1x1 frame and rejects an unknown field", () => {
  const data = {
    actions: {
      stand: { sourceFacing: "left", playback: { mode: "loop" }, frames: [frame(1, 1)] },
    },
  };
  assert.equal(validateMorphData(data), data);
  assert.throws(() => validateMorphData({ ...data, extra: true }), /not allowed/);
});

test("effect data keeps the clip closed", () => {
  assert.equal(validateEffectData({ clip: { sourceFacing: "left", playback: { mode: "hold" }, frames: [frame()] } }).clip.frames.length, 1);
  assert.throws(() => validateEffectData({ clip: { sourceFacing: "left", playback: { mode: "hold" }, frames: [frame()] }, actorKey: "nope" }), /clip/);
});

test("Effect resources are accepted for effects only and readiness bindings remain closed", () => {
  const smoke = frame();
  smoke.resource = { ...smoke.resource, namespace: "resource.Effect", key: "BasicEff/Transform/0" };
  const clip = { sourceFacing: "left", playback: { mode: "hold" }, frames: [smoke] };
  assert.equal(validateEffectData({ clip, presentation: { effectKey: "smoke:1", sceneEpoch: 1 } }).clip, clip);
  assert.throws(() => validateMorphData({ actions: { stand: clip } }), /namespace/);
  assert.throws(() => validateEffectData({ clip, presentation: { bodyKey: "wrong", sceneEpoch: 1 } }), /presentation/);
});

test("a retired body token cannot restore an old snapshot", () => {
  const lease = new BodyVisualLease();
  const first = lease.acquire("body-a", { sceneEpoch: 1, bodyKey: "body-a" });
  assert.equal(lease.release(first, { canvas: {} }), "held");
  const second = lease.acquire("body-b", { sceneEpoch: 1, bodyKey: "body-b" });
  assert.equal(lease.release(first, { canvas: { stale: true } }), "ignored");
  assert.equal(lease.committed(second), true);
  assert.equal(lease.snapshot, null);
});

test("the display grace blocks replacement while the current body has failed", () => {
  const lease = new BodyVisualLease();
  const token = lease.acquire("body-a", { sceneEpoch: 3, bodyKey: "body-a" });
  assert.equal(lease.noteTime(token, BODY_DISPLAY_GRACE_MS), "error");
  assert.equal(lease.acquire("body-b", { sceneEpoch: 3, bodyKey: "body-b" }), null);
  assert.equal(lease.release(token, { canvas: {} }), "cleared");
});

test("a successful retry recovers only the current body after a display timeout", () => {
  const lease = new BodyVisualLease();
  const token = lease.acquire("body", {sceneEpoch: 1, bodyKey: "body"});
  assert.equal(lease.noteTime(token, BODY_DISPLAY_GRACE_MS), "error");
  assert.equal(lease.committed(token - 1), false);
  assert.equal(lease.status(token), "error");
  assert.equal(lease.committed(token), true);
  assert.equal(lease.status(token), "ready");
  assert.equal(lease.release(token, {canvas:{}}), "held");
  lease.acquire("other", {sceneEpoch: 2, bodyKey: "other"});
  assert.equal(lease.snapshot, null);
});
