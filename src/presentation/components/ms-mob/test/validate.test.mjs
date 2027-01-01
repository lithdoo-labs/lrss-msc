import { MsMob } from "../src/ms-mob.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { validateMobData, validateMobAttrs, MobRenderInputError } from "../src/validate.mjs";
import { validateFieldTree, validateWorldData } from "../../ms-field/src/validate.mjs";
import { createMapRuntime, createMapInstanceAllocator, captureSnapshot } from "../../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs";
import { createMobVisualAllocator } from "../../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-visual-identity.mjs";
import { buildMobProjection } from "../../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs";
import { fixturePlan } from "../../../../../projects/world-travel/systems/adventure-map/test/mob-plan-fixture.mjs";

function tree() {
  const plan = fixturePlan(), snapshot = captureSnapshot(createMapRuntime(plan, createMapInstanceAllocator()));
  const scene = createMobVisualAllocator().createScene(), candidate = scene.prepareBindings(snapshot.mobs.map((m) => m.instanceId));
  const ranks = Object.fromEntries(snapshot.mobs.map((m, i) => [m.instanceId, i + 1]));
  const { nodes } = buildMobProjection({ plan, snapshot, ...candidate, ranks });
  return structuredClone({ key: "scene", tag: "ms-scene-view", attrs: { "camera-x": "0", "camera-y": "0", visible: "true" },
    data: { mapId: plan.mapId, pixelSnap: "round" }, children: nodes });
}

test("Mob ABI rejects extra simulation fields, bad images/durations and invalid binding data", () => {
  const data = tree().children[0].children[0].data;
  assert.equal(validateMobData(data), data);
  for (const mutate of [
    (d) => { d.velocityX = 1; }, (d) => { delete d.presentation; },
    (d) => { d.presentation.sceneEpoch = -1; }, (d) => { d.presentation.bodyKey = "\u0000"; },
    (d) => { d.actions.attack = d.actions.stand; }, (d) => { d.mirroring = "flip"; },
    (d) => { d.actions.move.frames = []; }, (d) => { d.actions.move.frames[0].durationMs = 0; },
    (d) => { d.actions.move.frames[0].durationMs = null; },
    (d) => { d.actions.move.frames[0].resource.namespace = "resource.Skill"; },
    (d) => { d.actions.move.frames[0].resource.key = "../other.png"; },
    (d) => { d.actions.move.frames[0].resource.contentVersion = "latest"; },
    (d) => { d.actions.move.frames[0].origin = [0, Infinity]; },
    (d) => { d.actions.move.frames[0].width = 0; },
    (d) => { d.actions.move.frames[1].resource = d.actions.move.frames[0].resource; d.actions.move.frames[1].height++; },
  ]) {
    const copy = structuredClone(data); mutate(copy); assert.throws(() => validateMobData(copy), MobRenderInputError);
  }
});

test("Mob attrs are closed string values; freeze-first never advances frame or phase", () => {
  const body = tree().children[0].children[0], attrs = body.attrs, data = body.data;
  assert.equal(validateMobAttrs(attrs, data).opacity, 255);
  assert.doesNotThrow(()=>validateMobAttrs({...attrs,'mob-name':'蜗牛'},data));
  assert.doesNotThrow(()=>validateMobAttrs({...attrs,'mob-name':''},data));
  assert.doesNotThrow(()=>validateMobAttrs({...attrs,'mob-speech':'对白'},data));
  for (const patch of [{ action: "attack" }, { "frame-index": 0 }, { "frame-index": "-0" }, { "frame-index": "1.0" },
    {'mob-name':'bad\nname'}, {'mob-name':'a'.repeat(65)},
    {'mob-speech':'bad\nline'}, {'mob-speech':'x'.repeat(129)},
    { "frame-index": "2" }, { "elapsed-ms": "1e2" }, { "elapsed-ms": "NaN" }, { facing: "up" },
    { opacity: "256" }, { opacity: "" }, { "world-x": "1" }]) {
    assert.throws(() => validateMobAttrs({ ...attrs, ...patch }, data), MobRenderInputError);
  }
  data.actions.move.frames[0].durationMs = null; data.actions.move.playback.mode = "freeze-first";
  validateMobData(data);
  validateMobAttrs({ ...attrs, "frame-index": "0", "elapsed-ms": "0" }, data);
  assert.throws(() => validateMobAttrs({ ...attrs, "elapsed-ms": "1" }, data), /frozen/);
  assert.throws(() => validateMobAttrs({ ...attrs, "frame-index": "1" }, data), /frozen/);
});

