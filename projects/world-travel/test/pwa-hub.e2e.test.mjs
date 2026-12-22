/**
 * Real-Chromium E2E regression for the current from-source Free Market hub PWA.
 *
 * Driven by `LOOMREALM_PWA_URL` (the upstream `run-e2e.mjs staging` loopback)
 * with unmodified staging scripts, worker, Service Worker, Content, and clock.
 */
import assert from "node:assert/strict";
import {prefix as travelScope} from "../scripts/test-hub/serve.mjs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import {unpackField} from "../systems/adventure-map/map/field-record.mjs";
import { installedStage } from "../scripts/m10/scope.mjs";
import { waitForPwaInstallation } from "./pwa-installation.mjs";
import { readServedInstallation, trackInstallationTransfer } from "../scripts/test-hub/installation-transfer.mjs";
import { assertFirstFieldFrame } from "../../../tests/helpers/field-first-frame.mjs";

const requireFromFramework = createRequire(new URL("../../../frameworks/loom-realm/apps/pwa/package.json", import.meta.url));
const { chromium } = requireFromFramework("playwright");
const routes = JSON.parse(await readFile(new URL("../content/test-hub/routes.json", import.meta.url), "utf8"));

test("Free Market hub PWA installs under its Service Worker, renders 6 NPCs, and completes all 5 city round trips", { timeout: 300_000 }, async (t) => {
  const url = process.env.LOOMREALM_PWA_URL;
  assert.ok(url?.endsWith("/pwa/v2/world-travel/"), "LOOMREALM_PWA_URL staging scope is required");

  const browser = await chromium.launch({ headless: true });
  const diagnostics = [];
  const pageErrors = [];
  t.after(async () => {
    await browser.close().catch(() => {});
  });

  const context = await browser.newContext({
    serviceWorkers: "allow",
    viewport: { width: 1000, height: 700 },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => {
    pageErrors.push(error.stack ?? error.message);
    diagnostics.push(`pageerror:${error.stack ?? error.message}`);
  });
  const musicUrls = new Set();
  const transfer = trackInstallationTransfer(page, url);
  page.on("requestfailed", (request) => {
    if (transfer.defer(request)) return;
    // Revoking the previous song may cancel a pending Chromium media range read.
    if (request.failure()?.errorText === "net::ERR_ABORTED" && musicUrls.has(request.url())) return;
    diagnostics.push(`requestfailed:${request.url()}:${request.failure()?.errorText}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) diagnostics.push(`http:${response.status()}:${response.url()}`);
  });

  const ready = async (label = "scene ready", { allowTransientError = false } = {}) => {
    try {
      await page.waitForFunction(
        ({ allowError }) => {
          const frame = document.querySelector("ms-viewport-frame");
          const diagnostics = frame?.diagnostics?.();
          const state = diagnostics?.presentation?.state;
          const product = document.documentElement.dataset.loomrealmProduct;
          // Rendering can finish while the portal fade still blocks the return key.
          if (state === "ready" && diagnostics.transition?.phase === "idle") return true;
          if (!allowError && (state === "error" || product === "failed")) return true;
          return false;
        },
        { allowError: allowTransientError },
        { timeout: 90_000 },
      );
    } catch (cause) {
      const state = await snapshot().catch(() => null);
      throw new Error(`${label}: ${cause.message}\n${JSON.stringify({ state, diagnostics, pageErrors }, null, 2)}`);
    }
    const state = await snapshot();
    assert.equal(
      state.frameDiagnostics?.presentation?.state,
      "ready",
      `${label} did not reach ready: ${JSON.stringify({ state, diagnostics, pageErrors }, null, 2)}`,
    );
  };
  const snapshot = () => page.evaluate(() => {
    const frame = document.querySelector("ms-viewport-frame");
    const body = document.querySelector("ms-avatar,ms-morph");
    const host = body?.parentElement;
    return {
      productState: document.documentElement.dataset.loomrealmProduct ?? null,
      presentationState: document.documentElement.dataset.loomrealmPresentation ?? null,
      presentationError: document.documentElement.dataset.loomrealmPresentationError ?? null,
      controlled: navigator.serviceWorker.controller !== null,
      controllerScript: navigator.serviceWorker.controller?.scriptURL ?? null,
      map: document.querySelector("ms-scene-view")?._data?.mapId ?? null,
      x: Number(host?.getAttribute("world-x")),
      y: Number(host?.getAttribute("world-y")),
      action: body?.getAttribute("action") ?? null,
      npcs: [...document.querySelectorAll("ms-npc")].map((node) => ({
        id: node._data.templateId,
        ready: node.getAttribute("data-render-state"),
        name: node._data.namePlan,
      })),
      customElements: {
        sceneView: typeof customElements.get("ms-scene-view"),
        viewportFrame: typeof customElements.get("ms-viewport-frame"),
        avatar: typeof customElements.get("ms-avatar"),
        mob: typeof customElements.get("ms-mob"),
        npc: typeof customElements.get("ms-npc"),
        controls: typeof customElements.get("game-controls-input"),
      },
      frameDiagnostics: frame?.diagnostics?.() ?? null,
      failure: window.__loomrealmPwa?.failure ?? null,
    };
  });
  async function moveX(targetX) {
    const current = await snapshot();
    if (Math.abs(current.x - targetX) < 6) return;
    const key = current.x < targetX ? "ArrowRight" : "ArrowLeft";
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(
        ({ x, right }) => {
          const body = document.querySelector("ms-avatar,ms-morph");
          const pos = Number(body?.parentElement?.getAttribute("world-x"));
          return right ? pos >= x - 4 : pos <= x + 4;
        },
        { x: targetX, right: current.x < targetX },
        { timeout: 25_000 },
      );
    } finally {
      await page.keyboard.up(key);
    }
  }

  // Sample real player gain against the curtain, including first load and both directions.
  await page.addInitScript(() => {
    const result = window.musicSamples = { cover: 0, hold: 0, reveal: 0, mismatch: null };
    function sample() {
      const frame = document.querySelector("ms-viewport-frame");
      const player = document.querySelector("ms-audio[group=bgm]");
      if (frame?.diagnostics && player?.music && player.output) {
        const { phase, alpha } = frame.diagnostics().transition;
        const gain = player.output.gain.value;
        const paused = player.music.paused;
        if (alpha === 1) result.hold++;
        if (alpha > 0 && alpha < 1 && gain > 0 && gain < 1 &&
            (phase === "cover" || phase === "reveal")) result[phase]++;
        // The Web Audio clock smooths each target over 8 ms. Check the target exactly,
        // sample actual intermediate gains above, and require immediate pause at black.
        if (player.sceneGain !== 1 - alpha || (alpha === 1 && !paused))
          result.mismatch ??= { phase, alpha, gain, target: player.sceneGain, paused, track: player.dataset.track };
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, `index.html response: ${response?.status()}`);
  await waitForPwaInstallation(page, t);
  await ready();
  await transfer.verify();

  const bundle = await (async () => {
    const data = await readServedInstallation(url);
    const fieldPlans = data.content.filter((entry) => entry.namespace === "struct.AdventureFieldPlan");
    return {
      bundleId: data.bundleId,
      fieldKeys: fieldPlans.map(entry => entry.key),
      bootstrapBody: fieldPlans.find((entry) => entry.key === "bootstrap")?.body ?? null,
    };
  })();
  installedStage(bundle.fieldKeys);
  assert.ok(bundle.bootstrapBody, "missing bootstrap FieldPlan entry");
  const record = JSON.parse(Buffer.from(bundle.bootstrapBody, "base64").toString("utf8"));
  const bootstrap = await unpackField(record);
  const music = async (track) => {
    if (!record.audio) return;
    await page.waitForFunction(key => {
      const el = document.querySelector("ms-audio[group=bgm]");
      return el?.dataset.track === key && el.music?.currentTime > 0 && el.dataset.state === "playing"
        && el.mixer.audio.state === "running" && el.output.gain.value === 1;
    }, track);
    assert.equal(await page.locator("ms-audio-mixer").count(), 1);
    musicUrls.add(await page.locator("ms-audio[group=bgm]").evaluate(el => el.music.src));
  };
  assert.equal(bootstrap.mapId, "910000000");

  const startup = await snapshot();
  assert.equal(startup.productState, "ready", JSON.stringify({ startup, diagnostics }));
  assert.equal(startup.presentationState, "ready", JSON.stringify({ startup, diagnostics }));
  assert.equal(startup.controlled, true, JSON.stringify({ startup, diagnostics }));
  assert.equal(startup.controllerScript, new URL(travelScope + "service-worker.js", page.url()).href);
  assert.equal(startup.failure, null);
  assert.equal(startup.map, "910000000");
  assert.equal(startup.npcs.length, 6);
  assert.ok(startup.npcs.every((npc) => npc.ready === "ready"), JSON.stringify(startup.npcs));
  assert.ok(startup.npcs.some((npc) => npc.id === "9250025" && npc.name?.sourceName === null));
  assert.deepEqual(startup.customElements, {
    sceneView: "function",
    viewportFrame: "function",
    avatar: "function",
    mob: "function",
    npc: "function",
    controls: "function",
  });
  await page.waitForFunction(() => document.documentElement.dataset.loomrealmOffline === 'confirmed');
  assert.equal(await page.evaluate(async () => (await (await fetch('./installation-launch.json')).json()).bundleId), bundle.bundleId);

  await page.keyboard.press("Shift");
  await music("Bgm00/FloralLife");
  const songs = {"200000000": "Bgm04/Shinin'Harbor", "211000100": "Bgm03/SnowyVillage", "230000000": "Bgm11/Aquarium",
    "220000000": "Bgm06/FantasticThinking", "221000000": "Bgm08/LetsMarch"};
  async function enterPortal(mapId) {
    await Promise.all([assertFirstFieldFrame(page, mapId), page.keyboard.press("ArrowUp", { delay: 30 })]);
    await ready();
  }
  for (const link of routes.links) {
    const entry = bootstrap.portalLogicalIndex.entries.find((portal) => portal.name === link.hubPortal);
    assert.ok(entry, `missing hub portal ${link.hubPortal}`);
    await moveX(entry.x);
    await enterPortal(link.mapId);
    await music(songs[link.mapId]);
    const city = await snapshot();
    assert.equal(city.map, link.mapId, `expected arrival at ${link.label} (${link.mapId})`);
    await enterPortal("910000000");
    await music("Bgm00/FloralLife");
    const back = await snapshot();
    assert.equal(back.map, "910000000");
    assert.ok(Math.abs(back.x - entry.x) <= 6, `return from ${link.label} landed at ${back.x}, expected near ${entry.x}`);
  }

  // Retry recovery after a forced render-resource budget rejection.
  const limit = await page.evaluate(() => {
    const frame = document.querySelector("ms-viewport-frame");
    const service = frame.getRenderResourceService();
    const previous = service.config.maxDecodedBytes;
    service.configure({ maxDecodedBytes: 1 });
    frame._preparation.schedule();
    return previous;
  });
  await page.waitForFunction(() => document.querySelector("ms-viewport-frame")?.diagnostics().preparation.state === "error", null, { timeout: 20_000 });
  if (record.audio) {
    assert.equal(await page.locator("ms-audio[group=bgm]").evaluate(el => el.music.paused), true);
  }
  await page.evaluate((previous) => document.querySelector("ms-viewport-frame").getRenderResourceService().configure({ maxDecodedBytes: previous }), limit);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await ready("retry recovery", { allowTransientError: true });

  if (record.audio) {
    await music("Bgm00/FloralLife");
    const samples = await page.evaluate(() => window.musicSamples);
    t.diagnostic(JSON.stringify(samples));
    assert.equal(samples.mismatch, null);
    assert.ok(samples.cover && samples.hold && samples.reveal, "missing music transition samples");
  }

  // Removed left exit (`out00`) cannot leave the hub.
  await moveX(-950);
  await page.keyboard.press("ArrowUp", { delay: 30 });
  await page.waitForTimeout(300);
  const removed = await snapshot();
  assert.equal(removed.map, "910000000");

  assert.deepEqual(pageErrors, [], `unexpected pageerrors: ${JSON.stringify(pageErrors)}`);
  assert.deepEqual(diagnostics.filter((entry) => entry.startsWith("http:") || entry.startsWith("requestfailed:")), [], JSON.stringify(diagnostics));
});
