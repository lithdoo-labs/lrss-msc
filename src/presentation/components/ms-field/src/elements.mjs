import { createFieldFrames } from "./field-frames.mjs";
import { collectAtlasResources, collectRenderResources, renderPreparationSuspended } from "../../../rendering/render-preparation.mjs";
import { horizontalScreenAnchor, verticalScreenAnchor, referenceMotionOffset } from "../../../projection/map-adapter/back-layout.mjs";
import { objFlowCopies } from "../../../projection/map-adapter/obj-flow-geometry.mjs";
import { hiddenPortalClipAfterFinish, hiddenPortalClipForDesire } from "./portal-sequence.mjs";
import { FIELD_CANVAS_LIMITS } from "./limits.mjs";
import { borrowSharedBitmap, releaseSharedBitmap } from "../../../resources/render-resource-service.mjs";
import {
  placementDestRect,
  validateBackAttrs,
  validateBackData,
  validateBatchAttrs,
  validateBatchData,
  validateMapObjectData,
  validateReactorData,
  validatePortalVisualData,
  validateSceneAttrs,
  validateSceneData,
  validateWorldAttrs,
  validateWorldPosition,
  validateWorldItemAttrs,
  validateWorldData,
} from "./validate.mjs";
import { BODY_DISPLAY_GRACE_MS, BodyVisualLease } from "../../ms-skill-visual/src/body-visual-lease.mjs";

const SpikeHTMLElement = globalThis.HTMLElement ?? class {};

function cssPx(number) {
  if (Object.is(number, -0) || number === 0) return "0px";
  return `${number}px`;
}

function assignStyleProperty(style, name, value) {
  if (style.getPropertyValue(name) === value) return;
  if (value === "") style.removeProperty(name);
  else style.setProperty(name, value);
}

// Stylesheets can be replaced on reconnection. Never cache a detached rule.
const hostRules = new WeakMap();
function hostStyleRule(styleElement) {
  const sheet = styleElement?.sheet;
  if (!sheet) return null;
  const cached = hostRules.get(sheet);
  if (cached) return cached;
  for (const rule of sheet.cssRules) {
    if (rule.selectorText === ":host") {
      hostRules.set(sheet, rule);
      return rule;
    }
  }
  return null;
}

// Each private :host rule belongs to a single placement type.
const placements = new WeakMap();
function writeHostPlacement(styleElement, shown, box, leftKey, topKey, sized) {
  const rule = hostStyleRule(styleElement);
  if (!rule) return;
  const style = rule.style;
  const last = placements.get(rule);
  const previous = last?.box;
  if (previous?.[leftKey] !== box[leftKey]) style.left = cssPx(box[leftKey]);
  if (previous?.[topKey] !== box[topKey]) style.top = cssPx(box[topKey]);
  if (sized) {
    if (previous?.w !== box.w) style.width = cssPx(box.w);
    if (previous?.h !== box.h) style.height = cssPx(box.h);
  }
  if (previous?.stackRank !== box.stackRank) style.zIndex = String(box.stackRank);
  if (last?.shown !== shown) style.visibility = shown ? "" : "hidden";
  if (last) { last.box = box; last.shown = shown; }
  else placements.set(rule, { box, shown });
}

const HOST_STATIC_BATCH = `
  :host {
    position:absolute; margin:0; padding:0; border:0; background:transparent; pointer-events:auto;
    left:0px; top:0px; width:0px; height:0px; z-index:1; visibility:hidden;
  }
  canvas { position:absolute; margin:0; image-rendering:pixelated; }
`;

const HOST_STATIC_CANVAS = `
  :host {
    position:absolute; margin:0; padding:0; border:0; background:transparent; pointer-events:none;
    left:0px; top:0px; width:0px; height:0px; z-index:1; visibility:hidden;
  }
  canvas { display:block; image-rendering:pixelated; }
`;

const HOST_STATIC_BACK = `
  :host {
    position:absolute; margin:0; padding:0; border:0; background:transparent; pointer-events:none;
    overflow:hidden;
    left:0px; top:0px; width:0px; height:0px; z-index:1; visibility:hidden;
  }
  canvas { display:block; image-rendering:pixelated; transform-origin:0 0; }
`;

const HOST_STATIC_SCENE = `
  :host { display:block; position:absolute; inset:0; margin:0; visibility:hidden; }
  .viewport { position:absolute; inset:0; overflow:hidden; background:#000; }
  .world-plane {
    position:absolute; left:0; top:0; width:0; height:0; transform-origin:0 0;
    transform:translate(0px, 0px);
  }
`;

// Moving bodies, impact sprites and numbers overlap in crowded fields.
// Let the compositor isolate these siblings from static map paint. Keep
// authored coordinates, stacking contexts and the camera transform intact.
const CROWD_LAYERS = `
  slot::slotted(ms-world-item), slot::slotted(ms-effect), slot::slotted(ms-damage-number) {
    will-change: transform;
  }
`;

const HOST_STATIC_WORLD = `
  :host {
    position:absolute; width:0; height:0; margin:0; padding:0; border:0;
    left:0px; top:0px; z-index:1; visibility:hidden;
  }
`;

function snap(number) {
  const rounded = Math.round(number);
  return Object.is(rounded, -0) ? 0 : rounded;
}

function readDeclaredAttrs(element) {
  const observed = element.constructor.observedAttributes ?? [];
  const optional = element.constructor.optionalAttributes ?? [];
  const names = typeof element.getAttributeNames === "function" ? element.getAttributeNames() : [];
  if (observed.some(name => !optional.includes(name) && !names.includes(name)) || names.some((name) => !observed.includes(name))) {
    return { ok: false, code: "INPUT_INVALID", path: "attrs", detail: "host attributes must match the declared set" };
  }
  const attrs = {};
  for (const name of names) attrs[name] = element.getAttribute(name);
  return { ok: true, value: attrs };
}

function deviceRatio() {
  const value = globalThis.devicePixelRatio || 1;
  if (!Number.isFinite(value) || value <= 0 || value > FIELD_CANVAS_LIMITS.maxDevicePixelRatio) return null;
  return value;
}

/**
 * The stage keeps its fill scale. Field canvases are copied on the logical
 * pixel grid so that scale is the only resample. When the fill scale already
 * lands on a whole device pixel, paint at that integer instead and skip the resample.
 */
export function viewportPaintRatio(element) {
  const screen = deviceRatio();
  if (screen === null) return null;
  const diag = element.closest?.("ms-viewport-frame")?.diagnostics?.();
  if (!diag || !Number.isFinite(diag.scaleX) || !Number.isFinite(diag.scaleY)) return screen;
  const pixelsX = diag.scaleX * screen;
  const pixelsY = diag.scaleY * screen;
  const wholeX = Math.round(pixelsX);
  const wholeY = Math.round(pixelsY);
  if (wholeX >= 1
    && wholeX === wholeY
    && wholeX <= FIELD_CANVAS_LIMITS.maxDevicePixelRatio
    && Math.abs(pixelsX - wholeX) < 1e-4
    && Math.abs(pixelsY - wholeY) < 1e-4) {
    return wholeX;
  }
  return 1;
}

function failureCode(error) {
  if (error?.code === "CONTENT_NOT_FOUND") return "RESOURCE_MISSING";
  if (error?.code === "CONTENT_CONFLICT") return "CONTENT_IDENTITY_MISMATCH";
  if (error?.code === "CONTENT_CANCELLED" || error?.name === "AbortError") return "STALE_RENDER_RESULT";
  if (error?.code === "RESOURCE_LIMIT") return "RESOURCE_LIMIT";
  return "IMAGE_INVALID";
}

function deviceCanvasFitsBudget(width, height) {
  return width >= 1
    && height >= 1
    && width <= FIELD_CANVAS_LIMITS.maxCanvasWidth
    && height <= FIELD_CANVAS_LIMITS.maxCanvasHeight
    && width * height <= FIELD_CANVAS_LIMITS.maxCanvasPixels;
}

// A whole-device-pixel scale is an optimization. Preserve the logical surface
// and let the viewport scale the original pixels if the enlarged canvas won't fit.
export function chooseFieldCanvas(w, h, ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0 || ratio > FIELD_CANVAS_LIMITS.maxDevicePixelRatio
    || !deviceCanvasFitsBudget(w, h)) return null;
  const deviceW = Math.round(w * ratio);
  const deviceH = Math.round(h * ratio);
  if (deviceCanvasFitsBudget(deviceW, deviceH)) return { w, h, deviceW, deviceH, ratio };
  return ratio > 1 ? { w, h, deviceW: w, deviceH: h, ratio: 1 } : null;
}

/**
 * Split a batch's CSS bounds into abutting slices whose device canvases fit
 * the field budget. Placement coordinates stay in batch space; each slice
 * only changes which canvas clips them.
 */
export function batchCanvasTiles(width, height, ratio) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return null;
  if (!Number.isFinite(ratio) || ratio <= 0 || ratio > FIELD_CANVAS_LIMITS.maxDevicePixelRatio) return null;
  const limit = FIELD_CANVAS_LIMITS;
  const maxW = Math.max(1, Math.floor(limit.maxCanvasWidth / ratio));
  const maxH = Math.max(1, Math.floor(limit.maxCanvasHeight / ratio));
  const tiles = [];
  for (let y = 0; y < height; y += maxH) {
    const tileH = Math.min(maxH, height - y);
    const deviceH = Math.round(tileH * ratio);
    let x = 0;
    while (x < width) {
      let tileW = Math.min(maxW, width - x);
      let deviceW = Math.round(tileW * ratio);
      while (tileW > 1 && deviceW * deviceH > limit.maxCanvasPixels) {
        tileW -= 1;
        deviceW = Math.round(tileW * ratio);
      }
      if (!deviceCanvasFitsBudget(deviceW, deviceH)) return null;
      tiles.push({ x, y, w: tileW, h: tileH, deviceW, deviceH });
      x += tileW;
    }
  }
  return tiles;
}

/** Extra logical pixels drawn past each batch sprite so neighboring canvases overlap under the stage scale. */
export const TILE_EDGE_BLEED_PX = 1;

/**
 * Logical pixels of already-painted tile kept outside the host on each side of
 * a repeating axis. The host stays viewport-sized and clips. Camera and scroll
 * motion inside this margin is a canvas translate. A full extra tile does not
 * fit the water-map total, so the margin stays fixed and small.
 */
export const BACK_PHASE_MARGIN_PX = 32;

/** M7.1 single-canvas ceiling. A slide buffer that would pass it falls back to repainting. */
const BACK_SLIDE_MAX_LOCAL_PIXELS = 900_000;

/**
 * Grow a batch slice by `bleed` logical pixels on every side. The slice grid
 * itself stays abutted; only the canvas extends. Drop the pad when the padded
 * device canvas would pass the field budget.
 */
export function batchSliceSurface(tile, ratio, bleed = TILE_EDGE_BLEED_PX) {
  if (!tile || !Number.isFinite(ratio) || ratio <= 0) return null;
  const requested = Number.isInteger(bleed) && bleed > 0 ? bleed : 0;
  for (let pad = requested; pad >= 0; pad -= 1) {
    const deviceW = Math.round((tile.w + pad * 2) * ratio);
    const deviceH = Math.round((tile.h + pad * 2) * ratio);
    if (!deviceCanvasFitsBudget(deviceW, deviceH)) continue;
    return {
      pad,
      deviceW,
      deviceH,
      x: tile.x - pad,
      y: tile.y - pad,
      w: tile.w + pad * 2,
      h: tile.h + pad * 2,
    };
  }
  return null;
}

function paintBatchPlacement(context, bitmap, placement, item, originX, originY, bleed = 0) {
  const dest = placementDestRect(placement, item);
  const pad = Number.isInteger(bleed) && bleed > 0 ? bleed : 0;
  const localX = dest.x - originX - pad;
  const localY = dest.y - originY - pad;
  const destW = dest.w + pad * 2;
  const destH = dest.h + pad * 2;
  context.save();
  context.globalAlpha = placement.opacity / 255;
  if (placement.flip) {
    context.translate(localX + destW, localY);
    context.scale(-1, 1);
    context.drawImage(bitmap, item.source.x, item.source.y, item.source.w, item.source.h, 0, 0, destW, destH);
  } else {
    context.drawImage(
      bitmap,
      item.source.x,
      item.source.y,
      item.source.w,
      item.source.h,
      localX,
      localY,
      destW,
      destH,
    );
  }
  context.restore();
}

function backContentSignature(data) {
  if (data?.mode === "local-animation") {
    const { placementId, front, source, presentation, mode, frames } = data;
    return JSON.stringify({ placementId, front, source, presentation, mode, frames });
  }
  const { placementId, front, source, presentation, image, draw } = data;
  return JSON.stringify({ placementId, front, source, presentation, image, draw });
}

function backLayoutSignature(data) {
  const layout = data?.layout;
  if (layout && !layout.tileHorizontal && !layout.tileVertical) {
    // A new viewport centre moves the host only. Keep an untiled canvas
    // and its animation running when its own dimensions haven't changed.
    const { viewportWidth, viewportHeight, ...surface } = layout;
    return JSON.stringify(surface);
  }
  return JSON.stringify(layout ?? null);
}

function mapObjectContentSignature(validated) {
  const { placementId, mode, frames, source, provenance } = validated;
  return JSON.stringify({ placementId, mode, frames, source, provenance });
}

function mapObjectLayoutSignature(validated) {
  return JSON.stringify(validated.layout ?? null);
}

class SpikeElement extends SpikeHTMLElement {
  _sceneTime(now = performance.now()) {
    return this.closest?.("ms-viewport-frame")?.sceneTime?.(now) ?? now;
  }

