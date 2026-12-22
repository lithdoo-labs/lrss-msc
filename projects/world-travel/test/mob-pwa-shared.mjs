import {readInstallation} from '../../../tools/pwa/offline-release.mjs';
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { pwaBundleId } from "../../../frameworks/loom-realm/apps/pwa/scripts/pwa-bundle-id.mjs";
import { validateFieldPlan, FIELD_PLAN_NAMESPACE } from "../systems/adventure-map/map/field-plan-model.mjs";
import { fieldPlanContentKey } from "../systems/adventure-map/map/field-plan-keys.mjs";

const { chromium } = createRequire(new URL("../../../frameworks/loom-realm/apps/pwa/package.json", import.meta.url))("playwright");
// Explicit alternate staging for versioned acceptance runs; default remains unchanged.
const staging = new URL(process.env.M84_PWA_STAGING ?? "../dist/staging/adventure-island/", import.meta.url);
export const canonical = JSON.parse(process.env.M84_PWA_STAGING
  ? await readFile(new URL("installation-bundle.json", staging))
  : await readInstallation(fileURLToPath(staging)));
const generation = JSON.parse(await readFile(new URL("generation.json", staging)));
const basePath = "/pwa/v2/world-travel/";
export const evidenceDir = new URL("../dist/m82-evidence/", import.meta.url);
await mkdir(evidenceDir, { recursive: true });

// Only fixture entry/portal placement and startup configuration differ. Executables,
// presentation, terrain, Mob plans, images and service-worker runtime are canonical.
function fixturePayload(ids, cache, entryPosition) {
  assert.ok(!ids.includes("222000000") || ids[0] === "222000000",
    "map 222000000 owns the bootstrap record and must start a fixture ring containing it");
  const payload = structuredClone(canonical); delete payload.bundleId;
  const game = JSON.parse(payload.gameEntryText);
  game.initial.input = { mapStateCache: cache }; payload.gameEntryText = JSON.stringify(game);
  const plans = ids.map((id) => JSON.parse(Buffer.from(payload.content.find((e) => e.namespace === FIELD_PLAN_NAMESPACE && e.key === fieldPlanContentKey(id)).body, "base64")));
  plans.forEach((plan, i) => {
    const entry = i === 0 ? entryPosition : undefined;
    const s = plan.footholdCollisionPlan.segments.find((s) => s.x1 < s.x2 && s.y1 === s.y2
      && (!entry || (entry.x >= s.x1 && entry.x <= s.x2 && entry.y === s.y1))
      && (entry?.x ?? (s.x1 + s.x2) / 2) >= plan.effectiveBounds.left
      && (entry?.x ?? (s.x1 + s.x2) / 2) <= plan.effectiveBounds.right);
    assert.ok(s, `fixture requires a horizontal support on ${plan.mapId}`);
    const x = entry?.x ?? (s.x1 + s.x2) / 2, y = s.y1;
    plan.fieldState.player = { ...plan.fieldState.player, worldX: x, worldY: y, layer: s.layer, zM: s.platform };
    plan.portalLogicalIndex = { formatVersion: 1, mapId: plan.mapId, entries: [{ sourceOrder: 0, name: "fixture",
      type: 1, x, y: y + 10, targetMap: Number(ids[(i + 1) % ids.length]), targetName: "fixture", enabled: true }] };
    if (ids.length === 1) {
      plan.portalLogicalIndex.entries[0].targetName = "arrival";
      plan.portalLogicalIndex.entries.push({ ...plan.portalLogicalIndex.entries[0], sourceOrder: 1, name: "arrival", x: x + 10, enabled: false });
    }
    validateFieldPlan(plan);
    const contentEntry = payload.content.find((e) => e.namespace === FIELD_PLAN_NAMESPACE && e.key === fieldPlanContentKey(plan.mapId));
    contentEntry.body = Buffer.from(JSON.stringify(plan)).toString("base64");
  });
  payload.content.find((e) => e.namespace === FIELD_PLAN_NAMESPACE && e.key === "bootstrap").body = Buffer.from(JSON.stringify(plans[0])).toString("base64");
  return { payload, plans };
}

