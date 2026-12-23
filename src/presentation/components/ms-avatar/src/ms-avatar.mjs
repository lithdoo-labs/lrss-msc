import { avatarVisualItems } from "./visual-geometry.mjs";
import { collectRenderResources, renderPreparationSuspended } from "../../../rendering/render-preparation.mjs";
import { getRenderResourceService } from "../../../resources/render-resource-service.mjs";
import {
  formatSkippedLayers,
  frameDuration,
  frameHolds,
  avatarFrameTransform,
  avatarLayerRects,
} from "../../cms-actor/src/avatar-model.mjs";
import { validateAvatarRenderData } from "./avatar-render-data.mjs";
import { composeCatalogPaintPlan, composeInternalPaintPlan } from "./compose-internal-plan.mjs";
import { BITMAP_CACHE_LIMITS, DecodedResourceOwner, MAX_CONCURRENT_DECODES } from "../../../resources/decoded-resource-owner.mjs";
import { createPaintCoordinator } from "../../../rendering/paint-coordinator.mjs";
import { publishBodyReady } from "./body-presentation.mjs";

// The world item validates and retains the full catalog, including while
// morphed. An avatar only resolves its current binding and action references.
function resolveCatalog(element, binding) {
  const catalog = element.parentElement?.getAvatarCatalog?.(binding);
  if (!catalog) throw new TypeError("Missing avatar catalog binding");
  const {data, actions} = catalog;
  for (const child of element.children) {
    const name = child.getAttribute("name");
    if (!Object.hasOwn(actions, name)) throw new TypeError("Missing catalog action " + name);
    child.installCatalogClip(actions[name].clip);
  }
  element._catalog = catalog;
  return {...data, presentation: binding};
}

function actionSignature(action) {
  if (!action) return "";
  return JSON.stringify(action.frames.map((frame) => ({
    delay: frame.delay ?? null,
    move: frame.move ?? null,
    flip: Boolean(frame.flip),
    rotate: frame.rotate ?? 0,
    showFace: frame.showFace !== false,
    layers: frame.layers.map((layer) => [
      layer.id,
      layer.z,
      layer.resource.namespace,
      layer.resource.key,
      layer.resource.contentVersion,
      layer.width,
      layer.height,
      layer.source ?? null,
      layer.origin,
      layer.priority ?? null,
      layer.tag ?? null,
    ]),
  })));
}

function expressionSignature(expression) {
  if (!expression) return "";
  return JSON.stringify({
    name: expression.name,
    frames: (expression.frames ?? []).map((frame) => ({
      delay: frame.delay ?? null,
      layers: (frame.layers ?? []).map((layer) => [
        layer.id,
        layer.resource.key,
        layer.resource.contentVersion,
        layer.width,
        layer.height,
        layer.source ?? null,
        layer.priority ?? null,
        layer.tag ?? null,
      ]),
    })),
  });
}

const HTMLElementBase = globalThis.HTMLElement ?? class {};
const OBSERVED_ATTRIBUTES = [
  "opacity",
  "action",
  "facing",
  "expression",
  "one-shot-enabled",
  "frame-index",
  "elapsed-ms",
];

/**
 * Independent final compositing-canvas allocation guard for extreme anchors
 * and devicePixelRatio. Not an atlas-image decode memory budget.
 */
export const COMPOSITE_CANVAS_LIMITS = Object.freeze({
  maxDevicePixelRatio: 8,
  maxDeviceWidth: 8_192,
  maxDeviceHeight: 8_192,
  maxDevicePixels: 3_145_728,
});

/**
 * M4 paper-doll renderer — consumes render-ready appearance/actions/sprites.
 */
/**
 * Match the field paint ratio. The stage fill scale stays as it is. Copy the
 * sprite on the logical pixel grid unless that scale already lands on a whole
 * device pixel. `smooth` is set when the stage still has to resample.
 */
export function stagePaintRatio(element) {
  const rawDpr = Number(globalThis.devicePixelRatio);
  const dpr = Number.isFinite(rawDpr) && rawDpr > 1
    ? Math.min(rawDpr, COMPOSITE_CANVAS_LIMITS.maxDevicePixelRatio)
    : 1;
  const diag = element?.closest?.("ms-viewport-frame")?.diagnostics?.();
  if (!diag || !Number.isFinite(diag.scaleX) || !Number.isFinite(diag.scaleY)) {
    return { ratio: dpr, smooth: false };
  }
  const pixelsX = diag.scaleX * dpr;
  const pixelsY = diag.scaleY * dpr;
  const wholeX = Math.round(pixelsX);
  const wholeY = Math.round(pixelsY);
  const aligned = wholeX >= 1
    && wholeX === wholeY
    && wholeX <= COMPOSITE_CANVAS_LIMITS.maxDevicePixelRatio
    && Math.abs(pixelsX - wholeX) < 1e-4
    && Math.abs(pixelsY - wholeY) < 1e-4;
  if (aligned) return { ratio: wholeX, smooth: false };
  return { ratio: 1, smooth: true };
}