  constructor() {
    super();
    this._context = null;
    this._data = undefined;
    this._attrsSeen = false;
    this._connected = false;
    this._scheduled = false;
    this._state = "pending";
    this._code = null;
    this._detail = "";
    this._paintCommits = 0;
    this._clearCommits = 0;
    this._resourceReads = 0;
    this._epoch = 0;
    this._lifetime = 0;
    this._desiredVisible = false;
    this._style = null;
    if (typeof this.attachShadow === "function") this._installShadow();
  }

  get _state() { return this._renderState; }
  set _state(value) {
    const changed = this._renderState !== value;
    this._renderState = value;
    if (changed && this.isConnected && typeof this.dispatchEvent === "function") {
      this.dispatchEvent(new Event("ms-render-progress", { bubbles: true, composed: true }));
    }
  }

  getRenderPreparation() {
    return { state: this._state, resources: collectRenderResources(this._data), error: this._detail };
  }

  cancelRenderPreparation({ suspend = false, token } = {}) {
    if (suspend) this._renderSuspension = token;
    this._epoch++;
    this._releaseSurface();
    this._abort?.abort(); this._abort = null;
    this._loadingData = null; this._loadingSignature = null;
    this._paintedData = null; this._paintedSignature = null;
  }

  retryRenderPreparation() { this._renderSuspension = null; this._applyInput(); }

  receiveRenderContext(context) {
    this._context = context ?? null;
  }

  receiveRenderData(data) {
    this._data = data;
    this._applyInput();
  }

  attributeChangedCallback(_name, oldValue, newValue) {
    this._attrsSeen = true;
    if (oldValue === newValue) return;
    this._scheduleApply();
  }

  connectedCallback() {
    this._connected = true;
    this._lifetime += 1;
    if (this._attrsSeen || this._data !== undefined) this._applyInput();
  }

  disconnectedCallback() {
    this._connected = false;
    this._epoch += 1;
    this._abort?.abort();
    this._abort = null;
    this._loadingSignature = null;
    const token = this._lifetime;
    queueMicrotask(() => {
      if (this.isConnected || token !== this._lifetime) return;
      this._releaseSurface();
      this._state = "pending";
      this._code = null;
      this._detail = "";
    });
  }

  diagnostics() {
    return Object.freeze({
      state: this._state,
      code: this._code,
      detail: this._detail,
      paintCommits: this._paintCommits,
      clearCommits: this._clearCommits,
      resourceReads: this._resourceReads,
      visible: this._desiredVisible,
    });
  }

  _scheduleApply() {
    if (this._scheduled) return;
    this._scheduled = true;
    this._flushInput ??= () => {
      this._scheduled = false;
      if (!this.isConnected) return;
      this._applyInput();
    };
    queueMicrotask(this._flushInput);
  }

  _failInput(result) {
    this._epoch += 1;
    this._abort?.abort();
    this._abort = null;
    this._loadingSignature = null;
    this._paintedSignature = null;
    this._state = "invalid";
    this._code = result.code;
    this._detail = `${result.path}: ${result.detail}`;
    this._desiredVisible = false;
    this._clearCanvas();
    this._writeHost(false);
  }

  _installShadow() {}

  _applyInput() {}

  _writeHost() {}

  _clearCanvas() {}

  _releaseSurface() {
    this._clearCanvas();
    this._paintedSignature = null;
    this._loadingSignature = null;
  }
}

const fieldFrames = createFieldFrames();

export class MsSceneView extends SpikeElement {
  _deferred = new Map();

  // Only repeat paints register here. Initial frames participate in admission.
  // Bounds are relative to the host's current placement, in logical pixels.
  deferPaint(node, host, bounds, resume) {
    if (!this._outside(host, bounds)) {
      this._deferred.delete(node);
      return false;
    }
    this._deferred.set(node, { host, bounds, resume });
    return true;
  }

  _outside(host, bounds) {
    const view = this.parentElement;
    if (view?.getScenePreparationStatus?.(this)?.state === "loading") return true;
    const width = Number(view?.getAttribute("data-viewport-width"));
    const height = Number(view?.getAttribute("data-viewport-height"));
    if (!(width > 0 && height > 0) || !host._box || !this._camera) return false;
    const x = host._box.worldX - this._camera.x;
    const y = host._box.worldY - this._camera.y;
    const margin = 32;
    return x + bounds.left > width + margin || y + bounds.top > height + margin
      || x + bounds.right < -margin || y + bounds.bottom < -margin;
  }

  forgetPaint(node) { this._deferred.delete(node); }

  refreshPaint(node) {
    const job = this._deferred.get(node);
    if (!job || this._outside(job.host, job.bounds)) return;
    this._deferred.delete(node);
    if (node.isConnected && job.host.parentElement === this) job.resume();
  }

  refreshPaints() {
    for (const node of this._deferred.keys()) this.refreshPaint(node);
  }

  disconnectedCallback() {
    this._deferred.clear();
    super.disconnectedCallback();
  }

  static get observedAttributes() {
    return ["camera-x", "camera-y", "visible"];
  }

  _installShadow() {
    const shadow = this.attachShadow({ mode: "open" });
    this._style = document.createElement("style");
    this._viewport = document.createElement("div");
    this._viewport.className = "viewport";
    this._plane = document.createElement("div");
    this._plane.className = "world-plane";
    const slot = document.createElement("slot");
    this._plane.append(slot);
    this._viewport.append(this._plane);
    shadow.append(this._style, this._viewport);
    this._style.textContent = HOST_STATIC_SCENE;
    this._writeHost(false);
  }

  _writeHost(shown) {
    this._desiredVisible = shown;
    const rule = hostStyleRule(this._style);
    if (!rule) return;
    assignStyleProperty(rule.style, "visibility", shown ? "" : "hidden");
  }

  _applyInput() {
    if (renderPreparationSuspended(this)) return;
    if (!this._style || !this._attrsSeen) return;
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return this._failInput(declared);
    const attrs = validateSceneAttrs(declared.value);
    if (!attrs.ok) return this._failInput(attrs);
    if (this._data === undefined) return;
    const data = validateSceneData(this._data);
    if (!data.ok) return this._failInput(data);
    if (this.isConnected && this._layerScene !== this._data) {
      this._layerScene = this._data;
      const crowded = this.getElementsByTagName('ms-mob').length >= 64;
      const css = crowded ? HOST_STATIC_SCENE + CROWD_LAYERS : HOST_STATIC_SCENE;
      if (this._style.textContent !== css) this._style.textContent = css;
    }
    const cameraX = snap(attrs.value.cameraX);
    const cameraY = snap(attrs.value.cameraY);
    // Inherited camera variables invalidate every slotted sprite on each step.
    // The projection already supplies the camera-relative Back placements.
    if (this._camera?.x !== cameraX || this._camera?.y !== cameraY) {
      this._plane.style.transform = `translate(${cssPx(-cameraX)}, ${cssPx(-cameraY)})`;
    }
    this._state = "ready";
    this._code = null;
    this._detail = "";
    this._writeHost(attrs.value.visible);
    this._camera = { x: cameraX, y: cameraY };
    this.refreshPaints();
  }
}

export class MsMapBatch extends SpikeElement {
  static get observedAttributes() {
    return ["stack-rank", "visible"];
  }

  constructor() {
    super();
    this._abort = null;
    this._paintedData = null;
    this._loadingData = null;
  }

  _failInput(result) {
    this._paintedData = null;
    this._loadingData = null;
    super._failInput(result);
  }

  _releaseSurface() {
    this._paintedData = null;
    this._loadingData = null;
    super._releaseSurface();
  }

  _installShadow() {
    const shadow = this.attachShadow({ mode: "open" });
    this._style = document.createElement("style");
    this._surfaces = [];
    this._canvas = document.createElement("canvas");
    this._canvas.setAttribute("aria-hidden", "true");
    this._surfaces.push(this._canvas);
    shadow.append(this._style, this._canvas);
    this._style.textContent = HOST_STATIC_BATCH;
    this._writeHost(false, { x: 0, y: 0, w: 0, h: 0, stackRank: 1 });
  }

  _syncSurfaces(count) {
    const shadow = this._style.getRootNode();
    while (this._surfaces.length < count) {
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      shadow.append(canvas);
      this._surfaces.push(canvas);
    }
    while (this._surfaces.length > count) this._surfaces.pop().remove();
    this._canvas = this._surfaces[0] ?? null;
  }

  _writeHost(shown, box = this._box) {
    this._desiredVisible = shown;
    this._box = box;
    if (!this._style || !box) return;
    writeHostPlacement(this._style, shown, box, "x", "y", true);
  }

  _clearCanvas() {
    for (const canvas of this._surfaces ?? []) {
      canvas.width = 0;
      canvas.height = 0;
    }
    this._clearCommits += 1;
  }

  _applyInput() {
    if (renderPreparationSuspended(this)) return;
    if (!this._canvas || !this._attrsSeen) return;
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return this._failInput(declared);
    const attrs = validateBatchAttrs(declared.value);
    if (!attrs.ok) return this._failInput(attrs);
    if (this._data === undefined) return;
    const source = this._data;
    if (this._state === "ready" && source === this._paintedData && this._box) {
      this._writeHost(attrs.value.visible, { ...this._box, stackRank: attrs.value.stackRank });
      return;
    }
    if (this._state === "loading" && source === this._loadingData && this._box) {
      this._writeHost(false, { ...this._box, stackRank: attrs.value.stackRank });
      return;
    }
    const data = validateBatchData(source);
    if (!data.ok) return this._failInput(data);
    const box = { ...data.value.bounds, stackRank: attrs.value.stackRank };
    this._writeHost(false, box);
    this._loadingData = source;
    this._epoch += 1;
    const epoch = this._epoch;
    this._abort?.abort();
    const controller = new AbortController();
    this._abort = controller;
    this._state = "loading";
    this._code = null;
    this._detail = "";
    this._clearCanvas();
    void this._paint(data.value, source, epoch, controller, attrs.value.visible);
  }

  async _paint(data, source, epoch, controller, visible) {
    const bitmaps = [];
    try {
      if (this._context?.resources?.resource === undefined) {
        throw Object.assign(new Error("missing resource client"), { code: "CONTENT_UNAVAILABLE" });
      }
      const decoded = new Map();
      for (const [pageId, page] of Object.entries(data.pages)) {
        this._resourceReads += 1;
        const bitmap = await borrowSharedBitmap(this._context.resources, page.resource, controller.signal, {
          width: page.width, height: page.height, mime: "image/png",
        });
        bitmaps.push(bitmap);
        if (epoch !== this._epoch) return;
        if (bitmap.width !== page.width || bitmap.height !== page.height) {
          throw Object.assign(new Error("decoded page size mismatch"), { code: "CONTENT_INVALID" });
        }
        decoded.set(pageId, bitmap);
      }
      const ratio = viewportPaintRatio(this);
      if (ratio === null) {
        this._failPaint(epoch, "RESOURCE_LIMIT", "device pixel ratio is outside the spike budget");
        return;
      }
      const tiles = batchCanvasTiles(data.bounds.w, data.bounds.h, ratio);
      if (!tiles) {
        this._failPaint(epoch, "RESOURCE_LIMIT", "device canvas budget exceeded");
        return;
      }
      const slices = tiles.map((tile) => {
        const surface = batchSliceSurface(tile, ratio);
        if (!surface) return null;
        const offscreen = document.createElement("canvas");
        offscreen.width = surface.deviceW;
        offscreen.height = surface.deviceH;
        const context = offscreen.getContext("2d");
        context.setTransform(ratio, 0, 0, ratio, surface.pad * ratio, surface.pad * ratio);
        context.imageSmoothingEnabled = false;
        const originX = data.bounds.x + tile.x;
        const originY = data.bounds.y + tile.y;
        for (const placement of data.placements) {
          const item = data.items[placement.sprite];
          paintBatchPlacement(context, decoded.get(item.page), placement, item, originX, originY, surface.pad);
        }
        return { surface, offscreen };
      });
      if (slices.some((slice) => slice === null)) {
        this._failPaint(epoch, "RESOURCE_LIMIT", "device canvas budget exceeded");
        return;
      }
      if (epoch !== this._epoch) return;
      this._syncSurfaces(slices.length);
      for (let index = 0; index < slices.length; index += 1) {
        const { surface, offscreen } = slices[index];
        const canvas = this._surfaces[index];
        canvas.width = surface.deviceW;
        canvas.height = surface.deviceH;
        canvas.style.left = cssPx(surface.x);
        canvas.style.top = cssPx(surface.y);
        canvas.style.width = cssPx(surface.w);
        canvas.style.height = cssPx(surface.h);
        const visible = canvas.getContext("2d");
        visible.imageSmoothingEnabled = false;
        visible.drawImage(offscreen, 0, 0);
      }
      this._paintCommits += 1;
      this._paintedData = source;
      this._loadingData = null;
      this._state = "ready";
      this._code = null;
      this._detail = "";
      const currentAttrs = validateBatchAttrs(readDeclaredAttrs(this).value ?? {});
      const shown = currentAttrs.ok ? currentAttrs.value.visible : visible;
      const stackRank = currentAttrs.ok ? currentAttrs.value.stackRank : this._box.stackRank;
      this._writeHost(shown, { ...data.bounds, stackRank });
    } catch (error) {
      if (epoch !== this._epoch || !this.isConnected) return;
      const code = failureCode(error);
      if (code === "STALE_RENDER_RESULT") return;
      this._failPaint(epoch, code, error?.message ?? code);
    } finally {
      for (const bitmap of bitmaps) releaseSharedBitmap(bitmap);
      if (this._abort === controller) this._abort = null;
    }
  }

