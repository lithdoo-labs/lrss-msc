import {getRenderResourceService} from '../../../../../src/presentation/resources/render-resource-service.mjs';
import {fitWorldMap, frameRect, markerFrameAt, positionMarker, spotAnchor} from './world-map-layout.mjs';

const markup = `
  <style>
    :host {display:block;position:relative;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden}
    .surface {position:absolute;left:0;top:0;transform-origin:0 0}
    canvas {display:block}
    .marker {position:absolute;left:0;top:0;pointer-events:none}
    .cursor {--size:32px;position:absolute;z-index:1;width:var(--size);height:var(--size);border:4px solid #fff9ae;
      box-shadow:0 0 0 1px #35210d,inset 0 0 0 2px #35210d;
      transform:translate(-50%,-50%);box-sizing:border-box;border-radius:50%;pointer-events:none}
    .cursor.compact {--size:28px}
    .cursor::before {content:"";position:absolute;inset:-5px;border-radius:50%;
      box-shadow:0 0 10px 4px #ffbf36;opacity:.7}
    @keyframes pulse {0%,100% {opacity:.4} 50% {opacity:1}}
    @media (prefers-reduced-motion:no-preference) {
      .cursor:not([hidden],.holding)::before {animation:pulse 1.2s ease-in-out infinite}
    }
    .cursor.holding::before {opacity:.4}
    .hold {display:none;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-90deg);
      width:calc(var(--size) + 10px);height:calc(var(--size) + 10px);fill:none;stroke:#35210d;stroke-width:4}
    .holding .hold {display:block}
    .hold circle {cx:50%;cy:50%;r:calc(50% - 2px)}
    .hold-arc {stroke:#74e6c9;stroke-dasharray:100 200;stroke-dashoffset:100}
    .message {position:absolute;inset:0;display:grid;place-items:center;text-align:center;font-size:14px}
    .message:empty {display:none}
  </style>
  <div class="surface" hidden>
    <canvas role="img"></canvas>
    <div class="cursor" aria-hidden="true" hidden>
      <svg class="hold" aria-hidden="true" focusable="false">
        <circle></circle>
        <circle class="hold-arc" pathLength="100"></circle>
      </svg>
    </div>
  </div>
  <div class="message"></div>`;

