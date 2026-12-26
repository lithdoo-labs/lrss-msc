import {getRenderResourceService} from '../../../../../src/presentation/resources/render-resource-service.mjs';
import {fitWorldMap, frameRect, spotAnchor} from './world-map-layout.mjs';

const markup = `
  <style>
    :host {display:block;position:relative;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden}
    .surface {position:absolute;left:0;top:0;transform-origin:0 0}
    canvas {display:block}
    .message {position:absolute;inset:0;display:grid;place-items:center;text-align:center;font-size:14px}
    .message:empty {display:none}
  </style>
  <div class="surface" hidden><canvas role="img"></canvas></div>
  <div class="message"></div>`;

class WorldMap extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'}).innerHTML = markup;
    this.surface = this.shadowRoot.querySelector('.surface');
    this.canvas = this.surface.querySelector('canvas');
    this.message = this.shadowRoot.querySelector('.message');
    this.resize = new ResizeObserver(() => this.update());
  }

  connectedCallback() {
    this.resize.observe(this);
  }

  disconnectedCallback() {
    this.resize.disconnect();
    this.reset();
  }

  receiveRenderContext(context) {
    if (this.context?.resources === context.resources) return;
    this.context = context;
    this.reset();
    this.update();
  }

  // The router owns the selection. Only the selected region and shared icon
  // descriptors enter this component, never the live game scene.
  receiveRenderData(data) {
    this.data = data;
    this.reset();
    this.update();
  }

  release() {
    const leases = this.pending;
    this.pending = null;
    if (leases) for (const lease of leases) lease.release();
  }

  reset() {
    this.release();
    this.dataset.renderState = 'idle';
    this.surface.hidden = true;
    this.canvas.width = 0;
    this.message.textContent = '';
  }

  update() {
    if (!this.isConnected || !this.data || !this.context) return;
    // A tab can change in the same turn that its container is hidden, before
    // ResizeObserver reports the new size. Don't start a load with stale bounds.
    const width = this.clientWidth, height = this.clientHeight;
    if (!width || !height) {
      this.surface.hidden = true;
      return;
    }
    if (this.dataset.renderState === 'idle') return this.draw();
    if (this.dataset.renderState !== 'ready') return;
    const {x, y, scale} = fitWorldMap(this.canvas, width, height);
    this.surface.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.surface.hidden = false;
  }

  async draw() {
    const {tab, region, mapImage} = this.data;
    this.dataset.renderState = 'loading';
    this.message.textContent = tab.name + ' · 加载中';
    // Each load owns a distinct set of leases, even for A -> B -> A.
    const leases = [];
    this.pending = leases;
    try {
      const {background, spots} = region;
      const service = getRenderResourceService(this.context.resources);
      const types = [...new Set(spots.map(spot => spot.type))];
      const frames = [background, ...types.map(type => mapImage[type])];
      const [base, ...icons] = await Promise.all(frames.map(async frame => {
        const {resource, width, height} = frame;
        const lease = service.acquire(resource, {width, height, exactSize: true, mime: 'image/png'});
        leases.push(lease);
        return lease.ready;
      }));
      if (this.pending !== leases) return;

      const byType = new Map(types.map((type, i) => [type, icons[i]]));
      this.canvas.width = background.width;
      this.canvas.height = background.height;
      const ctx = this.canvas.getContext('2d');
      ctx.drawImage(base, 0, 0);
      for (const spot of spots) {
        const rect = frameRect(spotAnchor(background, spot), mapImage[spot.type]);
        ctx.drawImage(byType.get(spot.type), rect.x, rect.y, rect.width, rect.height);
      }
      this.canvas.setAttribute('aria-label', tab.name);
      this.message.textContent = '';
      this.dataset.renderState = 'ready';
      this.update();
    } catch {
      if (this.pending !== leases) return;
      this.dataset.renderState = 'error';
      this.message.textContent = tab.name + ' · 地图暂不可用';
    } finally {
      if (this.pending === leases) this.release();
    }
  }
}

customElements.define('wt-world-map', WorldMap);
