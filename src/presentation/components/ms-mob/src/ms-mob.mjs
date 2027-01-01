import { mobSurfaces, showSpriteImage } from "../../../rendering/sprite-surfaces.mjs";
import { getRenderResourceService } from "../../../resources/render-resource-service.mjs";
import { renderPreparationSuspended } from "../../../rendering/render-preparation.mjs";
import { createPaintCoordinator } from "../../../rendering/paint-coordinator.mjs";
import { mobDecimalAttr, validateMobData, validateMobAttrs, collectMobRenderResources } from "./validate.mjs";

const MobHTMLElement = globalThis.HTMLElement ?? class {};

/** Origin-anchored sprite. No simulation clock, player screenshot lease or body events. */
export class MsMob extends MobHTMLElement {
  static get observedAttributes() { return ["action", "facing", "frame-index", "elapsed-ms", "opacity"]; }
  constructor() {
    super();
    this._connected = false; this._context = null; this._data = null;
    this._signature = null; this._painted = null; this._lease = null;
    this._error = null; this._coordinator = createPaintCoordinator(); this._paints = this._resizes = this._views = 0;
    if (this.attachShadow) {
      const shadow = this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = ":host{display:block;position:absolute;width:0;height:0;overflow:visible;pointer-events:none}canvas{position:absolute;image-rendering:pixelated}" +
        ':host([data-render-state="ready"][mob-speech]:not([mob-speech=""]))::before{content:attr(mob-speech);position:absolute;left:0;' +
        'bottom:calc(var(--mob-top,0px) + 12px);transform:translateX(-50%);width:max-content;max-width:156px;' +
        'font:12px/14px sans-serif;color:#000;background:white;border:1px solid #333;border-radius:6px;padding:5px 6px;text-align:center}' +
        ':host([data-render-state="ready"][mob-speech]:not([mob-speech=""]):not([mob-name]))::after{content:"";position:absolute;left:-5px;' +
        'bottom:calc(var(--mob-top,0px) + 8px);width:9px;height:9px;transform:rotate(45deg);background:white;border:solid #333;border-width:0 1px 1px 0}' +
        ':host([data-render-state="ready"][mob-name]:not([mob-name=""]))::after{content:attr(mob-name);position:absolute;left:0;top:4px;' +
        'transform:translateX(-50%);white-space:nowrap;font:12px/16px sans-serif;color:#ffffa0;' +
        'text-shadow:1px 1px #15202b,-1px -1px #15202b,-1px 1px #15202b,1px -1px #15202b,0 0 3px #15202b}';
      this._canvas = document.createElement("canvas"); this._canvas.setAttribute("aria-hidden", "true");
      shadow.append(style, this._canvas);
    }
  }
  connectedCallback() { this._connected = true; this._schedule(); }
  disconnectedCallback() { this._connected = false; this.cancelRenderPreparation(); this._clear(); }
  receiveRenderContext(context) {
    if (this._context && this._context !== context) return;
    this._context = context; this._schedule();
  }
  receiveRenderData(data) {
    try {
      validateMobData(data);
      const signature = JSON.stringify(data);
      if (signature === this._signature) return;
      this.cancelRenderPreparation(); this._clear();
      this._data = structuredClone(data);
      this._surfaces = mobSurfaces(this._data.actions);
      // Scene preparation can retain this list across effect-only mutations.
      this._preparationResources = Object.freeze(collectMobRenderResources(this._data).map(d =>
        Object.freeze({...d, resource: Object.freeze(d.resource), mime: 'image/png'})));
      this._signature = signature; this._error = null;
      this.removeAttribute("data-render-error"); this.setAttribute("data-render-state", "loading"); this._schedule();
    } catch (error) {
      this.cancelRenderPreparation(); this._data = null; this._signature = null; this._clear(); this._fail(error, "invalid");
    }
  }
  attributeChangedCallback(name, oldValue, value) {
    if (oldValue === value) return;
    if ((name === "elapsed-ms" || name === "opacity") && this._data) {
      if (name === "opacity") this._opacityDirty = true;
      if (!this._attrsQueued) {
        this._attrsQueued = true;
        this._flushAttrs ??= () => {
          this._attrsQueued = false;
          if (!this._data || !this._connected || renderPreparationSuspended(this) || this._error) return;
          const opacityDirty = this._opacityDirty;
          this._opacityDirty = false;
          try {
            const action = this._data.actions[this.getAttribute("action")];
            if (!opacityDirty && action?.playback?.mode === "loop") {
              // Loop age cannot affect the selected frame. Every other attribute
              // has its own callback, and once/frozen actions still validate phase.
              mobDecimalAttr(this.getAttribute("elapsed-ms"));
              return;
            }
            this._setOpacity(this._selection().attrs.opacity);
          }
          catch (error) { this._fail(error, "invalid"); }
        };
        queueMicrotask(this._flushAttrs);
      }
      return;
    }
    this._schedule();
  }
  getRenderPreparation() {
    return { state: this.getAttribute("data-render-state"), resources: this._data ? this._preparationResources : [], error: this._error };
  }
  cancelRenderPreparation({ suspend = false, token } = {}) {
    if (suspend) this._renderSuspension = token;
    this._paintScene?.forgetPaint?.(this); this._paintScene = null;
    this._coordinator.invalidate(); this._lease?.release(); this._lease = null; this._painted = null;
  }
  retryRenderPreparation() {
    this.cancelRenderPreparation(); this._renderSuspension = null; this._error = null;
    if (!this._data) { this._fail(new Error("missing valid Mob data"), "invalid"); return; }
    this.removeAttribute("data-render-error"); this.setAttribute("data-render-state", "loading"); this._schedule();
  }
  diagnostics() { return { state: this.getAttribute("data-render-state"), paints: this._paints, resizes: this._resizes, views: this._views, requests: this._coordinator.requests }; }
  _setOpacity(opacity) {
    const canvas = this._canvas;
    canvas.style.opacity = String(opacity / 255);
    if (canvas._spriteImage) canvas._spriteImage.style.opacity = canvas.style.opacity;
  }
  _clear() { if (this._canvas) { showSpriteImage(this._canvas); this._canvas.width = this._canvas.height = 0; } }
  _selection() {
    const attrs = {
      action: this.getAttribute("action"), facing: this.getAttribute("facing"),
      "frame-index": this.getAttribute("frame-index"), "elapsed-ms": this.getAttribute("elapsed-ms"),
    };
    const opacity = this.getAttribute("opacity");
    if (opacity !== null) attrs.opacity = opacity;
    const parsed = validateMobAttrs(attrs, this._data), action = this._data.actions[parsed.action];
    return { attrs: parsed, frame: action.frames[parsed.frameIndex],
      mirror: this._data.mirroring === "directional" && parsed.facing !== action.sourceFacing };
  }
  _fail(error, state = "error") {
    this.cancelRenderPreparation(); this._error = error.message ?? String(error);
    this.setAttribute("data-render-error", this._error); this.setAttribute("data-render-state", state);
  }
  _schedule() {
    if (!this._connected || renderPreparationSuspended(this) || this._error) return;
    if (!this._data || !this._context) { this.setAttribute("data-render-state", "loading"); return; }
    this._coordinator.request(this._paintFrame ??= (epoch) => this._paint(epoch));
  }
  _paint(epoch) {
    if (!this._connected || renderPreparationSuspended(this) || this._error) return;
    let lease;
    try {
      const { attrs, frame, mirror } = this._selection();
      this._setOpacity(attrs.opacity);
      const previous = this._painted;
      const host = this.parentElement;
      const scene = host?.parentElement;
      const left = mirror ? frame.origin[0] - frame.width : -frame.origin[0];
      const top = -frame.origin[1];
      if (previous && this.getAttribute("data-render-state") === "ready") {
        if (previous.frame === frame && previous.mirror === mirror) {
          scene?.forgetPaint?.(this);
          return;
        }
        // A larger old sprite must not remain visible when the new pose is outside.
        this._paintScene = scene;
        if (scene?.deferPaint?.(this, host, {
          left: Math.min(left, previous.left), top: Math.min(top, previous.top),
          right: Math.max(left + frame.width, previous.left + previous.frame.width),
          bottom: Math.max(top + frame.height, previous.top + previous.frame.height),
        }, () => this._schedule())) return;
      }
      this._lease?.release();
      lease = getRenderResourceService(this._context.resources).acquire(frame.resource,
        { width: frame.width, height: frame.height, exactSize: true, mime: "image/png", priority: true });
      this._lease = lease;
      if (!lease.bitmap) this.setAttribute("data-render-state", "loading");
      lease.ready.then((bitmap) => {
        if (!this._connected || !this._coordinator.matches(epoch) || this._lease !== lease) return;
        const canvas = this._canvas;
        if (showSpriteImage(canvas, bitmap, mirror, left, top)) {
          this._views++;
        } else {
          const {width, height} = this._surfaces.get(frame);
          const sameSize = canvas.width === width && canvas.height === height;
          if (!sameSize) this._resizes++;
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          if (canvas.style.left !== left + "px") canvas.style.left = left + "px";
          if (canvas.style.top !== top + "px") canvas.style.top = top + "px";
          const ctx = canvas.getContext("2d");
          if (sameSize) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, width, height);
          }
          ctx.imageSmoothingEnabled = false;
          if (mirror) { ctx.translate(frame.width, 0); ctx.scale(-1, 1); }
          ctx.drawImage(bitmap, 0, 0); this._paints++;
        }
        if (this.hasAttribute("mob-speech")) this.style.setProperty("--mob-top", -top + "px");
        this._painted = { frame, mirror, left, top };
        if (this.getAttribute("data-render-state") !== "ready") this.setAttribute("data-render-state", "ready");
      }).catch((error) => {
        if (this._connected && this._coordinator.matches(epoch) && this._lease === lease) this._fail(error);
      });
    } catch (error) { if (this._coordinator.matches(epoch)) this._fail(error); }
  }
}

if (globalThis.customElements && !customElements.get("ms-mob")) customElements.define("ms-mob", MsMob);
