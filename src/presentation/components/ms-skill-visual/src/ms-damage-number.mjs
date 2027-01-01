import { DAMAGE_NUMBER_ATTRS, validateDamageNumberAttrs, validateDamageNumberData, damageNumberMotion } from './damage-number-contract.mjs';
import { acquireSprite } from './handoff-cache.mjs';
import { collectRenderResources, renderPreparationSuspended } from '../../../rendering/render-preparation.mjs';

const DamageNumberHTMLElement = globalThis.HTMLElement ?? class {};

// drawImage on a connected canvas can force style resolution. Finish sizing
// every row in this delivery before drawing, then reveal the rows together.
// A preparation read can drain the same batch before its microtask runs.
const damageBatches = new WeakMap();
function flushDamageBatch(batch, scene) {
  if (scene) {
    if (damageBatches.get(scene) !== batch) return;
    damageBatches.delete(scene);
  }
  for (const job of batch) {
    if (!job.current()) continue;
    try {
      job.node._flushUpdate();
      if (!job.current()) continue;
      const b = job.data.bounds, c = job.node._canvas;
      if (c.width !== b.width) c.width = b.width;
      if (c.height !== b.height) c.height = b.height;
      c.style.left = `${b.left}px`; c.style.top = `${b.top}px`;
      c.style.width = `${b.width}px`; c.style.height = `${b.height}px`;
      job.ctx = c.getContext('2d');
    } catch (error) { job.error = error; }
  }
  for (const job of batch) {
    if (job.error || !job.current()) continue;
    try {
      const {ctx, data, entries} = job, b = data.bounds;
      ctx.clearRect(0, 0, b.width, b.height);
      ctx.imageSmoothingEnabled = false;
      data.glyphs.forEach((g,i)=>ctx.drawImage(entries[i].bitmap,g.left-b.left,g.top-b.top));
    } catch (error) { job.error = error; }
  }
  for (const job of batch) {
    try {
      if (!job.current()) continue;
      const node = job.node;
      if (job.error) { node._fail(job.error); continue; }
      node._painted = job.data; node._pending = null;
      node._canvas.hidden = node.getAttribute('visible') === 'false';
      node.removeAttribute('data-render-error');
      if (node.getAttribute('data-render-state') !== 'ready') node.setAttribute('data-render-state','ready');
    } finally { job.release(); }
  }
}

function paintDamageRow(job) {
  if (!job.current()) { job.release(); return; }
  const scene = job.node.parentElement;
  if (scene?.localName !== 'ms-scene-view') { flushDamageBatch([job]); return; }
  let batch = damageBatches.get(scene);
  if (!batch) {
    batch = [];
    damageBatches.set(scene, batch);
    queueMicrotask(() => flushDamageBatch(batch, scene));
  }
  // A warm rebind must not restart the viewport's scene-wide loading barrier.
  // The getter drains pending work synchronously before reporting readiness.
  batch.push(job);
}

