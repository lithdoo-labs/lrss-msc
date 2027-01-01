// The mixer outlives scene players. Only the enclosing mixer owns the audio graph.
export function level(value) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

// Music parts, player clips and all monster players share one Content client
// with scene preparation. Bound the actual reads, including multipart tracks.
const readPools = new WeakMap();
async function readSound(resources, ref) {
  let pool = readPools.get(resources);
  if (!pool) {
    pool = {active: 0, waiting: []};
    readPools.set(resources, pool);
  }
  if (pool.active < 4) pool.active++;
  else await new Promise(resolve => pool.waiting.push(resolve));
  try {
    return await resources.resource(ref.databasePath ?? 'adventure', ref.namespace, ref.key, ref.contentVersion);
  } finally {
    const next = pool.waiting.shift();
    if (next) next();
    else pool.active--;
  }
}

function pcmWave(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.byteLength <= 44 || data.byteLength % 4) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getUint32(0) === 0x52494646 && view.getUint32(4,true) === data.length-8 &&
    view.getUint32(8) === 0x57415645 && view.getUint32(12) === 0x666d7420 && view.getUint32(16,true) === 16 &&
    view.getUint16(20,true) === 1 && view.getUint16(22,true) === 2 && view.getUint32(24,true) === 44100 &&
    view.getUint32(28,true) === 176400 && view.getUint16(32,true) === 4 && view.getUint16(34,true) === 16 &&
    view.getUint32(36) === 0x64617461 && view.getUint32(40,true) === data.length-44;
}

export async function soundBytes(resources, ref, clip = false) {
  if (ref?.namespace !== 'resource.Sound' || !ref.key || !/^sha256:[0-9a-f]{64}$/.test(ref.contentVersion))
    throw new TypeError('Invalid sound reference');
  // Some installers cannot validate a large base64 object in one pass. Concatenate
  // the original bytes before decoding, without introducing MP3 frame boundaries.
  if (ref.parts !== undefined) {
    if (!Array.isArray(ref.parts) || !ref.parts.length || ref.parts.some(part => !part || part.parts !== undefined))
      throw new TypeError('Invalid audio parts');
    const parts = await Promise.all(ref.parts.map(part => soundBytes(resources, part)));
    const bytes = new Uint8Array(parts.reduce((n, part) => n + part.byteLength, 0));
    let offset = 0;
    for (const part of parts) {
      bytes.set(new Uint8Array(part), offset);
      offset += part.byteLength;
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if ('sha256:' + Array.from(digest, n => n.toString(16).padStart(2, '0')).join('') !== ref.contentVersion)
      throw new Error('Audio parts checksum mismatch');
    return bytes;
  }
  const entry = await readSound(resources, ref);
  if (entry.contentVersion !== ref.contentVersion ||
      !(entry.mime === 'audio/mpeg' || (clip && entry.mime === 'audio/wav' && pcmWave(entry.bytes))))
    throw Error('Invalid sound resource');
  return entry.bytes;
}

// WaveShaper clamps its input to [-1, 1]. Reserve 4x headroom for coincident
// sources and restore unity gain below the knee, without adding look-ahead latency.
function connectOutput(audio, master) {
  const scale = audio.createGain(), limiter = audio.createWaveShaper();
  scale.gain.value = 0.25;
  limiter.curve = Float32Array.from({length: 4097}, (_, i) => {
    const x = (i - 2048) / 512;
    const peak = Math.abs(x);
    return peak <= 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((peak - 0.8) / 0.2));
  });
  master.connect(scale);
  scale.connect(limiter);
  limiter.connect(audio.destination);
  return limiter;
}

export class MsAudioMixer extends (globalThis.HTMLElement ?? class {}) {
  groups = new Map();
  buffers = new Map();
  settings = {};

  receiveRenderContext(context) { this.context = context; }
  receiveRenderData(settings) {
    this.settings = settings;
    if (this.master) this.master.gain.value = level(settings.volume);
    for (const [name, node] of this.groups) node.gain.value = level(settings.groups?.[name]);
  }

  report(state, key) {
    if (state === 'blocked') this.watchGamepad?.();
    this.context?.emitCustomEvent('audio.' + state, {key});
  }

