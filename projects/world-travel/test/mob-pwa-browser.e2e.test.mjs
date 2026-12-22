import assert from "node:assert/strict";
import test from "node:test";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { canonical, evidenceDir, setup, travel, ready, coordinates } from "./mob-pwa-shared.mjs";

const reports = [];

test("Cloud Park stationary flowers stay grounded through animation and a cached map return", { timeout: 90000 }, async (t) => {
  const { page, plans } = await setup(t, { ids: ["200030000", "222010000"], entryPosition: { x: -360, y: 83 } });
  const expected = plans[0].mobPlan.placements.filter((p) => p.kind === "stationary")
    .map((p) => ({ x: p.worldX, y: p.worldY })).sort((a, b) => a.x - b.x);
  assert.equal(expected.length, 22);
  for (const x of [-626, -451, -270]) assert.equal(expected.find((p) => p.x === x).y, 83);
  const flowers = () => page.evaluate(() => [...document.querySelectorAll("ms-mob")]
    .filter((body) => body._data.actions.stand?.frames[0].resource.key === "mob/4230105/stand/0")
    .map((body) => {
      const c = body.shadowRoot.querySelector("img") ?? body.shadowRoot.querySelector("canvas"), host = body.parentElement;
      return { x: Number(host.getAttribute("world-x")), y: Number(host.getAttribute("world-y")),
        bottomOffset: Number.parseFloat(c.style.top) + body._painted.frame.height };
    }).sort((a, b) => a.x - b.x));
  const check = async () => {
    const actual = await flowers();
    assert.deepEqual(actual.map(({ x, y }) => ({ x, y })), expected);
    assert.ok(actual.every((p) => p.bottomOffset === 0), "frame origins keep flower roots at the supported world Y");
  };
  await check(); await page.waitForTimeout(1100); await check();
  await travel(page, 2); await ready(page); await travel(page, 3); await ready(page); await check();
  await page.screenshot({ path: fileURLToPath(new URL("cloud-park-grounded.png", evidenceDir)) });
  reports.push({ case: "cloud-park-grounded", flowers: expected.length, cachedReturn: true });
});

test("unmodified PWA: village jump portal enters the shaft and continues into water without a blank screen", { timeout: 90000 }, async (t) => {
  const { page, bundleId } = await setup(t, { originalRoute: true });
  assert.equal(bundleId, canonical.bundleId, "this regression must use the exact published bundle");
  const playerX = () => page.evaluate(() => Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-x")));
  await page.keyboard.down("ArrowLeft");
  await page.waitForFunction(() => Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-x")) <= -440);
  await page.keyboard.up("ArrowLeft"); await page.waitForTimeout(150);
  for (let i = 0; i < 48; i++) {
    const x = await playerX(); if (x >= -518 && x <= -498) break;
    const key = x > -498 ? "ArrowLeft" : "ArrowRight";
    await page.keyboard.down(key); await page.waitForTimeout(25); await page.keyboard.up(key); await page.waitForTimeout(50);
  }
  assert.ok(await playerX() >= -528 && await playerX() <= -488);
  await page.waitForFunction(() => Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-y")) === 333);
  await page.keyboard.down("KeyZ");
  await page.waitForFunction(() => Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-y")) <= 285);
  await page.keyboard.up("KeyZ"); await page.keyboard.press("ArrowUp");
  await page.waitForFunction(() => document.querySelector("ms-scene-view")?._data.mapId === "222000001"
    || document.documentElement.dataset.loomrealmProduct === "settled");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.loomrealmProduct), "ready", "airborne arrival must not terminate the Frame");
  await ready(page);
  await page.waitForFunction(() => Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-y")) === 514);
  assert.equal(await playerX(), 22);
  await page.keyboard.press("ArrowUp");
  await page.waitForFunction(() => document.querySelector("ms-scene-view")?._data.mapId === "230030200"
    || document.documentElement.dataset.loomrealmProduct === "settled");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.loomrealmProduct), "ready");
  await ready(page);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => mobDiag().preparation.state), "ready");
  reports.push({ case: "original-portals", maps: ["222000000", "222000001", "230030200"], exactPublishedBundle: true });
});

