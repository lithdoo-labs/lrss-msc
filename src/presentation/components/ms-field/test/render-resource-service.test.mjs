import assert from "node:assert/strict";
import test from "node:test";
import { getRenderResourceService, borrowSharedBitmap, releaseSharedBitmap } from "../src/render-resource-service.mjs";
import { readSharedResource, configureResourceReads, resourceReadDiagnostics } from "../src/resource-read-pool.mjs";

const version = `sha256:${"a".repeat(64)}`;
const ref = (key, contentVersion = version) => ({ namespace: "resource.Map", key, contentVersion });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { resolve, promise }; };
function fixture(options = {}) {
  const images = [];
  let reads = 0;
  const client = { resource: async (_db, _ns, _key, contentVersion) => {
    reads++;
    if (options.read) await options.read();
    return { bytes: new Uint8Array(12), mime: "image/png", contentVersion };
  } };
  const service = getRenderResourceService(client);
  service.configure({ maxDecodedBytes: 48, idleTtlMs: 60_000 });
  const hint = { width: 2, height: 3, decodeBitmap: async () => {
    if (options.decode) await options.decode();
    const bitmap = { width: 2, height: 3, closed: 0, close() { this.closed++; } };
    images.push(bitmap); return bitmap;
  } };
  return { client, service, hint, images, reads: () => reads };
}

test("warm acquisitions and releases avoid full sweeps until expiry or a budget change", async () => {
  const { service, hint, images, client, reads } = fixture();
  const sweep = service.sweep.bind(service);
  let scans = 0;
  service.sweep = () => { scans++; sweep(); };
  const a = service.acquire(ref("a"), hint);
  await a.ready;
  a.release();
  for (let i = 0; i < 40; i++) {
    const lease = service.acquire(ref("a"), hint);
    assert.equal(await lease.ready, images[0]);
    lease.release();
  }
  assert.equal(scans, 0);
  assert.equal(reads(), 1);
  const held = service.acquire(ref("a"), hint);
  service.configure({ maxDecodedBytes: 0, idleTtlMs: 0 });
  assert.equal(scans, 1);
  assert.equal(images[0].closed, 0);
  assert.equal(resourceReadDiagnostics(client).bytes, 0);
  held.release();
  assert.equal(images[0].closed, 1);
  assert.equal(service.diagnostics().entries, 0);
});

test("cross-component leases and map borrows share one bitmap; returning to a map is warm", async () => {
  const f = fixture();
  const a = f.service.acquire(ref("a"), f.hint);
  const b = await borrowSharedBitmap(f.client, ref("a"), undefined, f.hint);
  assert.equal(await a.ready, b);
  a.release(); a.release();
  assert.equal(f.service.diagnostics().refs, 1);
  releaseSharedBitmap(b);
  assert.equal(b.closed, 0);
  const returned = f.service.acquire(ref("a"), f.hint);
  assert.equal(await returned.ready, b);
  assert.equal(f.reads(), 1); assert.equal(f.service.decodes, 1);
  returned.release(); f.service.configure({ idleTtlMs: 0 });
  assert.equal(b.closed, 1); assert.equal(f.service.bytes, 0);
});

test("LRU evicts idle resources, never an active lease; budget failure is retryable", async () => {
  const f = fixture();
  const a = f.service.acquire(ref("a"), f.hint), b = f.service.acquire(ref("b"), f.hint);
  const [ba, bb] = await Promise.all([a.ready, b.ready]);
  const denied = f.service.acquire(ref("c"), f.hint);
  await assert.rejects(denied.ready, /RESOURCE_LIMIT/); denied.release();
  assert.equal(ba.closed, 0); assert.equal(bb.closed, 0);
  a.release();
  const c = f.service.acquire(ref("c"), f.hint); await c.ready;
  assert.equal(ba.closed, 1); assert.equal(bb.closed, 0);
  assert.equal(f.service.bytes, 48);
  b.release(); c.release(); f.service.configure({ idleTtlMs: 0 });
});

test("consumer cancellation leaves another consumer's pending read alive", async () => {
  const gate = deferred(), f = fixture({ read: () => gate.promise });
  const abort = new AbortController();
  const pending = borrowSharedBitmap(f.client, ref("a"), abort.signal, f.hint);
  const b = f.service.acquire(ref("a"), f.hint);
  abort.abort(); await assert.rejects(pending, { name: "AbortError" });
  gate.resolve(); const bitmap = await b.ready;
  assert.equal(bitmap.closed, 0); assert.equal(f.reads(), 1);
  b.release(); f.service.configure({ idleTtlMs: 0 });
});