/** One frozen row, one private canvas. All timing comes from business attrs. */
export class MsDamageNumber extends DamageNumberHTMLElement {
  static observedAttributes = DAMAGE_NUMBER_ATTRS;
  constructor() {
    super(); this._generation = 0; this._connected = false; this._data = null; this._lease = null;
    this._painted = null; this._pending = null; this._retiredIdentity = null;
    this._motion = null;
    this._flushUpdate = () => { if (this._updateQueued) this._update(); };
    if (this.attachShadow) {
      const shadow = this.attachShadow({mode:'open'});
      this._style = document.createElement('style');
      this._style.textContent = ':host{display:block;position:absolute;width:0;height:0;overflow:visible;pointer-events:none}canvas{position:absolute;image-rendering:pixelated}';
      this._canvas = document.createElement('canvas'); this._canvas.hidden = true;
      shadow.append(this._style,this._canvas);
    }
  }
  connectedCallback() { this._connected = true; this._update(); }
  disconnectedCallback() {
    this._connected = false; this.cancelRenderPreparation();
    if (this._canvas) this._canvas.width = this._canvas.height = 0;
  }
  receiveRenderContext(context) {
    if (this._context && this._context !== context) this.cancelRenderPreparation();
    this._context = context; this._update();
  }
  receiveRenderData(data) {
    try {
      validateDamageNumberData(data);
      this._identity = JSON.stringify(data.presentation);
      if (data !== this._data) { this.cancelRenderPreparation(); this._data = data; }
      this._update();
    } catch (error) { this._data = null; this._fail(error); }
  }
  attributeChangedCallback(name, previous, next) {
    if (!this._connected || previous === next) return;
    // A clock write may precede a new anchor, visibility or rank in the same patch.
    if (name !== 'elapsed-ms') this._motion = null;
    if (this._updateQueued) return;
    // The renderer writes one patch synchronously. Validate its final values once.
    this._updateQueued = true;
    queueMicrotask(this._flushUpdate);
  }
  getRenderPreparation() {
    if (this._updateQueued) this._update();
    const batch = this._pending && damageBatches.get(this.parentElement);
    if (batch) flushDamageBatch(batch, this.parentElement);
    return {state:this.getAttribute('data-render-state'), resources:collectRenderResources(this._data), error:this.getAttribute('data-render-error')};
  }
  cancelRenderPreparation({suspend = false, token} = {}) {
    if (suspend) this._renderSuspension = token;
    this._motion = null;
    this._updateQueued = false;
    this._generation++; this._lease?.close(); this._lease = null; this._pending = null; this._painted = null;
    if (this._canvas) this._canvas.hidden = true;
  }
  retryRenderPreparation() { this._renderSuspension = null; this.cancelRenderPreparation(); this._update(); }
  _fail(error) {
    this.cancelRenderPreparation();
    this.setAttribute('data-render-state','error'); this.setAttribute('data-render-error',error.message);
  }
  _update() {
    const prior = this._updateQueued && this._motion;
    this._updateQueued = false;
    if (!this._connected || !this._context || !this._data || renderPreparationSuspended(this)) return;
    if (prior && this._painted === this._data) {
      // Only canonical, live ages can reuse a validated placement. Removal,
      // malformed ages and retirement must still take the full contract path.
      const text = this.getAttribute('elapsed-ms');
      if (/^(?:0|[1-9][0-9]{0,2})$/.test(text)) {
        const motion = damageNumberMotion(Number(text));
        const top = prior.y + motion.offsetY;
        if (top !== prior.top) prior.style.top = `${top}px`;
        if (motion.alpha !== prior.alpha) this._canvas.style.opacity = String(motion.alpha);
        prior.top = top;
        prior.alpha = motion.alpha;
        return;
      }
    }
    // Framework sets attrs one by one before data/connection; wait for a complete set.
    const values = {};
    for (const name of DAMAGE_NUMBER_ATTRS) {
      const value = this.getAttribute(name);
      if (value === null) return;
      values[name] = value;
    }
    try {
      const attrs = validateDamageNumberAttrs(values);
      const motion = damageNumberMotion(Number(attrs['elapsed-ms']));
      const style = this._style.sheet.cssRules[0].style;
      const left = `${attrs['world-x']}px`, top = `${Number(attrs['world-y'])+motion.offsetY}px`;
      if (style.left !== left) style.left = left;
      if (style.top !== top) style.top = top;
      if (style.zIndex !== attrs['stack-rank']) style.zIndex = attrs['stack-rank'];
      const opacity = String(motion.alpha);
      if (this._canvas.style.opacity !== opacity) this._canvas.style.opacity = opacity;
      const y = Number(attrs['world-y']);
      this._motion = {style,y,top:y + motion.offsetY,alpha:motion.alpha};
      const identity = this._identity;
      if (motion.expired || identity === this._retiredIdentity) {
        this._retiredIdentity = identity;
        this.cancelRenderPreparation(); this.setAttribute('data-render-state','ready'); return;
      }
      if (this._painted === this._data) {
        const hidden = attrs.visible === 'false';
        if (this._canvas.hidden !== hidden) this._canvas.hidden = hidden;
        return;
      }
      if (this._pending === this._data) return;
      this._lease = acquireSprite(this._context.resources, this._lease, this._data.presentation.sceneEpoch);
      this._lease.assertDamageManifest(this._data.glyphs);
      this._lease.retain(this._data.glyphs);
      const data = this._data, lease = this._lease, generation = ++this._generation, entries = [];
      const current = () => this._connected && generation === this._generation && data === this._data;
      const release = () => { for (const e of entries) lease.unpin(e); };
      try { for (const g of data.glyphs) entries.push(lease.acquire(g)); }
      catch (error) { release(); throw error; }
      this._pending = data;
      const job = {node:this, data, entries, current, release};
      if (entries.every(e=>e.bitmap)) {
        paintDamageRow(job);
      } else {
        this.setAttribute('data-render-state','loading');
        Promise.all(entries.map(e=>e.promise)).then(() => paintDamageRow(job), error => {
          release();
          if (current()) this._fail(error);
        });
      }
    } catch (error) { this._fail(error); }
  }
  diagnostics() { return {state:this._pending ? 'loading' : this.getAttribute('data-render-state'),cache:this._lease?.diagnostics() ?? null}; }
}
if (globalThis.customElements && !customElements.get('ms-damage-number')) customElements.define('ms-damage-number',MsDamageNumber);
