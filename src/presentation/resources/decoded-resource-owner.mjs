/**
 * Per-component entries and paint pins used by Avatar and skill sprites.
 * Production entries lease shared images; the local decoder remains available
 * for isolated owners. It tracks pins and eviction, and does not choose
 * actions, world positions, or how a component paints an error.
 */

export const BITMAP_CACHE_LIMITS = Object.freeze({ maxEntries: 64 });
export const MAX_CONCURRENT_DECODES = 8;

// Sprite frames share immutable resource descriptors across paints. Keep
// only their lookup string, never a bitmap or lease beyond its owner.
const immutableResourceKeys = new WeakMap();
function resourceKey(resource) {
  const cached = immutableResourceKeys.get(resource);
  if (cached !== undefined) return cached;
  const key = `${resource.namespace}\u0000${resource.key}\u0000${resource.contentVersion}`;
  if (Object.isFrozen(resource)) immutableResourceKeys.set(resource, key);
  return key;
}

export class DecodedResourceOwner {
  constructor({ isConnected, readResource, covers, decodeBitmap, acquireResource, rememberFailures = false, maxEntries = BITMAP_CACHE_LIMITS.maxEntries }) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new TypeError("invalid bitmap cache entry budget");
    this.maxEntries = maxEntries;
    this._isConnected = isConnected;
    this._readResource = readResource;
    this._acquireResource = acquireResource;
    this._covers = covers;
    this._decodeBitmap = decodeBitmap ?? ((blob) => createImageBitmap(blob));
    this._rememberFailures = rememberFailures;
    this.cache = new Map();
    this.cacheBytes = 0;
    this.loadingCount = 0;
    this.pendingCloseCount = 0;
    this.pendingCloseBytes = 0;
    this.decodeActive = 0;
    this.decodeQueue = [];
    this.generation = 0;
  }

  resourceKey(resource) {
    return resourceKey(resource);
  }

  retain(usedKeys) {
    for (const [key, entry] of [...this.cache]) {
      if (usedKeys.has(key)) continue;
      this.evict(key, entry);
    }
  }

  dispose() {
    this.generation += 1;
    for (const [key, entry] of [...this.cache]) this.evict(key, entry);
  }

  pin(entry) {
    entry.pins += 1;
  }

  unpin(entry) {
    if (entry.pins > 0) entry.pins -= 1;
    if (entry.pins === 0 && entry.evicted && !entry.closed) this._close(entry);
  }

  acquire(declared) {
    const resource = declared.resource;
    const cacheKey = resourceKey(resource);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      if (cached.failed) {
        this.pin(cached);
        return cached;
      }
      if (cached.bitmap !== null && !this._covers(declared, cached.bitmap)) {
        throw new Error(`CONTENT_INVALID ${resource.namespace}/${resource.key} declares ${declared.width}x${declared.height} but the cached decode of the same identity and version is ${cached.width}x${cached.height}`);
      }
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, cached);
      this.pin(cached);
      return cached;
    }

    const controller = new AbortController();
    const entry = {
      bitmap: null, promise: null, pins: 0, evicted: false, closed: false, failed: false,
      byteSize: 0, width: 0, height: 0, inCacheBytes: false, inPendingBytes: false,
      controller, decodeJob: null,
    };
    this.pin(entry);
    this.loadingCount += 1;
    const load = async () => {
      if (this._acquireResource) {
        entry.sharedLease = this._acquireResource(declared);
        const abort = () => entry.sharedLease.release();
        controller.signal.addEventListener("abort", abort, { once: true });
        try { return await entry.sharedLease.ready; }
        finally { controller.signal.removeEventListener("abort", abort); }
      }
      const resolved = await this._readResource(resource, controller.signal);
      if (resolved.contentVersion !== resource.contentVersion) {
        throw new Error(`CONTENT_CONFLICT ${resource.namespace}/${resource.key} expected ${resource.contentVersion} but received ${resolved.contentVersion}`);
      }
      if (typeof resolved.mime !== "string" || !resolved.mime.split(";")[0].trim().toLowerCase().startsWith("image/")) {
        throw new Error(`CONTENT_INVALID ${resource.namespace}/${resource.key} is not an image (mime ${resolved.mime})`);
      }
      this._assertWanted(cacheKey, entry, controller);
      return this._decode(cacheKey, entry, controller, new Blob([resolved.bytes], { type: resolved.mime }));
    };
    entry.promise = load().then((bitmap) => {
      if (!this._covers(declared, bitmap)) {
        if (entry.sharedLease) entry.sharedLease.release();
        else bitmap.close?.();
        throw new Error(`CONTENT_INVALID ${resource.namespace}/${resource.key} decoded to ${bitmap.width}x${bitmap.height} but the plan declares ${declared.width}x${declared.height}`);
      }
      if (!this._isConnected() || controller.signal.aborted || this.cache.get(cacheKey) !== entry) {
        if (entry.sharedLease) entry.sharedLease.release();
        else bitmap.close?.();
        throw new DOMException("resource load cancelled or superseded", "AbortError");
      }
      entry.bitmap = bitmap;
      entry.width = bitmap.width;
      entry.height = bitmap.height;
      entry.byteSize = bitmap.width * bitmap.height * 4;
      this.loadingCount -= 1;
      entry.inCacheBytes = true;
      this.cacheBytes += entry.byteSize;
      this._enforceBound(cacheKey);
      return bitmap;
    }).catch((error) => {
      if (entry.bitmap === null && this.loadingCount > 0) this.loadingCount -= 1;
      entry.failed = true;
      entry.sharedLease?.release();
      if (!this._rememberFailures && this.cache.get(cacheKey) === entry) this.cache.delete(cacheKey);
      if (entry.inCacheBytes) {
        entry.inCacheBytes = false;
        this.cacheBytes -= entry.byteSize;
      }
      if (error && typeof error.code === "string") {
        throw new Error(`${error.code} ${resource.namespace}/${resource.key} (expected ${resource.contentVersion})`, { cause: error });
      }
      throw error;
    });
    this.cache.set(cacheKey, entry);
    return entry;
  }

  evict(key, entry) {
    this.cache.delete(key);
    entry.evicted = true;
    if (entry.bitmap === null && !entry.controller.signal.aborted) entry.controller.abort();
    entry.decodeJob?.cancel();
    if (entry.inCacheBytes) {
      entry.inCacheBytes = false;
      this.cacheBytes -= entry.byteSize;
      if (this.cacheBytes < 0) this.cacheBytes = 0;
      entry.inPendingBytes = true;
      this.pendingCloseCount += 1;
      this.pendingCloseBytes += entry.byteSize;
    }
    if (entry.pins > 0) return;
    this._close(entry);
  }

  stats() {
    return Object.freeze({
      entries: Math.max(0, this.cache.size - this.loadingCount),
      loading: Math.max(0, this.loadingCount),
      bytes: this.cacheBytes,
      pendingClose: this.pendingCloseCount,
      pendingCloseBytes: this.pendingCloseBytes,
      maxEntries: this.maxEntries,
      active: this.decodeActive,
      queued: this.decodeQueue.length,
      maxConcurrent: MAX_CONCURRENT_DECODES,
    });
  }

  _assertWanted(cacheKey, entry, controller) {
    if (!this._isConnected() || controller.signal.aborted || entry.evicted || entry.closed
      || this.cache.get(cacheKey) !== entry) {
      throw new DOMException("resource decode cancelled or superseded", "AbortError");
    }
  }

  _acquireSlot(entry) {
    if (this.decodeActive < MAX_CONCURRENT_DECODES) {
      this.decodeActive += 1;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const job = {
        started: false,
        start: () => {
          if (job.started) return;
          job.started = true;
          this.decodeActive += 1;
          resolve();
        },
        cancel: () => {
          if (job.started) return;
          job.started = true;
          const index = this.decodeQueue.indexOf(job);
          if (index !== -1) this.decodeQueue.splice(index, 1);
          reject(new DOMException("decode cancelled while queued", "AbortError"));
        },
      };
      entry.decodeJob = job;
      this.decodeQueue.push(job);
    });
  }

  _releaseSlot() {
    this.decodeActive -= 1;
    while (this.decodeActive < MAX_CONCURRENT_DECODES && this.decodeQueue.length > 0) {
      this.decodeQueue.shift().start();
    }
  }

  async _decode(cacheKey, entry, controller, blob) {
    await this._acquireSlot(entry);
    try {
      this._assertWanted(cacheKey, entry, controller);
      return await this._decodeBitmap(blob);
    } finally {
      this._releaseSlot();
    }
  }

  _enforceBound(latestKey) {
    let guard = 0;
    while (this.cache.size - this.loadingCount > this.maxEntries) {
      if (guard++ > 10_000) break;
      let victimKey = null;
      let pinnedVictimKey = null;
      for (const [key, entry] of this.cache) {
        if (key === latestKey || entry.bitmap === null || entry.failed) continue;
        if (entry.pins > 0) {
          if (pinnedVictimKey === null) pinnedVictimKey = key;
          continue;
        }
        victimKey = key;
        break;
      }
      if (victimKey === null) victimKey = pinnedVictimKey;
      if (victimKey === null) break;
      this.evict(victimKey, this.cache.get(victimKey));
    }
  }

  _close(entry) {
    if (entry.closed) return;
    entry.closed = true;
    if (entry.sharedLease) entry.sharedLease.release();
    else entry.bitmap?.close?.();
    if (entry.inPendingBytes) {
      entry.inPendingBytes = false;
      this.pendingCloseCount -= 1;
      this.pendingCloseBytes -= entry.byteSize;
      if (this.pendingCloseCount < 0) this.pendingCloseCount = 0;
      if (this.pendingCloseBytes < 0) this.pendingCloseBytes = 0;
    }
  }
}