  _failPaint(epoch, code, detail) {
    if (epoch !== this._epoch) return;
    this._paintedData = null;
    this._loadingData = null;
    this._state = code === "INPUT_INVALID" || code === "DEPTH_PLAN_INVALID" ? "invalid" : "failed";
    this._code = code;
    this._detail = detail;
    this._clearCanvas();
    this._writeHost(false, this._box);
  }
}

function repeatPhase(anchor, step) {
  const mod = ((anchor % step) + step) % step;
  return mod === 0 ? 0 : mod - step;
}

function originPhase(origin, step) {
  if (!(step > 0)) return 0;
  return -(((origin % step) + step) % step);
}

function backTileStep(layout, axis) {
  if (!layout) return 0;
  if (axis === "x") {
    if (!layout.tileHorizontal) return 0;
    const step = layout.tileStepX > 0 ? layout.tileStepX : layout.frameWidth;
    return step > 0 ? step : 0;
  }
  if (!layout.tileVertical) return 0;
  const step = layout.tileStepY > 0 ? layout.tileStepY : layout.frameHeight;
  return step > 0 ? step : 0;
}

function backAxisSlides(layout, axis) {
  if (!layout) return false;
  const kind = layout.kind;
  if (axis === "x") {
    if (!layout.tileHorizontal) return false;
    if (layout.scroll && (kind === "scroll-horizontal" || kind === "scroll-horizontal-both")) return true;
    return Number.isInteger(layout.parallaxRx) && layout.parallaxRx !== 0;
  }
  if (!layout.tileVertical) return false;
  if (layout.scroll && (kind === "scroll-vertical" || kind === "scroll-vertical-both")) return true;
  return Number.isInteger(layout.parallaxRy) && layout.parallaxRy !== 0;
}

/**
 * Repeating backs whose anchor moves get a short margin and slide that bitmap.
 * A full extra tile on the 1028×720 water map adds about 2M pixels, and the
 * M7.1 total only has about 0.7M of slack, so the margin is 32px per side.
 * Axes that do not move, and canvases that would pass 900k or the field
 * device budget, stay on the viewport surface and repaint.
 */
export function chooseBackCanvas(layout, fallbackW, fallbackH, ratio) {
  const baseW = layout?.canvasWidth ?? fallbackW;
  const baseH = layout?.canvasHeight ?? fallbackH;
  const base = chooseFieldCanvas(baseW, baseH, ratio);
  if (!base) return null;
  const marginX = backAxisSlides(layout, "x") ? BACK_PHASE_MARGIN_PX : 0;
  const marginY = backAxisSlides(layout, "y") ? BACK_PHASE_MARGIN_PX : 0;
  const w = baseW + marginX * 2;
  const h = baseH + marginY * 2;
  // Never reduce the base resolution just to keep optional scroll margins.
  if ((marginX || marginY) && w * h <= BACK_SLIDE_MAX_LOCAL_PIXELS) {
    const padded = chooseFieldCanvas(w, h, base.ratio);
    if (padded?.ratio === base.ratio) return { ...padded, externalPhase: true, marginX, marginY };
  }
  return { ...base, externalPhase: false, marginX: 0, marginY: 0 };
}

export function paintBackTiles(context, bitmap, image, layout, draw, offset = [0, 0], scrollOffsetX = 0, screenAnchorX = null, surface = null, screenAnchorY = null, slide = null) {
  const source = image?.source ?? {
    x: 0,
    y: 0,
    w: layout?.frameWidth ?? image?.pageWidth ?? 0,
    h: layout?.frameHeight ?? image?.pageHeight ?? 0,
  };
  if (!layout) {
    context.clearRect(0, 0, source.w, source.h);
    const opacity = Number.isInteger(draw?.opacity) ? draw.opacity : 255;
    context.globalAlpha = opacity / 255;
    if (draw?.flip) {
      context.save();
      context.translate(source.w, 0);
      context.scale(-1, 1);
      context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
      context.restore();
    } else {
      context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
    }
    context.globalAlpha = 1;
    return;
  }
  const frameW = layout.frameWidth;
  const frameH = layout.frameHeight;
  const marginX = Number.isInteger(slide?.x) && slide.x > 0 ? slide.x : 0;
  const marginY = Number.isInteger(slide?.y) && slide.y > 0 ? slide.y : 0;
  const canvasW = (surface?.w ?? layout.canvasWidth) + (surface ? 0 : marginX * 2);
  const canvasH = (surface?.h ?? layout.canvasHeight) + (surface ? 0 : marginY * 2);
  const stepX = layout.tileStepX > 0 ? layout.tileStepX : frameW;
  const stepY = layout.tileStepY > 0 ? layout.tileStepY : frameH;
  context.clearRect(0, 0, canvasW, canvasH);
  const opacity = Number.isInteger(draw?.opacity) ? draw.opacity : 255;
  context.globalAlpha = opacity / 255;
  const originX = Number.isFinite(layout.tileOriginX) ? layout.tileOriginX : 0;
  const originY = Number.isFinite(layout.tileOriginY) ? layout.tileOriginY : 0;
  const horiz = Boolean(layout.tileHorizontal);
  const vert = Boolean(layout.tileVertical);
  const phaseX = surface
    ? 0
    : (Number.isFinite(screenAnchorX)
      ? repeatPhase(screenAnchorX, stepX)
      : originPhase(originX + scrollOffsetX, stepX));
  const phaseY = surface
    ? 0
    : (Number.isFinite(screenAnchorY)
      ? repeatPhase(screenAnchorY, stepY)
      : originPhase(originY, stepY));
  const yEnd = vert ? (surface ? canvasH : canvasH + stepY) : frameH;
  const xEnd = horiz ? (surface ? canvasW : canvasW + stepX) : frameW;
  const yStep = vert ? stepY : frameH;
  const xStep = horiz ? stepX : frameW;
  let startX = horiz ? phaseX : 0;
  let startY = vert ? phaseY : 0;
  if (horiz && xStep > 0) {
    while (startX + marginX > 0 || startX - xStep + marginX + frameW > 0) startX -= xStep;
  }
  if (vert && yStep > 0) {
    while (startY + marginY > 0 || startY - yStep + marginY + frameH > 0) startY -= yStep;
  }
  const [offsetX, offsetY] = offset;
  // These copies share one canvas. Stretching them double-composites translucent
  // edges; only the authored period (including canvas scale) may overlap.
  const drawW = source.w;
  const drawH = source.h;
  for (let y = startY; y < yEnd; y += yStep) {
    for (let x = startX; x < xEnd; x += xStep) {
      const drawX = x + offsetX + marginX;
      const drawY = y + offsetY + marginY;
      if (draw?.flip) {
        context.save();
        context.translate(drawX + drawW, drawY);
        context.scale(-1, 1);
        context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, drawW, drawH);
        context.restore();
      } else {
        context.drawImage(bitmap, source.x, source.y, source.w, source.h, drawX, drawY, drawW, drawH);
      }
    }
  }
  context.globalAlpha = 1;
}

function mapObjectCycleDurationMs(frames) {
  if (!Array.isArray(frames) || frames.length <= 1) return 0;
  let sum = 0;
  for (const frame of frames) {
    const delay = Number(frame?.delay ?? 0);
    if (Number.isFinite(delay) && delay > 0) sum += delay;
  }
  return sum;
}

function clipDelayMs(frame) {
  const delay = Number(frame?.delay ?? 0);
  return Number.isFinite(delay) && delay > 0 ? delay : 0;
}

function clipDurationMs(frames) {
  let sum = 0;
  for (const frame of frames ?? []) sum += clipDelayMs(frame);
  return sum;
}

function clipFrameIndex(frames, elapsedMs, loop) {
  const duration = clipDurationMs(frames);
  if (duration <= 0) return 0;
  let cursor = loop ? elapsedMs % duration : Math.min(elapsedMs, Math.max(0, duration - 1));
  for (let index = 0; index < frames.length; index += 1) {
    const delay = clipDelayMs(frames[index]);
    if (delay <= 0) continue;
    if (cursor < delay) return index;
    cursor -= delay;
  }
  return Math.max(0, frames.length - 1);
}

function mapObjectFrameIndex(frames, elapsedMs) {
  const duration = mapObjectCycleDurationMs(frames);
  if (duration <= 0) return 0;
  let cursor = elapsedMs % duration;
  for (let index = 0; index < frames.length; index += 1) {
    const delay = Number(frames[index]?.delay ?? 0);
    if (!Number.isFinite(delay) || delay <= 0) continue;
    if (cursor < delay) return index;
    cursor -= delay;
  }
  return frames.length - 1;
}

function mapObjectFramesToDecode(validated) {
  const frames = validated?.frames ?? [];
  if (validated?.mode === "reactor" || validated?.layout || mapObjectCycleDurationMs(frames) > 0) return frames;
  return frames.slice(0, 1);
}

// Validated frame lists are immutable. Cache dimensions only, never a canvas
// or bitmap. Recheck the viewport ratio and device budget on every paint.
const objectAnimationBounds = new WeakMap();
function animationBounds(frames) {
  if (objectAnimationBounds.has(frames)) return objectAnimationBounds.get(frames);
  let w = 0, h = 0, largest = 0;
  for (const { image } of frames) {
    w = Math.max(w, image.source.w);
    h = Math.max(h, image.source.h);
    largest = Math.max(largest, image.source.w * image.source.h);
  }
  // Cap padding at 25% above the largest individual frame. Combining the
  // width of a panorama with the height of a tall sprite can be expensive.
  const bounds = w * h <= largest * 1.25 && mapObjectCycleDurationMs(frames) > 0 ? { w, h } : null;
  objectAnimationBounds.set(frames, bounds);
  return bounds;
}

export function paintMapObjectFrame(context, bitmap, image, draw, layout, scrollOffsetX = 0, camera = { x: 0, y: 0 }, elapsedMs = 0, surface = image.source) {
  const source = image.source;
  if (layout?.flowMotion) {
    context.clearRect(0, 0, layout.canvasWidth, layout.canvasHeight);
    context.globalAlpha = draw.opacity / 255;
    for (const copy of objFlowCopies(layout, { width: source.w, height: source.h, origin: draw.origin, flip: draw.flip }, camera.x, camera.y, elapsedMs)) {
      if (draw.flip) {
        context.save(); context.translate(copy.x + source.w, copy.y); context.scale(-1, 1);
        context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h); context.restore();
      } else context.drawImage(bitmap, source.x, source.y, source.w, source.h, copy.x, copy.y, source.w, source.h);
    }
    context.globalAlpha = 1;
    return;
  }
  const frameW = layout?.frameWidth ?? source.w;
  const frameH = layout?.frameHeight ?? source.h;
  if (!layout) {
    // The previous pose can extend beyond the current sprite on either axis.
    context.clearRect(0, 0, surface.w, surface.h);
    const opacity = Number.isInteger(draw?.opacity) ? draw.opacity : 255;
    context.globalAlpha = opacity / 255;
    if (draw?.flip) {
      context.save();
      context.translate(source.w, 0);
      context.scale(-1, 1);
      context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
      context.restore();
    } else {
      context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
    }
    context.globalAlpha = 1;
    return;
  }
  const canvasW = layout.canvasWidth;
  const canvasH = layout.canvasHeight;
  const stepX = layout.tileStepX > 0 ? layout.tileStepX : frameW;
  const stepY = layout.tileStepY > 0 ? layout.tileStepY : frameH;
  context.clearRect(0, 0, canvasW, canvasH);
  const opacity = Number.isInteger(draw?.opacity) ? draw.opacity : 255;
  context.globalAlpha = opacity / 255;
  const originX = Number.isFinite(layout.tileOriginX) ? layout.tileOriginX : 0;
  const originY = Number.isFinite(layout.tileOriginY) ? layout.tileOriginY : 0;
  const anchorOffsetX = Number.isFinite(layout.anchorOffsetX) ? layout.anchorOffsetX : 0;
  const anchorOffsetY = Number.isFinite(layout.anchorOffsetY) ? layout.anchorOffsetY : 0;
  const phaseX = -((((originX + scrollOffsetX) % stepX) + stepX) % stepX);
  const phaseY = -(((originY % stepY) + stepY) % stepY);
  const horiz = Boolean(layout.tileHorizontal);
  const vert = Boolean(layout.tileVertical);
  const yEnd = vert ? canvasH + stepY : frameH;
  const xEnd = horiz ? canvasW + stepX : frameW;
  const yStep = vert ? stepY : frameH;
  const xStep = horiz ? stepX : frameW;
  for (let y = vert ? phaseY : 0; y < yEnd; y += yStep) {
    for (let x = horiz ? phaseX : 0; x < xEnd; x += xStep) {
      const drawX = x + anchorOffsetX - (draw?.flip ? source.w - draw.origin[0] : draw.origin[0]);
      const drawY = y + anchorOffsetY - draw.origin[1];
      if (draw?.flip) {
        context.save();
        context.translate(drawX + source.w, drawY);
        context.scale(-1, 1);
        context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
        context.restore();
      } else {
        context.drawImage(bitmap, source.x, source.y, source.w, source.h, drawX, drawY, source.w, source.h);
      }
    }
  }
  context.globalAlpha = 1;
}

export class MsMapBack extends SpikeElement {
  static get observedAttributes() {
    return ["stack-rank", "visible", "view-x", "view-y"];
  }

