import { MAX_REUSABLE_PIXELS, planSurfaces, showSpriteImage } from "../../../rendering/sprite-surfaces.mjs";
import { instanceSurface } from "../../../rendering/instance-surface.mjs";
import { collectRenderResources, renderPreparationSuspended } from "../../../rendering/render-preparation.mjs";
import { acquireSprite } from "./handoff-cache.mjs";
import { frameZoom } from "./effect-zoom.mjs";
import { createPaintCoordinator } from "../../../rendering/paint-coordinator.mjs";
import { publishBodyReady, publishEffectState } from "../../ms-avatar/src/body-presentation.mjs";
import { particleBounds, validateEffectAttrs, validateEffectData, validateMorphAttrs, validateMorphData } from "./validate.mjs";

const HTMLElementBase = globalThis.HTMLElement ?? class {};

function placement(frame, facing, sourceFacing) {
  const mirror = facing !== sourceFacing;
  const originX = frame.origin[0];
  const originY = frame.origin[1];
  const left = mirror ? -(frame.width - originX) : -originX;
  return { left, top: -originY, width: frame.width, height: frame.height, mirror };
}

// A small frame can leave the viewport before the next, larger frame enters.
// Observe the union of the clip's painted pixels, including every batch offset.
// The host itself has zero size and the renderer can switch between img and canvas.
export function effectBounds(clip, facing, instances) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < clip.frames.length; i++) {
    const frame = clip.frames[i];
    const box = placement(frame, facing, clip.sourceFacing);
    if (clip.rotatePeriod) {
      // A corner can remain visible after the unrotated rectangle leaves the viewport.
      const radius = Math.ceil(Math.hypot(Math.max(-box.left, box.left + box.width),
        Math.max(-box.top, box.top + box.height)));
      left = top = -radius;
      right = bottom = radius;
      continue;
    }
    if (clip.zoom?.[i]) {
      // Include both endpoints. Integer division can move an intermediate
      // edge outside their union, particularly for a mirrored remote origin.
      const sample = frameZoom(clip,i,box.mirror);
      const pad = box.mirror ? 4 + Math.ceil(2*Math.abs(frame.origin[0])/frame.width) : 1;
      for (const b of [sample(0),sample(Infinity)]) {
        left = Math.min(left,b.left-pad);
        top = Math.min(top,b.top);
        right = Math.max(right,b.left+b.width+pad);
        bottom = Math.max(bottom,b.top+b.height+1);
      }
      continue;
    }
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.left + box.width);
    bottom = Math.max(bottom, box.top + box.height);
  }
  if (instances?.length) {
    const xs = instances.map(p => p[0]), ys = instances.map(p => p[1]);
    left += Math.min(...xs);
    top += Math.min(...ys);
    right += Math.max(...xs);
    bottom += Math.max(...ys);
  }
  return {left, top, width:right-left, height:bottom-top};
}

let effectObserver;
function effectIntersections(entries) {
  for (const {target, isIntersecting} of entries) {
    const host = target.getRootNode().host;
    if (host?._effectProbe !== target) continue;
    const resume = host._offscreen && isIntersecting;
    host._offscreen = !isIntersecting;
    if (resume) host._schedule();
  }
}

// Reserve at most 512 KiB of RGBA pixels for a shared clip size. Very small
// frames keep their own size instead of clearing a mostly empty large surface.
function clipSurface(clip) {
  if (!clip || clip.particles || clip.frames.length < 2) return null;
  let width = 0, height = 0;
  for (const frame of clip.frames) {
    width = Math.max(width, frame.width);
    height = Math.max(height, frame.height);
  }
  return clip.fixedSurface || width * height <= MAX_REUSABLE_PIXELS ? { width, height } : null;
}

// Resizing resets both the backing store and transform. Reused surfaces
// instead need an explicit reset, including after a mirrored atlas frame.
function prepareSurface(canvas, width, height, replace = false) {
  const reuse = canvas.width === width && canvas.height === height;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (reuse) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!replace) ctx.clearRect(0, 0, width, height);
  }
  // "copy" clears even the transparent padding in the same draw operation.
  ctx.globalCompositeOperation = replace ? "copy" : "source-over";
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

