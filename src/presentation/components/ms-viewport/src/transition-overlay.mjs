import {COVER_MS, transitionNow} from './scene-presentation-contract.mjs';

const REVEAL_MS = 240, LABEL_DELAY_MS = 120;

// The curtain uses wall time. Map objects, backgrounds and portals share a
// clock that excludes the fully covered interval, including resource retries.
export class TransitionOverlay {
  constructor(host) {
    this.host = host;
    this.layer = host._loading;
    this.data = null;
    this.alpha = 1;
    this.offset = 0;
    this.frozenAt = null;
    this.frame = this.timer = null;
  }

  sceneTime(now) {
    return Math.min(now, this.frozenAt ?? Infinity) - this.offset;
  }

  cancel() {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.frame = this.timer = null;
  }

  paint(alpha) {
    this.alpha = alpha;
    this.layer.style.opacity = String(alpha);
    if (this.layer.hidden !== (alpha === 0)) this.layer.hidden = alpha === 0;
    // Publish the exact rendered fraction to other roots of this scene.
    const visible = this.host.sceneVisibility;
    if (this.host.isConnected && visible !== this.publishedVisibility) {
      this.publishedVisibility = visible;
      this.host.dispatchEvent(new CustomEvent('ms-scene-visibility', {bubbles: true, detail: visible}));
    }
  }

  set(data) {
    if (this.data?.phase === data?.phase && this.data?.blackAt === data?.blackAt) return;
    this.cancel();
    this.data = data ?? null;
    const now = performance.now();
    if (!data) {
      this.offset += Math.max(0, now - this.frozenAt);
      this.frozenAt = null;
      this.animate(0, REVEAL_MS, now);
    } else {
      const deadline = data.blackAt - performance.timeOrigin;
      this.frozenAt = deadline;
      this.layer.classList.remove('waiting');
      if (data.phase === 'cover') this.animate(1, COVER_MS, deadline - COVER_MS);
      else this.paint(1);
      const wait = data.blackAt + LABEL_DELAY_MS - transitionNow();
      if (wait > 0) this.timer = setTimeout(() => this.sync(), Math.ceil(wait));
    }
    this.sync();
  }

  animate(to, duration, start) {
    const from = this.alpha;
    // rAF timestamps can predate the synchronous first sample in the same frame.
    const tick = () => {
      const p = Math.max(0, Math.min(1, (performance.now() - start) / duration));
      this.paint(from + (to - from) * p * p * (3 - 2 * p));
      this.frame = p === 1 ? null : requestAnimationFrame(tick);
      if (p === 1 && !this.data) this.layer.classList.remove('waiting');
    };
    tick();
  }

  sync() {
    const host = this.host;
    const state = host._preparation.state;
    const error = state === 'error';
    host._stage.style.opacity = state === 'ready' ? '1' : '0';
    const text = error ? (/^zh/i.test(host.ownerDocument?.documentElement?.lang || navigator.language) ? '场景加载失败。' : 'Unable to load this scene.') : 'Loading';
    if (host._loadingText.data !== text) host._loadingText.data = text;
    if (host._retry.hidden !== !error) host._retry.hidden = !error;
    if (error || (!this.data && state !== 'ready')) {
      this.cancel();
      this.paint(1);
      this.layer.classList.toggle('waiting', !error);
    } else if (this.data) {
      this.layer.classList.toggle('waiting', transitionNow() >= this.data.blackAt + LABEL_DELAY_MS);
      if (this.data.phase === 'hold' || transitionNow() >= this.data.blackAt) this.paint(1);
    } else if (this.frame === null) {
      this.layer.classList.remove('waiting');
      this.paint(0);
    }
  }

  diagnostics() {
    const phase = this.data ? (this.alpha === 1 ? 'hold' : this.data.phase)
      : this.frame !== null ? 'reveal' : 'idle';
    return {phase, alpha: this.alpha, blackAt: this.data?.blackAt ?? null,
      sceneTime: this.sceneTime(performance.now())};
  }
}
