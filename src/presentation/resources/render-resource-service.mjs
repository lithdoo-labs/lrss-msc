import { readSharedResource, configureResourceReads, resourceReadDiagnostics, prioritizeResourceRead } from "./resource-read-pool.mjs";

/** Browser-local capability, deliberately absent from RenderNode data/attributes. */
export const RENDER_RESOURCE_DEFAULTS = Object.freeze({
  maxDecodedBytes: 256 * 1024 * 1024,
  maxRawBytes: 64 * 1024 * 1024,
  idleTtlMs: 60_000,
  decodeConcurrency: 2,
  prepareTimeoutMs: 30_000,
});
const RENDER_RESOURCES_SYMBOL = Symbol.for("adventure-island.render-resources.v1");
const renderResourceRegistry = globalThis[RENDER_RESOURCES_SYMBOL] ?? {
  clients: new WeakMap(), borrows: new WeakMap(),
};
if (!globalThis[RENDER_RESOURCES_SYMBOL]) Object.defineProperty(globalThis, RENDER_RESOURCES_SYMBOL, { value: renderResourceRegistry });

function renderResourceError(code, message) { return Object.assign(new Error(`${code} ${message}`), { code }); }
function renderResourceAborted() { return new DOMException("resource consumer cancelled", "AbortError"); }
function renderImageBytes(resolved, hint) {
  const bytes = resolved.bytes instanceof ArrayBuffer ? new Uint8Array(resolved.bytes) : resolved.bytes;
  if (bytes?.byteLength >= 24 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16), height = view.getUint32(20);
    if (width > 0 && height > 0 && Number.isSafeInteger(width * height * 4)) return width * height * 4;
    throw renderResourceError("CONTENT_INVALID", "invalid PNG dimensions");
  }
  if (Number.isSafeInteger(hint.width) && hint.width > 0 && Number.isSafeInteger(hint.height) && hint.height > 0) return hint.width * hint.height * 4;
  throw renderResourceError("CONTENT_INVALID", "image dimensions unavailable before decode");
}

// A decoded PNG can back multiple independent DOM sprites. Keep the Blob URL on
// the existing versioned lease and release it with that entry, including aborts.
async function decodeSharedSprite(blob) {
  const image = new Image();
  const url = URL.createObjectURL(blob);
  image.close = () => URL.revokeObjectURL(url);
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    image.close();
    return createImageBitmap(blob);
  }
}

export class RenderResourceService {
  constructor(client, options = {}) {
    this.client = client;
    this.config = { ...RENDER_RESOURCE_DEFAULTS };
    this.records = new Map();
    this.bytes = 0;
    this.active = 0;
    this.queue = [];
    this.decodes = 0;
    this.decodesByNamespace = {};
    this.hits = 0;
    this.evictions = 0;
    this.timer = null;
    this.configure(options);
  }

  configure(options) {
    const next = { ...this.config, ...options };
    for (const key of Object.keys(options)) if (!(key in RENDER_RESOURCE_DEFAULTS)) throw new TypeError(`unknown resource option ${key}`);
    for (const [key, value] of Object.entries(next)) {
      if (!Number.isSafeInteger(value) || value < (key === "decodeConcurrency" || key === "prepareTimeoutMs" ? 1 : 0)) throw new TypeError(`invalid resource option ${key}`);
    }
    this.config = Object.freeze(next);
    configureResourceReads(this.client, { maxBytes: next.maxRawBytes, idleTtlMs: next.idleTtlMs });
    this.sweep();
    this._pump();
  }

