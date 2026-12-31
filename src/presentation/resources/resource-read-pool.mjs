import { ADVENTURE_DATABASE_PATH } from "../../../msc/compat/content-database.mjs";

/** Shared immutable Content read pool (8 concurrent reads per resource client). */
export const RESOURCE_READ_CONCURRENCY = 8;
// Both classic component bundles include this small module. Store the pool on
// the Window under a global symbol so ms-field and ms-avatar still share one
// client-scoped concurrency/deduplication boundary regardless of script order.
const RESOURCE_POOLS_SYMBOL = Symbol.for("adventure-island.resource-read-pools.v1");
// A product may supply a directory in its own presentation scripts. Pool the
// physical read, including cancellation and priority, before extracting a
// logical image. Clients with no directory continue to read individual images.
const RESOURCE_SLICES_SYMBOL = Symbol.for("adventure-island.resource-slices.v1");
const resourcePools = globalThis[RESOURCE_POOLS_SYMBOL] instanceof WeakMap
  ? globalThis[RESOURCE_POOLS_SYMBOL]
  : new WeakMap();
if (globalThis[RESOURCE_POOLS_SYMBOL] === undefined) {
  Object.defineProperty(globalThis, RESOURCE_POOLS_SYMBOL, {
    value: resourcePools,
    configurable: false,
    enumerable: false,
    writable: false,
  });
}

function resourcePool(client) {
  let pool = resourcePools.get(client);
  if (pool !== undefined) return pool;
  pool = { active: 0, priorityActive: 0, queue: [], entries: new Map(), bytes: 0, reads: 0, readsByNamespace: {},
    maxBytes: 64 * 1024 * 1024, idleTtlMs: 60_000, timer: null, nextSweep: Infinity };
  resourcePools.set(client, pool);
  return pool;
}

const PRIORITY_READ_CONCURRENCY = 2;

function scheduleResourceSweep(pool, deadline) {
  pool.nextSweep = deadline;
  pool.timer = setTimeout(() => sweepResourceReads(pool), Math.max(1, Math.ceil(deadline - performance.now())));
  pool.timer.unref?.();
}

function sweepResourceReads(pool) {
  pool.nextSweep = Infinity;
  clearTimeout(pool.timer);
  pool.timer = null;
  const now = performance.now();
  let next = Infinity;
  for (const [key, entry] of pool.entries) {
    if (entry.settledAt === undefined) continue;
    const remaining = pool.idleTtlMs - (now - entry.settledAt);
    if (remaining <= 0 || pool.bytes > pool.maxBytes) {
      pool.entries.delete(key);
      pool.bytes -= entry.bytes;
    } else next = Math.min(next, remaining);
  }
  if (next !== Infinity) scheduleResourceSweep(pool, now + next);
}

export function configureResourceReads(client, { maxBytes, idleTtlMs }) {
  if (![maxBytes, idleTtlMs].every((n) => Number.isSafeInteger(n) && n >= 0)) throw new TypeError("invalid resource read budget");
  const pool = resourcePool(client);
  pool.maxBytes = maxBytes;
  pool.idleTtlMs = idleTtlMs;
  sweepResourceReads(pool);
}

export function resourceReadDiagnostics(client) {
  const pool = resourcePool(client);
  return { entries: pool.entries.size, bytes: pool.bytes, reads: pool.reads, byNamespace: { ...pool.readsByNamespace },
    active: pool.active + pool.priorityActive, queued: pool.queue.length };
}

export function prioritizeResourceRead(client, resource) {
  const pool = resourcePool(client);
  const ref = globalThis[RESOURCE_SLICES_SYMBOL]?.(resource.namespace, resource.key, resource.contentVersion) ?? resource;
  const key = `${ADVENTURE_DATABASE_PATH}\0${ref.namespace}\0${ref.key}\0${ref.contentVersion}`;
  const entry = pool.entries.get(key);
  if (entry?.task) entry.task.priority = true;
  pumpResourcePool(pool);
}

