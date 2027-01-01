import { DAMAGE_NUMBER_ATTRS, validateDamageNumberAttrs, validateDamageNumberData, damageNumberMotion } from './damage-number-contract.mjs';
import { acquireSprite } from './handoff-cache.mjs';
import { collectRenderResources, renderPreparationSuspended } from '../../../rendering/render-preparation.mjs';

const DamageNumberHTMLElement = globalThis.HTMLElement ?? class {};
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
      const paint = () => {
        if (!current()) return;
        if (Number(this.getAttribute('elapsed-ms')) >= 1000) { this._update(); return; }
        const b = data.bounds, c = this._canvas;
        // Logical pixel grid: viewport owns stage scaling, as with skill sprites.
        c.width = b.width; c.height = b.height; c.style.left = `${b.left}px`; c.style.top = `${b.top}px`;
        c.style.width = `${b.width}px`; c.style.height = `${b.height}px`;
        const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
        data.glyphs.forEach((g,i)=>ctx.drawImage(entries[i].bitmap,g.left-b.left,g.top-b.top));
        this._painted = data; this._pending = null; c.hidden = this.getAttribute('visible') === 'false';
        this.removeAttribute('data-render-error'); this.setAttribute('data-render-state','ready');
      };
      try { for (const g of data.glyphs) entries.push(lease.acquire(g)); }
      catch (error) { for (const e of entries) lease.unpin(e); throw error; }
      if (entries.every(e=>e.bitmap)) {
        try { paint(); } finally { for (const e of entries) lease.unpin(e); }
      } else {
        this._pending = data; this.setAttribute('data-render-state','loading');
        Promise.all(entries.map(e=>e.promise)).then(paint).catch(error=>{if(current()) this._fail(error);})
          .finally(()=>{for(const e of entries) lease.unpin(e);});
      }
    } catch (error) { this._fail(error); }
  }
  diagnostics() { return {state:this.getAttribute('data-render-state'),cache:this._lease?.diagnostics() ?? null}; }
}
if (globalThis.customElements && !customElements.get('ms-damage-number')) customElements.define('ms-damage-number',MsDamageNumber);