  constructor() {
    super();
    this._abort = null;
    this._paintedSignature = null;
    this._paintedData = null;
    this._loadingSignature = null;
    this._sourceBitmap = null;
    this._frameBitmaps = [];
    this._validated = null;
    this._displayFrame = 0;
    this._presentationStart = 0;
    this._animFrame = null;
    this._scrollOffsetX = 0;
    this._scrollLastTs = null;
    this._scrollPixel = 0;
    this._animationPaints = 0;
    this._contentSignature = null;
    this._layoutSignature = null;
    this._externalPhase = false;
    this._marginX = 0;
    this._marginY = 0;
    this._phaseTransform = "";
    this._canvasCssW = 0;
    this._canvasCssH = 0;
    this._paintRatioObserver = null;
    this._paintRatioFrame = null;
  }

  connectedCallback() {
    super.connectedCallback();
    this._watchPaintRatio();
  }

  disconnectedCallback() {
    this._paintRatioObserver?.disconnect();
    this._paintRatioObserver = null;
    this._paintRatioFrame = null;
    super.disconnectedCallback();
  }

  _watchPaintRatio() {
    const frame = this.closest?.("ms-viewport-frame");
    if (!frame || frame === this._paintRatioFrame || typeof ResizeObserver !== "function") return;
    this._paintRatioObserver?.disconnect();
    this._paintRatioFrame = frame;
    this._paintRatioObserver = new ResizeObserver(() => {
      if (this._state === "ready") this._redrawBack(false);
    });
    this._paintRatioObserver.observe(frame);
  }

  diagnostics() {
    return Object.freeze({
      ...super.diagnostics(),
      animationPaints: this._animationPaints,
    });
  }

  _stopAnim() {
    if (this._animFrame !== null) {
      fieldFrames.cancel(this._animFrame);
      this._animFrame = null;
    }
    this._scrollLastTs = null;
  }

  _releaseBitmaps() {
    releaseSharedBitmap(this._sourceBitmap);
    this._sourceBitmap = null;
    for (const bitmap of this._frameBitmaps) releaseSharedBitmap(bitmap);
    this._frameBitmaps = [];
  }

  _hasLastGoodPaint() {
    if (this._paintCommits <= 0 || this._contentSignature === null) return false;
    if (this._validated?.mode === "local-animation") return this._frameBitmaps.length > 0;
    return this._sourceBitmap !== null;
  }

  _failInput(result) {
    this._stopAnim();
    this._releaseBitmaps();
    this._validated = null;
    this._paintedData = null;
    super._failInput(result);
  }

  _releaseSurface() {
    this._stopAnim();
    this._releaseBitmaps();
    this._validated = null;
    this._displayFrame = 0;
    this._scrollOffsetX = 0;
    this._scrollPixel = 0;
    super._releaseSurface();
  }

  _hostBox(attrs, validated) {
    const layout = validated.layout;
    if (layout) {
      return {
        viewX: attrs.viewX,
        viewY: attrs.viewY,
        stackRank: attrs.stackRank,
        w: layout.canvasWidth,
        h: layout.canvasHeight,
      };
    }
    const frame = validated.mode === "local-animation"
      ? validated.frames[0]
      : { image: validated.image };
    const image = frame.image;
    return {
      viewX: attrs.viewX,
      viewY: attrs.viewY,
      stackRank: attrs.stackRank,
      w: image.pageWidth,
      h: image.pageHeight,
    };
  }

  _installShadow() {
    const shadow = this.attachShadow({ mode: "open" });
    this._style = document.createElement("style");
    this._canvas = document.createElement("canvas");
    this._canvas.setAttribute("aria-hidden", "true");
    shadow.append(this._style, this._canvas);
    this._style.textContent = HOST_STATIC_BACK;
    this._writeHost(false, { viewX: 0, viewY: 0, stackRank: 1, w: 0, h: 0 });
  }

  _writeHost(shown, box = this._box) {
    this._desiredVisible = shown;
    this._box = box;
    if (!this._style || !box) return;
    writeHostPlacement(this._style, shown, box, "viewX", "viewY", true);
  }

  _clearCanvas() {
    if (!this._canvas) return;
    this._canvas.width = 0;
    this._canvas.height = 0;
    this._canvas.style.transform = "";
    this._phaseTransform = "";
    this._externalPhase = false;
    this._marginX = 0;
    this._marginY = 0;
    this._clearCommits += 1;
  }

  _sizeBackCanvas(layout, fallbackW, fallbackH, ratio) {
    const chosen = chooseBackCanvas(layout, fallbackW, fallbackH, ratio);
    if (!chosen) return false;
    this._externalPhase = chosen.externalPhase;
    this._marginX = chosen.marginX;
    this._marginY = chosen.marginY;
    this._canvasCssW = chosen.w;
    this._canvasCssH = chosen.h;
    this._canvas.width = chosen.deviceW;
    this._canvas.height = chosen.deviceH;
    this._canvas.style.width = cssPx(chosen.w);
    this._canvas.style.height = cssPx(chosen.h);
    return true;
  }

  _applyInput() {
    if (renderPreparationSuspended(this)) return;
    if (!this._canvas || !this._attrsSeen) return;
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return this._failInput(declared);
    const attrs = validateBackAttrs(declared.value);
    if (!attrs.ok) return this._failInput(attrs);
    if (this._data === undefined) return;
    if (this._state === "ready" && this._data === this._paintedData && this._validated && this._hasLastGoodPaint()) {
      const box = this._hostBox(attrs.value, this._validated);
      this._writeHost(attrs.value.visible, box);
      this._syncAnimLoop();
      this._followBackPhase();
      return;
    }
    const data = validateBackData(this._data);
    if (!data.ok) return this._failInput(data);
    const validated = data.value;
    const contentSignature = backContentSignature(this._data);
    const layoutSignature = backLayoutSignature(this._data);
    const box = this._hostBox(attrs.value, validated);
    const hasLastGood = this._hasLastGoodPaint();
    if (hasLastGood && contentSignature === this._paintedSignature && this._state === "ready") {
      this._paintedData = this._data;
      if (layoutSignature !== this._layoutSignature) {
        this._relayoutViewportSurface(attrs.value.visible, box, validated);
        this._contentSignature = contentSignature;
        this._layoutSignature = layoutSignature;
        return;
      }
      this._validated = validated;
      this._writeHost(attrs.value.visible, box);
      this._syncAnimLoop();
      this._followBackPhase();
      return;
    }
    if (contentSignature === this._loadingSignature) return;
    this._stopAnim();
    if (!hasLastGood) this._writeHost(false, box);
    this._loadingSignature = contentSignature;
    this._epoch += 1;
    const epoch = this._epoch;
    this._abort?.abort();
    const controller = new AbortController();
    this._abort = controller;
    this._state = "loading";
    this._code = null;
    this._detail = "";
    if (!hasLastGood) {
      this._releaseBitmaps();
      this._clearCanvas();
    }
    if (validated.mode === "local-animation") {
      void this._loadFrames(validated, contentSignature, epoch, controller, attrs.value.visible, box);
      return;
    }
    void this._paintStatic(validated, contentSignature, epoch, controller, attrs.value.visible, box);
  }

  _relayoutViewportSurface(visible, box, validated) {
    const layout = validated.layout;
    const hasBitmap = validated.mode === "local-animation"
      ? this._frameBitmaps.length > 0
      : this._sourceBitmap !== null;
    if (!this._canvas || !hasBitmap) return;
    const ratio = viewportPaintRatio(this);
    if (ratio === null) {
      this._failInput({ code: "RESOURCE_LIMIT", path: "canvas", detail: "device pixel ratio is outside the field budget" });
      return;
    }
    const frame = validated.mode === "local-animation"
      ? validated.frames[this._displayFrame] ?? validated.frames[0]
      : { image: validated.image, draw: validated.draw };
    if (!this._sizeBackCanvas(layout, frame.image.pageWidth, frame.image.pageHeight, ratio)) {
      this._failInput({ code: "RESOURCE_LIMIT", path: "canvas", detail: "Back canvas budget exceeded" });
      return;
    }
    // The running callback closes over layout/draw. Restart it so the next
    // animation paint cannot restore stale viewport geometry after relayout.
    this._stopAnim();
    this._validated = validated;
    this._redrawBack(false);
    this._writeHost(visible, box);
    this._syncAnimLoop();
  }

  _currentFrame() {
    if (this._validated?.mode === "local-animation") {
      return this._validated.frames[this._displayFrame] ?? this._validated.frames[0];
    }
    return {
      image: this._validated?.image ?? this._data?.image,
      draw: this._validated?.draw ?? this._data?.draw,
    };
  }

  _currentBitmap() {
    if (this._validated?.mode === "local-animation") {
      return this._frameBitmaps[this._displayFrame] ?? this._frameBitmaps[0];
    }
    return this._sourceBitmap;
  }

  _horizontalAnchor() {
    const layout = this._validated?.layout ?? this._data?.layout ?? null;
    const cameraX = Number(this.getAttribute("view-x"));
    return horizontalScreenAnchor(layout, cameraX, Math.trunc(this._scrollOffsetX));
  }

  _verticalAnchor() {
    const layout = this._validated?.layout ?? this._data?.layout ?? null;
    const cameraY = Number(this.getAttribute("view-y"));
    return verticalScreenAnchor(layout, cameraY, Math.trunc(this._scrollOffsetX));
  }

  /**
   * The host stays pinned by view-x/view-y. The world plane already translates
   * by the camera, so the tile phase is only a canvas translate inside the
   * clipped host. Both axes follow the screen anchor. Rate -100 keeps the
   * authored edge on the map, including a vertical repeat.
   */
  _anchorDelta(next, painted) {
    if (!Number.isFinite(next) || !Number.isFinite(painted)) return 0;
    return next - painted;
  }

  _syncBackPhase() {
    if (!this._canvas) return;
    if (!this._externalPhase) {
      if (this._phaseTransform !== "") {
        this._canvas.style.transform = "";
        this._phaseTransform = "";
      }
      return;
    }
    const dx = this._anchorDelta(this._horizontalAnchor(), this._paintedAnchorX);
    const dy = this._anchorDelta(this._verticalAnchor(), this._paintedAnchorY);
    const next = `translate(${cssPx(-this._marginX + dx)}, ${cssPx(-this._marginY + dy)})`;
    if (this._phaseTransform === next) return;
    this._canvas.style.transform = next;
    this._phaseTransform = next;
  }

  _phaseWithinMargin() {
    const dx = Math.abs(this._anchorDelta(this._horizontalAnchor(), this._paintedAnchorX));
    const dy = Math.abs(this._anchorDelta(this._verticalAnchor(), this._paintedAnchorY));
    return dx <= this._marginX && dy <= this._marginY;
  }

  _followBackPhase() {
    if (this._externalPhase) {
      if (this._phaseWithinMargin()) this._syncBackPhase();
      else this._redrawBack(false);
      return;
    }
    if (this._horizontalAnchor() !== this._paintedAnchorX
      || this._verticalAnchor() !== this._paintedAnchorY) this._redrawBack(false);
  }

  _redrawBack(countCommit = true) {
    const bitmap = this._currentBitmap();
    if (!this._canvas || !bitmap) return;
    const ratio = viewportPaintRatio(this);
    if (ratio === null) return;
    const frame = this._currentFrame();
    const layout = this._validated?.layout ?? this._data?.layout ?? null;
    const pageW = frame.image?.pageWidth ?? frame.image?.source?.w ?? 0;
    const pageH = frame.image?.pageHeight ?? frame.image?.source?.h ?? 0;
    const chosen = chooseBackCanvas(layout, pageW, pageH, ratio);
    if (!chosen) return;
    if (this._canvas.width !== chosen.deviceW || this._canvas.height !== chosen.deviceH
      || this._canvasCssW !== chosen.w || this._canvasCssH !== chosen.h
      || this._marginX !== chosen.marginX || this._marginY !== chosen.marginY) {
      this._sizeBackCanvas(layout, pageW, pageH, ratio);
    }
    const context = this._canvas.getContext("2d");
    context.setTransform(chosen.ratio, 0, 0, chosen.ratio, 0, 0);
    context.imageSmoothingEnabled = false;
    const anchor = this._horizontalAnchor();
    const anchorY = this._verticalAnchor();
    this._paintedAnchorX = anchor;
    this._paintedAnchorY = anchorY;
    const slide = this._externalPhase
      ? { x: this._marginX, y: this._marginY }
      : null;
    paintBackTiles(
      context,
      bitmap,
      frame.image,
      layout,
      frame.draw,
      frame.offset,
      anchor === null ? this._scrollOffsetX : 0,
      anchor,
      null,
      anchorY,
      slide,
    );
    this._syncBackPhase();
    if (countCommit) this._paintCommits += 1;
  }

  _syncAnimLoop() {
    const validated = this._validated;
    const layout = validated?.layout;
    const scroll = layout?.scroll?.pixelsPerMs;
    const animate = validated?.mode === "local-animation"
      && (validated.frames?.length ?? 0) > 1
      && mapObjectCycleDurationMs(validated.frames) > 0;
    if (!scroll && !animate) {
      this._stopAnim();
      return;
    }
    if (this._animFrame !== null) return;
    const tick = (ts) => {
      ts = this._sceneTime(ts);
      if (!this.isConnected || this._state !== "ready") {
        this._stopAnim();
        return;
      }
      let dirty = false;
      let advanced = false;
      if (scroll) {
        {
          this._scrollOffsetX = referenceMotionOffset(scroll, Math.max(0, ts - this._presentationStart));
          const pixel = Math.trunc(this._scrollOffsetX);
          if (pixel !== this._scrollPixel) {
            this._scrollPixel = pixel;
            this._followBackPhase();
            advanced = true;
          }
        }
        this._scrollLastTs = ts;
      }
      if (animate) {
        const elapsed = ts - this._presentationStart;
        const nextFrame = mapObjectFrameIndex(validated.frames, elapsed);
        if (nextFrame !== this._displayFrame) {
          this._displayFrame = nextFrame;
          const declared = readDeclaredAttrs(this);
          if (declared.ok) {
            const attrs = validateBackAttrs(declared.value);
            if (attrs.ok) {
              this._writeHost(attrs.value.visible, this._hostBox(attrs.value, validated));
            }
          }
          dirty = true;
          advanced = true;
        }
      }
      if (dirty) this._redrawBack(false);
      if (advanced) this._animationPaints += 1;
      this._animFrame = fieldFrames.request(tick);
    };
    this._animFrame = fieldFrames.request(tick);
  }