export class MsAvatar extends HTMLElementBase {
  static get observedAttributes() {
    return OBSERVED_ATTRIBUTES;
  }

  constructor() {
    super();
    this._context = null;
    this._plan = null;
    this._owner = new DecodedResourceOwner({
      isConnected: () => this._connected === true,
      acquireResource: (declared) => getRenderResourceService(this._context.resources).acquire(declared.resource, {
        width: declared.width, height: declared.height, priority: true,
      }),
      covers: (declared, bitmap) => this._bitmapCoversLayer(declared, bitmap.width, bitmap.height),
      rememberFailures: false,
    });
    this._paintCoordinator = createPaintCoordinator();
    this._abortController = null;
    this._paintEpoch = 0;
    this._paintPending = false;
    this._paintScheduled = false; // a coalesced paint round is queued
    this._paintRequests = 0;      // _requestPaint calls (pre-coalescing)
    this._paintRounds = 0;        // paint rounds actually started
    this._animationHandle = 0;
    this._lastTick = null;
    this._elapsed = 0;
    this._frameIndex = 0;
    this._activeActionName = null;
    this._oneShotAction = null;
    this._pendingAction = null;
    this._fallbackAction = null;
    this._rememberedAction = null;
    this._rememberedBodyKey = null;
    this._expressionFrameIndex = 0;
    this._expressionElapsed = 0;
    this._expressionSignature = "";
    this._connected = false;
    this._parentData = null;
    this._retainedAction = "stand1";
    this._subsystemClock = true;
    this._projectedElapsedMs = 0;
    this._projectedFrameIndex = 0;

    if (typeof this.attachShadow === "function") {
      const shadow = this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = `
        :host { display:block; position:absolute; width:0; height:0; overflow:visible; pointer-events:none; }
        canvas { display:block; position:absolute; image-rendering:pixelated; image-rendering:crisp-edges; overflow:visible; }
      `;
      this._canvas = document.createElement("canvas");
      this._canvas.setAttribute("aria-hidden", "true");
      shadow.append(style, this._canvas);
    }
  }

  getRenderPreparation() {
    // Avatar catalogs describe occupied atlas extents; physical PNGs can include padding.
    // The world item already declares every page, even while morphed.
    const covered = this._catalog && this.parentElement?.getAvatarCatalog?.(this._parentData.presentation) === this._catalog &&
      typeof this.parentElement.getRenderPreparation === "function";
    const resources = covered ? [] : collectRenderResources(this._parentData).map(
      declared => ({ ...declared, exactSize: false, minSize: true }));
    // A retained valid frame stays usable during a warm attribute repaint.
    // New resource identities are independently gated by the scene's leases.
    const state = this.getAttribute("data-render-state");
    return { state: state === "ready" ? "ready" : this._paintPending ? "loading" : state, resources,
      error: this.getAttribute("data-render-error") ?? this.getAttribute("data-resource-error") };
  }

  cancelRenderPreparation({ suspend = false, token } = {}) {
    if (suspend) this._renderSuspension = token;
    this._paintCoordinator.invalidate(); this._paintPending = false; this._stopAnimation(); this._owner.dispose();
  }

  retryRenderPreparation() { this._renderSuspension = null; this.setAttribute("data-render-state", "loading"); this._requestPaint(); }

  connectedCallback() {
    this._connected = true;
    if (!this._abortController || this._abortController.signal.aborted) {
      this._abortController = new AbortController();
    }
    this._syncPosition();
    if (this._subsystemClock) this._applySubsystemPresentation();
    else this._requestPaint();
  }