  connectedCallback() {
    if (this.audio) return;
    const doc = this.ownerDocument;
    try {
      const audio = this.audio = new AudioContext();
      this.master = audio.createGain();
      this.master.gain.value = level(this.settings.volume);
      this.output = connectOutput(audio, this.master);
      this.controller = new AbortController();
      const {signal} = this.controller;
      const unlock = () => {
        this.resume(true);
        this.retryMusic();
      };
      const view = doc.defaultView;
      let frame = null, held = false, active = false;
      const stop = () => {
        if (frame !== null) view.cancelAnimationFrame(frame);
        frame = null;
        held = active = false;
      };
      // Chromium grants activation during getGamepads(). A built-in pad may
      // already be connected before autoplay is denied, with no new DOM event.
      const poll = () => {
        frame = null;
        if (signal.aborted || doc.hidden || audio.state === 'closed' ||
            (audio.state === 'running' && !Array.from(this.children).some(child =>
              child.music?.paused && !child.paused && child.dataset.state === 'blocked'))) {
          stop();
          return;
        }
        let down;
        try {
          down = view.navigator.getGamepads().some(pad =>
            pad?.connected && pad.buttons.some(button => button.value > 0.9));
        } catch {
          // Gamepad access can be disabled by the embedding document.
          stop();
          return;
        }
        // The controls library may have sampled a short press earlier in the frame.
        const activated = view.navigator.userActivation?.isActive;
        if ((down && !held) || (activated && !active)) unlock();
        held = down;
        active = activated;
        frame = view.requestAnimationFrame(poll);
      };
      this.watchGamepad = () => {
        if (frame === null && !doc.hidden && view.navigator?.getGamepads) frame = view.requestAnimationFrame(poll);
      };
      signal.addEventListener('abort', stop, {once: true});
      const update = () => {
        this.dataset.state = audio.state;
        if (audio.state === 'running' && !doc.hidden) this.retryMusic();
        else this.watchGamepad();
      };
      audio.addEventListener('statechange', update, {signal});
      for (const type of ['pointerdown', 'pointerup', 'keydown', 'gamepadconnected'])
        doc.defaultView.addEventListener(type, unlock, {signal, capture: true});
      doc.addEventListener('visibilitychange', () => {
        if (doc.hidden) {
          stop();
          for (const child of this.children) child.suspend?.();
          audio.suspend().catch(() => {});
        } else {
          unlock();
          this.watchGamepad();
        }
      }, {signal});
      update();
    } catch {
      this.dataset.state = 'error';
      this.report('error', 'context');
    }
  }

  resume(gesture = false) {
    const audio = this.audio;
    if (!audio || this.ownerDocument.hidden || audio.state === 'running') return;
    // Browsers can keep resume() pending until a real gesture. Never queue voices behind it.
    if (this.pending && !gesture) return;
    const request = audio.resume().catch(() => {});
    this.pending = request;
    request.then(() => {
      if (this.pending === request) this.pending = null;
    });
  }

  retryMusic() {
    for (const child of this.children) child.playMusic?.();
  }

  group(name) {
    if (!this.groups.has(name)) {
      const node = this.audio.createGain();
      node.gain.value = level(this.settings.groups?.[name]);
      node.connect(this.master);
      this.groups.set(name, node);
    }
    return this.groups.get(name);
  }

  acquire(ref, resources) {
    const id = ref?.contentVersion;
    let record = this.buffers.get(id);
    if (!record) {
      const audio = this.audio;
      const promise = soundBytes(resources, ref, true).then(bytes => audio.decodeAudioData(new Uint8Array(bytes).buffer));
      record = {users: 0, promise};
      this.buffers.set(id, record);
    }
    record.users++;
    return {promise: record.promise, release: () => {
      if (!--record.users && this.buffers.get(id) === record) this.buffers.delete(id);
    }};
  }

  disconnectedCallback() {
    // Projector reordering can disconnect and reconnect the same DOM node in one turn.
    queueMicrotask(() => {
      if (this.isConnected) return;
      this.controller?.abort();
      this.watchGamepad = null;
      this.audio?.close().catch(() => {});
      this.audio = this.master = this.output = this.pending = null;
      this.groups.clear();
      this.buffers.clear();
    });
  }
}
