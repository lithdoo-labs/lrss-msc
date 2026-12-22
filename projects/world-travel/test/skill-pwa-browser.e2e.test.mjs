import {createGameServer} from '../scripts/test-hub/serve.mjs';
import {sourceRoot} from '../../shared/avatar-presets/content.mjs';
import {resolve} from 'node:path';
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const { chromium } = createRequire(new URL("../../../frameworks/loom-realm/apps/pwa/package.json", import.meta.url))("playwright");

test("canonical PWA: prepared resources survive V/E/Q, retain facing, paint small frames and recover movement", { timeout: 420_000 }, async (t) => {
  let url = process.env.LOOMREALM_PWA_URL;
  if (!url) {
    const server = createGameServer(resolve(sourceRoot, process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island'));
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    t.after(() => { server.closeAllConnections(); server.close(); });
    url = 'http://127.0.0.1:' + server.address().port + '/pwa/v2/world-travel/';
  }
  assert.ok(url.endsWith("/pwa/v2/world-travel/"));
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 900, height: 650 } });
    const page = await context.newPage();
    const failures = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("response", (response) => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`); });
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("data-render-state") === "ready", null, { timeout: 300_000 });
    await page.waitForFunction(() => document.querySelector("ms-skill-resources")?.getAttribute("data-resource-state") === "ready", null, { timeout: 30_000 });
    const prepared = await page.locator("ms-skill-resources").evaluate((node) => node.diagnostics().cache);
    assert.ok(prepared.entries > 64);
    assert.equal(prepared.loading, 0);
    assert.equal(await page.locator("ms-morph, ms-effect").count(), 0, "decode before creating the first visible skill instance");
    await page.evaluate(() => {
      window.skillPerf = { samples: [], transformReadyMs: [], last: performance.now(), requested: null };
      document.addEventListener("keydown", (event) => {
        if (event.code === "KeyV" && document.querySelector("ms-avatar")) skillPerf.requested = performance.now();
      });
      const sample = (now) => {
        const body = document.querySelector("ms-morph,ms-avatar");
        skillPerf.samples.push({ action: body?.localName + ":" + body?.getAttribute("action"), dt: now - skillPerf.last });
        if (skillPerf.requested !== null && body?.localName === "ms-morph" && body.getAttribute("data-render-state") === "ready") {
          skillPerf.transformReadyMs.push(now - skillPerf.requested); skillPerf.requested = null;
        }
        skillPerf.last = now; skillPerf.raf = requestAnimationFrame(sample);
      };
      skillPerf.raf = requestAnimationFrame(sample);
    });
    const press = code => page.keyboard.press(code, {delay:45});
    await press("KeyQ");
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("action") === "somersault");
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("action") === "stand1");
    await press("KeyE");
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("action") === "straight");
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("action") === "stand1");
    assert.equal(await page.locator("ms-morph").count(), 0);
    await press("KeyV");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("data-render-state") === "ready", null, { timeout: 2000 });
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("opacity") === "255"
      && !document.querySelector("ms-effect"), null, { timeout: 15_000 });
    await page.evaluate(() => { window.skillTestBody = document.querySelector("ms-morph"); });
    const pose = () => page.evaluate(() => {
      const body = document.querySelector("ms-morph");
      const canvas = body?.shadowRoot?.querySelector("canvas");
      return { action: body?.getAttribute("action"), facing: body?.getAttribute("facing"),
        frame: body?.getAttribute("frame-index"), elapsed: Number(body?.getAttribute("elapsed-ms")),
        sameBody: body === window.skillTestBody,
        x: Number(body?.closest("ms-world-item")?.getAttribute("world-x")),
        size: canvas ? [canvas.width, canvas.height] : null };
    });
    // Ground movement establishes a facing; subsequent opposite input must not flip the cast.
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(100);
    await page.keyboard.up("ArrowRight");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "stand");
    await press("KeyQ");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "snatch");
    assert.equal((await pose()).sameBody, true);
    await page.waitForFunction(() => {
      const effect = document.querySelector("ms-effect");
      const canvas = effect?.shadowRoot?.querySelector("canvas");
      return effect?.getAttribute("frame-index") === "0" && canvas?.width === 1;
    });
    await page.keyboard.down("ArrowLeft");
    await press("KeyE"); // busy body cannot be replaced
    await page.waitForTimeout(350);
    const during = await pose();
    assert.equal(during.action, "snatch");
    assert.equal(during.facing, "right");
    await page.waitForFunction(() => {
      const effect = document.querySelector("ms-effect");
      const canvas = effect?.shadowRoot?.querySelector("canvas");
      return effect?.getAttribute("data-render-state") === "ready" && canvas?.width > 100;
    });
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "walk");
    await page.keyboard.up("ArrowLeft");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "stand");
    await page.waitForFunction(() => !document.querySelector("ms-effect"));
    assert.notEqual((await pose()).x, during.x, "held input resumes after body end");
    assert.equal((await pose()).facing, "left");

    await press("KeyE");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "demolition");
    await page.keyboard.down("ArrowRight");
    await page.waitForFunction(() => {
      const body = document.querySelector("ms-morph");
      const canvas = body?.shadowRoot?.querySelector("canvas");
      return body?.getAttribute("action") === "demolition" && body.getAttribute("frame-index") === "3"
        && body.getAttribute("data-render-state") === "ready" && canvas?.width === 1 && canvas?.height === 1;
    });
    const hidden = await pose();
    assert.equal(hidden.sameBody, true);
    assert.equal(hidden.facing, "left");
    assert.deepEqual(hidden.size, [1, 1]);
    assert.equal(await page.locator("ms-effect").count(), 0, "no invented target hit or state effects");
    await press("KeyV");
    assert.equal(await page.locator("ms-avatar").count(), 0, "manual cancellation respects body occupancy");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "walk");
    await page.keyboard.up("ArrowRight");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "stand");
    await press("KeyE");
    assert.equal((await pose()).action, "stand", "same skill remains gated after body completion");
    await page.waitForTimeout(950);
    await press("KeyE");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "demolition");
    assert.equal((await pose()).sameBody, true);
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("action") === "stand");
    await press("KeyV");
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("data-render-state") === "ready");
    assert.equal(await page.locator("ms-morph").count(), 0);
    await press("KeyV");
    await page.waitForFunction(() => document.querySelector("ms-morph")?.getAttribute("data-render-state") === "ready", null, { timeout: 2000 });
    const reused = await page.locator("ms-skill-resources").evaluate((node) => node.diagnostics().cache);
    assert.equal(reused.reads, prepared.reads, "body swaps and casts must not reread prepared resources");
    assert.equal(reused.decodes, prepared.decodes, "body swaps and casts must not decode again");
    assert.equal(reused.entries, prepared.entries);
    assert.equal(reused.loading, 0);
    const performanceReport = await page.evaluate(() => {
      cancelAnimationFrame(skillPerf.raf);
      const actions = {};
      for (const action of new Set(skillPerf.samples.map((sample) => sample.action))) {
        const gaps = skillPerf.samples.filter((sample) => sample.action === action).map((sample) => sample.dt).sort((a, b) => a - b);
        actions[action] = { samples: gaps.length, p95Ms: gaps[Math.floor(gaps.length * .95)] };
      }
      return { transformReadyMs: skillPerf.transformReadyMs, actions };
    });
    t.diagnostic(JSON.stringify({ prepared, reused, performanceReport }));
    assert.equal(await page.evaluate(() => document.documentElement.dataset.loomrealmProduct), "ready");
    assert.deepEqual(failures, []);
  } finally { await browser.close(); }
});