async function sampleScene(page, name) {
  const cadence = await page.evaluate(() => new Promise((resolve) => {
    const samples = [], tasks = []; let start = null, last = null;
    const observer = new PerformanceObserver((list) => tasks.push(...list.getEntries().map((e) => e.duration)));
    observer.observe({ type: "longtask", buffered: false });
    function frame(now) {
      start ??= now; if (last !== null) samples.push(now - last); last = now;
      if (now - start < 3000) { requestAnimationFrame(frame); return; }
      observer.disconnect(); samples.sort((a, b) => a - b);
      resolve({ sampleMs: now - start, frames: samples.length, p95FrameMs: samples[Math.floor(samples.length * .95)],
        maxFrameMs: samples.at(-1), framesOver50Ms: samples.filter((ms) => ms > 50).length,
        longTasks: tasks.length, maxLongTaskMs: Math.max(0, ...tasks), resources: mobDiag().resources });
    }
    requestAnimationFrame(frame);
  }));
  await page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, evidenceDir)) });
  reports.push({ case: name, ...cadence });
}

async function heapSample(page, cdp, arrival) {
  await cdp.send("HeapProfiler.collectGarbage");
  const { metrics } = await cdp.send("Performance.getMetrics");
  return { arrival, pageJsHeapBytes: metrics.find((m) => m.name === "JSHeapUsedSize").value,
    ...await page.evaluate(() => {
      const d = mobDiag().resources;
      return { entries: d.entries, decodedBytes: d.bytes, refs: d.refs, mobDecodes: d.decodesByNamespace["resource.Mob"],
        mobCount: document.querySelectorAll("ms-mob").length, domNodes: document.querySelectorAll("*").length };
    }) };
}

for (const businessHit of [true, false]) for (const imagesHit of [true, false]) {
  test(`full PWA A-B-A: business ${businessHit ? "hit" : "disabled"}, images ${imagesHit ? "warm" : "evicted"}`, { timeout: 90000 }, async (t) => {
    const { page } = await setup(t, { cache: { maxInactiveMaps: businessHit ? 3 : 0, inactiveTtlMs: 300000 } });
    await page.evaluate((warm) => document.querySelector("ms-viewport-frame").configureResources({ idleTtlMs: warm ? 60000 : 0 }), imagesHit);
    await page.waitForTimeout(400);
    await travel(page, 2); await ready(page);
    const beforeReturn = await page.evaluate(() => mobDiag().resources.decodesByNamespace["resource.Mob"]);
    await page.waitForTimeout(100);
    await travel(page, 3); await ready(page);
    const result = await page.evaluate(() => ({ evidence: { arrivals: mobEvidence.arrivals, departures: mobEvidence.departures }, resources: mobDiag().resources }));
    const { arrivals, departures } = result.evidence;
    assert.notDeepEqual(coordinates(departures[0]), coordinates(arrivals[0]), "source actually patrolled before leaving");
    assert.deepEqual(coordinates(arrivals[2]), coordinates(businessHit ? departures[0] : arrivals[0]), "restored latest state or recreated authored population");
    if (businessHit) assert.deepEqual(arrivals[2].map(({ key, ...p }) => p), departures[0].map(({ key, ...p }) => p), "phase/facing are restored too");
    assert.ok(arrivals[2].every((p, i) => p.key !== arrivals[0][i].key), "return allocates new visuals");
    const extraDecodes = result.resources.decodesByNamespace["resource.Mob"] - beforeReturn;
    if (imagesHit) assert.equal(extraDecodes, 0); else assert.ok(extraDecodes > 0);
    assert.equal(result.resources.active, 0); assert.equal(result.resources.queued, 0);
    reports.push({ businessHit, imagesHit, extraMobDecodes: extraDecodes, decodedBytes: result.resources.bytes });
  });
}