function drawFrame(context, bitmap, frame) {
  const {sourceX = 0, sourceY = 0, width, height, pieces} = frame;
  if (pieces) {
    for (const [x,y,w,h,dx,dy] of pieces) context.drawImage(bitmap,x,y,w,h,dx,dy,w,h);
  } else context.drawImage(bitmap, sourceX, sourceY, width, height, 0, 0, width, height);
}

// All coordinates are relative to one fixed world anchor. Draw in spawn order.
// Return the next actual frame change so elapsed-only ticks can skip painting.
export function drawParticles(context, clip, box, elapsed, bitmaps) {
  if (clip.particles.mist) {
    for (const {first, x, y, phaseMs} of clip.particles.sprites) {
      const {origin, width, height, durationMs, sourceX = 0, sourceY = 0} = clip.frames[first];
      const phase = (elapsed + phaseMs) % (durationMs * 2);
      const rise = Math.min(phase, durationMs*2 - phase);
      context.globalAlpha = Math.round(128 + 127 * rise / durationMs) / 255;
      context.drawImage(bitmaps[first], sourceX, sourceY, width, height,
        x - origin[0] - box.left, y - origin[1] - box.top, width, height);
    }
    context.globalAlpha = 1;
    return elapsed + 1;
  }
  const {motion} = clip.particles;
  let next = Infinity;
  for (const sprite of clip.particles.sprites) {
    let boundary = sprite.at;
    if (boundary > elapsed) return Math.min(next, boundary);
    for (let i = sprite.first; i < sprite.end; i++) {
      const frame = clip.frames[i];
      boundary += frame.durationMs;
      if (boundary <= elapsed) continue;
      next = Math.min(next, boundary);
      const {origin, width, height, sourceX = 0, sourceY = 0} = frame;
      // Shape2D 5140809f evaluates the signed displacement before adding
      // the anchor. Multiply first to keep exact integer boundaries.
      const duration = sprite.travelMs ?? motion?.durationMs;
      const age = elapsed - sprite.at;
      const dx = motion ? Math.trunc(motion.dx * Math.min(age,duration) / duration) : 0;
      const dy = motion ? Math.trunc((sprite.driftY ?? motion.dy) * Math.min(age,duration) / duration) : 0;
      if (motion && age < duration) next = Math.min(next, elapsed + 1);
      if (sprite.alpha !== undefined) context.globalAlpha = sprite.alpha / 255;
      context.drawImage(bitmaps[i], sourceX, sourceY, width, height,
        sprite.x + dx - origin[0] - box.left, sprite.y + dy - origin[1] - box.top, width, height);
      if (sprite.alpha !== undefined) context.globalAlpha = 1;
      break;
    }
  }
  return next;
}

class SkillSprite extends HTMLElementBase {
  constructor(kind) {
    super();
    this._kind = kind;
    this._context = null;
    this._data = null;
    this._connected = false;
    this._coordinator = createPaintCoordinator();
    this._resources = null;
    this._owner = null;
    this._leaseToken = null;
    this._leaseHost = null;
    this._hasPaint = false;
    this._draws = this._resizes = this._opacityChanges = 0;
    if (typeof this.attachShadow === "function") {
      const shadow = this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      this._style = style;
      style.textContent = ":host{display:block;position:absolute;width:0;height:0;overflow:visible;pointer-events:none}canvas{position:absolute;image-rendering:pixelated}";
      this._canvas = document.createElement("canvas");
      shadow.append(style, this._canvas);
    }
  }

  getRenderPreparation() {
    return { state: this.getAttribute("data-render-state"), resources: collectRenderResources(this._data),
      error: this.getAttribute("data-render-error") ?? this.getAttribute("data-resource-error") };
  }

  cancelRenderPreparation({ suspend = false, token } = {}) {
    if (suspend) this._renderSuspension = token;
    this._coordinator.invalidate();
    this._resources?.close(); this._resources = null; this._owner = null;
    this._effectPreparation = null;
  }