  async _loadFrames(validated, signature, epoch, controller, visible, box) {
    const ratio = viewportPaintRatio(this);
    const bitmaps = [];
    let pendingBitmap = null;
    let adopted = false;
    try {
      if (this._context?.resources?.resource === undefined) {
        throw Object.assign(new Error("missing resource client"), { code: "CONTENT_UNAVAILABLE" });
      }
      if (ratio === null) {
        throw Object.assign(new Error("device pixel ratio is outside the field budget"), { code: "RESOURCE_LIMIT" });
      }
      for (const frame of validated.frames) {
        if (epoch !== this._epoch) return;
        this._resourceReads += 1;
        const image = frame.image;
        pendingBitmap = await borrowSharedBitmap(this._context.resources, image.resource, controller.signal, {
          width: image.pageWidth, height: image.pageHeight, mime: "image/png",
        });
        if (epoch !== this._epoch) return;
        if (pendingBitmap.width !== image.pageWidth || pendingBitmap.height !== image.pageHeight) {
          throw Object.assign(new Error("decoded Back dimensions do not match the declared resource page"), { code: "CONTENT_INVALID" });
        }
        bitmaps.push(pendingBitmap);
        pendingBitmap = null;
      }
      if (epoch !== this._epoch || !this.isConnected) return;
      const declared = readDeclaredAttrs(this);
      if (!declared.ok) return this._failInput(declared);
      const attrs = validateBackAttrs(declared.value);
      if (!attrs.ok) return this._failInput(attrs);
      const latest = validateBackData(this._data);
      if (!latest.ok) return this._failInput(latest);
      if (backContentSignature(this._data) !== signature) return;
      validated = latest.value;
      visible = attrs.value.visible;
      box = this._hostBox(attrs.value, validated);
      const layout = validated.layout;
      const frame = validated.frames[0];
      if (!this._sizeBackCanvas(layout, frame.image.pageWidth, frame.image.pageHeight, ratio)) {
        throw Object.assign(new Error("Back canvas budget exceeded"), { code: "RESOURCE_LIMIT" });
      }
      this._releaseBitmaps();
      this._frameBitmaps = bitmaps;
      adopted = true;
      this._validated = validated;
      this._displayFrame = 0;
      this._presentationStart = this._sceneTime();
      this._scrollOffsetX = 0;
      this._scrollPixel = 0;
      this._redrawBack();
      this._paintedSignature = signature;
      this._paintedData = this._data;
      this._contentSignature = backContentSignature(this._data);
      this._layoutSignature = backLayoutSignature(this._data);
      this._loadingSignature = null;
      this._state = "ready";
      this._writeHost(visible, box);
      this._syncAnimLoop();
    } catch (error) {
      if (epoch !== this._epoch || !this.isConnected) return;
      const code = failureCode(error);
      if (code === "STALE_RENDER_RESULT") return;
      this._failPaint(epoch, code, error?.message ?? code);
    } finally {
      releaseSharedBitmap(pendingBitmap);
      if (!adopted) {
        for (const bitmap of bitmaps) releaseSharedBitmap(bitmap);
      }
      if (this._abort === controller) this._abort = null;
    }
  }

  async _paintStatic(validated, signature, epoch, controller, visible, box) {
    const image = validated.image;
    let bitmap;
    try {
      if (this._context?.resources?.resource === undefined) {
        throw Object.assign(new Error("missing resource client"), { code: "CONTENT_UNAVAILABLE" });
      }
      this._resourceReads += 1;
      bitmap = await borrowSharedBitmap(this._context.resources, image.resource, controller.signal, {
        width: image.pageWidth, height: image.pageHeight, mime: "image/png",
      });
      if (epoch !== this._epoch || !this.isConnected) return;
      if (bitmap.width !== image.pageWidth || bitmap.height !== image.pageHeight) {
        throw Object.assign(new Error("decoded Back dimensions do not match the declared resource page"), { code: "CONTENT_INVALID" });
      }
      const declared = readDeclaredAttrs(this);
      if (!declared.ok) return this._failInput(declared);
      const attrs = validateBackAttrs(declared.value);
      if (!attrs.ok) return this._failInput(attrs);
      const latest = validateBackData(this._data);
      if (!latest.ok) return this._failInput(latest);
      if (backContentSignature(this._data) !== signature) return;
      const ratio = viewportPaintRatio(this);
      if (ratio === null) return this._failInput({ code: "RESOURCE_LIMIT", path: "canvas", detail: "device pixel ratio is outside the field budget" });
      validated = latest.value;
      const layout = validated.layout;
      const latestBox = this._hostBox(attrs.value, validated);
      if (epoch !== this._epoch || !this.isConnected) return;
      if (!this._sizeBackCanvas(layout, validated.image.pageWidth, validated.image.pageHeight, ratio)) {
        return this._failInput({ code: "RESOURCE_LIMIT", path: "canvas", detail: "Back canvas budget exceeded" });
      }
      this._releaseBitmaps();
      this._sourceBitmap = bitmap;
      bitmap = null;
      this._validated = validated;
      this._presentationStart = this._sceneTime();
      this._scrollOffsetX = 0;
      this._scrollPixel = 0;
      this._redrawBack();
      this._paintedSignature = signature;
      this._paintedData = this._data;
      this._contentSignature = backContentSignature(this._data);
      this._layoutSignature = backLayoutSignature(this._data);
      this._loadingSignature = null;
      this._state = "ready";
      this._writeHost(attrs.value.visible, latestBox);
      this._syncAnimLoop();
    } catch (error) {
      if (epoch !== this._epoch || !this.isConnected) return;
      const code = failureCode(error);
      if (code === "STALE_RENDER_RESULT") return;
      this._failPaint(epoch, code, error?.message ?? code);
    } finally {
      releaseSharedBitmap(bitmap);
      if (this._abort === controller) this._abort = null;
    }
  }

  _failPaint(epoch, code, detail) {
    if (epoch !== this._epoch) return;
    this._loadingSignature = null;
    const hasLastGood = this._hasLastGoodPaint();
    this._state = code === "INPUT_INVALID" || code === "DEPTH_PLAN_INVALID" ? "invalid" : "failed";
    this._code = code;
    this._detail = detail;
    if (!hasLastGood) {
      this._paintedSignature = null;
      this._paintedData = null;
      this._clearCanvas();
      this._writeHost(false, this._box ?? { viewX: 0, viewY: 0, stackRank: 1, w: 0, h: 0 });
      return;
    }
    this._writeHost(this._desiredVisible, this._box);
  }
}

function standaloneHostBox(attrs, image, draw) {
  const [originX, originY] = draw.origin;
  const { w, h } = image.source;
  const worldX = draw.flip ? attrs.worldX - (w - originX) : attrs.worldX - originX;
  const worldY = attrs.worldY - originY;
  return { worldX, worldY, stackRank: attrs.stackRank, w, h };
}

/** Shared static first-frame hosts for adapter standalone paint units. */
class MsStandalonePaintUnit extends SpikeElement {
  static get observedAttributes() {
    return ["world-x", "world-y", "stack-rank", "visible"];
  }

  constructor() {
    super();
    this._abort = null;
    this._paintedSignature = null;
    this._loadingSignature = null;
  }

  _installShadow() {
    const shadow = this.attachShadow({ mode: "open" });
    this._style = document.createElement("style");
    this._canvas = document.createElement("canvas");
    this._canvas.setAttribute("aria-hidden", "true");
    shadow.append(this._style, this._canvas);
    this._style.textContent = HOST_STATIC_CANVAS;
    this._writeHost(false, { worldX: 0, worldY: 0, stackRank: 1, w: 0, h: 0 });
  }

  _writeHost(shown, box = this._box) {
    this._desiredVisible = shown;
    this._box = box;
    if (!this._style || !box) return;
    writeHostPlacement(this._style, shown, box, "worldX", "worldY", true);
  }

  _clearCanvas() {
    if (!this._canvas) return;
    this._canvas.width = 0;
    this._canvas.height = 0;
    this._clearCommits += 1;
  }

  _firstPaintFrame(_validated) {
    throw new Error("subclass must implement _firstPaintFrame");
  }

  _validatePaintData(_data) {
    throw new Error("subclass must implement _validatePaintData");
  }

  _hasLastGoodPaint() {
    return this._paintCommits > 0 && this._paintedSignature !== null;
  }

  _applyInput() {
    if (renderPreparationSuspended(this)) return;
    if (!this._canvas || !this._attrsSeen) return;
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return this._failInput(declared);
    const attrs = validateWorldAttrs(declared.value);
    if (!attrs.ok) return this._failInput(attrs);
    if (this._data === undefined) return;
    const data = this._validatePaintData(this._data);
    if (!data.ok) return this._failInput(data);
    const { image, draw } = this._firstPaintFrame(data.value);
    const box = standaloneHostBox(attrs.value, image, draw);
    const signature = JSON.stringify({ data: data.value, attrs: declared.value });
    const hasLastGood = this._hasLastGoodPaint();
    if (signature === this._paintedSignature && this._state === "ready") {
      this._writeHost(attrs.value.visible, box);
      return;
    }
    if (!hasLastGood) {
      this._writeHost(false, box);
      this._box = box;
    }
    if (signature === this._loadingSignature) return;
    this._loadingSignature = signature;
    this._epoch += 1;
    const epoch = this._epoch;
    this._abort?.abort();
    const controller = new AbortController();
    this._abort = controller;
    this._state = "loading";
    this._code = null;
    this._detail = "";
    if (!hasLastGood) this._clearCanvas();
    void this._paint(image, draw, signature, epoch, controller, attrs.value.visible, box);
  }

  async _paint(image, draw, signature, epoch, controller, visible, box) {
    let bitmap;
    try {
      if (this._context?.resources?.resource === undefined) {
        throw Object.assign(new Error("missing resource client"), { code: "CONTENT_UNAVAILABLE" });
      }
      this._resourceReads += 1;
      bitmap = await borrowSharedBitmap(this._context.resources, image.resource, controller.signal, {
        width: image.pageWidth, height: image.pageHeight, mime: "image/png",
      });
      if (epoch !== this._epoch) return;
      const ratio = viewportPaintRatio(this);
      if (ratio === null) {
        this._failPaint(epoch, "RESOURCE_LIMIT", "device pixel ratio is outside the field budget", signature);
        return;
      }
      const { source } = image;
      const deviceW = Math.round(source.w * ratio);
      const deviceH = Math.round(source.h * ratio);
      if (
        deviceW < 1 || deviceH < 1
        || deviceW > FIELD_CANVAS_LIMITS.maxCanvasWidth
        || deviceH > FIELD_CANVAS_LIMITS.maxCanvasHeight
        || deviceW * deviceH > FIELD_CANVAS_LIMITS.maxCanvasPixels
      ) {
        this._failPaint(epoch, "RESOURCE_LIMIT", "standalone canvas budget exceeded", signature);
        return;
      }
      const offscreen = document.createElement("canvas");
      offscreen.width = deviceW;
      offscreen.height = deviceH;
      const context = offscreen.getContext("2d");
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.imageSmoothingEnabled = false;
      context.globalAlpha = draw.opacity / 255;
      if (draw.flip) {
        context.translate(source.w, 0);
        context.scale(-1, 1);
        context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
      } else {
        context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
      }
      if (epoch !== this._epoch) return;
      this._canvas.width = deviceW;
      this._canvas.height = deviceH;
      this._canvas.style.width = cssPx(source.w);
      this._canvas.style.height = cssPx(source.h);
      this._canvas.getContext("2d").drawImage(offscreen, 0, 0);
      this._paintCommits += 1;
      this._paintedSignature = signature;
      this._loadingSignature = null;
      this._state = "ready";
      this._code = null;
      this._detail = "";
      this._box = box;
      this._writeHost(visible, box);
    } catch (error) {
      if (epoch !== this._epoch || !this.isConnected) return;
      const code = failureCode(error);
      if (code === "STALE_RENDER_RESULT") return;
      this._failPaint(epoch, code, error?.message ?? code, signature);
    } finally {
      releaseSharedBitmap(bitmap);
      if (this._abort === controller) this._abort = null;
    }
  }

  _failPaint(epoch, code, detail, _attemptedSignature) {
    if (epoch !== this._epoch) return;
    this._loadingSignature = null;
    const hasLastGood = this._hasLastGoodPaint();
    this._state = code === "INPUT_INVALID" || code === "DEPTH_PLAN_INVALID" ? "invalid" : "failed";
    this._code = code;
    this._detail = detail;
    if (!hasLastGood) {
      this._paintedSignature = null;
      this._clearCanvas();
      this._writeHost(false, this._box ?? { worldX: 0, worldY: 0, stackRank: 1, w: 0, h: 0 });
      return;
    }
    this._writeHost(this._desiredVisible, this._box);
  }
}

export class MsMapObject extends SpikeElement {
  _validateFrames() { return validateMapObjectData(this._data); }

  static get observedAttributes() {
    return ["world-x", "world-y", "stack-rank", "visible"];
  }