test("full PWA: expired business state recreates while images remain warm", { timeout: 60000 }, async (t) => {
  const { page } = await setup(t, { cache: { maxInactiveMaps: 3, inactiveTtlMs: 200 } });
  await page.waitForTimeout(400); await travel(page, 2); await ready(page);
  const decodes = await page.evaluate(() => mobDiag().resources.decodesByNamespace["resource.Mob"]);
  await page.waitForTimeout(350); await travel(page, 3); await ready(page);
  const { arrivals, departures } = await page.evaluate(() => ({ arrivals: mobEvidence.arrivals, departures: mobEvidence.departures }));
  assert.notDeepEqual(coordinates(departures[0]), coordinates(arrivals[0]));
  assert.deepEqual(coordinates(arrivals[2]), coordinates(arrivals[0]));
  assert.equal(await page.evaluate(() => mobDiag().resources.decodesByNamespace["resource.Mob"]), decodes);
  reports.push({ case: "business-ttl", ttlMs: 200, inactiveWaitMs: 350, extraMobDecodes: 0 });
});

test("full PWA: same-map portals preserve the population and visual nodes", { timeout: 60000 }, async (t) => {
  const { page } = await setup(t, { ids: ["222010000"] });
  const initial = await page.evaluate(() => {
    window.sameMapBodies = [...document.querySelectorAll("ms-mob")];
    return { poses: mobPose(), decodes: mobDiag().resources.decodesByNamespace["resource.Mob"],
      playerX: Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-x")) };
  });
  for (let i = 0; i < 3; i++) { await page.keyboard.press("ArrowUp"); await page.waitForTimeout(150); }
  const result = await page.evaluate(() => ({ arrivals: mobEvidence.arrivalCount, poses: mobPose(),
    retained: sameMapBodies.every((n, i) => n === document.querySelectorAll("ms-mob")[i]),
    decodes: mobDiag().resources.decodesByNamespace["resource.Mob"] }));
  assert.equal(result.arrivals, 1); assert.equal(result.retained, true);
  assert.equal(await page.evaluate(() => Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-x"))), initial.playerX + 10, "same-map teleport really committed");
  assert.equal(result.decodes, initial.decodes);
  assert.notDeepEqual(coordinates(result.poses), coordinates(initial.poses));
  reports.push({ case: "same-map", travelRequests: 3, retainedBodies: true });
});

test("full PWA air/water patrol, skills, renderer failure/retry and repeated travel", { timeout: 120000 }, async (t) => {
  const { page, plans } = await setup(t, { ids: ["230040410", "230010000"] });
  const first = await page.evaluate(() => mobPose());
  await page.waitForTimeout(400);
  const moved = await page.evaluate(() => mobPose());
  assert.ok(moved.some((p, i) => p.x !== first[i].x && p.y !== first[i].y), "air patrol is two-dimensional");
  await sampleScene(page, "air-patrol");
  await page.evaluate(() => { window.retainedMobs = [...document.querySelectorAll("ms-mob")]; });
  await page.keyboard.press("KeyC");
  await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("opacity") === "255" && !document.querySelector("ms-effect"), null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => retainedMobs.every((n, i) => n === document.querySelectorAll("ms-mob")[i])), true);
  await page.keyboard.press("KeyV");
  await page.waitForFunction(() => Boolean(document.querySelector("ms-effect")));
  await page.waitForFunction(() => !document.querySelector("ms-effect"), null, { timeout: 10000 });
  await page.keyboard.press("KeyX");
  await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "demolition");
  await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "stand" && !document.querySelector("ms-effect"), null, { timeout: 15000 });
  assert.equal(await page.evaluate(() => retainedMobs.every((n, i) => n === document.querySelectorAll("ms-mob")[i])), true);
  await page.evaluate(() => { window.retainedMobs = null; });
  await page.evaluate(() => {
    const service = document.querySelector("ms-viewport-frame").getRenderResourceService();
    window.realAcquire = service.acquire; window.injectMobFailure = true;
    service.acquire = function(resource, options) {
      if (window.injectMobFailure && resource.namespace === "resource.Mob") throw new Error("injected Mob preparation failure");
      return window.realAcquire.call(this, resource, options);
    };
  });
  await travel(page, 2);
  await page.waitForFunction(() => mobDiag().preparation.state === "error");
  assert.equal(await page.locator("ms-mob").count(), plans[1].mobPlan.placements.length);
  const errorPose = await page.evaluate(() => mobPose());
  const playerBefore = await page.evaluate(() => Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-x")));
  await page.keyboard.down("ArrowRight"); await page.waitForTimeout(100); await page.keyboard.up("ArrowRight");
  await page.waitForTimeout(200);
  assert.ok(await page.evaluate(() => Number(document.querySelector("ms-avatar").parentElement.getAttribute("world-x"))) > playerBefore, "held input continues behind the error overlay");
  const hiddenPose = await page.evaluate(() => mobPose());
  assert.ok(hiddenPose.some((p, i) => p.x !== errorPose[i].x && p.y !== errorPose[i].y), "water authority continues behind the error overlay");
  await page.evaluate(() => {
    window.injectMobFailure = false;
    document.querySelector("ms-viewport-frame").shadowRoot.querySelector("button").click();
  });
  await ready(page);
  assert.equal(await page.evaluate(() => mobEvidence.arrivals.length), 2, "retry must not replace the authoritative map");
  assert.deepEqual((await page.evaluate(() => mobPose())).map((p) => p.key), hiddenPose.map((p) => p.key), "retry preserves identities");
  await sampleScene(page, "water-patrol");
  await page.evaluate(() => {
    mobEvidence.keepHistory = false; mobEvidence.arrivals.length = 0; mobEvidence.departures.length = 0;
  });
  const cdp = await page.context().newCDPSession(page); await cdp.send("Performance.enable");
  const heaps = [await heapSample(page, cdp, 2)];
  for (let n = 3; n <= 30; n++) {
    await page.waitForTimeout(100); await travel(page, n); await ready(page);
    if (n % 6 === 0) heaps.push(await heapSample(page, cdp, n));
  }
  for (const sample of heaps.slice(1)) {
    assert.equal(sample.mobDecodes, heaps[0].mobDecodes, "warm travel must not decode Mob images again");
    assert.equal(sample.entries, heaps[0].entries, "resource entry count must converge for the same map pair");
    assert.equal(sample.refs, heaps[0].refs, "leases must not accumulate on repeated arrivals");
    assert.equal(sample.domNodes, heaps[0].domNodes, "live DOM count must not accumulate");
  }
  const resources = await page.evaluate(() => mobDiag().resources);
  assert.equal(resources.active, 0); assert.equal(resources.queued, 0);
  assert.ok(resources.bytes <= resources.config.maxDecodedBytes);
  reports.push({ case: "air-water-retry", transitions: 29, decodedBytes: resources.bytes, entries: resources.entries, heaps });
});

test.after(async () => {
  const completedChecks = reports.filter((r) => "businessHit" in r || ["business-ttl", "same-map", "air-water-retry", "original-portals", "cloud-park-grounded"].includes(r.case)).length;
  await writeFile(new URL("pwa-joint.json", evidenceDir), JSON.stringify({ canonicalBundleId: canonical.bundleId,
    fixture: "canonical runtime/content with isolated spawn and portal links; configured cache and injected renderer failure",
    nodeVersion: process.version, expectedChecks: 9, completedChecks, complete: completedChecks === 9, reports }, null, 2));
});