export async function setup(t, { ids = ["222010000", "230040410"], cache = { maxInactiveMaps: 3, inactiveTtlMs: 300000 }, originalRoute = false, entryPosition, viewport = { width: 900, height: 650 }, keepHistory = true, headless = true, transformPayload, beforeNavigate, beforeReady } = {}) {
  const original = structuredClone(canonical); delete original.bundleId;
  const { payload, plans } = originalRoute ? { payload: original,
    plans: [JSON.parse(Buffer.from(original.content.find((e) => e.namespace === FIELD_PLAN_NAMESPACE && e.key === "bootstrap").body, "base64"))] }
    : fixturePayload(ids, cache, entryPosition);
  // Explicit test-only opt-in; caller must disclose and fingerprint payload differences.
  if (transformPayload) await transformPayload(payload);
  if (originalRoute && transformPayload) plans[0] = JSON.parse(Buffer.from(payload.content.find(
    e => e.namespace === FIELD_PLAN_NAMESPACE && e.key === "bootstrap").body, "base64"));
  const bundleId = pwaBundleId(generation.generation, payload);
  const overrides = new Map([
    ["installation-bundle.json", JSON.stringify({ bundleId, ...payload }) + "\n"],
    ["installation-launch.json", JSON.stringify({ bundleId, presentation: payload.presentation }) + "\n"],
  ]);
  const files = new Set(["index.html", "bootstrap.js", "generation.json", "window.js", "session-worker.js", "worker-runner.js", "service-worker.js",
    "installation-bundle.json", "installation-launch.json", "manifest.json", "icons/icon-192.png", "icons/icon-512.png"]);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1"), name = url.pathname.slice(basePath.length) || "index.html";
    if (!url.pathname.startsWith(basePath) || !files.has(name)) { res.writeHead(404).end(); return; }
    try {
      const bytes = overrides.get(name) ?? await readFile(new URL(name, staging));
      const mime = name.endsWith(".js") ? "text/javascript" : name.endsWith(".html") ? "text/html" : name.endsWith(".png") ? "image/png" : "application/json";
      res.writeHead(200, { "Content-Type": mime, "Cache-Control": name === "installation-launch.json" ? "no-cache" : "no-store", "Service-Worker-Allowed": "/" }); res.end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => { server.close(r); server.closeAllConnections(); }));
  const browser = await chromium.launch({ headless }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport, serviceWorkers: "allow" });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  t.after(() => assert.deepEqual(errors, []));
  await page.addInitScript((keepHistory) => {
    window.mobEvidence = { arrivals: [], departures: [], arrivalCount: 0, firstSceneAtMs: null, keepHistory, observing: null };
    const refs = (root) => [...root.querySelectorAll("ms-mob")].map((body) => ({ body, host: body.parentElement, key: body._data.presentation.bodyKey }))
      .sort((a, b) => Number(a.key.match(/:v(\d+):/)[1]) - Number(b.key.match(/:v(\d+):/)[1]));
    const pose = (items) => items.map(({ body, host, key }) => ({
      key, x: Number(host.getAttribute("world-x")),
      y: Number(host.getAttribute("world-y")), action: body.getAttribute("action"),
      frame: body.getAttribute("frame-index"), elapsed: Number(body.getAttribute("elapsed-ms")), facing: body.getAttribute("facing"),
    }));
    window.mobPose = (root = document) => pose(refs(root));
    window.mobDiag = () => document.querySelector("ms-viewport-frame")?.diagnostics({ includeResources: true });
    new MutationObserver(() => {
      const root = document.querySelector("ms-scene-view");
      if (root && root !== mobEvidence.observing) {
        mobEvidence.firstSceneAtMs ??= performance.now();
        if (mobEvidence.observing && mobEvidence.keepHistory) mobEvidence.departures.push(pose(mobEvidence.refs));
        mobEvidence.refs = refs(root);
        if (mobEvidence.keepHistory) mobEvidence.arrivals.push(pose(mobEvidence.refs));
        mobEvidence.arrivalCount++; mobEvidence.observing = root;
      }
    }).observe(document, { childList: true, subtree: true });
  }, keepHistory);
  // Register navigation-persistent observers before first-install SW navigation.
  if (beforeNavigate) await beforeNavigate(page);
  const started = performance.now();
  await page.goto(`http://127.0.0.1:${server.address().port}${basePath}`);
  if (beforeReady) await beforeReady(page);
  try {
    await page.waitForFunction(() => window.mobDiag()?.preparation.state === "ready", null, { timeout: 60000 });
  } catch (cause) {
    const state = await page.evaluate(() => ({ product: document.documentElement.dataset.loomrealmProduct,
      text: document.body.innerText.slice(0, 2000), html: document.body.innerHTML.slice(0, 3000),
      diagnosticFunction: typeof window.mobDiag, preparation: window.mobDiag?.()?.preparation }));
    throw new Error(`PWA startup failed: ${JSON.stringify({ state, errors })}`, { cause });
  }
  assert.equal(await page.evaluate(() => document.documentElement.dataset.loomrealmProduct), "ready");
  assert.equal(await page.locator("ms-mob").count(), plans[0].mobPlan.placements.length);
  assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true);
  const firstSceneReadyMs = await page.evaluate(() => performance.now() - mobEvidence.firstSceneAtMs);
  return { page, browser, plans, bundleId, pageErrors: errors, firstSceneReadyMs, coldReadyMs: performance.now() - started };
}

export async function travel(page, count) {
  await page.keyboard.press("ArrowUp");
  await page.waitForFunction((n) => mobEvidence.arrivalCount === n, count, { timeout: 10000 });
}
export const ready = (page) => page.waitForFunction(() => mobDiag()?.preparation.state === "ready", null, { timeout: 30000 });
export const coordinates = (poses) => poses.map(({ x, y }) => ({ x, y }));
