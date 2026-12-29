import {getRenderResourceService} from '../../../src/presentation/resources/render-resource-service.mjs';

// Best effort only. A lane has at most one speculative lease, held only
// until decode finishes. Normal action preparation always acquires and
// validates every page again, including warm hits.
function warmOpening(service, pages) {
  if (!globalThis.requestIdleCallback || !service.config.idleTtlMs) return;
  let cursor = 0, remaining = 20 * 1024 * 1024, stopped = false, idle, pending;
  function schedule() {
    if (!stopped && cursor < pages.length) idle = requestIdleCallback(step);
  }
  function step(deadline) {
    if (stopped) return;
    if (deadline.timeRemaining() < 3 || service.active || service.queue.length) return schedule();
    const {resource, width, height} = pages[cursor++];
    const bytes = width * height * 4;
    if (resource?.namespace !== 'resource.Mob' || !/^mob\/\d+\/attack\d+\/(?:effect\/)?\d+$/.test(resource.key) ||
        !/^sha256:[0-9a-f]{64}$/.test(resource.contentVersion) ||
        !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
        bytes > remaining || service.bytes + bytes > service.config.maxDecodedBytes * 0.75) return;
    remaining -= bytes;
    try {
      pending = service.acquire(resource, {width, height, exactSize:true, mime:'image/png'});
      pending.ready.then(() => {
        pending.release();
        pending = null;
        schedule();
      }, () => pending.release());
    } catch { /* A real request owns retry and error reporting. */ }
  }
  schedule();
  return () => {
    stopped = true;
    cancelIdleCallback(idle);
    pending?.release();
  };
}

// Outside the viewport barrier: a failed optional action cannot suspend the current scene.
class CorePreload extends HTMLElement {
  connectedCallback() { this.start(); }
  disconnectedCallback() { this.stopWarm?.(); this.stopWarm = null; this.release(); }
  receiveRenderContext(context) { this.context = context; this.start(); }
  receiveRenderData({request, warm}) {
    if (!request && !this.request) {
      if (warm?.length) {
        this.stopWarm?.();
        this.warm = warm;
        this.start();
      }
      return;
    }
    if (this.request?.token === request?.token) return;
    this.release();
    this.request = request;
    if (!request) this.dataset.state = 'idle';
    this.start();
    // Acquire the real leases before retiring a possible in-flight match.
    this.stopWarm?.();
    this.stopWarm = null;
  }
  release() {
    const task = this.task;
    this.task = null;
    if (!task) return;
    clearTimeout(task.timer);
    for (const lease of task.leases) lease.release();
  }
  start(attempt = 0) {
    if (!this.isConnected || !this.context || this.task) return;
    if (!this.request) {
      if (this.warm?.length) {
        this.stopWarm = warmOpening(getRenderResourceService(this.context.resources), this.warm);
        this.warm = null;
      }
      return;
    }
    this.warm = null;
    const {token, resources} = this.request;
    const service = getRenderResourceService(this.context.resources);
    const task = this.task = {leases: []};
    const fail = () => {
      if (task !== this.task) return;
      this.release();
      if (!attempt) return this.start(1);
      this.dataset.state = 'error';
      this.context.emitCustomEvent('action.prepared', {token, ready: false}, {broadcast: false, channel: 'boss.action'});
    };
    this.dataset.state = 'loading';
    task.timer = setTimeout(fail, service.config.prepareTimeoutMs);
    try {
      for (const {resource, width, height} of resources) {
        task.leases.push(service.acquire(resource, {width, height, exactSize: true, mime: 'image/png'}));
      }
    } catch { fail(); return; }
    Promise.all(task.leases.map(lease => lease.ready)).then(() => {
      if (this.task !== task) return;
      clearTimeout(task.timer);
      this.dataset.state = 'ready';
      this.context.emitCustomEvent('action.prepared', {token, ready: true}, {broadcast: false, channel: 'boss.action'});
    }, fail);
  }
}
customElements.define('bb-core-preload', CorePreload);