test("ground motion clips require ordinary admission and move, while emergence plays once", () => {
  const body = tree().children[0].children[0], data = body.data;
  for (const name of ["jump", "chase"]) {
    const value = structuredClone(data);
    value.actions[name] = structuredClone(value.actions.move);
    assert.throws(() => validateMobData(value), /unsupported Mob action/);
    value.auxiliaryResources = [];
    assert.equal(validateMobData(value), value);
    delete value.actions.move;
    assert.throws(() => validateMobData(value), /unsupported Mob action/);
  }
  data.auxiliaryResources = [];
  data.actions.regen = structuredClone(data.actions.move);
  assert.throws(() => validateMobData(data), /playback|missing-delay/);
  data.actions.regen.playback.mode = "once";
  assert.equal(validateMobData(data), data);
  data.actions.jumpAttack = data.actions.move;
  assert.throws(() => validateMobData(data), /unsupported Mob action/);
});

test("field validator enforces Mob origin anchors, both bindings and unique visual identities", () => {
  assert.equal(validateFieldTree(tree()).ok, true);
  for (const mutate of [
    (t) => { t.children[0].data.anchor = "feet"; },
    (t) => { delete t.children[0].data.presentation; },
    (t) => { t.children[0].children[0].data.presentation = { ...t.children[0].children[0].data.presentation, sceneEpoch: 2 }; },
    (t) => { t.children[0].children[0].key += "old"; },
    (t) => { t.children[0].children.push(t.children[1].children[0]); },
    (t) => { t.children[0].children[0].children.push(t.children[1].children[0]); },
    (t) => { t.children[1].data.actorVisualId = t.children[0].data.actorVisualId; },
    (t) => { t.children[0].data.templateId = "1000000"; },
    (t) => { t.children[0].children[0].tag = "ms-avatar"; },
    (t) => { t.children[0].children[0].tag = "ms-morph"; },
  ]) { const value = tree(); mutate(value); assert.equal(validateFieldTree(value).ok, false); }
  assert.equal(validateWorldData({ actorVisualId: "player", anchor: "feet", provenance: { layer: 0 } }).ok, true);
});

test("loop age validates without selecting or writing opacity, while phase-bound playback still selects", async () => {
  const mob = new MsMob();
  let age = "40", selections = 0;
  const playback = { mode: "loop" };
  Object.assign(mob, {
    _connected: true, _data: { actions: { stand: { playback } } }, _canvas: {style: {}},
    getAttribute: name => name === "action" ? "stand" : age,
    _selection() { selections++; return {attrs: {opacity: 255}}; },
    _fail(error) { this._error = error; },
  });
  const tick = async () => { mob.attributeChangedCallback("elapsed-ms", "0", age); await Promise.resolve(); };
  await tick();
  assert.equal(selections, 0);
  assert.equal(mob._canvas.style.opacity, undefined);
  mob.attributeChangedCallback("opacity", "1", "255");
  await tick();
  assert.equal(mob._canvas.style.opacity, "1");
  for (playback.mode of ["once", "freeze-first"]) await tick();
  assert.equal(selections, 3);
  playback.mode = "loop";
  age = "-1";
  await tick();
  assert.ok(mob._error instanceof MobRenderInputError);
});