class WorldMap extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'}).innerHTML = markup;
    this.surface = this.shadowRoot.querySelector('.surface');
    this.canvas = this.surface.querySelector('canvas');
    this.cursor = this.surface.querySelector('.cursor');
    this.arc = this.cursor.querySelector('.hold-arc');
    this.message = this.shadowRoot.querySelector('.message');
    this.refresh = () => this.update();
    this.resize = new ResizeObserver(this.refresh);
  }

  connectedCallback() {
    document.addEventListener('visibilitychange', this.refresh);
    this.resize.observe(this);
  }

  disconnectedCallback() {
    document.removeEventListener('visibilitychange', this.refresh);
    this.resize.disconnect();
    this.reset();
  }

  receiveRenderContext(context) {
    if (this.context?.resources === context.resources) return;
    this.context = context;
    this.reset();
    this.update();
  }

  // The router supplies the paused field ID. Never query the live game scene.
  receiveRenderData(data) {
    this.data = data;
    this.reset();
    this.selectSpot(data.cursor?.spotId);
    this.update();
  }

  selectSpot(id) {
    const region = this.data?.region;
    const spot = region?.spots?.find(s => s.id === id);
    if (!spot || this.cursor.dataset.spotId !== id) this.resetHold();
    this.cursor.hidden = !spot;
    if (!spot) {
      delete this.cursor.dataset.spotId;
      return;
    }
    // Measure in source pixels so resizing the panel never changes the ring.
    const [sx, sy] = spot.position;
    const compact = region.spots.some(other => other !== spot &&
      (other.position[0] - sx) ** 2 + (other.position[1] - sy) ** 2 < 30 ** 2);
    this.cursor.classList.toggle('compact', compact);
    const [x, y] = spotAnchor(region.background, spot);
    this.cursor.style.left = x + 'px';
    this.cursor.style.top = y + 'px';
    this.cursor.dataset.spotId = id;
  }

  animateHold(duration) {
    if (!(duration > 0)) return this.resetHold();
    if (!this.shown || this.cursor.hidden || this.holdAnimation) return;
    this.cursor.classList.add('holding');
    // The Worker clears the ring before confirming. Animation completion has no input semantics.
    // Leave a long gap to prevent wraparound at zero. Paint a solid circle at
    // exactly 100% so path tessellation cannot leave a seam at twelve o'clock.
    this.holdAnimation = this.arc.animate([
      {strokeDashoffset: '100'},
      {offset: 1, strokeDashoffset: '0', strokeDasharray: '100 200'},
      {offset: 1, strokeDashoffset: '0', strokeDasharray: 'none'},
    ], {duration, easing: 'linear', fill: 'forwards'});
  }

  resetHold() {
    this.holdAnimation?.cancel();
    this.holdAnimation = null;
    this.cursor.classList.remove('holding');
  }

  visible(value) {
    if (!value) this.resetHold();
    this.surface.hidden = !value;
    if (this.shown === value && value) return;
    this.shown = value;
    this.onVisibility?.(value);
  }

  release() {
    const leases = this.pending;
    this.pending = null;
    if (leases) for (const lease of leases) lease.release();
  }

  reset() {
    this.stopMarker();
    this.release();
    this.dataset.renderState = 'idle';
    this.visible(false);
    this.canvas.width = 0;
    this.message.textContent = '';
  }

  update() {
    if (!this.isConnected || !this.data || !this.context) return;
    // A tab can change in the same turn that its container is hidden, before
    // ResizeObserver reports the new size. Don't start a load with stale bounds.
    const width = this.clientWidth, height = this.clientHeight;
    if (!width || !height || document.hidden) {
      this.stopMarker();
      this.visible(false);
      return;
    }
    if (this.dataset.renderState === 'idle') return this.draw();
    if (this.dataset.renderState !== 'ready') return;
    const {x, y, scale} = fitWorldMap(this.canvas, width, height);
    this.surface.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.visible(true);
    if (!this.marker) this.showMarker();
  }

  stopMarker() {
    const marker = this.marker;
    if (!marker) return;
    this.marker = null;
    clearTimeout(marker.timer);
    marker.lease?.release();
    marker.canvas.remove();
  }

  async showMarker() {
    const {region, mapId, curPos} = this.data;
    const position = positionMarker(region, mapId, curPos);
    if (!position) return;

    // All four origins reference one verified PNG. Copy it once, then move
    // the overlay on frame boundaries without retaining a shared bitmap.
    const canvas = document.createElement('canvas');
    const marker = this.marker = {canvas};
    try {
      const {resource, width, height} = curPos[0];
      const service = getRenderResourceService(this.context.resources);
      marker.lease = service.acquire(resource, {width, height, exactSize: true, mime: 'image/png'});
      const bitmap = await marker.lease.ready;
      if (this.marker !== marker) return;
      canvas.width = width;
      canvas.height = height;
      canvas.className = 'marker';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      this.surface.append(canvas);
      const start = performance.now();
      const tick = () => {
        if (this.marker !== marker) return;
        const {frame, remainingMs} = markerFrameAt(position, performance.now() - start);
        canvas.style.transform = `translate(${frame.x}px, ${frame.y}px)`;
        marker.timer = setTimeout(tick, Math.ceil(remainingMs));
      };
      tick();
    } catch {
      // Keep the static map usable. Retry on the next selection, not on resize.
      canvas.remove();
    } finally {
      if (this.marker === marker) {
        marker.lease?.release();
        marker.lease = null;
      }
    }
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