  acquire(resource, options = {}) {
    if (performance.now() >= this.nextSweep) this.sweep();
    const key = `${resource.namespace}\0${resource.key}\0${resource.contentVersion}`;
    let entry = this.records.get(key);
    if (!entry) {
      entry = { key, resource, refs: 0, bitmap: null, bytes: 0, priority: options.priority === true,
        controller: new AbortController(), idleAt: null, removed: false, settled: false, ready: null };
      this.records.set(key, entry);
      // Start after the first consumer owns its reference, including synchronous failures.
      entry.ready = Promise.resolve().then(() => this._prepare(entry, options));
      entry.ready.catch(() => {});
    } else {
      this.hits++;
      if (options.priority && !entry.settled) {
        entry.priority = true;
        prioritizeResourceRead(this.client, resource);
      }
    }
    entry.refs++;
    entry.idleAt = null;
    let released = false;
    return {
      get bitmap() { return entry.bitmap; },
      ready: entry.ready.then((bitmap) => {
        if (options.mime && entry.mime !== options.mime) throw renderResourceError("CONTENT_INVALID", "unexpected cached image mime");
        if (options.exactSize && (bitmap.width !== options.width || bitmap.height !== options.height)) {
          throw renderResourceError("CONTENT_INVALID", `${resource.namespace}/${resource.key} decoded ${bitmap.width}x${bitmap.height}, declared ${options.width}x${options.height}`);
        }
        if (options.minSize && (bitmap.width < options.width || bitmap.height < options.height)) {
          throw renderResourceError("CONTENT_INVALID", `${resource.namespace}/${resource.key} does not cover declared atlas extents`);
        }
        return bitmap;
      }),
      release: () => {
        if (released) return;
        released = true;
        entry.refs--;
        if (entry.refs === 0) {
          if (!entry.settled || entry.removed) this._remove(entry);
          else {
            entry.idleAt = performance.now();
            if (!this.config.idleTtlMs || this.bytes > this.config.maxDecodedBytes) this._remove(entry);
            else if (this.timer === null) this._scheduleSweep(entry.idleAt + this.config.idleTtlMs);
          }
        }
      },
    };
  }

  async _prepare(entry, options) {
    try {
      const signal = entry.controller.signal;
      const resolved = await readSharedResource(this.client, entry.resource.namespace, entry.resource.key,
        entry.resource.contentVersion, signal, entry.priority);
      if (signal.aborted) throw renderResourceAborted();
      if (resolved.contentVersion !== entry.resource.contentVersion) throw renderResourceError("CONTENT_CONFLICT", "resource version mismatch");
      const mime = String(resolved.mime).split(";")[0].trim().toLowerCase();
      entry.mime = mime;
      if (!mime.startsWith("image/")) throw renderResourceError("CONTENT_INVALID", "unexpected image mime");
      const bytes = renderImageBytes(resolved, options);
      this._reserve(bytes);
      entry.bytes = bytes;
      this.bytes += bytes;
      // Take a free decoder directly. Contended jobs keep the priority queue
      // and its abort handler, including simultaneous map and attack reads.
      if (!this.queue.length && this.active < this.config.decodeConcurrency) this.active++;
      else await this._slot(entry);
      let bitmap;
      try {
        if (signal.aborted) throw renderResourceAborted();
        this.decodes++;
        const namespace = entry.resource.namespace;
        this.decodesByNamespace[namespace] = (this.decodesByNamespace[namespace] ?? 0) + 1;
        // Several targets can display the same hit PNG in one frame. Share its
        // decoded source without merging their ranks, positions or opacity.
        const shareable = namespace === "resource.Mob" && bytes >= 64 * 1024 ||
          namespace === "resource.Skill" && (entry.resource.key === "drop/items" || entry.resource.key.includes("/hit/"));
        const shared = shareable && mime === "image/png" &&
          bytes <= 512 * 1024 && typeof Image !== "undefined" &&
          typeof Image.prototype.decode === "function" && typeof URL.createObjectURL === "function";
        const blob = new Blob([resolved.bytes], { type: mime });
        bitmap = shared ? await decodeSharedSprite(blob) :
          await (options.decodeBitmap ?? (source => createImageBitmap(source)))(blob);
      } finally {
        this.active--;
        this._pump();
      }
      if (signal.aborted || entry.removed) { bitmap.close?.(); throw renderResourceAborted(); }
      const actual = bitmap.width * bitmap.height * 4;
      if (actual !== entry.bytes) {
        try { this._reserve(Math.max(0, actual - entry.bytes)); }
        catch (error) { bitmap.close?.(); throw error; }
        this.bytes += actual - entry.bytes;
        entry.bytes = actual;
      }
      entry.bitmap = bitmap;
      return bitmap;
    } catch (error) {
      this._remove(entry);
      throw error;
    } finally {
      entry.settled = true;
      if (entry.removed) this._dispose(entry);
    }
  }

  _reserve(bytes) {
    if (this.bytes + bytes <= this.config.maxDecodedBytes) return;
    const idle = [...this.records.values()].filter((entry) => entry.refs === 0 && entry.settled)
      .sort((a, b) => a.idleAt - b.idleAt);
    for (const entry of idle) {
      if (this.bytes + bytes <= this.config.maxDecodedBytes) break;
      this._remove(entry);
    }
    if (this.bytes + bytes > this.config.maxDecodedBytes) throw renderResourceError("RESOURCE_LIMIT", "decoded resource budget exceeded");
  }