  constructor() {
    super();
    this._abort = null;
    this._paintedSignature = null;
    this._loadingSignature = null;
    this._validated = null;
    this._frameBitmaps = [];
    this._presentationStart = 0;
    this._flowElapsedMs = 0;
    this._animFrame = null;
    this._scrollOffsetX = 0;
    this._scrollLastTs = null;
    this._scrollPixel = 0;
    this._animationPaints = 0;
    this._displayFrame = 0;
    this._contentSignature = null;
    this._layoutSignature = null;
  }

  diagnostics() {
    return Object.freeze({
      ...super.diagnostics(),
      animationPaints: this._animationPaints,
    });
  }

  disconnectedCallback() {
    this._paintScene?.forgetPaint?.(this);
    this._paintScene = null;
    super.disconnectedCallback();
  }

  _stopAnim() {
    this._paintScene?.forgetPaint?.(this);
    this._paintScene = null;
    if (this._animFrame !== null) {
      fieldFrames.cancel(this._animFrame);
      this._animFrame = null;
    }
    this._scrollLastTs = null;
  }

  _releaseBitmaps() {
    for (const bitmap of this._frameBitmaps) releaseSharedBitmap(bitmap);
    this._frameBitmaps = [];
  }

  _hasLastGoodPaint() {
    return this._paintCommits > 0
      && this._contentSignature !== null
      && this._frameBitmaps.length > 0;
  }

  _failInput(result) {
    this._stopAnim();
    this._releaseBitmaps();
    super._failInput(result);
  }

  _releaseSurface() {
    this._stopAnim();
    this._releaseBitmaps();
    this._scrollOffsetX = 0;
    this._scrollPixel = 0;
    this._displayFrame = 0;
    super._releaseSurface();
  }

  _installShadow() {
    const shadow = this.attachShadow({ mode: "open" });
    this._style = document.createElement("style");
    this._canvas = document.createElement("canvas");
    this._canvas.setAttribute("aria-hidden", "true");
    shadow.append(this._style, this._canvas);
    this._style.textContent = HOST_STATIC_CANVAS;
    this._writeHost(false, { worldX: 0, worldY: 0, stackRank: 1, w: 0, h: 0 });
  }

  _hostBox(attrs, validated, frameIndex = 0) {
    const frame = validated.frames[frameIndex] ?? validated.frames[0];
    const layout = validated.layout;
    if (layout) {
      return {
        worldX: attrs.worldX,
        worldY: attrs.worldY,
        stackRank: attrs.stackRank,
        w: layout.canvasWidth,
        h: layout.canvasHeight,
      };
    }
    const [originX, originY] = frame.draw.origin;
    const { w, h } = frame.image.source;
    const worldX = frame.draw.flip ? attrs.worldX - (w - originX) : attrs.worldX - originX;
    const worldY = attrs.worldY - originY;
    return { worldX, worldY, stackRank: attrs.stackRank, w, h };
  }

  _writeHost(shown, box = this._box) {
    this._desiredVisible = shown;
    this._box = box;
    this._placedBox = box;
    if (!this._style || !box) return;
    writeHostPlacement(this._style, shown, box, "worldX", "worldY", true);
  }

  _clearCanvas() {
    if (!this._canvas) return;
    this._canvas.width = 0;
    this._canvas.height = 0;
    this._clearCommits += 1;
  }

  _applyInput() {
    if (renderPreparationSuspended(this)) return;
    if (!this._canvas || !this._attrsSeen) return;
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return this._failInput(declared);
    const attrs = validateWorldAttrs(declared.value);
    if (!attrs.ok) return this._failInput(attrs);
    if (this._data === undefined) return;
    const data = this._validateFrames();
    if (!data.ok) return this._failInput(data);
    this._placementAttrs = attrs.value;
    const validated = data.value;
    const contentSignature = mapObjectContentSignature(validated);
    const layoutSignature = mapObjectLayoutSignature(validated);
    const selected = validated.frameIndex ?? this._displayFrame;
    const box = this._hostBox(attrs.value, validated, selected);
    const hasLastGood = this._hasLastGoodPaint();
    if (hasLastGood && contentSignature === this._paintedSignature && this._state === "ready") {
      if (selected !== this._displayFrame) {
        this._displayFrame = selected;
        if (!this._redrawFrame()) return;
      }
      if (layoutSignature !== this._layoutSignature) {
        this._relayoutViewportSurface(attrs.value.visible, box, validated);
        this._contentSignature = contentSignature;
        this._layoutSignature = layoutSignature;
        return;
      }
      const cameraChanged = this._box?.worldX !== box.worldX || this._box?.worldY !== box.worldY;
      this._writeHost(attrs.value.visible, box);
      if (this._animationDirty || (validated.layout?.flowMotion && cameraChanged)) this._paintAnimation();
      this._syncAnimLoop();
      return;
    }
    const keepBitmaps = contentSignature === this._paintedSignature && this._state === "ready";
    if (keepBitmaps) {
      this._writeHost(attrs.value.visible, box);
      this._syncAnimLoop();
      return;
    }
    if (contentSignature === this._loadingSignature) return;
    this._stopAnim();
    if (!hasLastGood) this._writeHost(false, box);
    this._loadingSignature = contentSignature;
    this._epoch += 1;
    const epoch = this._epoch;
    this._abort?.abort();
    const controller = new AbortController();
    this._abort = controller;
    this._state = "loading";
    this._code = null;
    this._detail = "";
    if (!hasLastGood) {
      this._releaseBitmaps();
      this._clearCanvas();
    }
    void this._loadFrames(validated, contentSignature, epoch, controller, attrs.value.visible, box);
  }

  _relayoutViewportSurface(visible, box, validated) {
    if (!this._canvas || this._frameBitmaps.length === 0) return;
    // Animation callbacks capture the prior scroll/layout values.
    this._stopAnim();
    this._validated = validated;
    this._box = box;
    if (!this._redrawFrame()) return;
    this._writeHost(visible, box);
    this._syncAnimLoop();
  }

  _objectSurface(validated, index) {
    const { layout, frames } = validated;
    const ratio = viewportPaintRatio(this);
    if (!layout && validated.mode !== "reactor" && frames.length > 1 && Number.isInteger(ratio)) {
      const bounds = animationBounds(frames);
      // Padding alone must never force a lower-resolution paint.
      if (bounds && deviceCanvasFitsBudget(bounds.w * ratio, bounds.h * ratio)) {
        return chooseFieldCanvas(bounds.w, bounds.h, ratio);
      }
    }
    const { w, h } = frames[index].image.source;
    return chooseFieldCanvas(layout?.canvasWidth ?? w, layout?.canvasHeight ?? h, ratio);
  }

  _syncAnimLoop() {
    const layout = this._validated?.layout;
    const animate = (this._validated?.frames?.length ?? 0) > 1
      && mapObjectCycleDurationMs(this._validated.frames) > 0;
    const scroll = layout?.scroll?.pixelsPerMs;
    const motion = layout?.flowMotion;
    const moving = motion && (motion.pixelsPerMsX !== 0 || motion.pixelsPerMsY !== 0);
    if (!animate && !scroll && !moving) {
      this._stopAnim();
      return;
    }
    if (this._animFrame !== null) return;
    const tick = (ts) => {
      ts = this._sceneTime(ts);
      if (!this.isConnected || this._state !== "ready") {
        this._stopAnim();
        return;
      }
      let dirty = false;
      if (moving) {
        const elapsed = Math.max(0, ts - this._presentationStart);
        if (referenceMotionOffset(motion.pixelsPerMsX, elapsed) !== referenceMotionOffset(motion.pixelsPerMsX, this._flowElapsedMs)
          || referenceMotionOffset(motion.pixelsPerMsY, elapsed) !== referenceMotionOffset(motion.pixelsPerMsY, this._flowElapsedMs)) dirty = true;
        this._flowElapsedMs = elapsed;
      }
      if (scroll) {
        if (this._scrollLastTs !== null) {
          const delta = ts - this._scrollLastTs;
          this._scrollOffsetX += scroll * delta;
          const pixel = Math.trunc(this._scrollOffsetX);
          if (pixel !== this._scrollPixel) {
            this._scrollPixel = pixel;
            dirty = true;
          }
        }
        this._scrollLastTs = ts;
      }
      if (animate) {
        const elapsed = ts - this._presentationStart;
        const nextFrame = mapObjectFrameIndex(this._validated.frames, elapsed);
        if (nextFrame !== this._displayFrame) {
          this._displayFrame = nextFrame;
          // Attribute updates validate the anchor once. A local frame change
          // only needs its new footprint; defer CSS along with the pixels.
          if (!layout) this._box = this._hostBox(this._placementAttrs, this._validated, nextFrame);
          dirty = true;
        } else if (dirty) {
          // keep host geometry stable when only scroll moves
        }
      }
      if (dirty) this._paintAnimation();
      this._animFrame = fieldFrames.request(tick);
    };
    this._animFrame = fieldFrames.request(tick);
  }

  _paintAnimation() {
    const box = this._box, previous = this._placedBox ?? box;
    // A camera step can expose either the stale canvas or the new pose.
    const dx = previous.worldX - box.worldX, dy = previous.worldY - box.worldY;
    this._paintScene = this.parentElement;
    this._animationDirty = this._paintScene?.deferPaint?.(this, this, {
      left: Math.min(0, dx), top: Math.min(0, dy),
      right: Math.max(box.w, dx + previous.w), bottom: Math.max(box.h, dy + previous.h),
    }, () => this._paintAnimation()) ?? false;
    if (this._animationDirty) return;
    if (previous !== box) this._writeHost(this._desiredVisible, box);
    this._redrawFrame(false);
    this._animationPaints += 1;
  }

  _redrawFrame(countCommit = true, surface = null) {
    this._animationDirty = false;
    this._paintScene?.forgetPaint?.(this);
    if (!this._canvas || !this._validated) return;
    const bitmap = this._frameBitmaps[this._displayFrame];
    if (!bitmap) return;
    const frame = this._validated.frames[this._displayFrame];
    surface ??= this._objectSurface(this._validated, this._displayFrame);
    if (!surface) {
      this._failInput({ code: "RESOURCE_LIMIT", path: "canvas", detail: "map object canvas budget exceeded" });
      return false;
    }
    const { w, h, deviceW, deviceH, ratio } = surface;
    if (this._canvas.width !== deviceW) this._canvas.width = deviceW;
    if (this._canvas.height !== deviceH) this._canvas.height = deviceH;
    if (this._canvas.style.width !== cssPx(w)) this._canvas.style.width = cssPx(w);
    if (this._canvas.style.height !== cssPx(h)) this._canvas.style.height = cssPx(h);
    const context = this._canvas.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.imageSmoothingEnabled = false;
    paintMapObjectFrame(
      context,
      bitmap,
      frame.image,
      frame.draw,
      this._validated.layout,
      this._scrollOffsetX,
      { x: this._box.worldX, y: this._box.worldY },
      this._flowElapsedMs,
      surface,
    );
    if (countCommit) this._paintCommits += 1;
    return true;
  }

  async _loadFrames(validated, signature, epoch, controller, visible, box) {
    const ratio = viewportPaintRatio(this);
    const bitmaps = [];
    let pendingBitmap = null;
    let adopted = false;
    try {
      if (this._context?.resources?.resource === undefined) {
        throw Object.assign(new Error("missing resource client"), { code: "CONTENT_UNAVAILABLE" });
      }
      if (ratio === null) {
        throw Object.assign(new Error("device pixel ratio is outside the field budget"), { code: "RESOURCE_LIMIT" });
      }
      const framesToLoad = mapObjectFramesToDecode(validated);
      for (const frame of framesToLoad) {
        if (epoch !== this._epoch) return;
        this._resourceReads += 1;
        const image = frame.image;
        pendingBitmap = await borrowSharedBitmap(this._context.resources, image.resource, controller.signal, {
          width: image.pageWidth, height: image.pageHeight, mime: "image/png",
        });
        if (epoch !== this._epoch) return;
        if (pendingBitmap.width !== image.pageWidth || pendingBitmap.height !== image.pageHeight) {
          throw Object.assign(new Error("decoded dimensions do not match the declared resource page"), { code: "CONTENT_INVALID" });
        }
        bitmaps.push(pendingBitmap);
        pendingBitmap = null;
      }
      if (epoch !== this._epoch || !this.isConnected) return;
      const declared = readDeclaredAttrs(this);
      if (!declared.ok) return this._failInput(declared);
      const attrs = validateWorldAttrs(declared.value);
      if (!attrs.ok) return this._failInput(attrs);
      const latest = this._validateFrames();
      if (!latest.ok) return this._failInput(latest);
      if (mapObjectContentSignature(latest.value) !== signature) return;
      validated = latest.value;
      this._placementAttrs = attrs.value;
      visible = attrs.value.visible;
      const initialFrame = validated.frameIndex ?? 0;
      box = this._hostBox(attrs.value, validated, initialFrame);
      const surface = this._objectSurface(validated, initialFrame);
      if (!surface) throw Object.assign(new Error("map object canvas budget exceeded"), { code: "RESOURCE_LIMIT" });
      this._releaseBitmaps();
      this._frameBitmaps = bitmaps;
      adopted = true;
      this._validated = validated;
      this._displayFrame = initialFrame;
      this._presentationStart = this._sceneTime();
      this._flowElapsedMs = 0;
      this._box = box;
      this._scrollOffsetX = 0;
      this._scrollPixel = 0;
      this._redrawFrame(true, surface);
      this._paintedSignature = signature;
      this._contentSignature = mapObjectContentSignature(validated);
      this._layoutSignature = mapObjectLayoutSignature(validated);
      this._loadingSignature = null;
      this._state = "ready";
      this._writeHost(visible, box);
      this._syncAnimLoop();
    } catch (error) {
      if (epoch !== this._epoch || !this.isConnected) return;
      const code = failureCode(error);
      if (code === "STALE_RENDER_RESULT") return;
      this._failPaint(epoch, code, error?.message ?? code);
    } finally {
      releaseSharedBitmap(pendingBitmap);
      if (!adopted) {
        for (const bitmap of bitmaps) releaseSharedBitmap(bitmap);
      }
      if (this._abort === controller) this._abort = null;
    }
  }