function pumpResourcePool(pool) {
  let started = true;
  while (started) {
    started = false;
    const priorityIndex = pool.priorityActive < PRIORITY_READ_CONCURRENCY
      ? pool.queue.findIndex((task) => task.priority === true)
      : -1;
    if (priorityIndex !== -1) {
      const [task] = pool.queue.splice(priorityIndex, 1);
      pool.priorityActive += 1;
      started = true;
      void task.run().finally(() => {
        pool.priorityActive -= 1;
        pumpResourcePool(pool);
      });
      continue;
    }
    if (pool.active < RESOURCE_READ_CONCURRENCY && pool.queue.length > 0) {
      const task = pool.queue.shift();
      pool.active += 1;
      started = true;
      void task.run().finally(() => {
        pool.active -= 1;
        pumpResourcePool(pool);
      });
    }
  }
}

function cancelledResourceRead() {
  return Object.assign(new Error("content request cancelled"), {
    code: "CONTENT_CANCELLED",
    name: "AbortError",
  });
}

function waitForSharedResource(promise, signal, release) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", abort);
      release();
      callback(value);
    };
    const abort = () => finish(reject, cancelledResourceRead());
    signal?.addEventListener("abort", abort, { once: true });
    promise.then((value) => finish(resolve, value), (error) => finish(reject, error));
    if (signal?.aborted) abort();
  });
}

export function readSharedResource(client, namespace, key, contentVersion, signal, priority = false) {
  if (signal?.aborted) return Promise.reject(cancelledResourceRead());
  const slice = globalThis[RESOURCE_SLICES_SYMBOL]?.(namespace, key, contentVersion);
  if (slice) {
    return readPhysicalResource(client, slice.namespace, slice.key, slice.contentVersion, signal, priority)
      .then(result => slice.extract(result, signal));
  }
  return readPhysicalResource(client, namespace, key, contentVersion, signal, priority);
}

function readPhysicalResource(client, namespace, key, contentVersion, signal, priority) {
  if (client === null || typeof client !== "object" || typeof client.resource !== "function") {
    return Promise.reject(Object.assign(new Error("missing resource client"), { code: "CONTENT_UNAVAILABLE" }));
  }
  const pool = resourcePool(client);
  if (performance.now() >= pool.nextSweep) sweepResourceReads(pool);
  const identity = `${ADVENTURE_DATABASE_PATH}\0${namespace}\0${key}\0${contentVersion}`;
  let entry = pool.entries.get(identity);
  if (entry === undefined) {
    let resolveEntry;
    let rejectEntry;
    const promise = new Promise((resolve, reject) => {
      resolveEntry = resolve;
      rejectEntry = reject;
    });
    entry = { promise, waiters: 0, controller: new AbortController(), reject: rejectEntry };
    promise.catch(() => {});
    pool.entries.set(identity, entry);
    const task = {
      priority: priority === true,
      run: async () => {
        try {
          pool.reads++;
          pool.readsByNamespace[namespace] = (pool.readsByNamespace[namespace] ?? 0) + 1;
          const result = await client.resource(ADVENTURE_DATABASE_PATH, namespace, key, contentVersion,
            { signal: entry.controller.signal });
          if (entry.controller.signal.aborted) throw cancelledResourceRead();
          entry.bytes = result.bytes?.byteLength ?? 0;
          entry.settledAt = performance.now();
          pool.bytes += entry.bytes;
          resolveEntry(result);
          if (pool.bytes > pool.maxBytes || !pool.idleTtlMs || entry.settledAt >= pool.nextSweep) sweepResourceReads(pool);
          else if (pool.timer === null) scheduleResourceSweep(pool, entry.settledAt + pool.idleTtlMs);
        } catch (error) {
          if (pool.entries.get(identity) === entry) pool.entries.delete(identity);
          rejectEntry(error);
        }
      },
    };
    entry.task = task;
    pool.queue.push(task);
    pumpResourcePool(pool);
  } else {
    if (priority && entry.task) entry.task.priority = true;
    if (entry.settledAt !== undefined) {
      entry.settledAt = performance.now();
      pool.entries.delete(identity);
      pool.entries.set(identity, entry);
    }
    pumpResourcePool(pool);
  }
  entry.waiters++;
  return waitForSharedResource(entry.promise, signal, () => {
    entry.waiters--;
    if (entry.waiters || entry.settledAt !== undefined) return;
    entry.controller.abort();
    if (pool.entries.get(identity) === entry) pool.entries.delete(identity);
    const queued = pool.queue.indexOf(entry.task);
    if (queued !== -1) pool.queue.splice(queued, 1);
    entry.reject(cancelledResourceRead());
  });
}