  disconnectedCallback() {
    this._paintedPose = null;
    this._connected = false;
    if (this._leaseHost) {
      const snapshot = this.getAttribute('data-render-state') === 'ready' ? {canvas: this._canvas} : null;
      this._leaseHost.releaseBodyVisualLease(this._leaseToken, snapshot);
      this._leaseHost = null;
      this._leaseToken = null;
    }
    this._paintCoordinator.invalidate();
    this._paintPending = false;
    if (this._animationHandle) cancelAnimationFrame(this._animationHandle);
    this._animationHandle = 0;
    this._lastTick = null;
    this._abortController?.abort();
    this._abortController = null;
    this._disposeCache();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === "opacity") {
      this._syncOpacity();
      return;
    }
    if (name === "expression" && this._parentData) {
      this._recomposePlanFromDom(true);
      return;
    }
    if (name === "action" && newValue !== oldValue) {
      this._retainedAction = newValue ?? this._retainedAction;
      this._fallbackAction = null;
      this._activeActionName = null;
      if (!this._subsystemClock) {
        this._frameIndex = 0;
        this._elapsed = 0;
        this._lastTick = null;
      }
    }
    if (this._subsystemClock && (name === "frame-index" || name === "elapsed-ms" || name === "action")) {
      this._applySubsystemPresentation();
    }
    if (name === "frame-index" || name === "elapsed-ms") {
      const frameIndex = Number(this.getAttribute("frame-index"));
      const elapsed = Number(this.getAttribute("elapsed-ms"));
      if (Number.isInteger(frameIndex) && frameIndex >= 0) this._frameIndex = frameIndex;
      if (Number.isFinite(elapsed) && elapsed >= 0) this._elapsed = elapsed;
    }
    if ((name === "action" || name === "facing" || name === "expression" || name === "frame-index" || name === "elapsed-ms")
      && this._connected) this._requestPaint();
  }

  _applySubsystemPresentation() {
    const frameIndex = this._readNumberAttribute("frame-index", this._projectedFrameIndex);
    const elapsed = this._readNumberAttribute("elapsed-ms", this._projectedElapsedMs);
    const action = this.getAttribute("action") ?? this._retainedAction;
    const actionChanged = action !== this._retainedAction;
    this._retainedAction = action;
    this._projectedFrameIndex = frameIndex;
    this._projectedElapsedMs = elapsed;
    if (actionChanged || this._activeActionName !== action) {
      this._activeActionName = action;
      this._oneShotAction = null;
    }
    this._frameIndex = Math.max(0, Math.floor(frameIndex));
    this._elapsed = Math.max(0, Math.floor(elapsed));
    this._lastTick = null;
    this._stopAnimation();
    if (this._connected) this._requestPaint();
  }

  _actionChildUpdated() {
    if (this._connected) this._recomposePlanFromDom(true);
  }

  /** Called by LoomRealm before the first managed insertion. */
  receiveRenderContext(context) {
    if (this._context && this._context !== context) return;
    this._context = context;
    this._requestPaint();
  }

  /** Receives the full retained RenderNode.data object. */
  receiveRenderData(data) {
    this._pendingCatalog = null;
    if (data?.fromHost !== true) return this._installAvatarData(data);
    // LoomRealm delivers children before their parent in one synchronous batch.
    this._pendingCatalog = data;
    queueMicrotask(() => {
      if (this._pendingCatalog !== data || !this._connected) return;
      this._pendingCatalog = null;
      this._installAvatarData(data);
    });
  }

  _installAvatarData(data) {
    this._catalog = null;
    try {
      this._parentData = data?.fromHost === true ?
        resolveCatalog(this, data.presentation) : validateAvatarRenderData(data);
      this._recomposePlanFromDom(false);
    } catch (error) {
      this._paintCoordinator.invalidate();
      this._paintPending = false;
      this._plan = null;
      this._parentData = null;
      this._catalog = null;
      this._clearCanvas();
      this.setAttribute("data-render-error", error instanceof Error ? error.message : "Invalid avatar data");
      this.setAttribute("data-render-state", "invalid");
      this._stopAnimation();
    }
  }

  _collectActionClips() {
    const clips = {};
    for (const child of this.children) {
      if (child.localName !== "ms-action" || typeof child.getClipSnapshot !== "function") continue;
      const snapshot = child.getClipSnapshot();
      if (snapshot.status !== "valid" || !snapshot.name) continue;
      clips[snapshot.name] = snapshot.clip;
    }
    return clips;
  }

  _activeExpressionDef() {
    const name = this.getAttribute("expression") ?? "default";
    const expressions = this._parentData?.expressions ?? {};
    return { name, frames: expressions[name]?.frames ?? expressions.default?.frames ?? [{ durationMs: 0, layers: [] }] };
  }

  _recomposePlanFromDom(clipOnly) {
    if (!this._parentData) return;
    const name = this.getAttribute("expression") ?? "default";
    if (!Object.hasOwn(this._parentData.expressions, name)) {
      this._paintCoordinator.invalidate(); this._paintPending = false; this._plan = null;
      this._clearCanvas(); this._stopAnimation();
      this.setAttribute("data-render-state", "invalid");
      this.setAttribute("data-render-error", `missing expression ${name}`);
      return;
    }
    const clips = this._collectActionClips();
    const previous = this._plan;
    const composed = this._catalog
      ? composeCatalogPaintPlan(this._catalog.data, clips)
      : composeInternalPaintPlan(this._parentData, clips);
    const expression = this._activeExpressionDef();
    composed.expression = { name: expression.name, frames: expression.frames.map((frame) => ({
      ...(frame.durationMs > 0 ? { delay: frame.durationMs } : {}),
      layers: frame.layers.map((layer) => {
        const resolved = this._parentData.sprites.items[layer.sprite];
        const page = resolved ? this._parentData.sprites.pages[resolved.page] : null;
        if (!resolved || !page) return null;
        return {
          id: layer.id,
          z: layer.z,
          width: resolved.source.w,
          height: resolved.source.h,
          origin: [...layer.origin],
          resource: { ...page.resource },
          ...(resolved.source.x || resolved.source.y || resolved.source.w !== page.width
            ? { source: { ...resolved.source } }
            : {}),
          ...(layer.anchors ? { anchors: { ...layer.anchors } } : {}),
          ...(Number.isInteger(layer.priority) ? { priority: layer.priority, tag: [...layer.tag] } : {}),
        };
      }).filter(Boolean),
    })) };
    this._plan = composed;
    this._pruneResourceCache();
    this.removeAttribute("data-render-error");
    if (!clipOnly) this._adoptPlan(previous);
    const signature = expressionSignature(composed.expression);
    if (signature !== this._expressionSignature) {
      this._expressionFrameIndex = 0;
      this._expressionElapsed = 0;
      this._expressionSignature = signature;
    }
    this._settleZeroDelay();
    this._requestPaint();
  }

  /** Receives one-shot, transient Render Events; they are never retained in data. */
  receiveRenderEvent(event) {
    if (event?.name !== "action" || typeof event.data?.action !== "string" || event.data.action.length === 0) return;
    const actionName = event.data.action;
    if (!this._plan?.actions?.[actionName]) {
      this._pendingAction = actionName;
      return;
    }
    this._pendingAction = null;
    this._fallbackAction = null;
    this._oneShotAction = actionName;
    this._activeActionName = actionName;
    this._frameIndex = 0;
    this._elapsed = 0;
    this._lastTick = null;
    this._rememberPlayed(actionName);
    this._settleZeroDelay();
    this._requestPaint();
  }

  /**
   * Test/diagnostic surface (not part of the LoomRealm ABI). Reports the
   * current render state, animation position and bitmap-cache occupancy so
   * capacity and leak assertions do not need to poke private fields.
   * `entries`/`bytes` cover the CACHEABLE tier only; decoding bitmaps and
   * evicted-but-still-pinned bitmaps are reported separately.
   */
  diagnostics() {
    return Object.freeze({
      state: this.getAttribute("data-render-state"),
      action: this.getAttribute("data-action"),
      frameIndex: this._frameIndex,
      paintPending: this._paintPending,
      paintRequests: this._paintRequests,
      paintRounds: this._paintRounds,
      oneShotAction: this._oneShotAction,
      pendingAction: this._pendingAction,
      fallbackAction: this._fallbackAction,
      rememberedAction: this._rememberedAction,
      rememberedBodyKey: this._rememberedBodyKey,
      expressionFrame: this._expressionFrameIndex,
      contextInjected: this._context !== null,
      decode: Object.freeze({
        active: this._owner.decodeActive,
        queued: this._owner.decodeQueue.length,
        maxConcurrent: MAX_CONCURRENT_DECODES,
      }),
      cache: Object.freeze({
        entries: this._owner.stats().entries,
        loading: this._owner.stats().loading,
        bytes: this._owner.cacheBytes,
        pendingClose: this._owner.pendingCloseCount,
        pendingCloseBytes: this._owner.pendingCloseBytes,
        maxEntries: BITMAP_CACHE_LIMITS.maxEntries,
      }),
    });
  }

  _syncPosition() {
    // World position is owned by ms-world-item; avatar only offsets its local canvas.
    this._syncOpacity();
  }

  _syncOpacity() {
    if (!this._canvas) return;
    const opacity = this._readNumberAttribute("opacity", 255);
    // Composite body only; do not fade the world item, effects or status text.
    this._canvas.style.opacity = String(Math.min(255, Math.max(0, opacity)) / 255);
  }

  _readNumberAttribute(name, fallback) {
    const raw = this.getAttribute?.(name);
    if (raw === null || raw === undefined || raw.trim() === "") return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  }

  _resolveActiveAction() {
    if (this._oneShotAction && this._plan?.actions?.[this._oneShotAction]) return this._oneShotAction;
    if (this._fallbackAction && this._plan?.actions?.[this._fallbackAction]) return this._fallbackAction;
    const retained = this.getAttribute?.("action") ?? this._retainedAction;
    if (retained && this._plan?.actions?.[retained]) return retained;
    return Object.keys(this._plan?.actions ?? {})[0] ?? null;
  }

  _syncActionState() {
    const next = this._resolveActiveAction();
    if (this._subsystemClock) {
      if (next !== this._activeActionName) this._activeActionName = next;
      this._rememberPlayed(next);
      return next;
    }
    if (next !== this._activeActionName) {
      this._activeActionName = next;
      this._frameIndex = 0;
      this._elapsed = 0;
      this._lastTick = null;
    }
    this._rememberPlayed(next);
    return next;
  }

  _rememberPlayed(actionName) {
    if (!actionName || !this._plan?.bodyKey || !this._plan.actions?.[actionName]) return;
    this._rememberedBodyKey = this._plan.bodyKey;
    this._rememberedAction = actionName;
  }

  _standActionName(plan = this._plan) {
    const named = plan?.locomotionActions?.stand;
    if (named && plan.actions?.[named]) return named;
    if (plan.actions?.stand1) return "stand1";
    return Object.keys(plan.actions ?? {})[0] ?? null;
  }

  /**
   * Apply the plan/event handshake from the adventure adapter contract.
   * A pending action name is consumed by this plan only. An in-progress
   * one-shot survives a plan replacement when its frame list is unchanged.
   * A bodyKey change forgets the previous body's pose.
   */
  _adoptPlan(previous) {
    const plan = this._plan;
    const pending = this._pendingAction;
    this._pendingAction = null;
    const bodyChanged = Boolean(previous?.bodyKey) && plan.bodyKey !== previous.bodyKey;
    if (bodyChanged) {
      this._rememberedAction = null;
      this._rememberedBodyKey = null;
      this._oneShotAction = null;
      this._fallbackAction = null;
    }
    const previousOneShot = bodyChanged ? null : this._oneShotAction;
    const previousFrame = this._frameIndex;
    const previousElapsed = this._elapsed;
    const previousActive = this._activeActionName;

    const assign = (actionName, keepClock) => {
      this._activeActionName = actionName;
      if (keepClock && actionName && plan.actions[actionName]) {
        this._frameIndex = Math.min(previousFrame, plan.actions[actionName].frames.length - 1);
        this._elapsed = previousElapsed;
      } else {
        this._frameIndex = 0;
        this._elapsed = 0;
      }
      this._lastTick = null;
    };
    const sameFrames = (name) => Boolean(previous?.actions?.[name])
      && actionSignature(previous.actions[name]) === actionSignature(plan.actions[name]);

    if (pending && plan.actions[pending]) {
      this._fallbackAction = null;
      this._oneShotAction = pending;
      assign(pending, false);
    } else if (pending) {
      const remembered = !bodyChanged && plan.bodyKey && this._rememberedBodyKey === plan.bodyKey
        ? this._rememberedAction
        : null;
      const stand = this._standActionName(plan);
      const walk = plan.locomotionActions?.walk;
      const jump = plan.locomotionActions?.jump;
      if (remembered && plan.actions[remembered]) {
        const locomotion = remembered === stand || remembered === walk || remembered === jump;
        this._fallbackAction = null;
        if (locomotion) {
          this._oneShotAction = null;
          assign(remembered, previousActive === remembered && sameFrames(remembered));
        } else {
          this._oneShotAction = remembered;
          assign(remembered, sameFrames(remembered));
        }
      } else if (plan.bodyKey) {
        this._oneShotAction = null;
        this._fallbackAction = stand;
        assign(stand, false);
      } else {
        this._oneShotAction = null;
        this._fallbackAction = null;
        assign(this._resolveActiveAction(), false);
      }
    } else if (!bodyChanged && previousOneShot && plan.actions[previousOneShot]) {
      this._fallbackAction = null;
      this._oneShotAction = previousOneShot;
      assign(previousOneShot, sameFrames(previousOneShot));
    } else {
      this._oneShotAction = null;
      this._fallbackAction = null;
      const next = this._resolveActiveAction();
      assign(next, !bodyChanged && previousActive === next && sameFrames(next));
    }

    const signature = expressionSignature(plan.expression);
    if (signature !== this._expressionSignature) {
      this._expressionFrameIndex = 0;
      this._expressionElapsed = 0;
      this._expressionSignature = signature;
    } else if (plan.expression?.frames?.length) {
      this._expressionFrameIndex = Math.min(this._expressionFrameIndex, plan.expression.frames.length - 1);
    }
    this._rememberPlayed(this._activeActionName);
  }

  _expressionLayersFor(frame) {
    if (frame?.showFace === false) return [];
    const expression = this._plan?.expression;
    if (!expression?.frames?.length) return [];
    const index = Math.min(this._expressionFrameIndex, expression.frames.length - 1);
    this._expressionFrameIndex = index;
    return expression.frames[index].layers ?? [];
  }

  /** Skip zero-duration frames before they are held. A one-shot's last zero frame ends it. */
  _settleZeroDelay() {
    let safety = 0;
    while (this._plan && safety < 32) {
      safety += 1;
      const current = this._currentFrame();
      if (!current || frameHolds(current.frame) || frameDuration(current.frame) > 0) return;
      const last = current.action.frames.length - 1;
      const isLast = this._frameIndex >= last;
      if (isLast && this._oneShotAction) {
        this._oneShotAction = null;
        this._activeActionName = null;
        this._frameIndex = 0;
        this._elapsed = 0;
        this._lastTick = null;
        continue;
      }
      if (isLast && !current.action.loop) return;
      this._frameIndex = isLast ? 0 : this._frameIndex + 1;
      this._elapsed = 0;
    }
  }

  _currentFrame() {
    const actionName = this._syncActionState();
    const action = actionName ? this._plan?.actions?.[actionName] : null;
    if (!action?.frames?.length) return null;
    this._frameIndex = Math.min(this._frameIndex, action.frames.length - 1);
    return { actionName, action, frame: action.frames[this._frameIndex] };
  }

  _requestPaint() {
    if (renderPreparationSuspended(this)) return;
    this._syncPosition();
    if (!this._connected || !this._canvas) return;
    this._paintCoordinator.request(() => {
      if (!this._connected || !this._canvas || renderPreparationSuspended(this)) return;
      if (!this._leaseHost && this._parentData?.presentation) {
        const token = this.parentElement?.acquireBodyVisualLease?.(this, this._parentData.presentation);
        if (typeof token === 'number') {
          this._leaseToken = token;
          this._leaseHost = this.parentElement;
        }
      }
      this._settleZeroDelay();
      const current = this._currentFrame();
      if (!this._context || !current) {
        this._paintCoordinator.invalidate();
        this._paintPending = false;
        this._clearCanvas();
        this._stopAnimation();
        return;
      }
      this._lastTick = null;
      // `_paintFrame` owns its error handling (including synchronous throws
      // from cache lookups); the safety net only fires if that handling itself
      // fails, so no rejection can ever escape unhandled.
      this._paintFrame(current).catch((error) => {
        this._paintPending = false;
        this._clearCanvas();
        this.setAttribute("data-render-state", "error");
        this.setAttribute("data-render-error", error instanceof Error ? error.message : String(error));
        this._stopAnimation();
      });
    });
    this._paintRequests = this._paintCoordinator.requests;
  }

  async _paintFrame(current) {
    const epoch = this._paintCoordinator.revision;
    this._paintPending = true;
    this._paintRounds += 1;
    const { actionName, frame } = current;
    const facing = this.getAttribute("facing");
    const prior = this._paintedPose;
    if (this._subsystemClock && prior?.frame === frame && prior.plan === this._plan &&
        prior.expression === this._expressionFrameIndex && prior.facing === facing &&
        prior.actionName === actionName && prior.index === this._frameIndex &&
        prior.lease === this._leaseToken && prior.context === this._context && prior.binding === this._parentData &&
        this.getAttribute("data-render-state") === "ready" && this._canvas.width && this._canvas.height) {
      this._paintPending = false;
      this._ensureAnimationLoop(current.action, frame);
      return;
    }
    const entries = [];
    try {
      // Acquire one by one: `_getBitmapEntry` can throw synchronously (e.g. a
      // cross-plan dimension conflict on a cache hit) partway through the
      // frame, and every pin acquired before the throw must still be
      // released — the finally below is the single release path for every
      // outcome (sync throw, stale discard, draw failure, success).
      const expressionLayers = this._expressionLayersFor(frame);
      const layers = [...frame.layers, ...expressionLayers];
      for (const layer of layers) entries.push(this._getBitmapEntry(layer));
      const bitmaps = await Promise.all(entries.map((entry) => entry.promise));
      // One cold atlas page can satisfy several layers before the decode
      // finishes. Validate every requested crop, not only the first layer
      // that started the shared resource read.
      for (let index = 0; index < layers.length; index += 1) {
        const layer = layers[index];
        const bitmap = bitmaps[index];
        if (!this._bitmapCoversLayer(layer, bitmap.width, bitmap.height)) {
          throw new Error("CONTENT_INVALID " + layer.resource.namespace + "/" + layer.resource.key
            + " crop " + JSON.stringify(layer.source ?? null) + " outside decoded page "
            + bitmap.width + "x" + bitmap.height);
        }
      }
      // A newer paint round, a data update or a disconnect invalidates this
      // round: stale results must never overwrite the newer action.
      if (!this._connected || !this._paintCoordinator.matches(epoch)) return;
      this._paintedPose = null;
      this._drawFrame(frame, layers.map((layer, index) => ({ layer, bitmap: bitmaps[index] })), expressionLayers);
      this._paintedPose = {frame, plan:this._plan, expression:this._expressionFrameIndex, facing,
        actionName, index:this._frameIndex, lease:this._leaseToken, context:this._context, binding:this._parentData};
      this.setAttribute("data-render-state", "ready");
      this._leaseHost?.commitBodyVisualLease(this._leaseToken);
      publishBodyReady(this, this._parentData?.presentation);
      this.removeAttribute("data-render-error");
      this.setAttribute("data-action", actionName);
      this.setAttribute("data-frame", String(this._frameIndex));
      if (this._plan.expression) this.setAttribute("data-expression-frame", String(this._expressionFrameIndex));
      else this.removeAttribute("data-expression-frame");
      this._paintPending = false;
      // The clock remains paused while painting; the first RAF after this
      // completion establishes a fresh timestamp before accumulating delay.
      this._ensureAnimationLoop(current.action, frame);
    } catch (error) {
      if (!this._connected || !this._paintCoordinator.matches(epoch)) return;
      this._paintPending = false;
      this._clearCanvas();
      this.setAttribute("data-render-state", "error");
      this.setAttribute("data-render-error", error instanceof Error ? error.message : "Unable to load avatar resources");
      this._stopAnimation();
    } finally {
      for (const entry of entries) this._owner.unpin(entry);
    }
  }

  _getBitmapEntry(layer) {
    return this._owner.acquire(layer);
  }

  _pruneResourceCache() {
    const used = new Set();
    // Every resolved action and expression layer is backed by a sprite page.
    for (const page of Object.values(this._parentData?.sprites.pages ?? {})) used.add(this._owner.resourceKey(page.resource));
    this._owner.retain(used);
  }

  _disposeCache() {
    this._owner.dispose();
  }

  _bitmapCoversLayer(layer, bitmapWidth, bitmapHeight) {
    if (layer.source) {
      const source = layer.source;
      return source.x >= 0 && source.y >= 0
        && source.x + source.w <= bitmapWidth
        && source.y + source.h <= bitmapHeight;
    }
    return bitmapWidth === layer.width && bitmapHeight === layer.height;
  }

  _drawFrame(frame, layersWithBitmaps, expressionLayers = []) {
    const canvas = this._canvas;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D context is unavailable for ms-avatar");
    const {layout, positioned, skipped} = avatarVisualItems(frame, this._plan.zOrder, expressionLayers);
    const drawItems = positioned
      .map((item) => {
        const entry = layersWithBitmaps.find((candidate) => candidate.layer === item.layer);
        return entry ? { ...item, bitmap: entry.bitmap } : null;
      })
      .filter(Boolean);

    if (drawItems.length === 0) {
      this._clearCanvas();
      if (skipped.length > 0) this.setAttribute("data-skipped-layers", formatSkippedLayers(skipped));
      else this.removeAttribute("data-skipped-layers");
      return;
    }

    const transform = avatarFrameTransform(frame, layout, this.getAttribute("facing"));
    const rects = avatarLayerRects(drawItems, transform);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let rightmost = drawItems[0];
    let lowest = drawItems[0];
    for (let index = 0; index < rects.length; index += 1) {
      const rect = rects[index];
      if (rect.left < minX) minX = rect.left;
      if (rect.right > maxX) { maxX = rect.right; rightmost = drawItems[index]; }
      if (rect.top < minY) minY = rect.top;
      if (rect.bottom > maxY) { maxY = rect.bottom; lowest = drawItems[index]; }
    }
    minX = Math.floor(minX);
    maxX = Math.ceil(maxX);
    minY = Math.floor(minY);
    maxY = Math.ceil(maxY);
    const cssWidth = Math.max(1, maxX - minX);
    const cssHeight = Math.max(1, maxY - minY);
    // devicePixelRatio is environmental (about:flags, zoom, embedded hosts)
    // and can be absurd; clamp it so no host can scale the backing store
    // past the budget below. Inside a viewport the stage scale stays put and
    // this backing uses the logical pixel grid instead of a second resample.
    const { ratio, smooth } = stagePaintRatio(this);

    // Plan validation bounds each SOURCE bitmap, but ±100,000 anchors/origins
    // can still separate valid layers enormously. Reject before the first
    // canvas dimension assignment, or the browser would attempt the huge
    // allocation itself.
    const deviceWidth = Math.ceil(cssWidth * ratio);
    const deviceHeight = Math.ceil(cssHeight * ratio);
    if (deviceWidth > COMPOSITE_CANVAS_LIMITS.maxDeviceWidth
      || deviceHeight > COMPOSITE_CANVAS_LIMITS.maxDeviceHeight
      || deviceWidth * deviceHeight > COMPOSITE_CANVAS_LIMITS.maxDevicePixels) {
      throw new Error(`COMPOSITE_TOO_LARGE composite canvas ${cssWidth}x${cssHeight} CSS px (${deviceWidth}x${deviceHeight} device px at dpr ${ratio}) exceeds the ${COMPOSITE_CANVAS_LIMITS.maxDeviceWidth}/${COMPOSITE_CANVAS_LIMITS.maxDeviceHeight}/${COMPOSITE_CANVAS_LIMITS.maxDevicePixels} composite budget; farthest layers: ${rightmost.layer.id} at x ${Math.round(maxX)}, ${lowest.layer.id} at y ${Math.round(maxY)}`);
    }

    // Reuse the backing store across animation frames: assigning
    // canvas.width/height (even the same value) resets the bitmap, which is
    // wasted work in the steady-animation hot path. Resize only when the
    // device dimensions actually change; otherwise clear explicitly so the
    // previous frame never bleeds through.
    const resized = canvas.width !== deviceWidth || canvas.height !== deviceHeight;
    if (resized) {
      canvas.width = deviceWidth;
      canvas.height = deviceHeight;
    }
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    canvas.style.left = `${minX}px`;
    canvas.style.top = `${minY}px`;
    canvas.style.imageRendering = smooth ? "auto" : "pixelated";
    context.imageSmoothingEnabled = false;
    if (!resized) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, deviceWidth, deviceHeight);
    }
    const { a, b, c, d, e, f } = transform;
    context.setTransform(a * ratio, b * ratio, c * ratio, d * ratio, (e - minX) * ratio, (f - minY) * ratio);

    for (const item of drawItems) {
      const source = item.layer.source;
      if (source) {
        context.drawImage(item.bitmap, source.x, source.y, source.w, source.h, item.left, item.top, item.width, item.height);
      } else {
        context.drawImage(item.bitmap, item.left, item.top, item.width, item.height);
      }
    }
    if (skipped.length > 0) this.setAttribute("data-skipped-layers", formatSkippedLayers(skipped));
    else this.removeAttribute("data-skipped-layers");
  }

  _expressionCanAdvance() {
    const frames = this._plan?.expression?.frames;
    if (!frames || frames.length < 2) return false;
    const frame = frames[Math.min(this._expressionFrameIndex, frames.length - 1)];
    return frame?.delay !== undefined;
  }

  _ensureAnimationLoop(action, frame) {
    if (this._subsystemClock) {
      this._stopAnimation();
      return;
    }
    const duration = frameDuration(frame);
    const holds = frameHolds(frame);
    const zeroSkips = !holds && duration === 0 && (
      this._frameIndex < action.frames.length - 1 || action.loop || this._oneShotAction
    );
    const timed = duration > 0 && (this._oneShotAction !== null || (action.loop && action.frames.length > 1));
    if (!zeroSkips && !timed && !this._expressionCanAdvance()) {
      this._stopAnimation();
      return;
    }
    if (!this._animationHandle && typeof requestAnimationFrame === "function") {
      this._animationHandle = requestAnimationFrame((time) => this._tick(time));
    }
  }

  _tick(time) {
    this._animationHandle = 0;
    if (!this._connected || !this._plan || this._paintPending) return;
    const current = this._currentFrame();
    if (!current) return;
    if (this._lastTick === null) {
      this._lastTick = time;
      this._ensureAnimationLoop(current.action, current.frame);
      return;
    }
    const delta = Math.min(250, Math.max(0, time - this._lastTick));
    this._lastTick = time;
    this._elapsed += delta;
    this._expressionElapsed += delta;

    let frame = current.frame;
    let changed = false;
    let safety = 0;
    while (safety < 32) {
      if (frameHolds(frame)) break;
      const duration = frameDuration(frame);
      const isLast = this._frameIndex >= current.action.frames.length - 1;
      const terminalHold = isLast && !this._oneShotAction && !current.action.loop;
      if (terminalHold && duration === 0) break;
      if (duration > 0 && this._elapsed < duration) break;
      if (duration > 0) this._elapsed -= duration;
      if (isLast && this._oneShotAction) {
        this._oneShotAction = null;
        this._activeActionName = null;
        this._frameIndex = 0;
        this._elapsed = 0;
        changed = true;
        break;
      }
      if (terminalHold) {
        this._frameIndex = current.action.frames.length - 1;
        this._elapsed = 0;
        this._stopAnimation();
        break;
      }
      this._frameIndex = isLast ? 0 : this._frameIndex + 1;
      const next = this._currentFrame();
      if (!next) break;
      frame = next.frame;
      changed = true;
      safety += 1;
    }
    if (this._advanceExpression()) changed = true;

    if (changed) {
      this._lastTick = null;
      this._requestPaint();
    } else {
      this._ensureAnimationLoop(current.action, current.frame);
    }
  }

  _advanceExpression() {
    const frames = this._plan?.expression?.frames;
    if (!frames || frames.length < 2) return false;
    let changed = false;
    let safety = 0;
    while (safety < 32) {
      const index = Math.min(this._expressionFrameIndex, frames.length - 1);
      this._expressionFrameIndex = index;
      const frame = frames[index];
      if (frame.delay === undefined) break;
      const duration = frameDuration(frame);
      if (duration > 0 && this._expressionElapsed < duration) break;
      if (duration > 0) this._expressionElapsed -= duration;
      this._expressionFrameIndex = (index + 1) % frames.length;
      changed = true;
      safety += 1;
      const next = frames[this._expressionFrameIndex];
      if (next.delay === undefined) break;
      if (frameDuration(next) > 0 && this._expressionElapsed < frameDuration(next)) break;
    }
    return changed;
  }

  _stopAnimation() {
    if (this._animationHandle && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this._animationHandle);
    this._animationHandle = 0;
    this._lastTick = null;
  }

  _clearCanvas() {
    this._paintedPose = null;
    if (!this._canvas) return;
    const context = this._canvas.getContext?.("2d");
    context?.clearRect(0, 0, this._canvas.width, this._canvas.height);
    this._canvas.width = 1;
    this._canvas.height = 1;
    this._canvas.style.width = "1px";
    this._canvas.style.height = "1px";
    this._canvas.style.left = "0px";
    this._canvas.style.top = "0px";
  }
}

if (globalThis.customElements) {
  if (!customElements.get("ms-action")) customElements.define("ms-action", MsAction);
  if (!customElements.get("ms-avatar")) customElements.define("ms-avatar", MsAvatar);
}