  _failPaint(epoch, code, detail) {
    if (epoch !== this._epoch) return;
    this._loadingSignature = null;
    const hasLastGood = this._hasLastGoodPaint();
    this._state = code === "INPUT_INVALID" || code === "DEPTH_PLAN_INVALID" ? "invalid" : "failed";
    this._code = code;
    this._detail = detail;
    if (!hasLastGood) {
      this._paintedSignature = null;
      this._clearCanvas();
      this._writeHost(false, this._box ?? { worldX: 0, worldY: 0, stackRank: 1, w: 0, h: 0 });
      return;
    }
    this._writeHost(this._desiredVisible, this._box);
  }
}

class MsPortalVisual extends MsStandalonePaintUnit {
  constructor() {
    super();
    this._frameBitmaps = [];
    this._presentationStart = 0;
    this._animFrame = null;
    this._displayFrame = 0;
    this._validated = null;
    this._animationPaints = 0;
    this._clipName = "hidden";
    this._clipStartedAt = 0;
    this._revealDesired = null;
    this._clipSpans = null;
  }

  diagnostics() {
    return Object.freeze({
      ...super.diagnostics(),
      animationPaints: this._animationPaints,
    });
  }

  _validatePaintData(data) {
    return validatePortalVisualData(data);
  }

  _firstPaintFrame(validated) {
    if (validated.phase === "loop") {
      const frame = validated.frames[0];
      return { image: frame.image, draw: frame.draw };
    }
    if (validated.phase === "sequence") {
      const frame = validated.clips.portalContinue[0];
      return { image: frame.image, draw: frame.draw };
    }
    return { image: validated.image, draw: validated.draw };
  }

  _stopPortalAnim() {
    if (this._animFrame !== null) fieldFrames.cancel(this._animFrame);
    this._animFrame = null;
  }

  _releasePortalBitmaps() {
    for (const bitmap of this._frameBitmaps) releaseSharedBitmap(bitmap);
    this._frameBitmaps = [];
    this._validated = null;
    this._displayFrame = 0;
    this._clipName = "hidden";
    this._clipSpans = null;
    this._revealDesired = null;
  }

  _failInput(result) {
    this._stopPortalAnim();
    this._releasePortalBitmaps();
    super._failInput(result);
  }

  _releaseSurface() {
    this._stopPortalAnim();
    this._releasePortalBitmaps();
    super._releaseSurface();
  }

  _applyInput() {
    if (renderPreparationSuspended(this)) return;
    if (this._data?.phase === "loop") {
      this._applyLoopInput();
      return;
    }
    if (this._data?.phase === "sequence") {
      this._applySequenceInput();
      return;
    }
    this._stopPortalAnim();
    this._releasePortalBitmaps();
    super._applyInput();
  }

  _applyLoopInput() {
    if (!this._canvas || !this._attrsSeen) return;
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return this._failInput(declared);
    const attrs = validateWorldAttrs(declared.value);
    if (!attrs.ok) return this._failInput(attrs);
    if (this._data === undefined) return;
    const data = validatePortalVisualData(this._data);
    if (!data.ok) return this._failInput(data);
    const validated = data.value;
    const signature = JSON.stringify(validated);
    const box = standaloneHostBox(
      attrs.value,
      validated.frames[this._displayFrame].image,
      validated.frames[this._displayFrame].draw,
    );
    if (
      this._state === "ready"
      && signature === this._paintedSignature
      && this._frameBitmaps.length === validated.frames.length
    ) {
      this._validated = validated;
      this._writeHost(attrs.value.visible, box);
      this._syncPortalLoop();
      return;
    }
    if (signature === this._loadingSignature) return;
    this._stopPortalAnim();
    if (!this._hasLastGoodPaint()) this._writeHost(false, box);
    this._loadingSignature = signature;
    this._epoch += 1;
    const epoch = this._epoch;
    this._abort?.abort();
    const controller = new AbortController();
    this._abort = controller;
    this._state = "loading";
    this._code = null;
    this._detail = "";
    if (!this._hasLastGoodPaint()) {
      this._releasePortalBitmaps();
      this._clearCanvas();
    }
    void this._loadPortalFrames(validated, signature, epoch, controller, attrs.value.visible, box);
  }

  _syncPortalLoop() {
    const frames = this._validated?.frames;
    if (!frames || mapObjectCycleDurationMs(frames) <= 0) {
      this._stopPortalAnim();
      return;
    }
    if (this._animFrame !== null) return;
    const tick = (ts) => {
      ts = this._sceneTime(ts);
      if (!this.isConnected || this._state !== "ready" || this._validated?.phase !== "loop") {
        this._stopPortalAnim();
        return;
      }
      const nextFrame = mapObjectFrameIndex(this._validated.frames, ts - this._presentationStart);
      if (nextFrame !== this._displayFrame) {
        this._displayFrame = nextFrame;
        const frame = this._validated.frames[nextFrame];
        const declared = readDeclaredAttrs(this);
        if (declared.ok) {
          const attrs = validateWorldAttrs(declared.value);
          if (attrs.ok) {
            this._writeHost(attrs.value.visible, standaloneHostBox(attrs.value, frame.image, frame.draw));
          }
        }
        this._fitPortalFrame(frame);
        this._redrawPortalFrame(false);
        this._animationPaints += 1;
      }
      this._animFrame = fieldFrames.request(tick);
    };
    this._animFrame = fieldFrames.request(tick);
  }

  _fitPortalFrame(frame) {
    if (!this._canvas || !frame) return;
    const canvasW = frame.image.source.w;
    const canvasH = frame.image.source.h;
    if (this._canvas.style.width === cssPx(canvasW) && this._canvas.style.height === cssPx(canvasH)) return;
    const ratio = viewportPaintRatio(this);
    if (ratio === null) return;
    const deviceW = Math.round(canvasW * ratio);
    const deviceH = Math.round(canvasH * ratio);
    if (!deviceCanvasFitsBudget(deviceW, deviceH)) return;
    this._canvas.width = deviceW;
    this._canvas.height = deviceH;
    this._canvas.style.width = cssPx(canvasW);
    this._canvas.style.height = cssPx(canvasH);
  }

  _redrawPortalFrame(countCommit = true) {
    if (!this._canvas || !this._validated) return;
    const bitmap = this._frameBitmaps[this._displayFrame];
    const frame = this._validated.frames[this._displayFrame];
    if (!bitmap || !frame) return;
    const ratio = viewportPaintRatio(this);
    if (ratio === null) return;
    const context = this._canvas.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, frame.image.source.w, frame.image.source.h);
    context.globalAlpha = frame.draw.opacity / 255;
    if (frame.draw.flip) {
      context.translate(frame.image.source.w, 0);
      context.scale(-1, 1);
    }
    const { source } = frame.image;
    context.drawImage(bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (countCommit) this._paintCommits += 1;
  }

  async _loadPortalFrames(validated, signature, epoch, controller, visible, box) {
    const ratio = viewportPaintRatio(this);
    const bitmaps = [];
    let pendingBitmap = null;
    let adopted = false;
    try {
      if (this._context?.resources?.resource === undefined) {
        throw Object.assign(new Error("missing resource client"), { code: "CONTENT_UNAVAILABLE" });
      }
      if (ratio === null) {
        throw Object.assign(new Error("device pixel ratio is outside the field budget"), { code: "RESOURCE_LIMIT" });
      }
      for (const frame of validated.frames) {
        if (epoch !== this._epoch) return;
        this._resourceReads += 1;
        const image = frame.image;
        pendingBitmap = await borrowSharedBitmap(this._context.resources, image.resource, controller.signal, {
          width: image.pageWidth, height: image.pageHeight, mime: "image/png",
        });
        if (epoch !== this._epoch) return;
        if (pendingBitmap.width !== image.pageWidth || pendingBitmap.height !== image.pageHeight) {
          throw Object.assign(new Error("decoded dimensions do not match the declared resource page"), { code: "CONTENT_INVALID" });
        }
        bitmaps.push(pendingBitmap);
        pendingBitmap = null;
      }
      if (epoch !== this._epoch || !this.isConnected) return;
      const frame = validated.frames[0];
      const deviceW = Math.round(frame.image.source.w * ratio);
      const deviceH = Math.round(frame.image.source.h * ratio);
      if (!deviceCanvasFitsBudget(deviceW, deviceH)) {
        throw Object.assign(new Error("portal canvas budget exceeded"), { code: "RESOURCE_LIMIT" });
      }
      this._canvas.width = deviceW;
      this._canvas.height = deviceH;
      this._canvas.style.width = cssPx(frame.image.source.w);
      this._canvas.style.height = cssPx(frame.image.source.h);
      this._releasePortalBitmaps();
      this._frameBitmaps = bitmaps;
      adopted = true;
      this._validated = validated;
      this._displayFrame = 0;
      this._presentationStart = this._sceneTime();
      this._redrawPortalFrame();
      this._paintedSignature = signature;
      this._loadingSignature = null;
      this._state = "ready";
      this._code = null;
      this._detail = "";
      this._box = box;
      this._writeHost(visible, box);
      this._syncPortalLoop();
    } catch (error) {
      if (epoch !== this._epoch || !this.isConnected) return;
      const code = failureCode(error);
      if (code === "STALE_RENDER_RESULT") return;
      this._failPaint(epoch, code, error?.message ?? code, signature);
    } finally {
      releaseSharedBitmap(pendingBitmap);
      if (!adopted) {
        for (const bitmap of bitmaps) releaseSharedBitmap(bitmap);
      }
      if (this._abort === controller) this._abort = null;
    }
  }

  _sequenceAttrs() {
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return null;
    const attrs = validateWorldAttrs(declared.value);
    if (!attrs.ok) return null;
    return attrs.value;
  }

  _sequenceFrame(clip, index) {
    const frames = this._validated?.clips?.[clip];
    const span = this._clipSpans?.[clip];
    if (!frames || !span) return null;
    const frame = frames[index];
    const bitmap = this._frameBitmaps[span[0] + index];
    if (!frame || !bitmap) return null;
    return { frame, bitmap };
  }