  retryRenderPreparation() {
    this.cancelRenderPreparation(); this._renderSuspension = null;
    this.removeAttribute('data-render-error'); this.removeAttribute('data-resource-error');
    this.setAttribute("data-render-state", "loading"); this._retainResources(); this._schedule();
  }

  connectedCallback() {
    this._connected = true;
    try { this._retainResources(); } catch (error) { this._invalidData(error); return; }
    this._syncOpacity();
    this._placeHost();
    this._schedule();
  }

  disconnectedCallback() {
    this._connected = false;
    this._stopObservingEffect();
    this._coordinator.invalidate();
    if (this._kind === "morph" && this._leaseToken !== null) {
      const snapshot = this._hasPaint ? { canvas: this._canvas, facing: this.getAttribute("facing") } : null;
      const host = this._leaseHost ?? this.parentElement;
      host?.releaseBodyVisualLease?.(this._leaseToken, snapshot);
      this._leaseToken = null;
      this._leaseHost = null;
    }
    this._resources?.close();
    this._resources = null;
    this._owner = null;
    this._hasPaint = false;
    this._effectPreparation = null;
    if (this._kind === "effect") {
      this._zoom = null;
      if (this._canvas) { showSpriteImage(this._canvas); this._canvas.width = this._canvas.height = 0; }
    }
  }

  receiveRenderContext(context) {
    if (this._context && this._context !== context) return;
    this._context = context;
    try { this._retainResources(); } catch (error) { this._invalidData(error); return; }
    this._schedule();
  }

  receiveRenderData(data) {
    try {
      const previous = this._data;
      this._data = this._kind === "morph" ? validateMorphData(data) : validateEffectData(data);
      const clip = this._data.clip;
      this._zoom = null;
      this._surface = clipSurface(clip);
      this._segments = clip && !clip.particles && !clip.fixedSurface &&
        (clip.frames[0]?.resource.key.startsWith("mob/") || clip.frames[0]?.resource.key.includes("/hit/"))
        ? planSurfaces(clip.frames) : null;
      this._particleBox = data.clip?.particles ? particleBounds(data.clip) : null;
      this._particleFrames = this._particleBox ? new Array(clip.frames.length) : null;
      this._nextParticleMs = 0;
      if (this._kind === "effect") {
        this._boundsDirty = true;
        // Reused hosts must prepare and acknowledge a new binding even if
        // the previous occupant ended its animation outside the viewport.
        if (previous?.presentation?.effectKey !== data.presentation?.effectKey ||
            previous?.presentation?.sceneEpoch !== data.presentation?.sceneEpoch) {
          this._stopObservingEffect();
          this._effectPreparation = null;
          if (previous && this._data.presentation?.notifyReady === false) {
            // A drop and its hit share a host. Never display the old pixels
            // at the new depth if the first hit frame is cold or fails.
            this._hasPaint = false;
            const image = this._canvas?._spriteImage;
            if (image) image.style.display = "none";
            else if (this._canvas?.width && this._canvas.height &&
                previous.clip?.frames[0].resource.key === "skill/3211004/special/0/0" &&
                clip.frames[0].resource.key === "skill/3211004/special/0/0") {
              // Successive volleys recycle the same slots. Keep the bounded
              // backing store but never expose the old pixels during a rebind.
              const context = this._canvas.getContext("2d");
              context.setTransform(1,0,0,1,0,0);
              context.clearRect(0,0,this._canvas.width,this._canvas.height);
            }
            else if (this._canvas) this._canvas.width = this._canvas.height = 0;
          }
        }
      }
      this._retainResources();
      this.removeAttribute("data-render-error");
      this._schedule();
    } catch (error) {
      this._invalidData(error);
    }
  }

  _invalidData(error) {
    this._stopObservingEffect();
    this._coordinator.invalidate();
    this._data = null;
    this._resources?.close();
    this._resources = null;
    this._owner = null;
    this.setAttribute("data-render-state", "invalid");
    this.setAttribute("data-render-error", error instanceof Error ? error.message : "invalid");
  }

