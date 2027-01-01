import assert from "node:assert/strict";
import test from "node:test";
import { MsMapObject, chooseFieldCanvas } from "../src/elements.mjs";
import { validateMapObjectData } from "../src/validate.mjs";
import { borrowSharedBitmap, getRenderResourceService } from "../src/render-resource-service.mjs";

const resource = { namespace: "resource.Map", key: "object/atlas", contentVersion: "sha256:" + "a".repeat(64) };
const placement = { worldX: 141, worldY: -70, stackRank: 7 };

function animation(sizes, delay = 80, layout = null) {
  const frames = sizes.map(([w, h], index) => ({
    delay,
    image: { resource, pageWidth: Math.max(64, w + 3), pageHeight: Math.max(64, h + 4), source: { x: 3, y: 4, w, h } },
    draw: index === 1 ? { origin: [5, 7], flip: true, opacity: 128 } : { origin: [3, 4], flip: false, opacity: 255 },
  }));
  const result = validateMapObjectData({ placementId: "obj", mode: "local-animation", frames, layout, provenance: { sortKey: 0 } });
  assert.ok(result.ok, result.detail);
  return result.value;
}

function withRatio(t, ratio) {
  const previous = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = ratio;
  t.after(() => {
    if (previous === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = previous;
  });
}

// Record the drawn rectangle in device pixels, including the direction of its X axis.
// Width/height assignments clear the store even when the assigned size is unchanged.
function canvasProbe() {
  let width = 0, height = 0, transform = [1, 1, 0, 0], clears = [];
  const stack = [], writes = [], draws = [];
  const context = {
    globalAlpha: 1,
    setTransform(a, b, c, d, e, f) { transform = [a, d, e, f]; },
    resetTransform() { transform = [1, 1, 0, 0]; },
    save() { stack.push([...transform]); },
    restore() { transform = stack.pop(); },
    translate(x, y) { transform[2] += x * transform[0]; transform[3] += y * transform[1]; },
    scale(x, y) { transform[0] *= x; transform[1] *= y; },
    clearRect(x, y, w, h) {
      const [sx, sy, dx, dy] = transform;
      clears.push([dx + sx * x, dy + sy * y, dx + sx * (x + w), dy + sy * (y + h)]);
    },
    drawImage(bitmap, x, y, w, h, left, top, dw, dh) {
      const [sx, sy, dx, dy] = transform;
      draws.push({ source: [x, y, w, h], rect: [dx + sx * left, dy + sy * top, sx * dw, sy * dh],
        opacity: this.globalAlpha, clears });
      clears = [];
    },
  };
  const canvas = {
    style: {}, getContext: () => context,
    get width() { return width; }, set width(value) { width = value; writes.push(["width", value]); },
    get height() { return height; }, set height(value) { height = value; writes.push(["height", value]); },
  };
  context.canvas = canvas;
  return { canvas, context, writes, draws };
}

test("small object frames reuse one store, erase the previous edges and mirror about the source width", async t => {
  withRatio(t, 2);
  const object = new MsMapObject(), validated = animation([[24, 18], [22, 16], [23, 19]]);
  const { canvas, context, writes, draws } = canvasProbe();
  const client = { resource: async () => ({ bytes: new Uint8Array(12), mime: "image/png", contentVersion: resource.contentVersion }) };
  const service = getRenderResourceService(client);
  const hint = { width: 64, height: 64, decodeBitmap: async () => ({ width: 64, height: 64, close() {} }) };
  Object.assign(object, { _canvas: canvas, _validated: validated });
  t.after(() => service.configure({ idleTtlMs: 0 }));
  for (const frame of validated.frames) {
    object._frameBitmaps.push(await borrowSharedBitmap(client, frame.image.resource, undefined, hint));
  }
  assert.equal(service.diagnostics().refs, 3);
  object._writeHost(true, object._hostBox(placement, validated, 0));
  assert.equal(object._redrawFrame(), true);
  assert.deepEqual(object._placedBox, { worldX: 138, worldY: -74, stackRank: 7, w: 24, h: 18 });
  assert.deepEqual(draws[0].rect, [0, 0, 48, 36]);
  for (const index of [1, 2, 0]) {
    object._displayFrame = index;
    object._box = object._hostBox(placement, validated, index);
    object._paintAnimation();
    if (index === 1) assert.deepEqual(object._placedBox, { worldX: 124, worldY: -77, stackRank: 7, w: 22, h: 16 });
  }
  assert.deepEqual(draws[1].source, [3, 4, 22, 16]);
  assert.deepEqual(draws[1].rect, [44, 0, -44, 32]);
  assert.equal(draws[1].opacity, 128 / 255);
  assert.equal(draws[2].opacity, 1);
  assert.equal(context.globalAlpha, 1);
  assert.equal(context.imageSmoothingEnabled, false);
  // A smaller transparent pose must erase the previous right and bottom strips.
  for (const [index, x, y] of [[1, 47, 10], [1, 10, 35], [3, 10, 37]]) {
    assert.ok(draws[index].clears.some(([l, t, r, b]) => l <= x && t <= y && r > x && b > y));
  }
  assert.deepEqual([canvas.style.width, canvas.style.height], ["24px", "19px"]);
  assert.deepEqual([canvas.width, canvas.height, writes.length], [48, 38, 2]);
  assert.equal(object.diagnostics().animationPaints, 3);
  assert.equal(object.diagnostics().paintCommits, 1);
  object.cancelRenderPreparation();
  assert.deepEqual([canvas.width, canvas.height, service.diagnostics().refs], [0, 0, 0]);
});

test("object allocation limits the combined area to 125 percent of the largest frame", t => {
  withRatio(t, 1);
  const object = new MsMapObject();
  const boundary = animation([[20, 16], [16, 20]]);
  for (const i of [0, 1]) assert.deepEqual(object._objectSurface(boundary, i), chooseFieldCanvas(20, 20, 1));
  for (const sizes of [[[20, 16], [15, 21]], [[320, 8], [8, 320]]]) {
    const validated = animation(sizes);
    sizes.forEach(([w, h], i) => assert.deepEqual(object._objectSurface(validated, i), chooseFieldCanvas(w, h, 1)));
  }
});

test("object reuse follows the live viewport ratio and never downgrades a frame that fits", t => {
  withRatio(t, 2);
  const object = new MsMapObject(), validated = animation([[1024, 80], [1025, 80]]);
  assert.deepEqual(object._objectSurface(validated, 0), chooseFieldCanvas(1024, 80, 2));
  assert.deepEqual(object._objectSurface(validated, 1), chooseFieldCanvas(1025, 80, 1));
  object.closest = () => ({ diagnostics: () => ({ scaleX: 0.75, scaleY: 0.75 }) });
  assert.deepEqual(object._objectSurface(validated, 0), chooseFieldCanvas(1025, 80, 1));
  globalThis.devicePixelRatio = 5;
  assert.equal(object._objectSurface(validated, 0), null);
});

test("fractional DPR keeps individual animation sizes and integer DPR respects tiled, static and reactor objects", t => {
  withRatio(t, 1.5);
  const object = new MsMapObject(), sizes = [[24, 18], [22, 16]];
  const animated = animation(sizes);
  sizes.forEach(([w, h], i) => {
    assert.deepEqual(object._objectSurface(animated, i), chooseFieldCanvas(w, h, 1.5));
  });
  globalThis.devicePixelRatio = 2;
  assert.deepEqual(object._objectSurface(animated, 1), chooseFieldCanvas(24, 18, 2));
  const layout = { kind: "flow-horizontal", canvasWidth: 640, canvasHeight: 35, frameWidth: 40, frameHeight: 35,
    viewportWidth: 640, viewportHeight: 325, tileStepX: 40, tileStepY: 0, tileOriginX: 0, tileOriginY: 0,
    tileHorizontal: true, tileVertical: false, pinToViewportX: true, pinToViewportY: false,
    worldLeft: 0, worldTop: 0, anchorOffsetX: 17, anchorOffsetY: 7, parallaxRx: null, parallaxRy: null, scroll: null };
  const tiled = animation(sizes, 80, layout), still = animation(sizes, 0);
  const reactor = { ...animated, mode: "reactor", frameIndex: 1 };
  sizes.forEach(([w, h], i) => {
    assert.deepEqual(object._hostBox(placement, tiled, i), { ...placement, w: 640, h: 35 });
    assert.deepEqual(object._objectSurface(tiled, i), chooseFieldCanvas(640, 35, 2));
    for (const frames of [still, reactor]) {
      assert.deepEqual(object._objectSurface(frames, i), chooseFieldCanvas(w, h, 2));
    }
  });
});