  _slot(entry) {
    return new Promise((resolve, reject) => {
      const job = { entry, resolve, reject, abort: null };
      job.abort = () => {
        const index = this.queue.indexOf(job);
        if (index < 0) return;
        this.queue.splice(index, 1);
        reject(renderResourceAborted());
      };
      entry.controller.signal.addEventListener("abort", job.abort, { once: true });
      this.queue.push(job);
      if (entry.controller.signal.aborted) job.abort();
      this._pump();
    });
  }

  _pump() {
    while (this.active < this.config.decodeConcurrency && this.queue.length) {
      const priority = this.queue.findIndex((job) => job.entry.priority);
      const [job] = this.queue.splice(priority < 0 ? 0 : priority, 1);
      job.entry.controller.signal.removeEventListener("abort", job.abort);
      this.active++;
      job.resolve();
    }
  }

  _remove(entry) {
    if (!entry.removed) {
      entry.removed = true;
      entry.controller.abort();
      if (this.records.get(entry.key) === entry) this.records.delete(entry.key);
    }
    if (entry.settled) this._dispose(entry);
  }

  _dispose(entry) {
    if (entry.refs && entry.bitmap) return;
    if (entry.bitmap) { entry.bitmap.close?.(); entry.bitmap = null; this.evictions++; }
    this.bytes -= entry.bytes;
    entry.bytes = 0;
  }

  // Releases use a single TTL, so later releases cannot move the first
  // deadline earlier. Reconfiguration always rebuilds it via sweep().
  _scheduleSweep(deadline) {
    this.nextSweep = deadline;
    this.timer = setTimeout(() => this.sweep(), Math.max(1, Math.ceil(deadline - performance.now())));
    this.timer.unref?.();
  }

  sweep() {
    clearTimeout(this.timer);
    this.nextSweep = Infinity;
    this.timer = null;
    const now = performance.now();
    let next = Infinity;
    for (const entry of this.records.values()) {
      if (entry.refs || entry.idleAt === null) continue;
      const remaining = this.config.idleTtlMs - (now - entry.idleAt);
      if (remaining <= 0) this._remove(entry);
      else next = Math.min(next, remaining);
    }
    try { this._reserve(0); } catch { /* Active leases may exceed a reduced runtime budget. */ }
    if (next !== Infinity) this._scheduleSweep(now + next);
  }

  diagnostics() {
    return { entries: this.records.size, bytes: this.bytes, decodes: this.decodes,
      decodesByNamespace: { ...this.decodesByNamespace }, hits: this.hits,
      evictions: this.evictions, active: this.active, queued: this.queue.length,
      refs: [...this.records.values()].reduce((sum, entry) => sum + entry.refs, 0),
      reads: resourceReadDiagnostics(this.client), config: this.config };
  }
}

export function getRenderResourceService(client) {
  if (!client || typeof client.resource !== "function") throw new TypeError("missing resource client");
  let service = renderResourceRegistry.clients.get(client);
  if (!service) { service = new RenderResourceService(client); renderResourceRegistry.clients.set(client, service); }
  return service;
}

/** Map painters borrow actual CanvasImageSources; every borrow has one matching release. */
export async function borrowSharedBitmap(client, resource, signal, options = {}) {
  if (signal?.aborted) throw renderResourceAborted();
  const lease = getRenderResourceService(client).acquire(resource, options);
  let abort;
  try {
    const bitmap = await (signal ? Promise.race([lease.ready, new Promise((_, reject) => {
      abort = () => reject(renderResourceAborted());
      signal.addEventListener("abort", abort, { once: true });
    })]) : lease.ready);
    if (signal?.aborted) throw renderResourceAborted();
    let leases = renderResourceRegistry.borrows.get(bitmap);
    if (!leases) { leases = []; renderResourceRegistry.borrows.set(bitmap, leases); }
    leases.push(lease);
    return bitmap;
  } catch (error) { lease.release(); throw error; }
  finally { if (abort) signal.removeEventListener("abort", abort); }
}

export function releaseSharedBitmap(bitmap) {
  if (!bitmap) return;
  const leases = renderResourceRegistry.borrows.get(bitmap);
  if (!leases?.length) throw new Error("shared bitmap released without a borrow");
  leases.pop().release();
  if (!leases.length) renderResourceRegistry.borrows.delete(bitmap);
}
