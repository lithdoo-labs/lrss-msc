import assert from "node:assert/strict";
import { FIELD_CANVAS_LIMITS } from "../../src/presentation/components/ms-field/src/limits.mjs";
import { backViewAttrsForCamera } from "../../src/presentation/projection/map-adapter/back-layout.mjs";

export async function assertFirstFieldFrame(page, mapId) {
  // Sample the first uncovered frame, before walking can correct stale camera offsets.
  const first = await page.waitForFunction(id => {
    const scene = document.querySelector("ms-scene-view");
    if (scene?._data?.mapId !== id) return false;
    const frame = document.querySelector("ms-viewport-frame").diagnostics();
    if (frame.presentation.state === "error") throw new Error(`Failed to prepare map ${id}: ${frame.preparation.error}`);
    if (frame.presentation.state !== "ready" || frame.transition.alpha >= 1) return false;
    return {
      viewport: [frame.width, frame.height],
      camera: ["camera-x", "camera-y"].map(name => Number(scene.getAttribute(name))),
      layers: [...scene.querySelectorAll("ms-map-back")].map(node => {
        const rect = node.getBoundingClientRect();
        const { paintCommits, visible, state } = node.diagnostics();
        const canvas = node.shadowRoot.querySelector("canvas");
        const transform = canvas.getContext("2d").getTransform();
        return {
          id: node._data.placementId, layout: node._data.layout,
          state, paintCommits, pixels: [canvas.width, canvas.height],
          logical: [parseFloat(canvas.style.width), parseFloat(canvas.style.height)],
          scale: [transform.a, transform.d],
          x: node.getAttribute("view-x"), y: node.getAttribute("view-y"),
          onScreen: visible && paintCommits > 0 && rect.right > 0 && rect.bottom > 0
            && rect.left < innerWidth && rect.top < innerHeight,
        };
      }),
    };
  }, mapId, { polling: "raf", timeout: 90_000 });
  const { camera, layers, viewport } = await first.jsonValue();
  await first.dispose();
  assert.ok(layers.some(layer => layer.onScreen), `no painted background in view on ${mapId}`);
  for (const { id, layout, x, y, state, paintCommits, pixels, logical, scale } of layers) {
    assert.ok(layout, `missing layout on ${mapId} ${id}`);
    const label = `${mapId} first frame ${id}`;
    assert.deepEqual([layout.viewportWidth, layout.viewportHeight], viewport, label);
    assert.ok(state === "ready" && paintCommits > 0, label);
    assert.ok(pixels[0] > 0 && pixels[0] <= FIELD_CANVAS_LIMITS.maxCanvasWidth
      && pixels[1] > 0 && pixels[1] <= FIELD_CANVAS_LIMITS.maxCanvasHeight
      && pixels[0] * pixels[1] <= FIELD_CANVAS_LIMITS.maxCanvasPixels, label);
    assert.deepEqual(pixels, logical.map((size, i) => Math.round(size * scale[i])), label);
    const { viewX, viewY } = backViewAttrsForCamera(layout, ...camera);
    assert.deepEqual([x, y], [String(viewX), String(viewY)], `${mapId} first frame ${id}`);
  }
}