  _retainResources() {
    if (renderPreparationSuspended(this)) return;
    if (!this._connected || !this._context || !this._data) return;
    this._resources = acquireSprite(this._context.resources, this._resources, this._data.presentation?.sceneEpoch);
    this._resources.retain(this._kind === "morph"
      ? Object.values(this._data.actions).flatMap((action) => action.frames)
      : this._data.clip.frames);
    this._owner = this._resources.owner;
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === "opacity") {
      this._syncOpacity();
      // CSS opacity does not change pixels. Preserve an in-flight first paint.
      return;
    }
    if (name === "elapsed-ms") {
      this.setAttribute("data-elapsed-ms", newValue ?? "");
      if (this._zoom) this._placeCanvas(this._zoom(Number(newValue)));
      if (this._data?.clip?.rotatePeriod) this._rotateEffect();
      if (this._particleBox && (Number(newValue) >= this._nextParticleMs || Number(newValue) < Number(oldValue))) {
        this._schedule();
      }
      return;
    }
    if (name === "world-x" || name === "world-y" || name === "stack-rank" || name === "scale-percent" || name === "visible") {
      this._placeHost(name);
      if (name === "visible") {
        if (newValue === "false") this._stopObservingEffect();
        else {
          const reveal = oldValue === "false" && newValue === "true" && this._coordinator.matches(this._hiddenRevision);
          this._schedule();
          if (reveal) this._revealRevision = this._coordinator.revision;
        }
      }
      return;
    }
    if (name === "instances" || name === "facing") this._boundsDirty = true;
    this._coordinator.invalidate();
    this._schedule();
  }

  diagnostics() {
    return Object.freeze({
      state: this.getAttribute("data-render-state"),
      paintRequests: this._coordinator.requests,
      draws: this._draws, resizes: this._resizes, opacityChanges:this._opacityChanges,
      cache: this._resources?.diagnostics() ?? null,
    });
  }

  _placeHost(changed) {
    if (!this._connected || !this._canvas || this._kind !== "effect") return;
    if (!changed || changed === "visible") {
      const display = this.getAttribute("visible") === "false" ? "none" : "block";
      if (this._canvas.style.display !== display) this._canvas.style.display = display;
      if (this._canvas._spriteImage) this._canvas._spriteImage.style.display = display;
      if (changed) return;
    }
    // Private stylesheet starts with :host. Render owns the host attribute set.
    const style = this._style.sheet?.cssRules[0]?.style;
    if (!style) return;
    if (!changed || changed === "world-x") this._placeValue(style, "world-x", "left", "px");
    if (!changed || changed === "world-y") this._placeValue(style, "world-y", "top", "px");
    if (!changed || changed === "stack-rank") this._placeValue(style, "stack-rank", "zIndex", "");
    // The zero-sized host is at the authored origin, for either bitmap backend.
    if (!changed || changed === "scale-percent") {
      const percent=Number(this.getAttribute("scale-percent") ?? 100);
      style.scale=percent===100 ? "" : String(percent/100);
    }
  }

  _placeValue(style, attribute, property, suffix) {
    const value = Number(this.getAttribute(attribute));
    if (!Number.isFinite(value)) return;
    const css = value + suffix;
    if (style[property] !== css) style[property] = css;
  }

  _prepareEffect() {
    if (this._kind !== "effect" || (!this._data?.presentation && !this._particleBox)) return Promise.resolve();
    if (this._effectPreparation?.data === this._data) return this._effectPreparation.promise;
    const resources = this._resources;
    const entries = [];
    const promise = (async () => {
      try {
        for (const frame of this._data.clip.frames) entries.push(resources.acquire(frame));
        await Promise.all(entries.map((entry) => entry.promise));
      } finally {
        for (const entry of entries) resources.unpin(entry);
      }
    })();
    this._effectPreparation = { data: this._data, promise };
    return promise;
  }

  _syncOpacity() {
    if (!this._canvas) return;
    const raw = this.getAttribute("opacity");
    const value = raw === null || raw.trim() === "" ? 255 : Number(raw);
    const opacity = Number.isFinite(value) ? Math.min(255, Math.max(0, value)) : 255;
    this._opacityChanges++;
    this._canvas.style.opacity = String(opacity / 255);
    if (this._canvas._spriteImage) this._canvas._spriteImage.style.opacity = this._canvas.style.opacity;
  }

  _particlePlacement(selection) {
    const box = this._particleBox;
    if (box && this._data.clip.particles.motion && selection.facing !== selection.sourceFacing)
      return {...box, left:-box.left-box.width, mirror:true};
    return box;
  }

  _observeEffect(selection) {
    if (this._effectProbe && !this._boundsDirty) return;
    this._boundsDirty = false;
    if (typeof IntersectionObserver !== "function" || this.getAttribute("visible") === "false") return;
    const box = this._particlePlacement(selection) ?? effectBounds(this._data.clip, selection.facing, selection.instances);
    const probe = this._effectProbe ?? this.ownerDocument.createElement("span");
    probe.style.cssText = `position:absolute;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;pointer-events:none`;
    if (this._effectProbe) return;
    this._effectProbe = probe;
    this.shadowRoot.append(probe);
    effectObserver ??= new IntersectionObserver(effectIntersections);
    effectObserver.observe(probe);
  }

  _stopObservingEffect() {
    if (!this._effectProbe) return;
    effectObserver.unobserve(this._effectProbe);
    this._effectProbe.remove();
    this._effectProbe = null;
    this._offscreen = false;
  }

  _schedule() {
    if (renderPreparationSuspended(this)) return;
    if (!this._connected) return;
    if (this._offscreen && !this._boundsDirty && this.getAttribute("data-render-state") === "ready") return;
    this._coordinator.request(this._paintFrame ??= (epoch) => this._paint(epoch));
  }

  _selection() {
    if (!this._data) return null;
    if (this._kind === "morph") {
      const attrs = validateMorphAttrs({
        action: this.getAttribute("action"),
        facing: this.getAttribute("facing"),
        "frame-index": this.getAttribute("frame-index"),
        "elapsed-ms": this.getAttribute("elapsed-ms"),
        opacity: this.getAttribute("opacity") ?? "255",
      }, this._data);
      const action = this._data.actions[attrs.action];
      return { frame: action.frames[attrs.frameIndex], facing: attrs.facing, sourceFacing: action.sourceFacing, action: attrs.action };
    }
    const attrs = validateEffectAttrs({
      ...(this.getAttribute('instances') !== null && {instances:this.getAttribute('instances')}),
      "world-x": this.getAttribute("world-x"),
      "world-y": this.getAttribute("world-y"),
      "stack-rank": this.getAttribute("stack-rank"),
      visible: this.getAttribute("visible"),
      facing: this.getAttribute("facing"),
      "frame-index": this.getAttribute("frame-index"),
      "elapsed-ms": this.getAttribute("elapsed-ms"),
      opacity: this.getAttribute("opacity") ?? "255",
    }, this._data);
    return { frame: this._data.clip.frames[attrs.frameIndex], surface: this._segments?.[attrs.frameIndex], facing: attrs.facing, sourceFacing: this._data.clip.sourceFacing, instances:attrs.instances };
  }

  _paint(epoch) {
    if (renderPreparationSuspended(this)) return;
    let selection;
    try {
      selection = this._selection();
    } catch (error) {
      if (!this._coordinator.matches(epoch)) return;
      this.setAttribute("data-render-state", this._hasPaint ? "stale" : "error");
      this.setAttribute("data-render-error", error instanceof Error ? error.message : "invalid");
      return;
    }
    if (!selection || !this._resources) {
      this.setAttribute("data-render-state", "loading");
      return;
    }
    if (this._kind === "morph") this._ensureLease();
    else {
      this._observeEffect(selection);
      // Validate the final attrs as usual. A new frame, facing, spread or
      // binding in the same patch invalidates the prepared pixels.
      if (epoch === this._revealRevision && this.getAttribute("data-render-state") === "ready") return;
      if (this._offscreen && this.getAttribute("data-render-state") === "ready") return;
    }
    const resources = this._resources;
    const commit = (bitmap) => {
      if (!this._coordinator.matches(epoch) || !this._connected) return;
      const {width, height} = this._canvas;
      this._draw(selection, bitmap);
      this._hiddenRevision = this._kind === "effect" && this._data.presentation?.notifyReady === false &&
        this.getAttribute("visible") === "false" && selection.frame.resource.key.startsWith("skill/3211004/")
        ? epoch : null;
      this._draws++;
      if (this._canvas.width !== width || this._canvas.height !== height) this._resizes++;
      this._hasPaint = true;
      if (this.getAttribute("data-render-state") !== "ready") this.setAttribute("data-render-state", "ready");
      if (this._kind === "morph") publishBodyReady(this, this._data?.presentation);
      else if (this._data.presentation?.notifyReady !== false) publishEffectState(this, this._data.presentation);
      this.removeAttribute("data-render-error");
      if (this._kind === "morph" && this._leaseToken !== null) {
        this.parentElement?.commitBodyVisualLease?.(this._leaseToken);
      }
    };
    const fail = (error) => {
      if (!this._coordinator.matches(epoch) || !this._connected) return;
      this.setAttribute("data-render-state", this._hasPaint ? "stale" : "error");
      this.setAttribute("data-render-error", error instanceof Error ? error.message : "resource");
      if (this._kind === "effect") publishEffectState(this, this._data?.presentation, true);
      if (this._kind === "morph" && this._leaseToken !== null) {
        this.parentElement?.failBodyVisualLease?.(this._leaseToken);
      }
    };
    let entry;
    let released = false;
    const release = () => { if (entry && !released) { released = true; resources.unpin(entry); } };
    try {
      entry = resources.acquire(selection.frame);
      const effectReady = this._kind !== "effect" || (!this._data.presentation && !this._particleBox)
        || this._data.clip.frames.every((frame) => this._owner.cache.get(this._owner.resourceKey(frame.resource))?.bitmap);
      // A prepared frame is immediately paintable; do not mark a cache hit as loading.
      if (entry.bitmap && effectReady) {
        try { commit(entry.bitmap); } finally { release(); }
        return;
      }
      this.setAttribute("data-render-state", "loading");
      Promise.all([entry.promise, this._prepareEffect()]).then(([bitmap]) => commit(bitmap))
        .catch(fail).finally(release);
    } catch (error) { release(); fail(error); }
  }

  _draw(selection, bitmap) {
    if (this._data?.clip?.rotatePeriod || this._canvas.style.rotate) this._rotateEffect();
    if (this._particleBox) {
      const box = this._particleBox, clip = this._data.clip;
      const bitmaps = this._particleFrames;
      for (let i = 0; i < bitmaps.length; i++) {
        bitmaps[i] = this._owner.cache.get(this._owner.resourceKey(clip.frames[i].resource)).bitmap;
      }
      const canvas = this._canvas;
      const context = prepareSurface(canvas, box.width, box.height);
      const placed = this._particlePlacement(selection);
      if (placed.mirror) context.setTransform(-1,0,0,1,box.width,0);
      try {
        this._nextParticleMs = drawParticles(context, clip, box, Number(this.getAttribute("elapsed-ms")), bitmaps);
      } finally {
        bitmaps.fill(null);
      }
      this._placeCanvas(placed);
      return;
    }
    const box = placement(selection.frame, selection.facing, selection.sourceFacing);
    const {sourceX = 0, sourceY = 0, width, height, pieces} = selection.frame;
    // A closed or missing bitmap must not resize away the last good frame.
    if (!bitmap || bitmap.width < (pieces ? selection.frame.pageWidth : sourceX + width) ||
        bitmap.height < (pieces ? selection.frame.pageHeight : sourceY + height)) {
      throw new TypeError("unavailable effect bitmap");
    }
    const clip = this._data?.clip;
    // Crop once to the native canvas. Only change its CSS rectangle as the
    // clock advances. An atlas neighbour or surface padding must never scale.
    this._zoom = clip?.zoom ? frameZoom(clip,clip.frames.indexOf(selection.frame),box.mirror) : null;
    const standalone = !pieces && !this._zoom && !clip?.rotatePeriod && !selection.instances && !sourceX && !sourceY &&
      width === bitmap.width && height === bitmap.height && selection.surface;
    // The last two Eruption flashes share an atlas, like all four drops.
    // Keep the first frame's image host at each target's own depth instead
    // of switching every target to a new canvas on the same 120 ms tick.
    const key = selection.frame.resource?.key;
    const crop = !pieces && !selection.instances && !this._zoom &&
      (key === "drop/items" || key === "skill/3211004/hit/0/sheet0") ? selection.frame : null;
    if (showSpriteImage(this._canvas, (standalone || crop) && bitmap, box.mirror, box.left, box.top, crop)) return;
    if (selection.instances) {
      const offsets = selection.instances;
      const w = width + Math.max(...offsets.map(o=>o[0]));
      const h = height + Math.max(...offsets.map(o=>o[1]));
      Object.assign(box, instanceSurface(selection.frame, w, h, offsets.length, this._canvas));
      const ctx = prepareSurface(this._canvas,box.width,box.height);
      for (const [dx,dy] of offsets) {
        if (box.mirror) ctx.setTransform(-1,0,0,1,dx+width,dy);
        else ctx.setTransform(1,0,0,1,dx,dy);
        drawFrame(ctx,bitmap,selection.frame);
      }
      this._placeCanvas(box);
      return;
    }
    const size = !this._zoom && (selection.surface ?? this._surface);
    if (size && (selection.surface || size.width * size.height <= 4 * width * height)) {
      box.width = size.width;
      box.height = size.height;
    }
    const context = prepareSurface(this._canvas, box.width, box.height, !pieces);
    if (box.mirror) context.setTransform(-1, 0, 0, 1, width, 0);
    drawFrame(context,bitmap,selection.frame);
    this._placeCanvas(this._zoom ? this._zoom(Number(this.getAttribute("elapsed-ms"))) : box);
  }

  _rotateEffect() {
    const period = this._data?.clip?.rotatePeriod;
    const elapsed = Number(this.getAttribute('elapsed-ms'));
    const facing = this.getAttribute('facing');
    const sign = facing === 'right' ? 1 : -1;
    const anchor = period && placement(this._data.clip.frames[0],facing,this._data.clip.sourceFacing);
    this._canvas.style.transformOrigin = anchor ? -anchor.left + 'px ' + -anchor.top + 'px' : '';
    const start=this._data?.clip?.rotateStartTurns ?? 0;
    this._canvas.style.rotate = period ? start + sign * (elapsed % period) / period + 'turn' : '';
  }

  _placeCanvas(box) {
    const canvas = this._canvas;
    const last = this._paintBox;
    if (last?.left !== box.left) canvas.style.left = `${box.left}px`;
    if (last?.top !== box.top) canvas.style.top = `${box.top}px`;
    if (last?.width !== box.width) canvas.style.width = `${box.width}px`;
    if (last?.height !== box.height) canvas.style.height = `${box.height}px`;
    this._paintBox = box;
  }

  _ensureLease() {
    const presentation = this._data?.presentation;
    if (!presentation || this._leaseToken !== null) return;
    const host = this.parentElement;
    const token = host?.acquireBodyVisualLease?.(this, presentation);
    if (typeof token === "number") {
      this._leaseToken = token;
      this._leaseHost = host;
    }
  }
}

export class MsMorph extends SkillSprite {
  static get observedAttributes() {
    return ["action", "facing", "frame-index", "elapsed-ms", "opacity"];
  }

  constructor() {
    super("morph");
  }
}

export class MsEffect extends SkillSprite {
  static get observedAttributes() {
    return ["world-x", "world-y", "stack-rank", "visible", "facing", "frame-index", "elapsed-ms", "opacity", "instances", "scale-percent"];
  }

  constructor() {
    super("effect");
  }
}

if (globalThis.customElements) {
  if (!customElements.get("ms-morph")) customElements.define("ms-morph", MsMorph);
  if (!customElements.get("ms-effect")) customElements.define("ms-effect", MsEffect);
}
