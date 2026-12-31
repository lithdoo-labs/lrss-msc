// Exercise the installed renderer without changing the installation.
// Start before opening the dialog. Include cache hits so a transient first
// background cannot be hidden by a fast second paint.
export function observeMapOpen() {
  const {resources} = document.querySelector('wt-settings-launcher').context;
  const pool = window[Symbol.for('adventure-island.render-resources.v1')].clients.get(resources);
  const acquire = pool.acquire;
  const requests = [];
  pool.acquire = function(ref, options) {
    if (ref.namespace === 'resource.WorldMap' && ref.key.endsWith('/base')) {
      const router = document.querySelector('wt-map-router');
      const selected = router.shadowRoot.querySelector('[aria-selected=true]')?.id;
      requests.push({selected, revision: router.revision, key: ref.key});
    }
    return acquire.call(this, ref, options);
  };
  window.finishMapOpen = () => {
    delete pool.acquire;
    delete window.finishMapOpen;
    return requests;
  };
}

// Intercept one image, leaving every other lease intact.
export function interceptImage({key = 'WorldMap020/base', mode}) {
  const {resources} = document.querySelector('wt-settings-launcher').context;
  const pool = window[Symbol.for('adventure-island.render-resources.v1')].clients.get(resources);
  const acquire = pool.acquire;
  const wrapped = Object.hasOwn(pool, 'acquire');
  const gate = window.imageGate = {...Promise.withResolvers(), released: 0};
  pool.acquire = function(ref, options) {
    const lease = acquire.call(this, ref, options);
    if (ref.namespace !== 'resource.WorldMap' || ref.key !== key) return lease;
    if (wrapped) pool.acquire = acquire;
    else delete pool.acquire;
    return {
      ready: lease.ready.then(async bitmap => {
        if (mode === 'fail') throw new Error('Unavailable image ' + key);
        gate.waiting = true;
        await gate.promise;
        return bitmap;
      }),
      release() { gate.released++; lease.release(); },
    };
  };
}

// Installed after the field is ready, before the first Start. Track only
// listeners installed by a dialog and timers owned by its position overlay.
// Keep the pool and counts reachable across pagehide, even when the DOM is gone.
export function observeMenus(form) {
  const {resources} = document.querySelector(form + '-launcher').context;
  const pool = window[Symbol.for('adventure-island.render-resources.v1')].clients.get(resources);
  const menuTags = 'wt-basic-menu,wt-map-router,wt-settings,bb-basic-menu,bb-settings';
  const view = () => document.querySelector('wt-map-router')?.shadowRoot.querySelector('wt-world-map');
  const actor = document.querySelector('ms-avatar');
  const scene = document.querySelector('ms-scene-view');
  const music = document.querySelector('ms-audio[group=bgm]');
  const listeners = new Map([['beforetoggle', new Set()], ['visibilitychange', new Set()]]);
  const add = document.addEventListener.bind(document);
  const remove = document.removeEventListener.bind(document);
  document.addEventListener = (type, fn, options) => {
    if (listeners.has(type) && document.querySelector(menuTags)) listeners.get(type).add(fn);
    add(type, fn, options);
  };
  document.removeEventListener = (type, fn, options) => {
    listeners.get(type)?.delete(fn);
    remove(type, fn, options);
  };

  let ticks = 0;
  const timers = new Set();
  const schedule = window.setTimeout, cancel = window.clearTimeout;
  window.setTimeout = (fn, ms, ...args) => {
    const marker = view()?.marker;
    if (!marker || typeof fn !== 'function') return schedule(fn, ms, ...args);
    const id = schedule(function(...args) {
      if (timers.delete(id)) ticks++;
      return fn.apply(this, args);
    }, ms, ...args);
    // The callback stores its timer ID immediately after setTimeout returns.
    queueMicrotask(() => { if (marker.timer === id) timers.add(id); });
    return id;
  };
  window.clearTimeout = id => { timers.delete(id); cancel(id); };

  window.menuAudit = {
    elapsed: () => actor.getAttribute('elapsed-ms'),
    idle() {
      const {active, queued, reads} = pool.diagnostics();
      return active + queued + reads.active + reads.queued === 0;
    },
    sample() {
      const {refs, active, queued, entries, bytes, reads} = pool.diagnostics();
      const map = view();
      const arc = map?.shadowRoot.querySelector('.hold-arc');
      if (document.querySelector('wt-map-router') && !arc) throw new Error('Missing map hold arc');
      return {
        producers: document.querySelectorAll('game-controls-input').length,
        scenes: document.querySelectorAll('ms-scene-view').length,
        menus: document.querySelectorAll(menuTags).length,
        avatar: document.querySelector('ms-avatar') === actor && actor.isConnected,
        scene: document.querySelector('ms-scene-view') === scene && scene.isConnected,
        music: document.querySelector('ms-audio[group=bgm]') === music && music.isConnected,
        listeners: listeners.get('beforetoggle').size + listeners.get('visibilitychange').size,
        markers: map?.shadowRoot.querySelectorAll('.marker').length ?? 0,
        cursors: map?.shadowRoot.querySelectorAll('.surface:not([hidden]) .cursor:not([hidden])').length ?? 0,
        progress: arc?.getAnimations().length ?? 0,
        timers: timers.size, ticks, refs, active, queued, entries, bytes,
        readActive: reads.active, readQueued: reads.queued, rawEntries: reads.entries, rawBytes: reads.bytes,
      };
    },
  };
}