  _paintSequenceFrame(clip, index, { shown, countCommit, countAnimation }) {
    const current = this._sequenceFrame(clip, index);
    const attrs = this._sequenceAttrs();
    if (!current || !attrs) return;
    const box = standaloneHostBox(attrs, current.frame.image, current.frame.draw);
    this._displayFrame = index;
    this._fitPortalFrame(current.frame);
    const ratio = viewportPaintRatio(this);
    if (!this._canvas || ratio === null) return;
    const context = this._canvas.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, current.frame.image.source.w, current.frame.image.source.h);
    context.globalAlpha = current.frame.draw.opacity / 255;
    const { source } = current.frame.image;
    context.drawImage(current.bitmap, source.x, source.y, source.w, source.h, 0, 0, source.w, source.h);
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (countCommit) this._paintCommits += 1;
    if (countAnimation) this._animationPaints += 1;
    this._box = box;
    this._writeHost(shown, box);
  }

  _beginSequenceClip(clip) {
    this._clipName = clip;
    this._clipStartedAt = this._sceneTime();
    this._paintSequenceFrame(clip, 0, { shown: true, countCommit: false, countAnimation: false });
    this._ensureSequenceClock();
  }

  _syncSequenceReveal(desired) {
    const next = hiddenPortalClipForDesire(this._clipName, desired);
    this._revealDesired = desired;
    if (next === "hidden") {
      this._clipName = "hidden";
      this._stopPortalAnim();
      this._paintSequenceFrame("portalContinue", 0, {
        shown: false,
        countCommit: this._paintCommits === 0,
        countAnimation: false,
      });
      return;
    }
    if (next !== this._clipName) this._beginSequenceClip(next);
  }

  _ensureSequenceClock() {
    if (this._animFrame !== null) return;
    const tick = (ts) => {
      ts = this._sceneTime(ts);
      if (!this.isConnected || this._state !== "ready" || this._validated?.phase !== "sequence") {
        this._stopPortalAnim();
        return;
      }
      const clip = this._clipName;
      if (clip === "hidden") {
        this._stopPortalAnim();
        return;
      }
      const frames = this._validated.clips[clip];
      const elapsed = ts - this._clipStartedAt;
      const loop = clip === "portalContinue";
      if (!loop && elapsed >= clipDurationMs(frames)) {
        const finished = hiddenPortalClipAfterFinish(clip, this._revealDesired);
        if (finished === "hidden") {
          this._clipName = "hidden";
          this._stopPortalAnim();
          this._paintSequenceFrame("portalContinue", 0, {
            shown: false,
            countCommit: false,
            countAnimation: false,
          });
          return;
        }
        this._beginSequenceClip(finished);
        this._animFrame = fieldFrames.request(tick);
        return;
      }
      const nextFrame = clipFrameIndex(frames, elapsed, loop);
      if (nextFrame !== this._displayFrame) {
        this._paintSequenceFrame(clip, nextFrame, { shown: true, countCommit: false, countAnimation: true });
      }
      this._animFrame = fieldFrames.request(tick);
    };
    this._animFrame = fieldFrames.request(tick);
  }

  _applySequenceInput() {
    if (!this._canvas || !this._attrsSeen) return;
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return this._failInput(declared);
    const attrs = validateWorldAttrs(declared.value);
    if (!attrs.ok) return this._failInput(attrs);
    if (this._data === undefined) return;
    const data = validatePortalVisualData(this._data);
    if (!data.ok) return this._failInput(data);
    const validated = data.value;
    const signature = JSON.stringify(validated);
    const resting = validated.clips.portalContinue[0];
    const box = standaloneHostBox(attrs.value, resting.image, resting.draw);
    if (
      this._state === "ready"
      && signature === this._paintedSignature
      && this._frameBitmaps.length === validated.frames.length
    ) {
      this._validated = validated;
      this._syncSequenceReveal(attrs.value.visible);
      return;
    }
    if (signature === this._loadingSignature) return;
    this._stopPortalAnim();
    if (!this._hasLastGoodPaint()) this._writeHost(false, box);
    this._loadingSignature = signature;
    this._epoch += 1;
    const epoch = this._epoch;
    this._abort?.abort();
    const controller = new AbortController();
    this._abort = controller;
    this._state = "loading";
    this._code = null;
    this._detail = "";
    if (!this._hasLastGoodPaint()) {
      this._releasePortalBitmaps();
      this._clearCanvas();
    }
    void this._loadSequenceFrames(validated, signature, epoch, controller, attrs.value.visible, box);
  }

  async _loadSequenceFrames(validated, signature, epoch, controller, visible, box) {
    const ratio = viewportPaintRatio(this);
    const bitmaps = [];
    let pendingBitmap = null;
    let adopted = false;
    const order = ["portalStart", "portalContinue", "portalExit"];
    try {
      if (this._context?.resources?.resource === undefined) {
        throw Object.assign(new Error("missing resource client"), { code: "CONTENT_UNAVAILABLE" });
      }
      if (ratio === null) {
        throw Object.assign(new Error("device pixel ratio is outside the field budget"), { code: "RESOURCE_LIMIT" });
      }
      const spans = {};
      let cursor = 0;
      for (const clip of order) {
        const frames = validated.clips[clip];
        spans[clip] = [cursor, cursor + frames.length];
        cursor += frames.length;
        for (const frame of frames) {
          if (epoch !== this._epoch) return;
          this._resourceReads += 1;
          const image = frame.image;
          pendingBitmap = await borrowSharedBitmap(this._context.resources, image.resource, controller.signal, {
            width: image.pageWidth, height: image.pageHeight, mime: "image/png",
          });
          if (epoch !== this._epoch) return;
          if (pendingBitmap.width !== image.pageWidth || pendingBitmap.height !== image.pageHeight) {
            throw Object.assign(new Error("decoded dimensions do not match the declared resource page"), { code: "CONTENT_INVALID" });
          }
          bitmaps.push(pendingBitmap);
          pendingBitmap = null;
        }
      }
      if (epoch !== this._epoch || !this.isConnected) return;
      const resting = validated.clips.portalContinue[0];
      const deviceW = Math.round(resting.image.source.w * ratio);
      const deviceH = Math.round(resting.image.source.h * ratio);
      if (!deviceCanvasFitsBudget(deviceW, deviceH)) {
        throw Object.assign(new Error("portal canvas budget exceeded"), { code: "RESOURCE_LIMIT" });
      }
      this._canvas.width = deviceW;
      this._canvas.height = deviceH;
      this._canvas.style.width = cssPx(resting.image.source.w);
      this._canvas.style.height = cssPx(resting.image.source.h);
      this._releasePortalBitmaps();
      this._frameBitmaps = bitmaps;
      this._clipSpans = spans;
      adopted = true;
      this._validated = validated;
      this._clipName = "hidden";
      this._revealDesired = null;
      this._paintedSignature = signature;
      this._loadingSignature = null;
      this._state = "ready";
      this._code = null;
      this._detail = "";
      this._box = box;
      this._syncSequenceReveal(visible);
    } catch (error) {
      if (epoch !== this._epoch || !this.isConnected) return;
      const code = failureCode(error);
      if (code === "STALE_RENDER_RESULT") return;
      this._failPaint(epoch, code, error?.message ?? code, signature);
    } finally {
      releaseSharedBitmap(pendingBitmap);
      if (!adopted) {
        for (const bitmap of bitmaps) releaseSharedBitmap(bitmap);
      }
      if (this._abort === controller) this._abort = null;
    }
  }
}

export class MsWorldItem extends SpikeElement {
  static get observedAttributes() {
    return ["world-x", "world-y", "stack-rank", "visible", "body-tint"];
  }
  static get optionalAttributes() { return ["body-tint"]; }

  attributeChangedCallback(name, oldValue, value) {
    if (name !== "world-x" && name !== "world-y") this._placementValid = false;
    super.attributeChangedCallback(name, oldValue, value);
  }

  receiveRenderData(data) {
    this._placementValid = false;
    super.receiveRenderData(data);
  }

  // Only the current body in this scene may resolve the host's admitted pages.
  getAvatarCatalog(binding) {
    const current = this._data?.presentation;
    if (this._state !== "ready" || !binding || !current ||
        binding.bodyKey !== current.bodyKey || binding.sceneEpoch !== current.sceneEpoch) return null;
    return this._data.avatarCatalog ?? null;
  }

  getRenderPreparation() {
    const catalog = this._data?.avatarCatalog;
    if (this._state === "invalid") return {state: this._state, resources: [], error: this._detail};
    if (!catalog) return super.getRenderPreparation();
    // Keep the normal body warm while morphed. As in ms-avatar, sprite
    // extents describe occupied pixels, not the padded PNG dimensions.
    if (catalog !== this._preparedCatalog) {
      this._catalogResources = collectAtlasResources(catalog.data);
      this._preparedCatalog = catalog;
    }
    return { state: this._state, resources: this._catalogResources, avatarCatalog: true, error: this._detail };
  }

  _installShadow() {
    const shadow = this.attachShadow({ mode: "open" });
    this._style = document.createElement("style");
    this._handoff = document.createElement("canvas");
    this._status = document.createElement("div");
    this._bodyLease = new BodyVisualLease();
    this._leaseTimer = 0;
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("width", "0"); svg.setAttribute("height", "0");
    const filter = document.createElementNS(svgNS, "filter");
    this._tintId = `ms-body-tint-${crypto.randomUUID()}`;
    filter.id = this._tintId;
    filter.setAttribute("color-interpolation-filters", "sRGB");
    this._tintMatrix = document.createElementNS(svgNS, "feColorMatrix");
    this._tintMatrix.setAttribute("type", "matrix");
    filter.append(this._tintMatrix); svg.append(filter);
    this._bodyVisual = document.createElement("div"); this._bodyVisual.className = "body-visual";
    this._status.className = "status";
    this._bodyVisual.append(this._handoff, document.createElement("slot"));
    shadow.append(this._style, svg, this._bodyVisual, this._status);
    this._style.textContent = `${HOST_STATIC_WORLD} canvas{position:absolute;image-rendering:pixelated} .body-visual{position:absolute;left:0;top:0} .status{position:absolute;left:0;top:-18px;color:#fff;font:12px sans-serif;white-space:nowrap}`;
    this._handoff.hidden = true;
    this._status.hidden = true;
    this._writeHost(false, { worldX: 0, worldY: 0, stackRank: 1 });
  }

  _writeStatus(text) {
    if (!this._status) return;
    this._status.hidden = text.length === 0;
    this._status.textContent = text;
  }

  acquireBodyVisualLease(_body, presentation) {
    const token = this._bodyLease.acquire(presentation?.bodyKey, presentation);
    if (token === null) return null;
    this._armLeaseWatch(token);
    this._writeStatus(this._bodyLease.snapshot ? "" : "角色加载中");
    return token;
  }

  commitBodyVisualLease(token) {
    if (!this._bodyLease.committed(token)) return;
    if (this._leaseTimer) clearTimeout(this._leaseTimer);
    this._leaseTimer = 0;
    this._handoff.hidden = true;
    this._writeStatus("");
  }

  failBodyVisualLease(token) {
    if (this._bodyLease.active?.token !== token) return;
    this._bodyLease.error = true;
    this._handoff.hidden = true;
    this._writeStatus("角色显示失败");
  }

  releaseBodyVisualLease(token, snapshot) {
    const outcome = this._bodyLease.release(token, snapshot?.canvas ? snapshot : null);
    if (outcome === "ignored") return;
    if (outcome !== "held" || !snapshot?.canvas) {
      this._handoff.hidden = true;
      return;
    }
    const source = snapshot.canvas;
    this._handoff.width = source.width;
    this._handoff.height = source.height;
    this._handoff.style.left = source.style.left;
    this._handoff.style.top = source.style.top;
    this._handoff.style.width = source.style.width;
    this._handoff.style.height = source.style.height;
    this._handoff.hidden = false;
    this._handoff.getContext("2d")?.drawImage(source, 0, 0);
    this._writeStatus("");
  }

  _armLeaseWatch(token) {
    if (this._leaseTimer) clearTimeout(this._leaseTimer);
    this._leaseTimer = setTimeout(() => {
      const status = this._bodyLease.noteTime(token, BODY_DISPLAY_GRACE_MS);
      if (status === "error") {
        this._handoff.hidden = true;
        this._writeStatus("角色显示失败");
      }
    }, BODY_DISPLAY_GRACE_MS);
  }

  disconnectedCallback() {
    this._placementValid = false;
    if (this._leaseTimer) clearTimeout(this._leaseTimer);
    this._leaseTimer = 0;
    this._bodyLease?.clearScene();
    // Reparenting this preserved element fires disconnect before the replacement
    // body paints. The lease forgets the copy here; the canvas must go with it,
    // or the previous body stays under the new one.
    this._hideHandoff();
    this._writeStatus("");
    super.disconnectedCallback?.();
  }

  _hideHandoff() {
    if (this._handoff && !this._handoff.hidden) this._handoff.hidden = true;
  }

  _writeHost(shown, box = this._box) {
    this._desiredVisible = shown;
    this._box = box;
    if (!this._style || !box) return;
    writeHostPlacement(this._style, shown, box, "worldX", "worldY", false);
  }

  _syncBodyLease() {
    const lease = this._bodyLease;
    if (!lease) return;
    const binding = this._data?.presentation ?? null;
    const epoch = binding?.sceneEpoch ?? null;
    const bodyKey = binding?.bodyKey ?? null;
    const activeKey = lease.active?.bodyKey ?? null;
    const staleEpoch = lease.sceneEpoch !== null && epoch !== lease.sceneEpoch;
    const staleBody = activeKey !== null && activeKey !== bodyKey;
    // The retired child disconnects before the new child acquires its token.
    // Keep its canvas for that interval only within the same scene.
    const staleHold = lease.snapshot !== null && !this.firstElementChild;
    if (!staleEpoch && !staleBody && !staleHold) {
      if (!lease.snapshot) this._hideHandoff();
      return;
    }
    lease.clearScene();
    if (this._leaseTimer) clearTimeout(this._leaseTimer);
    this._leaseTimer = 0;
    this._hideHandoff();
    this._writeStatus("");
  }

  _applyInput() {
    if (renderPreparationSuspended(this)) return;
    if (!this._style || !this._attrsSeen) return;
    // A child may have released its display lease without changing host data.
    this._syncBodyLease();
    // Observed non-position attributes and new data invalidate this path.
    // An undeclared attribute changes the count and must fail full validation.
    if (this._placementValid && this._state === "ready" && this.attributes.length === this._attributeCount) {
      const box = validateWorldPosition(this.getAttribute("world-x"), this.getAttribute("world-y"), this._box);
      if (box) {
        this._writeHost(box.visible, box);
        this.parentElement?.refreshPaint?.(this.firstElementChild);
        return;
      }
    }
    this._placementValid = false;
    const declared = readDeclaredAttrs(this);
    if (!declared.ok) return this._failInput(declared);
    const attrs = validateWorldItemAttrs(declared.value);
    if (!attrs.ok) return this._failInput(attrs);
    if (this._data === undefined) return;
    const data = validateWorldData(this._data);
    if (!data.ok) return this._failInput(data);
    const tint = attrs.value.bodyTint;
    if (tint !== this._bodyTint) {
      this._bodyTint = tint;
      const rgb = [1, 3, 5].map(i => parseInt(tint.slice(i, i + 2), 16) / 255);
      this._tintMatrix.setAttribute("values", `${rgb[0]} 0 0 0 0 0 ${rgb[1]} 0 0 0 0 0 ${rgb[2]} 0 0 0 0 0 1 0`);
      this._bodyVisual.style.filter = tint === "#ffffff" ? "none" : `url(#${this._tintId})`;
    }
    this._state = "ready";
    this._code = null;
    this._detail = "";
    this._attributeCount = this.attributes?.length;
    this._placementValid = this.isConnected && this._attributeCount !== undefined;
    this._writeHost(attrs.value.visible, attrs.value);
    this.parentElement?.refreshPaint?.(this.firstElementChild);
  }
}

class MsReactor extends MsMapObject {
  _validateFrames() { return validateReactorData(this._data); }
  _syncAnimLoop() {} // The game publishes the selected frame, including the final still.
}

function defineFieldElements() {
  if (typeof customElements === "undefined") return;
  const entries = [
    ["ms-scene-view", MsSceneView],
    ["ms-map-back", MsMapBack],
    ["ms-map-batch", MsMapBatch],
    ["ms-map-object", MsMapObject],
    ["ms-reactor", MsReactor],
    ["ms-portal-visual", MsPortalVisual],
    ["ms-world-item", MsWorldItem],
  ];
  for (const [tag, constructor] of entries) {
    if (customElements.get(tag) === undefined) customElements.define(tag, constructor);
  }
}

defineFieldElements();