test("last consumer cancellation closes late decode and returns its reservation once", async () => {
  const entered = deferred(), gate = deferred();
  const f = fixture({ decode: async () => { entered.resolve(); await gate.promise; } });
  const a = f.service.acquire(ref("a"), f.hint);
  const rejected = assert.rejects(a.ready, { name: "AbortError" });
  await entered.promise; a.release(); gate.resolve(); await rejected;
  assert.equal(f.images[0].closed, 1); assert.equal(f.service.bytes, 0);
  assert.equal(f.service.diagnostics().entries, 0);
});

test("decode concurrency is global across consumers and pending reservations are bounded", async () => {
  const gate = deferred();
  const f = fixture({ decode: () => gate.promise });
  f.service.configure({ maxDecodedBytes: 240, decodeConcurrency: 2 });
  const leases = Array.from({ length: 8 }, (_, i) => f.service.acquire(ref(String(i)), f.hint));
  await new Promise((r) => setImmediate(r));
  assert.equal(f.service.active, 2); assert.equal(f.service.queue.length, 6);
  assert.equal(f.service.bytes, 192);
  gate.resolve(); await Promise.all(leases.map((l) => l.ready));
  for (const lease of leases) lease.release();
  f.service.configure({ idleTtlMs: 0 });
  assert.equal(f.service.bytes, 0);
});

test("content versions and resource clients do not share decoded images", async () => {
  const f = fixture(), g = fixture();
  const a = f.service.acquire(ref("a"), f.hint);
  const b = f.service.acquire(ref("a", `sha256:${"b".repeat(64)}`), f.hint);
  const c = g.service.acquire(ref("a"), g.hint);
  assert.notEqual(await a.ready, await b.ready); assert.notEqual(await a.ready, await c.ready);
  for (const lease of [a, b, c]) lease.release();
  f.service.configure({ idleTtlMs: 0 }); g.service.configure({ idleTtlMs: 0 });
});

test("TTL reclaims idle images without needing another resource request", async () => {
  const f = fixture(); f.service.configure({ idleTtlMs: 10 });
  const a = f.service.acquire(ref("a"), f.hint); const bitmap = await a.ready;
  await new Promise((r) => setTimeout(r, 25)); assert.equal(bitmap.closed, 0);
  a.release(); await new Promise((r) => setTimeout(r, 25));
  assert.equal(bitmap.closed, 1); assert.equal(f.service.bytes, 0);
});

test("each consumer validates its declaration even when another consumer warmed the image", async () => {
  const f = fixture();
  const good = f.service.acquire(ref("a"), f.hint); const bitmap = await good.ready;
  const wrongSize = f.service.acquire(ref("a"), { ...f.hint, width: 20, exactSize: true });
  const wrongMime = f.service.acquire(ref("a"), { ...f.hint, mime: "image/jpeg" });
  const paddedAtlas = f.service.acquire(ref("a"), { ...f.hint, width: 1, height: 2, minSize: true });
  await assert.rejects(wrongSize.ready, /CONTENT_INVALID/);
  await assert.rejects(wrongMime.ready, /CONTENT_INVALID/);
  assert.equal(await paddedAtlas.ready, bitmap);
  paddedAtlas.release();
  wrongSize.release(); wrongMime.release();
  assert.equal(bitmap.closed, 0); assert.equal(f.service.decodes, 1);
  good.release(); f.service.configure({ idleTtlMs: 0 });
});

test("one cold consumer's incompatible MIME requirement cannot fail another consumer", async () => {
  const f = fixture();
  const wrong = f.service.acquire(ref("a"), { ...f.hint, mime: "image/jpeg" });
  const valid = f.service.acquire(ref("a"), { ...f.hint, mime: "image/png" });
  await assert.rejects(wrong.ready, /CONTENT_INVALID/);
  const bitmap = await valid.ready;
  wrong.release(); assert.equal(bitmap.closed, 0); assert.equal(f.service.decodes, 1);
  valid.release(); f.service.configure({ idleTtlMs: 0 });
});

test("raw byte retention is bounded and disabled retention still deduplicates pending reads", async () => {
  const gate = deferred(), f = fixture({ read: () => gate.promise });
  configureResourceReads(f.client, { maxBytes: 0, idleTtlMs: 0 });
  const a = readSharedResource(f.client, "resource.Map", "a", version);
  const b = readSharedResource(f.client, "resource.Map", "a", version);
  gate.resolve(); assert.equal(await a, await b); assert.equal(f.reads(), 1);
  assert.equal(resourceReadDiagnostics(f.client).bytes, 0);
  await readSharedResource(f.client, "resource.Map", "a", version);
  assert.equal(f.reads(), 2);
});
