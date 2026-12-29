import assert from "node:assert/strict";
import test from "node:test";
import { BodyVisualLease, BODY_DISPLAY_GRACE_MS } from "../src/body-visual-lease.mjs";
import { validateEffectAttrs, validateEffectData, validateMorphData, validateMorphAttrs } from "../src/validate.mjs";
import { MsEffect } from "../src/ms-skill-visual.mjs";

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

test('Frame zoom only accepts bounded positive percentages on individually timed skill effects', () => {
  const span = {z0:100,z1:200};
  const clip = {sourceFacing:'left',playback:{mode:'hold'},frames:[frame(),frame(75,81)],zoom:[null,span]};
  assert.equal(validateEffectData({clip}).clip,clip);
  for (const zoom of [null,[],[span],[null,{z0:100}],[null,{...span,z1:0}],[null,{...span,z0:-1}],
    [null,{...span,z1:201}],[null,{...span,z1:100.5}],[null,{...span,scale:2}]]) {
    assert.throws(()=>validateEffectData({clip:{...clip,zoom}}), {code:'INPUT_INVALID'});
  }
  for (const patch of [{playback:{mode:'loop'}},{particles:{}},{rotatePeriod:400},
    {frames:[frame(),{...frame(),durationMs:0}]},{frames:[frame(),frame(4097,1)]},
    {frames:[frame(),frame(2049,2049)]}]) {
    assert.throws(()=>validateEffectData({clip:{...clip,...patch}}),/zoom/);
  }
  assert.throws(()=>validateEffectAttrs({'world-x':'0','world-y':'0','stack-rank':'1',facing:'left',
    'frame-index':'1','elapsed-ms':'120',visible:'true',instances:'[[0,0]]'},{clip}),/instances/);
});

test("Effect resources are accepted for effects only and readiness bindings remain closed", () => {
  const smoke = frame();
  smoke.resource = { ...smoke.resource, namespace: "resource.Effect", key: "BasicEff/Transform/0" };
  const clip = { sourceFacing: "left", playback: { mode: "hold" }, frames: [smoke] };
  assert.equal(validateEffectData({ clip, presentation: { effectKey: "smoke:1", sceneEpoch: 1 } }).clip, clip);
  const quiet = {effectKey:"drop:e1:1",sceneEpoch:1,notifyReady:false};
  assert.equal(validateEffectData({clip,presentation:quiet}).clip,clip);
  for (const notifyReady of [true,0,"false",null,undefined]) {
    assert.throws(()=>validateEffectData({clip,presentation:{...quiet,notifyReady}}),/presentation/);
  }
  assert.throws(()=>validateEffectData({clip,presentation:{...quiet,skipChecks:true}}),/presentation/);
  assert.throws(() => validateMorphData({ actions: { stand: clip } }), /namespace/);
  assert.throws(() => validateEffectData({ clip, presentation: { bodyKey: "wrong", sceneEpoch: 1 } }), /presentation/);
});

test("independent effects still paint, unpin and report failures, ordinary effects acknowledge once", () => {
  const host = new MsEffect();
  const events = [], attrs = new Map(), bitmap = {width:2,height:2};
  const clip = {sourceFacing:"left",playback:{mode:"hold"},frames:[frame()]};
  let fail = false, releases = 0;
  const entry = {bitmap};
  Object.assign(host, {
    _connected:true, _canvas:{}, _context:{emitCustomEvent:(name,data)=>events.push([name,data.effectKey])},
    _owner:{cache:new Map([["frame",entry]]),resourceKey:()=>"frame"},
    _resources:{acquire:()=>entry,unpin:()=>releases++},
    _selection:()=>({frame:clip.frames[0]}),
    _draw:()=>{if (fail) throw Error("bad pixels");},
    getAttribute:key=>attrs.get(key),setAttribute:(key,v)=>attrs.set(key,v),removeAttribute:key=>attrs.delete(key),
  });
  const paint = presentation => {
    host._data = validateEffectData({clip,presentation});
    host._paint(host._coordinator.revision);
  };
  const binding = {effectKey:"drop:e1:1",sceneEpoch:1,notifyReady:false};
  paint(binding);
  paint({...binding,effectKey:"drop:e1:1:hit"});
  assert.equal(host._draws,2);
  assert.equal(attrs.get("data-render-state"),"ready");
  assert.deepEqual(events,[]);
  fail = true;
  paint({...binding,effectKey:"drop:e1:1:hit"});
  assert.equal(attrs.get("data-render-error"),"bad pixels");
  fail = false;
  for (let i=0;i<2;i++) paint({effectKey:"transform",sceneEpoch:1});
  assert.deepEqual(events,[["effect.failed","drop:e1:1:hit"],["effect.ready","transform"]]);
  assert.equal(releases,5);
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
