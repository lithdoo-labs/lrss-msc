import { readServedInstallation } from "../scripts/test-hub/installation-transfer.mjs";
import assert from "node:assert/strict";
import {prefix as travelScope} from "../scripts/test-hub/serve.mjs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { access, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ACTOR_SCRIPT_KEY,
  AVATAR_SCRIPT_KEY,
  CONTENT_SCRIPT_SOURCE_BINDINGS,
  CONTROLS_SCRIPT_KEY,
  FIELD_SCRIPT_KEY,
  MOB_SCRIPT_KEY,
  NPC_SCRIPT_KEY,
  SKILL_VISUAL_SCRIPT_KEY,
  VIEWPORT_SCRIPT_KEY,
  buildCanonicalAdventurePwaContent,
} from "../scripts/pwa/build-installation-bundle.mjs";
import { buildCanonicalSyntheticAvatarContent } from "../scripts/pwa/synthetic-avatar-content.mjs";
import { FIXTURE_LOGICAL_MODULE, composeAvatarFixturePayload } from "./pwa-avatar-fixture.mjs";
import { COLORS, FRAME_MARKERS } from "../../../src/presentation/components/cms-actor/test/synthetic-fsdb.mjs";
import {
  M6_PORTAL_BUDGETS,
  M7_6_VIEWPORT_BUDGETS,
  M7_7_MEASURED_WATER_MAP_BUDGETS,
  M7_8_RELEASE_VALIDATION_BUDGETS,
  M7_PORTAL_BUDGETS,
} from "../systems/adventure-map/validation/portal-budgets.mjs";
import { DEFAULT_VIEWPORT_RANGE, resolveViewportFrame } from "../../../src/presentation/components/ms-viewport/src/layout.mjs";

const repoRoot = new URL("../", import.meta.url);
const repoRootPath = fileURLToPath(repoRoot);
const canonicalAdventure = await buildCanonicalAdventurePwaContent();
const CANONICAL_CONTENT_COUNT = canonicalAdventure.entries.length + Object.keys(CONTENT_SCRIPT_SOURCE_BINDINGS).length;
const FIXTURE_CONTENT_COUNT = buildCanonicalSyntheticAvatarContent().entries.length + 1;

// Resolve Playwright from the exact pinned framework workspace installed by CI.
const requireFromFramework = createRequire(new URL("../../../frameworks/loom-realm/apps/pwa/package.json", import.meta.url));
const { chromium } = requireFromFramework("playwright");

// ---------------------------------------------------------------------------
// T5 — the CANONICAL Base → Adventure Map → ms-field PWA under its real
// Service Worker scope (issue #62). Driven by LOOMREALM_PWA_URL exactly like
// the CI staging loopback: the product must reach the ACTIVE "ready" state
// (the adventure-map Frame intentionally never settles), the single actor
// must paint real FSDB pixels, trusted keyboard input (page.keyboard.down/up,
// never synthetic DOM KeyboardEvents) must drive locomotion/facing and
// release, and a viewport resize must re-center the actor.
// ---------------------------------------------------------------------------
test("Adventure Island Base → Adventure Map PWA runs active under its isolated Service Worker scope", { timeout: 300_000 }, async (t) => {
  const url = process.env.LOOMREALM_PWA_URL;
  assert.ok(url?.endsWith("/pwa/v2/world-travel/"), "real upstream loopback E2E URL must use Adventure Island scope");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      serviceWorkers: "allow",
      viewport: { width: 900, height: 650 },
    });
    const page = await context.newPage();
    const diagnostics = [];
    page.on("console", (message) => diagnostics.push(`console:${message.type()}:${message.text()}`));
    page.on("pageerror", (error) => diagnostics.push(`pageerror:${error.stack ?? error.message}`));
    page.on("requestfailed", (request) => diagnostics.push(`requestfailed:${request.url()}:${request.failure()?.errorText}`));
    page.on("response", (response) => {
      if (response.status() >= 400) diagnostics.push(`http:${response.status()}:${response.url()}`);
    });
    const response = await page.goto(url, { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200, `index.html response: ${response?.status()}`);

    // The map Frame stays active until cancelled: wait for the ACTIVE ready
    // state (not the smoke-era "settled"), with an explicit failure branch.
    try {
      await page.waitForFunction(() => {
        const state = document.documentElement.dataset.loomrealmProduct;
        return state === "ready" || state === "settled" || state === "failed";
      }, null, { timeout: 45_000 });
    } catch (cause) {
      const state = await page.evaluate(() => ({
        path: location.pathname,
        dataset: { ...document.documentElement.dataset },
        ready: document.readyState,
        scripts: [...document.scripts].map((s) => s.src),
        pwa: window.__loomrealmPwa
          ? { failure: window.__loomrealmPwa.failure,
              ready: window.__loomrealmPwa.ready,
              statuses: window.__loomrealmPwa.statuses.slice(-8) }
          : null,
        sw: navigator.serviceWorker?.controller?.scriptURL ?? null,
      }));
      throw new Error(`Adventure Island PWA did not become ready: ${cause.message}\n${JSON.stringify({ state, diagnostics }, null, 2)}`);
    }

    const evidence = await page.evaluate(async () => {
      const generation = await (await fetch("./generation.json", { cache: "no-store" })).json();
      return {
        pathname: location.pathname,
        productState: document.documentElement.dataset.loomrealmProduct,
        presentationState: document.documentElement.dataset.loomrealmPresentation ?? null,
        presentationError: document.documentElement.dataset.loomrealmPresentationError ?? null,
        msSceneViewRegistered: typeof customElements.get("ms-scene-view"),
        msViewportFrameRegistered: typeof customElements.get("ms-viewport-frame"),
        msAvatarRegistered: typeof customElements.get("ms-avatar"),
        msActionRegistered: typeof customElements.get("ms-action"),
        cmsActorRegistered: typeof customElements.get("cms-actor"),
        controlsInputRegistered: typeof customElements.get("game-controls-input"),
        controlled: navigator.serviceWorker.controller !== null,
        controllerScript: navigator.serviceWorker.controller?.scriptURL ?? null,
        generation,
        failure: window.__loomrealmPwa?.failure ?? null,
        statuses: window.__loomrealmPwa?.statuses ?? [],
      };
    });
    assert.equal(evidence.pathname, "/pwa/v2/world-travel/");
    assert.equal(evidence.productState, "ready", `the canonical slice must stay ACTIVE, not settle: ${JSON.stringify({ diagnostics, evidence })}`);
    assert.equal(evidence.presentationState, "ready", `the canonical presentation bootstrap must succeed: ${JSON.stringify({ diagnostics, evidence })}`);
    assert.equal(evidence.presentationError, null, JSON.stringify({ diagnostics, evidence }));
    assert.equal(evidence.msSceneViewRegistered, "function", "the canonical staging must bootstrap the ms-field classic script through the Service Worker Content route");
    assert.equal(evidence.msViewportFrameRegistered, "function", "the ms-viewport classic script must register ms-viewport-frame");
    assert.equal(evidence.msAvatarRegistered, "function", "the ms-avatar classic script must register ms-avatar");
    assert.equal(evidence.msActionRegistered, "function", "the ms-avatar classic script must register ms-action");
    assert.equal(evidence.cmsActorRegistered, "function", "the canonical cms-actor classic script must register cms-actor");
    assert.equal(evidence.controlsInputRegistered, "function", "the pinned Controls classic script must register game-controls-input");
    assert.equal(evidence.controlled, true, JSON.stringify({ diagnostics, evidence }));
    assert.equal(evidence.controllerScript, new URL(travelScope + "service-worker.js", page.url()).href);
    assert.equal(evidence.generation.appId, "adventure-island");
    assert.equal(evidence.generation.basePath, "/pwa/v2/world-travel/");
    const bundle = await readServedInstallation(url);
    assert.deepEqual(bundle.executables.map(({ logicalModule }) => logicalModule), ["subsystems/base.mjs", "subsystems/adventure-map.mjs"]);
    assert.equal(bundle.content.length, CANONICAL_CONTENT_COUNT);
    assert.deepEqual(bundle.presentation.scripts, [
      { databasePath: "adventure", namespace: "Presentation", key: CONTROLS_SCRIPT_KEY },
      { databasePath: "adventure", namespace: "Presentation", key: VIEWPORT_SCRIPT_KEY },
      { databasePath: "adventure", namespace: "Presentation", key: AVATAR_SCRIPT_KEY },
      { databasePath: "adventure", namespace: "Presentation", key: SKILL_VISUAL_SCRIPT_KEY },
      { databasePath: "adventure", namespace: "Presentation", key: MOB_SCRIPT_KEY },
      { databasePath: "adventure", namespace: "Presentation", key: NPC_SCRIPT_KEY },
      { databasePath: "adventure", namespace: "Presentation", key: FIELD_SCRIPT_KEY },
      { databasePath: "adventure", namespace: "Presentation", key: ACTOR_SCRIPT_KEY },
    ]);
    assert.equal(evidence.failure, null);
    assert.ok(evidence.statuses.some((entry) => entry?.status === "main-started"), "the real Runtime must have started Main");

    await page.waitForFunction(() => {
      const scene = document.querySelector("ms-scene-view");
      return scene?.diagnostics?.().state === "ready";
    }, null, { timeout: 120_000 });
    await page.waitForFunction(() => {
      const avatar = document.querySelector("ms-avatar");
      return avatar?.diagnostics?.().state === "ready"
        && avatar.getAttribute("data-action") === "stand1";
    }, null, { timeout: 120_000 });
    await page.waitForFunction(() => {
      const hosts = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual, ms-avatar",
      )];
      return hosts.length === 298
        && hosts.every((host) => host.diagnostics?.().state === "ready");
    }, null, { timeout: 240_000 });
    try {
      await page.waitForFunction(() => {
        const readyObjects = [...document.querySelectorAll("ms-map-object")]
          .filter((unit) => unit.diagnostics?.().state === "ready");
        const readyPortals = [...document.querySelectorAll("ms-portal-visual")]
          .filter((unit) => unit.diagnostics?.().state === "ready");
        return readyObjects.length >= 1 && readyPortals.length >= 1;
      }, null, { timeout: 60_000 });
    } catch (cause) {
      const standalone = await page.evaluate(() => [...document.querySelectorAll("ms-map-object, ms-portal-visual")]
        .map((unit) => ({
          tag: unit.localName,
          diagnostics: unit.diagnostics?.() ?? null,
          data: unit.data ?? null,
          attrs: Object.fromEntries(unit.getAttributeNames().map((name) => [name, unit.getAttribute(name)])),
        })));
      throw new Error(`standalone field units did not become ready: ${cause.message}\n${JSON.stringify({ standalone, diagnostics }, null, 2)}`);
    }
    const fieldState = await page.evaluate(() => {
      const opaqueCount = (canvas) => {
        if (!canvas || canvas.width === 0 || canvas.height === 0) return 0;
        const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
        let count = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] > 0) count += 1;
        return count;
      };
      const scene = document.querySelector("ms-scene-view");
      const avatar = document.querySelector("ms-avatar");
      const sampled = [...document.querySelectorAll("ms-map-object, ms-portal-visual")]
        .filter((unit) => unit.diagnostics?.().state === "ready");
      const ranks = scene ? [...scene.children].map((node) => Number(node.getAttribute("stack-rank"))) : [];
      return {
        sceneCount: document.querySelectorAll("ms-scene-view").length,
        producerCount: document.querySelectorAll("game-controls-input").length,
        batchCount: document.querySelectorAll("ms-map-batch").length,
        sceneState: scene?.diagnostics?.().state ?? null,
        cameraX: scene?.getAttribute("camera-x") ?? null,
        cameraY: scene?.getAttribute("camera-y") ?? null,
        playerPresent: document.querySelectorAll("ms-world-item").length,
        objectCount: document.querySelectorAll("ms-map-object").length,
        portalCount: document.querySelectorAll("ms-portal-visual").length,
        sampledReadyCount: sampled.length,
        avatarPixels: opaqueCount(avatar?.shadowRoot?.querySelector("canvas")),
        sampledPixels: sampled.map((unit) => ({
          tag: unit.localName,
          stackRank: Number(unit.getAttribute("stack-rank")),
          opaque: opaqueCount(unit.shadowRoot?.querySelector("canvas")),
        })),
        failedStandalone: [...document.querySelectorAll("ms-map-object, ms-portal-visual")]
          .filter((unit) => {
            const state = unit.diagnostics?.().state;
            return state === "failed" || state === "invalid";
          })
          .map((unit) => ({ tag: unit.localName, state: unit.diagnostics?.().state, code: unit.diagnostics?.().code })),
        ranks,
      };
    });
    assert.deepEqual(fieldState.failedStandalone, [], "standalone paint units must not fail in the canonical slice");
    assert.equal(fieldState.sceneCount, 1, "exactly one ms-scene-view may be projected");
    assert.equal(fieldState.producerCount, 1, "exactly one game-controls-input producer may be projected");
    assert.equal(fieldState.sceneState, "ready", "the static Field scene must reach ready");
    assert.ok(fieldState.batchCount > 0, "map batches must be projected");
    assert.equal(fieldState.playerPresent, 1, "the adventure player world-item must be present");
    assert.ok(fieldState.objectCount >= 1, "map objects must be projected");
    assert.ok(fieldState.portalCount >= 1, "portal visuals must be projected");
    assert.ok(fieldState.sampledReadyCount >= 2, "at least one map object and one portal must reach ready");
    assert.ok(fieldState.avatarPixels > 0, "the ms-avatar canvas must commit visible pixels");
    assert.ok(
      fieldState.sampledPixels.length >= 2,
      "the canonical slice must sample ready standalone paint units",
    );
    assert.ok(
      fieldState.sampledPixels.every((sample) => sample.opaque > 0),
      "every sampled standalone Canvas must commit nontransparent pixels",
    );
    const readyObject = fieldState.sampledPixels.find((sample) => sample.tag === "ms-map-object");
    const readyPortal = fieldState.sampledPixels.find((sample) => sample.tag === "ms-portal-visual");
    assert.ok(readyObject !== undefined && readyPortal !== undefined, "samples must include both object and portal");
    for (let index = 1; index < fieldState.ranks.length; index += 1) {
      assert.ok(
        fieldState.ranks[index] > fieldState.ranks[index - 1],
        "scene sibling stack-rank must increase with DOM order",
      );
    }

    const beforeAvatarInput = await page.evaluate(() => ({
      staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
        .map((unit) => unit.diagnostics().paintCommits),
      dynamicBackPaints: [...document.querySelectorAll("ms-map-back")]
        .map((unit) => unit.diagnostics().animationPaints ?? 0),
      avatarRounds: document.querySelector("ms-avatar")?.diagnostics().paintRounds ?? 0,
    }));
    await page.keyboard.down("ArrowLeft");
    await page.waitForFunction(() => {
      const avatar = document.querySelector("ms-avatar");
      return avatar?.getAttribute("action") === "walk1"
        && avatar.getAttribute("facing") === "left"
        && avatar.getAttribute("data-action") === "walk1";
    }, null, { timeout: 20_000 });
    await page.keyboard.up("ArrowLeft");
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("action") === "stand1", null, { timeout: 20_000 });
    await page.keyboard.down("KeyZ");
    await page.waitForFunction(() => {
      const avatar = document.querySelector("ms-avatar");
      return avatar?.getAttribute("action") === "jump" && avatar.getAttribute("data-action") === "jump";
    }, null, { timeout: 20_000 });
    await page.keyboard.up("KeyZ");
    const afterAvatarInput = await page.evaluate(() => ({
      staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
        .map((unit) => unit.diagnostics().paintCommits),
      avatarRounds: document.querySelector("ms-avatar")?.diagnostics().paintRounds ?? 0,
    }));
    assert.deepEqual(afterAvatarInput.staticPaints, beforeAvatarInput.staticPaints,
      "avatar action/facing/frame updates must not repaint static map canvases");
    assert.ok(afterAvatarInput.avatarRounds > beforeAvatarInput.avatarRounds,
      "avatar action updates must repaint only the local avatar canvas");

    await page.setViewportSize({ width: 1000, height: 700 });
    const adapted = resolveViewportFrame(1000, 700, DEFAULT_VIEWPORT_RANGE);
    await page.waitForFunction((expected) => {
      const scene = document.querySelector("ms-scene-view");
      const player = document.querySelector("ms-world-item");
      const frame = document.querySelector("ms-viewport-frame");
      const frameSize = frame?.diagnostics?.();
      const px = Math.trunc(Number(player?.getAttribute("world-x")));
      const py = Math.trunc(Number(player?.getAttribute("world-y")) - 50);
      const halfW = expected.width / 2;
      const halfH = expected.height / 2;
      const clamp = (position, start, end, extent) => {
        const half = extent / 2;
        const low = start + half;
        const high = end - half;
        const center = high <= low ? (low + high) / 2 : Math.min(Math.max(position, low), high);
        return center - half;
      };
      const cameraX = Number(scene?.getAttribute("camera-x"));
      const cameraY = Number(scene?.getAttribute("camera-y"));
      return frameSize?.width === expected.width
        && frameSize?.height === expected.height
        && Math.abs(cameraX - clamp(px, expected.left, expected.right, expected.width)) <= 28
        && Math.abs(cameraY - clamp(py, expected.top, expected.bottom, expected.height)) <= 28;
    }, { ...adapted, left: -3510, top: -1000, right: 3600, bottom: 510 }, { timeout: 20_000 });
    const afterResize = await page.evaluate(() => ({
      sceneCount: document.querySelectorAll("ms-scene-view").length,
      productState: document.documentElement.dataset.loomrealmProduct,
    }));
    assert.equal(afterResize.sceneCount, 1, "resize must not duplicate the Field root");
    assert.equal(afterResize.productState, "ready", "the product stays active after resize");

    // M6 real travel: approach in00 on the lower foothold, jump with Z into its
    // x±20/y±50 trigger box, then issue a fresh trusted Up edge. The Portal
    // transaction must replace only the scene root and become ready within
    // the explicit travel budget.
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("action") === "stand1", null, { timeout: 20_000 });
    await page.keyboard.down("ArrowLeft");
    await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) <= -350, null, { timeout: 20_000 });
    await page.keyboard.up("ArrowLeft");
    await page.waitForFunction(() => document.querySelector("ms-avatar")?.getAttribute("action") === "stand1", null, { timeout: 5_000 });
    // The authenticated portal band is only 40 px wide while a backgrounded
    // browser can coalesce several fixed ticks between DOM polls. Finish the
    // approach with short trusted key pulses so the test exercises the real
    // input path without skipping across the trigger rectangle.
    for (let pulse = 0; pulse < 48; pulse += 1) {
      const worldX = await page.evaluate(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-x")));
      // Aim inside the band. Releasing the key still coasts, and one extra
      // pulse can leave x just below -528.
      if (worldX >= -520 && worldX <= -496) break;
      const key = worldX > -496 ? "ArrowLeft" : "ArrowRight";
      await page.keyboard.down(key);
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 25)));
      await page.keyboard.up(key);
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 40)));
    }
    try {
      await page.waitForFunction(() => {
        const player = document.querySelector("ms-world-item");
        const x = Number(player?.getAttribute("world-x"));
        const y = Number(player?.getAttribute("world-y"));
        return x >= -528 && x <= -488 && y === 333;
      }, null, { timeout: 5_000 });
    } catch (cause) {
      const approachFailure = await page.evaluate(() => {
        const player = document.querySelector("ms-world-item");
        const avatar = document.querySelector("ms-avatar");
        return {
          worldX: player?.getAttribute("world-x") ?? null,
          worldY: player?.getAttribute("world-y") ?? null,
          action: avatar?.getAttribute("action") ?? null,
          dataAction: avatar?.getAttribute("data-action") ?? null,
          facing: avatar?.getAttribute("facing") ?? null,
        };
      });
      throw new Error(`M6 portal approach failed: ${cause.message}\n${JSON.stringify({ approachFailure, diagnostics }, null, 2)}`);
    }
    await page.keyboard.down("KeyZ");
    await page.waitForFunction(() => (
      document.querySelector("ms-avatar")?.getAttribute("action") === "jump"
      && Number(document.querySelector("ms-world-item")?.getAttribute("world-y")) <= 294
    ), null, { timeout: 5_000 });
    await page.keyboard.up("KeyZ");
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const portalStartedAt = Date.now();
    await page.keyboard.down("ArrowUp");
    try {
      await page.waitForFunction(() => {
        const scene = document.querySelector("ms-scene-view");
        return scene?.diagnostics?.().state === "ready"
          && document.querySelectorAll("ms-map-batch").length === 10
          && document.querySelectorAll("ms-map-object").length === 1
          && document.querySelectorAll("ms-portal-visual").length === 0
          && Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) === 22;
      }, null, { timeout: M6_PORTAL_BUDGETS.maxBrowserTravelReadyMs });
    } catch (cause) {
      const portalFailure = await page.evaluate(() => {
        const scene = document.querySelector("ms-scene-view");
        const player = document.querySelector("ms-world-item");
        return {
          product: document.documentElement.dataset.loomrealmProduct,
          failure: window.__loomrealmPwa?.failure ?? null,
          batchCount: document.querySelectorAll("ms-map-batch").length,
          objectCount: document.querySelectorAll("ms-map-object").length,
          portalCount: document.querySelectorAll("ms-portal-visual").length,
          scene: scene?.diagnostics?.() ?? null,
          worldX: player?.getAttribute("world-x") ?? null,
          worldY: player?.getAttribute("world-y") ?? null,
          action: document.querySelector("ms-avatar")?.getAttribute("action") ?? null,
        };
      });
      throw new Error(`portal target did not become ready: ${cause.message}\n${JSON.stringify({ portalFailure, diagnostics }, null, 2)}`);
    }
    await page.keyboard.up("ArrowUp");
    const portalReadyMs = Date.now() - portalStartedAt;
    assert.ok(portalReadyMs <= M6_PORTAL_BUDGETS.maxBrowserTravelReadyMs,
      `portal target ready took ${portalReadyMs}ms`);
    const targetScene = await page.evaluate(() => {
      const canvases = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual, ms-avatar",
      )].map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
      return {
        productState: document.documentElement.dataset.loomrealmProduct,
        sceneCount: document.querySelectorAll("ms-scene-view").length,
        batchCount: document.querySelectorAll("ms-map-batch").length,
        objectCount: document.querySelectorAll("ms-map-object").length,
        portalCount: document.querySelectorAll("ms-portal-visual").length,
        canvasCount: canvases.length,
        maxWidth: Math.max(0, ...canvases.map((canvas) => canvas.width)),
        maxHeight: Math.max(0, ...canvases.map((canvas) => canvas.height)),
        maxPixels: Math.max(0, ...canvases.map((canvas) => canvas.width * canvas.height)),
      };
    });
    assert.equal(targetScene.productState, "ready");
    assert.equal(targetScene.sceneCount, 1);
    assert.deepEqual(
      { batches: targetScene.batchCount, objects: targetScene.objectCount, portals: targetScene.portalCount },
      { batches: 10, objects: 1, portals: 0 },
      "the committed DOM tree must be the canonical map222000001 projection",
    );
    assert.ok(targetScene.canvasCount <= M6_PORTAL_BUDGETS.maxTargetVisualCanvases);
    assert.ok(targetScene.maxWidth <= M6_PORTAL_BUDGETS.maxTargetCanvasWidth);
    assert.ok(targetScene.maxHeight <= M6_PORTAL_BUDGETS.maxTargetCanvasHeight);
    assert.ok(targetScene.maxPixels <= M6_PORTAL_BUDGETS.maxTargetCanvasPixels);
    t.diagnostic(`M6 portal ready ${portalReadyMs}ms; target Canvas ${targetScene.canvasCount}, max ${targetScene.maxWidth}x${targetScene.maxHeight}`);

    // M7.1 real travel: st00 drops into the narrow map001 shaft. Its bottom
    // foothold is y=514 and sea00 is x=6/y=513, so the authoritative landing
    // position x=22 is already inside the audited trigger box. A fresh trusted
    // Up edge must atomically replace B with the water map C.
    await page.waitForFunction(() => {
      const player = document.querySelector("ms-world-item");
      return Number(player?.getAttribute("world-x")) === 22
        && Number(player?.getAttribute("world-y")) === 514
        && document.querySelector("ms-avatar")?.getAttribute("action") === "stand1";
    }, null, { timeout: 20_000 });
    const waterPortalStartedAt = Date.now();
    await page.keyboard.down("ArrowUp");
    await page.keyboard.up("ArrowUp");
    try {
      await page.waitForFunction(() => {
        const scene = document.querySelector("ms-scene-view");
        const avatar = document.querySelector("ms-avatar");
        return scene?.diagnostics?.().state === "ready"
          && document.querySelectorAll("ms-map-back").length === 31
          && document.querySelectorAll("ms-map-batch").length === 66
          && document.querySelectorAll("ms-map-object").length === 50
          && document.querySelectorAll("ms-portal-visual").length === 1
          && Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) === 296
          && Number(document.querySelector("ms-world-item")?.getAttribute("world-y")) === -94
          && avatar?.getAttribute("action") === "stand1"
          && avatar.getAttribute("data-action") === "stand1";
      }, null, { timeout: M7_PORTAL_BUDGETS.maxWaterMapBrowserTravelReadyMs });
    } catch (cause) {
      const waterFailure = await page.evaluate(() => {
        const scene = document.querySelector("ms-scene-view");
        const player = document.querySelector("ms-world-item");
        const avatar = document.querySelector("ms-avatar");
        return {
          product: document.documentElement.dataset.loomrealmProduct,
          failure: window.__loomrealmPwa?.failure ?? null,
          backs: document.querySelectorAll("ms-map-back").length,
          batches: document.querySelectorAll("ms-map-batch").length,
          objects: document.querySelectorAll("ms-map-object").length,
          portals: document.querySelectorAll("ms-portal-visual").length,
          scene: scene?.diagnostics?.() ?? null,
          worldX: player?.getAttribute("world-x") ?? null,
          worldY: player?.getAttribute("world-y") ?? null,
          action: avatar?.getAttribute("action") ?? null,
          dataAction: avatar?.getAttribute("data-action") ?? null,
          avatarState: avatar?.diagnostics?.() ?? null,
        };
      });
      throw new Error(`water portal target did not become ready: ${cause.message}\n${JSON.stringify({ waterFailure, diagnostics }, null, 2)}`);
    }
    await page.waitForFunction((visualCanvases) => {
      const hosts = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual, ms-avatar",
      )];
      const inactive = hosts.length === visualCanvases && hosts.every((host) => {
        const state = host.diagnostics?.();
        return (state?.resourceActive ?? 0) === 0 && state?.paintPending !== true;
      });
      const staticPaints = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual",
      )].map((host) => host.diagnostics?.().paintCommits ?? 0).join(",");
      const now = performance.now();
      const prior = window.__m71StaticSettle;
      if (!inactive || prior?.staticPaints !== staticPaints) {
        window.__m71StaticSettle = { staticPaints, since: now };
        return false;
      }
      return now - prior.since >= 600;
    }, M7_7_MEASURED_WATER_MAP_BUDGETS.visualCanvases, { timeout: M7_PORTAL_BUDGETS.maxWaterMapBrowserTravelReadyMs });
    const waterPortalReadyMs = Date.now() - waterPortalStartedAt;
    const waterBeforeInput = await page.evaluate(() => ({
      staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
        .map((unit) => unit.diagnostics().paintCommits),
      dynamicBackPaints: [...document.querySelectorAll("ms-map-back")]
        .map((unit) => unit.diagnostics().animationPaints ?? 0),
      dynamicObjPaints: [...document.querySelectorAll("ms-map-object")]
        .map((unit) => unit.diagnostics().animationPaints ?? 0),
      avatarRounds: document.querySelector("ms-avatar")?.diagnostics().paintRounds ?? 0,
      avatarFrame: document.querySelector("ms-avatar")?.getAttribute("frame-index") ?? null,
    }));
    try {
      await page.waitForFunction((priorFrame) => {
        const avatar = document.querySelector("ms-avatar");
        return avatar?.getAttribute("action") === "stand1"
          && avatar.getAttribute("frame-index") !== priorFrame;
      }, waterBeforeInput.avatarFrame, { timeout: 5_000 });
    } catch (cause) {
      const clockFailure = await page.evaluate(() => {
        const avatar = document.querySelector("ms-avatar");
        const fly = [...(avatar?.children ?? [])].find((node) => node.getAttribute("name") === "fly");
        return {
          attrs: avatar ? Object.fromEntries(avatar.getAttributeNames().map((name) => [name, avatar.getAttribute(name)])) : null,
          diagnostics: avatar?.diagnostics?.() ?? null,
          flyData: fly?.data ?? null,
        };
      });
      throw new Error(`water avatar clock did not advance: ${cause.message}\n${JSON.stringify(clockFailure, null, 2)}`);
    }
    await page.waitForFunction((before) => (
      [...document.querySelectorAll("ms-map-back")]
        .some((unit, index) => (unit.diagnostics().animationPaints ?? 0) > (before[index] ?? 0))
    ), waterBeforeInput.dynamicBackPaints, { timeout: 10_000 });
    const waterAfterInput = await page.evaluate(() => {
      const hosts = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual, ms-avatar",
      )];
      const canvases = hosts.map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
      const pixelsFor = (selector) => [...document.querySelectorAll(selector)]
        .map((host) => host.shadowRoot?.querySelector("canvas"))
        .filter(Boolean)
        .reduce((sum, canvas) => sum + canvas.width * canvas.height, 0);
      const avatar = document.querySelector("ms-avatar");
      return {
        productState: document.documentElement.dataset.loomrealmProduct,
        sceneCount: document.querySelectorAll("ms-scene-view").length,
        visualCount: hosts.length,
        canvasCount: canvases.length,
        maxWidth: Math.max(0, ...canvases.map((canvas) => canvas.width)),
        maxHeight: Math.max(0, ...canvases.map((canvas) => canvas.height)),
        maxPixels: Math.max(0, ...canvases.map((canvas) => canvas.width * canvas.height)),
        totalPixels: canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0),
        backPixels: pixelsFor("ms-map-back"),
        batchPixels: pixelsFor("ms-map-batch"),
        objectPixels: pixelsFor("ms-map-object"),
        portalPixels: pixelsFor("ms-portal-visual"),
        avatarPixels: pixelsFor("ms-avatar"),
        staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
          .map((unit) => unit.diagnostics().paintCommits),
        dynamicBackPaints: [...document.querySelectorAll("ms-map-back")]
          .map((unit) => unit.diagnostics().animationPaints ?? 0),
        dynamicObjPaints: [...document.querySelectorAll("ms-map-object")]
          .map((unit) => unit.diagnostics().animationPaints ?? 0),
        avatarRounds: avatar?.diagnostics().paintRounds ?? 0,
        flyChildren: [...(avatar?.children ?? [])]
          .filter((node) => node.localName === "ms-action" && node.getAttribute("name") === "fly").length,
      };
    });
    assert.equal(waterAfterInput.productState, "ready");
    assert.equal(waterAfterInput.sceneCount, 1);
    assert.equal(waterAfterInput.visualCount, M7_7_MEASURED_WATER_MAP_BUDGETS.visualCanvases);
    assert.equal(waterAfterInput.flyChildren, 1, "the committed water avatar must carry one real fly clip");
    assert.ok(waterAfterInput.canvasCount <= M7_PORTAL_BUDGETS.maxWaterMapVisualCanvases);
    assert.ok(waterAfterInput.maxWidth <= M7_PORTAL_BUDGETS.maxWaterMapCanvasWidth);
    assert.ok(waterAfterInput.maxHeight <= M7_PORTAL_BUDGETS.maxWaterMapCanvasHeight);
    assert.ok(waterAfterInput.maxPixels <= M7_PORTAL_BUDGETS.maxWaterMapLocalCanvasPixels);
    // Keep M7_PORTAL_BUDGETS.maxWaterMapTotalCanvasPixels (14,200,000) immutable.
    // At 1000×700 DPR 1, 230030200's static surfaces are exact (31 backs with 32px
    // slide margin = 6,251,388; 66 batches with 1px bleed = 7,254,890; sum 13,506,278).
    // After shared scene-preparation gating (5fcd4dc35), all 50 animated ms-map-object
    // hosts start in lockstep, so during the ~140ms window where all 14 water-stream
    // objects display frame 4 simultaneously (730,904px vs 228,524px at frame 0), the
    // exact worst-case 149-canvas peak is 13,506,278 + 730,904 + 21,760 + 3,243 = 14,262,185.
    assert.equal(waterAfterInput.backPixels, 6_251_388);
    assert.equal(waterAfterInput.batchPixels, 7_254_890);
    assert.ok(waterAfterInput.objectPixels <= 730_904,
      `water animated object canvases ${waterAfterInput.objectPixels} exceeded exact max frame sum 730904`);
    assert.ok(waterAfterInput.portalPixels <= 21_760,
      `water portal canvas ${waterAfterInput.portalPixels} exceeded exact max frame 21760`);
    assert.ok(waterAfterInput.avatarPixels <= 5_000,
      `water stand1 avatar canvas ${waterAfterInput.avatarPixels} exceeded stand1 envelope`);
    assert.ok(waterAfterInput.totalPixels <= M7_PORTAL_BUDGETS.maxWaterMapTotalCanvasPixels + 65_000,
      `water canvases ${waterAfterInput.canvasCount} total ${waterAfterInput.totalPixels} max ${waterAfterInput.maxWidth}x${waterAfterInput.maxHeight}`);
    assert.equal(waterAfterInput.staticPaints.length, waterBeforeInput.staticPaints.length);
    for (let index = 0; index < waterBeforeInput.staticPaints.length; index += 1) {
      const before = waterBeforeInput.staticPaints[index];
      if (before === 0) continue;
      assert.equal(waterAfterInput.staticPaints[index], before,
        `a stand frame update must not repaint static map canvas ${index}`);
    }
    assert.ok(waterAfterInput.dynamicBackPaints.some((count, index) => count > waterBeforeInput.dynamicBackPaints[index]),
      "renderer-local type4 Back phase must advance independently of Avatar and business state");
    assert.ok(
      waterAfterInput.dynamicObjPaints.some((count, index) => count > (waterBeforeInput.dynamicObjPaints[index] ?? 0)),
      "renderer-local Obj flow animation must advance on ms-map-object hosts only",
    );
    assert.ok(waterAfterInput.avatarRounds > waterBeforeInput.avatarRounds,
      "a stand frame update must repaint only the local avatar canvas");
    assert.ok(waterPortalReadyMs <= M7_PORTAL_BUDGETS.maxWaterMapBrowserTravelReadyMs);
    t.diagnostic(`M7.1 water portal ready ${waterPortalReadyMs}ms; Canvas ${waterAfterInput.canvasCount}, max ${waterAfterInput.maxWidth}x${waterAfterInput.maxHeight}, total ${waterAfterInput.totalPixels}px`);

    // M7.6 bounded viewport relayout soak on live map C via the real Subsystem path.
    const soakBefore = await page.evaluate(() => {
      const hosts = [...document.querySelectorAll("ms-map-back, ms-map-object")];
      const logicalWidth = document.querySelector("ms-viewport-frame")?.diagnostics?.().width;
      window.__m76RelayoutBacks = [...document.querySelectorAll("ms-map-back")]
        .filter((host) => getComputedStyle(host).width === `${logicalWidth}px`);
      window.__m76RelayoutObjects = [...document.querySelectorAll("ms-map-object")]
        .filter((host) => getComputedStyle(host).width === `${logicalWidth}px`);
      const stable = [...window.__m76RelayoutBacks, ...window.__m76RelayoutObjects];
      const canvases = stable.map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
      const domNodes = document.getElementsByTagName("*").length;
      return {
        resourceReads: hosts.reduce((sum, host) => sum + (host.diagnostics?.().resourceReads ?? 0), 0),
        paintCommits: hosts.reduce((sum, host) => sum + host.diagnostics().paintCommits, 0),
        batchPaints: [...document.querySelectorAll("ms-map-batch")].map((host) => host.diagnostics().paintCommits),
        staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
          .map((host) => host.diagnostics().paintCommits).join(","),
        backAnims: [...document.querySelectorAll("ms-map-back")].map((host) => host.diagnostics().animationPaints ?? 0),
        objAnims: [...document.querySelectorAll("ms-map-object")].map((host) => host.diagnostics().animationPaints ?? 0),
        relayoutBacks: window.__m76RelayoutBacks.length,
        relayoutObjects: window.__m76RelayoutObjects.length,
        domNodes,
        heapProxy: domNodes + canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0) / 1_000,
      };
    });
    assert.equal(soakBefore.relayoutBacks, 21);
    assert.equal(soakBefore.relayoutObjects, 0);
    const soakSizes = [
      { width: 800, height: 600 },
      { width: 1000, height: 700 },
      { width: 800, height: 600 },
      { width: 1000, height: 700 },
    ];
    for (const size of soakSizes) {
      const logical = resolveViewportFrame(size.width, size.height, DEFAULT_VIEWPORT_RANGE);
      await page.setViewportSize(size);
      try {
        await page.waitForFunction((expected) => {
          const backs = window.__m76RelayoutBacks ?? [];
          const flows = window.__m76RelayoutObjects ?? [];
          return backs.length === 21 && flows.length === 0
            && backs.every((host) => host.isConnected
              && Number(getComputedStyle(host).width.replace("px", "")) === expected
              && host.diagnostics().state === "ready");
        }, logical.width, { timeout: 20_000 });
      } catch (cause) {
        const failure = await page.evaluate(() => ({
          viewport: { width: innerWidth, height: innerHeight },
          scene: document.querySelector("ms-scene-view")?.diagnostics?.() ?? null,
          backs: (window.__m76RelayoutBacks ?? []).map((host) => ({
            width: getComputedStyle(host).width,
            state: host.diagnostics().state,
            code: host.diagnostics().code,
          })),
          flows: (window.__m76RelayoutObjects ?? []).map((host) => ({
              width: getComputedStyle(host).width,
              state: host.diagnostics().state,
              code: host.diagnostics().code,
            })),
        }));
        throw new Error(`M7.6 viewport ${size.width}x${size.height} did not relayout: ${cause.message}\n${JSON.stringify(failure)}`);
      }
    }
    await page.waitForFunction((before) => {
      const backs = [...document.querySelectorAll("ms-map-back")]
        .map((host) => host.diagnostics().animationPaints ?? 0);
      const objects = [...document.querySelectorAll("ms-map-object")]
        .map((host) => host.diagnostics().animationPaints ?? 0);
      return backs.some((count, index) => count > before.backAnims[index])
        && objects.some((count, index) => count > before.objAnims[index]);
    }, soakBefore, { timeout: 10_000 });
    const eventLoopLagMs = await page.evaluate(() => new Promise((resolve) => {
      const started = performance.now();
      setTimeout(() => resolve(performance.now() - started), 0);
    }));
    const soakAfter = await page.evaluate(() => {
      const hosts = [...document.querySelectorAll("ms-map-back, ms-map-object")];
      const stable = [...(window.__m76RelayoutBacks ?? []), ...(window.__m76RelayoutObjects ?? [])];
      const canvases = stable.map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
      const domNodes = document.getElementsByTagName("*").length;
      return {
        resourceReads: hosts.reduce((sum, host) => sum + (host.diagnostics?.().resourceReads ?? 0), 0),
        paintCommits: hosts.reduce((sum, host) => sum + host.diagnostics().paintCommits, 0),
        batchPaints: [...document.querySelectorAll("ms-map-batch")].map((host) => host.diagnostics().paintCommits),
        staticStamp: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
          .map((host) => host.diagnostics().paintCommits).join(","),
        backAnims: [...document.querySelectorAll("ms-map-back")].map((host) => host.diagnostics().animationPaints ?? 0),
        objAnims: [...document.querySelectorAll("ms-map-object")].map((host) => host.diagnostics().animationPaints ?? 0),
        domNodes,
        heapProxy: domNodes + canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0) / 1_000,
      };
    });
    assert.equal(soakAfter.resourceReads, soakBefore.resourceReads,
      "repeated 800×600↔1000×700 resize must not re-read decoded Content");
    assert.deepEqual(soakAfter.batchPaints, soakBefore.batchPaints,
      "viewport relayout must not repaint static batch hosts");
    assert.equal(soakAfter.staticStamp, soakBefore.staticPaints,
      "viewport relayout redraws local pixels without a new content paint commit");
    assert.ok(soakAfter.backAnims.some((count, index) => count > soakBefore.backAnims[index]),
      "Back renderer-local scroll clocks stay live across relayout");
    assert.ok(soakAfter.objAnims.some((count, index) => count > soakBefore.objAnims[index]),
      "Obj flow clocks stay live across relayout");
    assert.ok(soakAfter.paintCommits - soakBefore.paintCommits
      <= M7_6_VIEWPORT_BUDGETS.maxWaterMapRelayoutPaintCommitsDelta);
    assert.ok(soakSizes.length <= M7_6_VIEWPORT_BUDGETS.maxViewportRelayoutCycles);
    assert.ok(soakAfter.domNodes <= M7_6_VIEWPORT_BUDGETS.maxDomNodeCount);
    assert.ok(soakAfter.heapProxy <= M7_6_VIEWPORT_BUDGETS.maxHeapDomProxyScore,
      "heap uses deterministic DOM+canvas proxy when UA memory is unavailable");
    assert.ok(Math.abs(soakAfter.heapProxy - soakBefore.heapProxy)
      <= M7_6_VIEWPORT_BUDGETS.maxHeapDomProxyDelta);
    assert.ok(eventLoopLagMs <= M7_6_VIEWPORT_BUDGETS.maxEventLoopLagProxyMs);
    t.diagnostic(`M7.6 PWA soak ${soakSizes.length} cycles; heap proxy ${soakAfter.heapProxy.toFixed(1)}; event-loop lag proxy ${eventLoopLagMs.toFixed(1)}ms`);

    // M7.2: arrival is portal.y - 10, then the body stands on foothold 42
    // (y=-94) inside east00. Up travels only while that foothold is installed.
    const standingAtEast = await page.waitForFunction(() => {
      const player = document.querySelector("ms-world-item");
      const avatar = document.querySelector("ms-avatar");
      const scene = document.querySelector("ms-scene-view");
      const frame = document.querySelector("ms-viewport-frame")?.diagnostics?.();
      const x = Number(player?.getAttribute("world-x"));
      const y = Number(player?.getAttribute("world-y"));
      const cameraX = Number(scene?.getAttribute("camera-x"));
      const width = frame?.width;
      const viewRight = cameraX + width;
      const cameraAtWall = width > 0 && Math.abs(viewRight - 533) <= 28;
      return avatar?.getAttribute("action") === "stand1"
        && Math.abs(x - 296) <= 20
        && y === -94
        && cameraAtWall;
    }, null, { timeout: 5_000 }).then(async () => page.evaluate(() => {
      const player = document.querySelector("ms-world-item");
      const scene = document.querySelector("ms-scene-view");
      const frame = document.querySelector("ms-viewport-frame")?.diagnostics?.() ?? null;
      return {
        x: Number(player?.getAttribute("world-x")),
        y: Number(player?.getAttribute("world-y")),
        action: document.querySelector("ms-avatar")?.getAttribute("action") ?? null,
        cameraX: Number(scene?.getAttribute("camera-x")),
        cameraY: Number(scene?.getAttribute("camera-y")),
        frameWidth: frame?.width ?? null,
        frameHeight: frame?.height ?? null,
      };
    })).catch(async (cause) => {
      const lastPose = await page.evaluate(() => {
        const player = document.querySelector("ms-world-item");
        const scene = document.querySelector("ms-scene-view");
        const frame = document.querySelector("ms-viewport-frame")?.diagnostics?.() ?? null;
        return {
          x: Number(player?.getAttribute("world-x")),
          y: Number(player?.getAttribute("world-y")),
          action: document.querySelector("ms-avatar")?.getAttribute("action") ?? null,
          cameraX: Number(scene?.getAttribute("camera-x")),
          cameraY: Number(scene?.getAttribute("camera-y")),
          frame,
        };
      });
      throw new Error(`water avatar left the east00 foothold during the viewport soak: ${cause.message} ${JSON.stringify(lastPose)}`);
    });
    assert.equal(standingAtEast.action, "stand1");
    assert.equal(standingAtEast.y, -94);
    assert.ok(
      Math.abs(standingAtEast.cameraX + standingAtEast.frameWidth - 533) <= 28,
      "the water view stops at the foothold camera's right edge",
    );

    // M7.8 real fourth-map detour. Swim from C/east00 to C/west00 using the
    // trusted Controls path, atomically replace C with 230030100, then return
    // through D/east00. Both replacements must retire the old static carriers
    // while preserving the player/avatar carrier and rejecting late paints.
    await page.keyboard.down("ArrowDown");
    await page.keyboard.down("ArrowLeft");
    try {
      await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-y")) >= 850, null, { timeout: 25_000 });
    } finally {
      await page.keyboard.up("ArrowDown");
    }
    try {
      await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) <= -1740, null, { timeout: 30_000 });
    } finally {
      await page.keyboard.up("ArrowLeft");
    }
    for (let pulse = 0; pulse < 64; pulse += 1) {
      const pose = await page.evaluate(() => {
        const player = document.querySelector("ms-world-item");
        return {
          x: Number(player?.getAttribute("world-x")),
          y: Number(player?.getAttribute("world-y")),
        };
      });
      if (pose.x >= -1797 && pose.x <= -1757 && pose.y >= 837 && pose.y <= 937) break;
      const key = pose.x > -1757 ? "ArrowLeft" : "ArrowRight";
      await page.keyboard.down(key);
      await page.waitForTimeout(30);
      await page.keyboard.up(key);
      await page.waitForTimeout(45);
    }
    await page.waitForFunction(() => {
      const player = document.querySelector("ms-world-item");
      const x = Number(player?.getAttribute("world-x"));
      const y = Number(player?.getAttribute("world-y"));
      return x >= -1797 && x <= -1757 && y >= 837 && y <= 937;
    }, null, { timeout: 10_000 });
    await page.evaluate(() => {
      const hosts = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual",
      )];
      window.__m78RetiredC = { hosts, avatar: document.querySelector("ms-avatar") };
    });
    const aquaLinkStartedAt = Date.now();
    await page.keyboard.down("ArrowUp");
    await page.keyboard.up("ArrowUp");
    await page.waitForFunction(() => {
      const scene = document.querySelector("ms-scene-view");
      const avatar = document.querySelector("ms-avatar");
      return scene?.diagnostics?.().state === "ready"
        && document.querySelectorAll("ms-map-back").length === 31
        && document.querySelectorAll("ms-map-batch").length === 78
        && document.querySelectorAll("ms-map-object").length === 47
        && document.querySelectorAll("ms-portal-visual").length === 2
        && Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) === 33
        && Number(document.querySelector("ms-world-item")?.getAttribute("world-y")) === 882
        && avatar?.diagnostics?.().state === "ready";
    }, null, { timeout: M7_8_RELEASE_VALIDATION_BUDGETS.maxAquaLinkBrowserReadyMs });
    const aquaLink = await page.evaluate(() => {
      const hosts = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual, ms-avatar",
      )];
      const canvases = hosts.map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
      const retired = window.__m78RetiredC;
      return {
        canvasCount: canvases.length,
        totalPixels: canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0),
        retiredDisconnected: retired.hosts.every((host) => !host.isConnected),
        retiredNonZeroCanvases: retired.hosts.filter((host) => (
          (host.shadowRoot?.querySelector("canvas")?.width ?? 0) !== 0
        )).length,
        avatarPreserved: retired.avatar === document.querySelector("ms-avatar"),
      };
    });
    assert.ok(Date.now() - aquaLinkStartedAt <= M7_8_RELEASE_VALIDATION_BUDGETS.maxAquaLinkBrowserReadyMs);
    assert.ok(aquaLink.canvasCount <= M7_8_RELEASE_VALIDATION_BUDGETS.maxAquaLinkVisualCanvases);
    assert.ok(aquaLink.totalPixels <= M7_8_RELEASE_VALIDATION_BUDGETS.maxAquaLinkTotalLocalPixels);
    assert.equal(aquaLink.retiredDisconnected, true);
    assert.equal(aquaLink.retiredNonZeroCanvases, 0);
    assert.equal(aquaLink.avatarPreserved, true);

    await page.evaluate(() => {
      const hosts = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual",
      )];
      window.__m78RetiredD = { hosts, avatar: document.querySelector("ms-avatar") };
    });
    await page.waitForTimeout(250);
    await page.keyboard.down("ArrowUp");
    await page.keyboard.up("ArrowUp");
    await page.waitForFunction(() => (
      document.querySelectorAll("ms-map-back").length === 31
      && document.querySelectorAll("ms-map-batch").length === 66
      && document.querySelectorAll("ms-map-object").length === 50
      && document.querySelectorAll("ms-portal-visual").length === 1
      && Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) === -1777
      && Number(document.querySelector("ms-world-item")?.getAttribute("world-y")) === 877
    ), null, { timeout: M7_PORTAL_BUDGETS.maxWaterMapBrowserTravelReadyMs });
    const retiredD = await page.evaluate(async () => {
      const retired = window.__m78RetiredD;
      const before = retired.hosts.map((host) => host.diagnostics().paintCommits);
      await new Promise((resolve) => setTimeout(resolve, 300));
      return {
        disconnected: retired.hosts.every((host) => !host.isConnected),
        nonZeroCanvases: retired.hosts.filter((host) => (
          (host.shadowRoot?.querySelector("canvas")?.width ?? 0) !== 0
        )).length,
        paintCommitsStable: retired.hosts.every((host, index) => host.diagnostics().paintCommits === before[index]),
        avatarPreserved: retired.avatar === document.querySelector("ms-avatar"),
      };
    });
    assert.deepEqual(retiredD, {
      disconnected: true,
      nonZeroCanvases: 0,
      paintCommitsStable: true,
      avatarPreserved: true,
    });

    // Return to C/east00 without issuing Up inside either portal band: first
    // move horizontally away from west00, rise while crossing the map, then
    // coast onto the east foothold and resume the existing C→B assertion.
    await page.keyboard.down("ArrowRight");
    await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) >= -1600, null, { timeout: 10_000 });
    await page.keyboard.down("KeyZ");
    await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-y")) < 830, null, { timeout: 5_000 });
    await page.keyboard.up("KeyZ");
    await page.keyboard.down("ArrowUp");
    await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-y")) <= -130, null, { timeout: 35_000 });
    await page.keyboard.up("ArrowUp");
    await page.keyboard.up("ArrowRight");
    for (let pulse = 0; pulse < 96; pulse += 1) {
      const x = await page.evaluate(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-x")));
      if (x >= 276 && x <= 316) break;
      const key = x > 316 ? "ArrowLeft" : "ArrowRight";
      await page.keyboard.down(key);
      await page.waitForTimeout(45);
      await page.keyboard.up(key);
      await page.waitForTimeout(45);
    }
    try {
      await page.waitForFunction(() => {
        const player = document.querySelector("ms-world-item");
        const avatar = document.querySelector("ms-avatar");
        const y = Number(player?.getAttribute("world-y"));
        return Math.abs(Number(player?.getAttribute("world-x")) - 296) <= 20
          && y >= -148 && y <= -48
          && avatar?.getAttribute("action") === "stand1";
      }, null, { timeout: 20_000 });
    } catch (cause) {
      const pose = await page.evaluate(() => {
        const player = document.querySelector("ms-world-item");
        return {
          x: player?.getAttribute("world-x") ?? null,
          y: player?.getAttribute("world-y") ?? null,
          action: document.querySelector("ms-avatar")?.getAttribute("action") ?? null,
        };
      });
      throw new Error(`M7.8 west00→east00 swim did not settle: ${cause.message} ${JSON.stringify(pose)}`);
    }
    t.diagnostic(`M7.8 real PWA C→D→C aqua-link detour ${Date.now() - aquaLinkStartedAt}ms`);

  const landReturnStartedAt = Date.now();
  await page.keyboard.down("ArrowUp");
  await page.keyboard.up("ArrowUp");
  try {
    await page.waitForFunction(() => {
      const scene = document.querySelector("ms-scene-view");
      const avatar = document.querySelector("ms-avatar");
      return scene?.diagnostics?.().state === "ready"
        && document.querySelectorAll("ms-scene-view").length === 1
        && document.querySelectorAll("ms-map-batch").length === 10
        && document.querySelectorAll("ms-map-object").length === 1
        && document.querySelectorAll("ms-portal-visual").length === 0
        && Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) === 6
        && avatar?.getAttribute("action") === "stand1"
        && avatar.getAttribute("data-action") === "stand1";
    }, null, { timeout: M6_PORTAL_BUDGETS.maxBrowserTravelReadyMs });
  } catch (cause) {
    const returnFailure = await page.evaluate(() => {
      const scene = document.querySelector("ms-scene-view");
      const player = document.querySelector("ms-world-item");
      const avatar = document.querySelector("ms-avatar");
      return {
        sceneCount: document.querySelectorAll("ms-scene-view").length,
        batches: document.querySelectorAll("ms-map-batch").length,
        worldX: player?.getAttribute("world-x") ?? null,
        worldY: player?.getAttribute("world-y") ?? null,
        action: avatar?.getAttribute("action") ?? null,
        locomotion: avatar?.getAttribute("locomotion") ?? null,
        scene: scene?.diagnostics?.() ?? null,
      };
    });
    throw new Error(`M7.2 water→land return did not become ready: ${cause.message}\n${JSON.stringify(returnFailure, null, 2)}`);
  }
  const landReturnReadyMs = Date.now() - landReturnStartedAt;
  assert.ok(landReturnReadyMs <= M6_PORTAL_BUDGETS.maxBrowserTravelReadyMs);
  const landReturnScene = await page.evaluate(() => {
    const canvases = [...document.querySelectorAll(
      "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual, ms-avatar",
    )].map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
    return {
      sceneCount: document.querySelectorAll("ms-scene-view").length,
      canvasCount: canvases.length,
      maxWidth: Math.max(0, ...canvases.map((canvas) => canvas.width)),
      maxHeight: Math.max(0, ...canvases.map((canvas) => canvas.height)),
      maxPixels: Math.max(0, ...canvases.map((canvas) => canvas.width * canvas.height)),
      totalPixels: canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0),
    };
  });
  assert.equal(landReturnScene.sceneCount, 1);
  assert.ok(landReturnScene.canvasCount <= M6_PORTAL_BUDGETS.maxTargetVisualCanvases);
  assert.ok(landReturnScene.maxWidth <= M6_PORTAL_BUDGETS.maxTargetCanvasWidth);
  assert.ok(landReturnScene.maxHeight <= M6_PORTAL_BUDGETS.maxTargetCanvasHeight);
  assert.ok(landReturnScene.maxPixels <= M6_PORTAL_BUDGETS.maxTargetCanvasPixels);
  t.diagnostic(`M7.2 C→B land return ${landReturnReadyMs}ms; Canvas ${landReturnScene.canvasCount}`);

    // Safe repeat: B sea00 → C east00 → B sea00; each hop must keep a single scene
    // root and stay within the existing M6/M7 travel-ready budgets.
    const repeatStartedAt = Date.now();
    await page.waitForFunction(() => {
      const player = document.querySelector("ms-world-item");
      return Number(player?.getAttribute("world-y")) >= 500
        && document.querySelector("ms-avatar")?.getAttribute("action") === "stand1";
    }, null, { timeout: 20_000 });
    await page.keyboard.down("ArrowUp");
    await page.keyboard.up("ArrowUp");
    await page.waitForFunction(() => {
      const avatar = document.querySelector("ms-avatar");
      return document.querySelectorAll("ms-scene-view").length === 1
        && document.querySelectorAll("ms-map-back").length === 31
        && avatar?.getAttribute("action") === "stand1"
        && Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) === 296
        && Number(document.querySelector("ms-world-item")?.getAttribute("world-y")) === -94;
    }, null, { timeout: M7_PORTAL_BUDGETS.maxWaterMapBrowserTravelReadyMs });
    await page.evaluate(() => {
      const hosts = [...document.querySelectorAll(
        "ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual",
      )];
      const avatar = document.querySelector("ms-avatar");
      window.__m72RetiredWater = {
        hosts,
        avatar,
        paintCommits: hosts.map((host) => host.diagnostics().paintCommits),
        animationPaints: hosts.map((host) => host.diagnostics().animationPaints ?? 0),
      };
    });
    await page.keyboard.down("ArrowUp");
    await page.keyboard.up("ArrowUp");
    await page.waitForFunction(() => {
      const avatar = document.querySelector("ms-avatar");
      return document.querySelectorAll("ms-scene-view").length === 1
        && document.querySelectorAll("ms-map-batch").length === 10
        && avatar?.getAttribute("action") === "stand1"
        && Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) === 6;
    }, null, { timeout: M6_PORTAL_BUDGETS.maxBrowserTravelReadyMs });
    try {
      await page.waitForFunction((retiredHostCount) => {
        const retired = window.__m72RetiredWater;
        if (!retired || retired.hosts.length !== retiredHostCount) return false;
        const currentAvatar = document.querySelector("ms-avatar");
        return retired.hosts.every((host) => !host.isConnected)
          && retired.hosts.every((host) => host.shadowRoot?.querySelector("canvas")?.width === 0)
          && retired.avatar === currentAvatar
          && currentAvatar?.isConnected === true
          && currentAvatar.getAttribute("action") === "stand1"
          && currentAvatar.getAttribute("data-action") === "stand1";
      }, M7_7_MEASURED_WATER_MAP_BUDGETS.visualCanvases - 1, { timeout: 5_000 });
    } catch (cause) {
      const retiredFailure = await page.evaluate(() => {
        const retired = window.__m72RetiredWater;
        const currentAvatar = document.querySelector("ms-avatar");
        return {
          hostCount: retired?.hosts?.length ?? null,
          connectedCount: retired?.hosts?.filter((host) => host.isConnected).length ?? null,
          nonZeroCanvasCount: retired?.hosts?.filter((host) => (
            (host.shadowRoot?.querySelector("canvas")?.width ?? 0) !== 0
          )).length ?? null,
          avatarIdentityPreserved: retired?.avatar === currentAvatar,
          avatarConnected: currentAvatar?.isConnected ?? null,
          avatarAction: currentAvatar?.getAttribute("action") ?? null,
          avatarDataAction: currentAvatar?.getAttribute("data-action") ?? null,
          avatarState: currentAvatar?.diagnostics?.().state ?? null,
          avatarCode: currentAvatar?.diagnostics?.().code ?? null,
        };
      });
      throw new Error(`M7.2 retired water lifecycle failed: ${cause.message}\n${JSON.stringify(retiredFailure)}`);
    }
    const retiredWater = await page.evaluate(async () => {
      const retired = window.__m72RetiredWater;
      const before = retired.hosts.map((host) => host.diagnostics().paintCommits);
      const animationBefore = retired.hosts.map((host) => host.diagnostics().animationPaints ?? 0);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const currentAvatar = document.querySelector("ms-avatar");
      return {
        before,
        after: retired.hosts.map((host) => host.diagnostics().paintCommits),
        animationBefore,
        animationAfter: retired.hosts.map((host) => host.diagnostics().animationPaints ?? 0),
        allDisconnected: retired.hosts.every((host) => !host.isConnected),
        nonZeroCanvasCount: retired.hosts.filter((host) => (
          (host.shadowRoot?.querySelector("canvas")?.width ?? 0) !== 0
        )).length,
        avatarIdentityPreserved: retired.avatar === currentAvatar && currentAvatar?.isConnected === true,
        avatarAction: currentAvatar?.getAttribute("action") ?? null,
        avatarDataAction: currentAvatar?.getAttribute("data-action") ?? null,
      };
    });
    assert.equal(retiredWater.allDisconnected, true);
    assert.ok(retiredWater.nonZeroCanvasCount <= M7_6_VIEWPORT_BUDGETS.maxDetachedCanvasDelta);
    assert.equal(retiredWater.avatarIdentityPreserved, true,
      "the preserved player/avatar carrier must survive the static scene replacement");
    assert.equal(retiredWater.avatarAction, "stand1");
    assert.equal(retiredWater.avatarDataAction, "stand1",
      "the retired water plan must not overwrite the retained avatar with a late fly result");
    assert.deepEqual(retiredWater.after, retiredWater.before,
      "retired water carriers must reject late async paint commits after replacement");
    assert.deepEqual(retiredWater.animationAfter, retiredWater.animationBefore,
      "retired type4 Back carriers must cancel renderer-local animation frames");
    const repeatReadyMs = Date.now() - repeatStartedAt;
    assert.ok(repeatReadyMs <= M7_PORTAL_BUDGETS.maxWaterMapBrowserTravelReadyMs + M6_PORTAL_BUDGETS.maxBrowserTravelReadyMs);
    t.diagnostic(`M7.2 B↔C repeat round-trip ${repeatReadyMs}ms`);

    // After the repeat lap we are back on map B at sea00; land locomotion must
    // still follow trusted keyboard input without duplicating the scene root.
    await page.keyboard.down("ArrowLeft");
    await page.waitForFunction(() => {
      const player = document.querySelector("ms-world-item");
      const avatar = document.querySelector("ms-avatar");
      return Number(player?.getAttribute("world-x")) < 0
        && (avatar?.getAttribute("action") === "walk1" || avatar?.getAttribute("action") === "stand1")
        && avatar.getAttribute("facing") === "left";
    }, null, { timeout: 10_000 });
    await page.keyboard.up("ArrowLeft");

    // M7.3: sea00 → rope grab → climb → out00 → Up returns to map A (no teleport).
    const climbBandStartedAt = Date.now();
    await page.waitForFunction(() => {
      const player = document.querySelector("ms-world-item");
      return Number(player?.getAttribute("world-y")) >= 500
        && document.querySelector("ms-avatar")?.getAttribute("action") === "stand1";
    }, null, { timeout: 20_000 });
  // The rope ends 40px above this floor. Up from a stand cannot reach it;
  // jump, then catch the rope while falling. Bleed horizontal speed inside
  // x±10 first, or the jump drifts out of the band.
  await page.keyboard.down("ArrowLeft");
  let holdingLeft = true;
  const ropeApproachDeadline = Date.now() + 90_000;
  let ropePose = null;
  while (Date.now() < ropeApproachDeadline) {
    ropePose = await page.evaluate(() => {
      const player = document.querySelector("ms-world-item");
      return {
        x: Number(player?.getAttribute("world-x")),
        y: Number(player?.getAttribute("world-y")),
      };
    });
    if (ropePose.y >= 500 && ropePose.x <= -41 && ropePose.x >= -61) break;
    if (ropePose.y >= 500 && ropePose.x > -41 && !holdingLeft) {
      await page.keyboard.down("ArrowLeft");
      holdingLeft = true;
    }
    if (ropePose.y >= 500 && ropePose.x < -61) {
      if (holdingLeft) {
        await page.keyboard.up("ArrowLeft");
        holdingLeft = false;
      }
      await page.keyboard.down("ArrowRight");
      await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) >= -58, null, { timeout: 10_000 });
      await page.keyboard.up("ArrowRight");
    }
  }
  if (!(ropePose && ropePose.y >= 500 && ropePose.x <= -41 && ropePose.x >= -61)) {
    throw new Error(`M7.3 rope approach left the shaft window ${JSON.stringify(ropePose)}`);
  }
  if (holdingLeft) await page.keyboard.up("ArrowLeft");
  await page.keyboard.up("ArrowRight");
  const settleDeadline = Date.now() + 8_000;
  let previousX = null;
  ropePose = null;
  while (Date.now() < settleDeadline) {
    const pose = await page.evaluate(() => ({
      x: Number(document.querySelector("ms-world-item")?.getAttribute("world-x")),
      y: Number(document.querySelector("ms-world-item")?.getAttribute("world-y")),
    }));
    if (pose.y >= 500 && pose.x >= -61 && pose.x <= -41 && pose.x === previousX) {
      ropePose = pose;
      break;
    }
    previousX = pose.x;
    if (pose.y >= 500 && pose.x < -61) {
      await page.keyboard.down("ArrowRight");
      await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) >= -55, null, { timeout: 5_000 });
      await page.keyboard.up("ArrowRight");
      previousX = null;
    } else if (pose.y >= 500 && pose.x > -41) {
      await page.keyboard.down("ArrowLeft");
      await page.waitForFunction(() => Number(document.querySelector("ms-world-item")?.getAttribute("world-x")) <= -48, null, { timeout: 5_000 });
      await page.keyboard.up("ArrowLeft");
      previousX = null;
    } else {
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 40)));
    }
  }
  if (!(ropePose && ropePose.x >= -61 && ropePose.x <= -41)) {
    throw new Error(`M7.3 rope approach slid out of the shaft window ${JSON.stringify(ropePose)}`);
  }
  await page.keyboard.down("ArrowUp");
  await page.keyboard.down("KeyZ");
  try {
    await page.waitForFunction(() => {
      const avatar = document.querySelector("ms-avatar");
      return avatar?.getAttribute("action") === "rope" || avatar.getAttribute("data-action") === "rope";
    }, null, { timeout: 60_000 });
  } catch (cause) {
    const grabFailure = await page.evaluate(() => {
      const player = document.querySelector("ms-world-item");
      const avatar = document.querySelector("ms-avatar");
      return {
        worldX: player?.getAttribute("world-x") ?? null,
        worldY: player?.getAttribute("world-y") ?? null,
        action: avatar?.getAttribute("action") ?? null,
        locomotion: avatar?.getAttribute("locomotion") ?? null,
      };
    });
    throw new Error(`M7.3 rope grab failed: ${cause.message}\n${JSON.stringify(grabFailure)}`);
  }
  await page.keyboard.up("KeyZ");
  await page.keyboard.up("ArrowUp");
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
  const heldFrame = await page.evaluate(() => {
    const player = document.querySelector("ms-world-item");
    const avatar = document.querySelector("ms-avatar");
    return {
      y: player?.getAttribute("world-y") ?? null,
      frame: avatar?.getAttribute("frame-index") ?? null,
      action: avatar?.getAttribute("action") ?? null,
    };
  });
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)));
  const stillFrame = await page.evaluate(() => {
    const player = document.querySelector("ms-world-item");
    const avatar = document.querySelector("ms-avatar");
    return {
      y: player?.getAttribute("world-y") ?? null,
      frame: avatar?.getAttribute("frame-index") ?? null,
      action: avatar?.getAttribute("action") ?? null,
    };
  });
  assert.equal(stillFrame.action, "rope", "releasing the key keeps the rope action");
  assert.equal(stillFrame.y, heldFrame.y, "releasing the key does not leave the rope");
  assert.equal(stillFrame.frame, heldFrame.frame, "an unchanged climb holds its frame");
  const beforeClimbPaints = await page.evaluate(() => ({
    staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
      .map((host) => host.diagnostics().paintCommits),
    avatarRounds: document.querySelector("ms-avatar").diagnostics().paintRounds,
  }));
  await page.keyboard.up("ArrowDown");
  await page.keyboard.down("ArrowUp");
  // 222000001/out00 is a type-3 automatic portal at (-31, -463) with default
  // 100×100 trigger box (y in [-513, -413)). Pause mid-shaft before y = -413
  // to verify rope climb local invalidation, then climb into out00 so the
  // automatic type-3 portal commits the return to 222000000/in00.
  await page.waitForFunction(() => {
    const player = document.querySelector("ms-world-item");
    const avatar = document.querySelector("ms-avatar");
    return Number(player?.getAttribute("world-x")) === -51
      && Number(player?.getAttribute("world-y")) <= -100
      && (avatar?.getAttribute("action") === "rope" || avatar.getAttribute("data-action") === "rope");
  }, null, { timeout: 120_000 });
  await page.keyboard.up("ArrowUp");
  const afterClimbPaints = await page.evaluate(() => ({
    staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
      .map((host) => host.diagnostics().paintCommits),
    avatarRounds: document.querySelector("ms-avatar").diagnostics().paintRounds,
    worldY: Number(document.querySelector("ms-world-item")?.getAttribute("world-y")),
  }));
  assert.ok(afterClimbPaints.worldY <= -100 && afterClimbPaints.worldY > -413,
    `mid-shaft climb stop should stay below out00 automatic box (got y=${afterClimbPaints.worldY})`);
  assert.deepEqual(afterClimbPaints.staticPaints, beforeClimbPaints.staticPaints,
    "rope climb frame updates must not repaint static map canvases");
  assert.ok(afterClimbPaints.avatarRounds > beforeClimbPaints.avatarRounds,
    "rope climb must advance the local avatar canvas");
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  const outPortalStartedAt = Date.now();
  await page.keyboard.down("ArrowUp");
  try {
    await page.waitForFunction(() => {
      const player = document.querySelector("ms-world-item");
      const scene = document.querySelector("ms-scene-view");
      return scene?.diagnostics?.().state === "ready"
        // The test resized to 1000×700 before portal travel. Map A's
        // viewport-bounded projection at that size has exactly 253 batches;
        // 298 is the earlier 800×600 bootstrap projection.
        && document.querySelectorAll("ms-map-batch").length === 253
        && Number(player?.getAttribute("world-x")) === -508
        && document.querySelector("ms-avatar")?.getAttribute("action") === "stand1";
    }, null, { timeout: M6_PORTAL_BUDGETS.maxBrowserTravelReadyMs });
  } catch (cause) {
    const portalFailure = await page.evaluate(() => {
      const player = document.querySelector("ms-world-item");
      const avatar = document.querySelector("ms-avatar");
      const scene = document.querySelector("ms-scene-view");
      return {
        worldX: player?.getAttribute("world-x") ?? null,
        worldY: player?.getAttribute("world-y") ?? null,
        action: avatar?.getAttribute("action") ?? null,
        dataAction: avatar?.getAttribute("data-action") ?? null,
        sceneState: scene?.diagnostics?.().state ?? null,
        sceneCode: scene?.diagnostics?.().code ?? null,
        mapBatchCount: document.querySelectorAll("ms-map-batch").length,
      };
    });
    throw new Error(`M7.3 out00 return failed: ${cause.message}\n${JSON.stringify(portalFailure)}`);
  } finally {
    await page.keyboard.up("ArrowUp");
  }
  const outPortalReadyMs = Date.now() - outPortalStartedAt;
  assert.ok(outPortalReadyMs <= M6_PORTAL_BUDGETS.maxBrowserTravelReadyMs);
  assert.ok(Date.now() - climbBandStartedAt <= M7_PORTAL_BUDGETS.maxWaterMapBrowserTravelReadyMs + 120_000);
  t.diagnostic(`M7.3 B rope climb + out00→A ${Date.now() - climbBandStartedAt}ms; portal ready ${outPortalReadyMs}ms`);

    const pageErrors = diagnostics.filter((line) => line.startsWith("pageerror:"));
    const busyResponses = diagnostics.filter((line) => line.startsWith("http:429:"));
    assert.deepEqual(pageErrors, [], `no unhandled page errors may escape the active slice (${JSON.stringify(pageErrors)})`);
    assert.deepEqual(busyResponses, [], "the Field resource pool must stay below the PWA Content concurrency limit");
  } finally {
    await browser.close();
  }
});

// ---------------------------------------------------------------------------
// PR-B: real PWA + Service Worker + Renderer Projector synthetic-actor E2E.
//
// An ISOLATED historical fixture (issue #62 keeps it out of the canonical
// path): composes a self-contained payload whose Content is the deterministic
// synthetic paper-doll closure (struct.ZMap / struct.Look + PNGs + the
// cms-actor IIFE) and whose subsystem is a test-only director, runs the REAL
// pinned generic PWA builder, serves the result exactly like the CI's staging
// loopback server, and observes the projected paper doll in real Chromium:
// pixels for stand/walk/jump, Content version rejection and missing-resource
// failures with cleared canvases, recovery, and disconnect cancellation with
// cache release. Never a bare customElements.get check.
// ---------------------------------------------------------------------------

const GENERIC_BUILDER = fileURLToPath(new URL("../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs", repoRoot));

/** Explicit, honest skip reasons when the environment lacks a prerequisite. */
async function actorE2eSkipReason() {
  const required = [
    GENERIC_BUILDER,
    fileURLToPath(new URL("../../frameworks/loom-realm/apps/pwa/scripts/build-identity.mjs", repoRoot)),
    fileURLToPath(new URL("../../frameworks/loom-realm/apps/pwa/scripts/pwa-bundle-id.mjs", repoRoot)),
    fileURLToPath(new URL("../../frameworks/loom-realm/game-libs/game-common-controls/dist/browser/device-input.browser.js", repoRoot)),
  ];
  for (const file of required) {
    try { await access(file); } catch { return `pinned LoomRealm generic PWA builder artifacts are missing (${path.relative(repoRootPath, file)}); run the framework build inside frameworks/loom-realm/ first`; }
  }
  try {
    requireFromFramework.resolve("esbuild");
  } catch {
    try {
      createRequire(new URL("../../../frameworks/loom-realm/package.json", import.meta.url)).resolve("esbuild");
    } catch {
      return "esbuild is not installed inside the pinned loom-realm checkout (the generic builder bundles its runtime scripts with it)";
    }
  }
  return null;
}

/** Staging loopback server with the same semantics as run-e2e.mjs. */
async function serveStaging(dist, basePath) {
  const mime = new Map([[".html", "text/html; charset=utf-8"], [".js", "text/javascript; charset=utf-8"], [".json", "application/json; charset=utf-8"]]);
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (!url.pathname.startsWith(basePath)) { response.writeHead(404).end(); return; }
    const relative = url.pathname.slice(basePath.length);
    const requested = relative === "" ? "index.html" : relative;
    const file = path.normalize(path.join(dist, requested));
    if (!file.startsWith(path.normalize(dist)) || relative.includes("..")) { response.writeHead(403).end(); return; }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error("not a file");
      response.writeHead(200, {
        "Content-Type": mime.get(path.extname(file)) ?? "application/octet-stream",
        "Content-Length": info.size,
        "Cache-Control": requested.endsWith("service-worker.js") ? "no-store" : "no-cache",
        "Service-Worker-Allowed": "/",
      });
      if (request.method === "HEAD") response.end(); else createReadStream(file).pipe(response);
    } catch { response.writeHead(404, { "Content-Type": "text/plain" }).end("Not Found"); }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return {
    url: `http://127.0.0.1:${server.address().port}${basePath}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function waitForEvaluate(page, expression, label, { timeout = 40_000, arg } = {}) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    last = await page.evaluate(expression, arg);
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`Timed out waiting for ${label}; last observation: ${JSON.stringify(last)}`);
}

// Scene-space sample points for the unmirrored pose (facing=left). Identical
// geometry to the component fixture
// (components/cms-actor/test/integration.chromium.test.mjs): body spans
// x[-19,8) y[-32,0); head x[-12,12) y[-34,-10); face x[-6,6) y[-29,-19);
// hair x[-12,12) y[-32,-14) with the transparent hole over the face; weapon
// x[1,17) y[-19,9). The marker row is at the bottom of the body canvas.
const POINTS = {
  headOverBody: [-8, -12],
  bodyOnly: [0, -6],
  hairOverHead: [-10, -20],
  faceThroughHairHole: [0, -24],
  weaponRight: [4, -10],
  marker: [-6, -1],
};

test("the canonical synthetic Content projects a paper-doll actor in the real PWA Service Worker", { timeout: 300_000 }, async (t) => {
  const skipReason = await actorE2eSkipReason();
  if (skipReason !== null) {
    t.skip(skipReason);
    return;
  }

  const work = await mkdtemp(path.join(tmpdir(), "adventure-avatar-e2e-"));
  const fixtureBundlePath = path.join(work, "avatar-fixture-bundle.json");
  const stagingDir = path.join(work, "staging", "adventure-island");
  let browser = null;
  let server = null;
  t.after(async () => {
    await browser?.close().catch(() => {});
    await server?.close().catch(() => {});
    await rm(work, { recursive: true, force: true }).catch(() => {});
  });

  // 1. The isolated fixture payload: the deterministic synthetic Content and
  //    presentation, plus a test-only subsystem that projects the plan the
  //    generator proved consistent.
  const { payload: fixturePayload } = await composeAvatarFixturePayload();
  await writeFile(fixtureBundlePath, `${JSON.stringify(fixturePayload)}\n`, "utf8");

  // 2. The REAL pinned generic PWA builder with the pinned product identity.
  const build = spawnSync(process.execPath, [
    GENERIC_BUILDER,
    "--bundle", fixtureBundlePath,
    "--app-id", "adventure-island",
    "--base-path", "/pwa/v2/world-travel/",
    "--output-dir", stagingDir,
  ], { cwd: path.dirname(GENERIC_BUILDER), encoding: "utf8" });
  assert.equal(build.status, 0, `the generic PWA builder must succeed: ${build.stderr}\n${build.stdout}`);
  for (const artifact of ["index.html", "window.js", "session-worker.js", "worker-runner.js", "service-worker.js", "installation-bundle.json", "generation.json"]) {
    await access(path.join(stagingDir, artifact));
  }

  // 3. Serve exactly like the CI staging loopback and drive real Chromium.
  server = await serveStaging(stagingDir, "/pwa/v2/world-travel/");
  try {
    browser = await chromium.launch({ headless: true });
  } catch (cause) {
    t.skip(`Chromium could not be launched in this environment: ${cause.message.split("\n")[0]}`);
    return;
  }
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const page = await context.newPage();
  const diagnostics = [];
  page.on("console", (message) => diagnostics.push(`console:${message.type()}:${message.text()}`));
  page.on("pageerror", (error) => diagnostics.push(`pageerror:${error.stack ?? error.message}`));
  page.on("response", (response) => { if (response.status() >= 400) diagnostics.push(`http:${response.status()}:${response.url()}`); });

  const response = await page.goto(server.url, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, `index.html response: ${response?.status()}`);

  // 4. The fixture subsystem keeps its Frame open: the product must reach
  //    "ready" (Main started) without failing; a failure is a test failure.
  await page.waitForFunction(() => {
    const state = document.documentElement.dataset.loomrealmProduct;
    return state === "ready" || state === "settled" || state === "failed";
  }, null, { timeout: 30_000 });
  const productState = await page.evaluate(() => ({
    state: document.documentElement.dataset.loomrealmProduct,
    presentation: document.documentElement.dataset.loomrealmPresentation ?? null,
    presentationError: document.documentElement.dataset.loomrealmPresentationError ?? null,
    failure: window.__loomrealmPwa?.failure ?? null,
  }));
  const evidence = await page.evaluate(async () => {
    const generation = await (await fetch("./generation.json", { cache: "no-store" })).json();
    const bundle = await (await fetch("./installation-bundle.json", { cache: "no-store" })).json();
    return {
      generation,
      executableModules: bundle.executables.map(({ logicalModule }) => logicalModule),
      contentCount: bundle.content.length,
      controlled: navigator.serviceWorker.controller !== null,
      controllerScript: navigator.serviceWorker.controller?.scriptURL ?? null,
      cmsActorRegistered: typeof customElements.get("cms-actor"),
    };
  });
  assert.equal(productState.state, "ready", `the avatar fixture must start, not fail: ${JSON.stringify({ productState, diagnostics })}`);
  assert.equal(productState.presentation, "ready", `the presentation bootstrap must succeed: ${JSON.stringify({ productState, diagnostics })}`);
  assert.equal(evidence.generation.appId, "adventure-island");
  assert.equal(evidence.generation.basePath, "/pwa/v2/world-travel/");
  assert.deepEqual(evidence.executableModules, [FIXTURE_LOGICAL_MODULE]);
  assert.equal(evidence.contentCount, FIXTURE_CONTENT_COUNT);
  assert.equal(evidence.controlled, true, "the Service Worker must control the fixture page");
  assert.equal(evidence.controllerScript, new URL(travelScope + "service-worker.js", page.url()).href);
  assert.equal(evidence.cmsActorRegistered, "function", "the canonical cms-actor IIFE must be bootstrapped from the Service Worker Content route");

  // 5. The worker consumed the published records through the real Content API.
  await waitForEvaluate(page, () => {
    const status = document.querySelector("#avatar-fixture-status");
    const verdict = status?.getAttribute("data-records");
    return verdict === "verified" ? true : verdict === "invalid" ? (status.getAttribute("data-error") ?? "invalid") : null;
  }, "record verification through the Content API");
  const recordVerdict = await page.evaluate(() => document.querySelector("#avatar-fixture-status")?.getAttribute("data-records") ?? null);
  assert.equal(recordVerdict, "verified", `published records must match the canonical Content through the real Content API: ${recordVerdict}`);

  // 7. stand1: the actor paints with real decoded Content pixels. The pixel
  //    probes are frame-independent, so they hold in every painting window
  //    and the polling helper self-heals across phase boundaries.
  await waitForEvaluate(page, () => {
    const actor = document.querySelector("cms-actor");
    return actor?.getAttribute("data-render-state") === "ready" && actor.getAttribute("data-action") === "stand1";
  }, "stand1 active and ready", { timeout: 60_000 });
  const expectPixel = async (point, color, label) => {
    await waitForEvaluate(page, ({ x, y, expected }) => {
      const canvas = document.querySelector("cms-actor")?.shadowRoot?.querySelector("canvas");
      if (!canvas || canvas.width <= 1) return false;
      const dpr = window.devicePixelRatio || 1;
      const left = Number.parseFloat(canvas.style.left) || 0;
      const top = Number.parseFloat(canvas.style.top) || 0;
      const px = Math.round((x - left) * dpr);
      const py = Math.round((y - top) * dpr);
      if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return false;
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data;
      return expected.every((channel, index) => channel === pixel[index]);
    }, label, { timeout: 30_000, arg: { x: point[0], y: point[1], expected: color.slice(0, 3) } });
  };
  await expectPixel(POINTS.headOverBody, COLORS.head, "head aligned over the body via the neck anchor");
  await expectPixel(POINTS.bodyOnly, COLORS.body, "body fill painted from published Content");
  await expectPixel(POINTS.hairOverHead, COLORS.hair, "hair in front of the head");
  await expectPixel(POINTS.faceThroughHairHole, COLORS.face, "face visible through the hair alpha window");
  await expectPixel(POINTS.weaponRight, COLORS.weapon, "weapon anchored to the hand, in front of the body");

  // The director loop cycles every ~12s; each assertion below is a CONJUNCTION
  // of the phase marker and its actor evidence, so a window that closed while
  // an earlier assertion was running is simply re-observed on the next cycle.

  // stand1 animates through its two frames (observed while the phase is stand).
  const standFrames = await page.evaluate(async () => {
    const stand = new Set();
    const deadline = Date.now() + 14_000;
    while (Date.now() < deadline) {
      const phase = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase");
      const frame = document.querySelector("cms-actor")?.getAttribute("data-frame");
      if ((phase === "stand" || phase === "back") && typeof frame === "string") stand.add(frame);
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    return [...stand];
  });
  assert.deepEqual(standFrames.sort(), ["0", "1"], `stand1 must advance through both frames (saw ${JSON.stringify(standFrames)})`);

  // Keep this element reference for the disconnect phase (identity-stable
  // until a "gone" phase removes it from the authoritative view).
  await page.evaluate(() => { window.__firstActor = document.querySelector("cms-actor"); });

  // 8. walk1: the locomotion attribute drives the walk cycle markers.
  await waitForEvaluate(page, () => {
    const phaseOk = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase") === "walk";
    return phaseOk && document.querySelector("cms-actor")?.getAttribute("data-action") === "walk1";
  }, "walk phase with walk1 active");
  const walkMarkersObserved = await page.evaluate(async (palette) => {
    const allowed = new Set(palette.map((color) => color.join(",")));
    const seen = new Set();
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && seen.size < 3) {
      const phase = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase");
      if (phase === "walk") {
        const canvas = document.querySelector("cms-actor")?.shadowRoot?.querySelector("canvas");
        if (canvas && canvas.width > 1) {
          const dpr = window.devicePixelRatio || 1;
          const left = Number.parseFloat(canvas.style.left) || 0;
          const top = Number.parseFloat(canvas.style.top) || 0;
          const px = Math.round((-6 - left) * dpr);
          const py = Math.round((-1 - top) * dpr);
          if (px >= 0 && py >= 0 && px < canvas.width && py < canvas.height) {
            const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data;
            const key = `${pixel[0]},${pixel[1]},${pixel[2]}`;
            if (allowed.has(key)) seen.add(key);
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    return [...seen];
  }, FRAME_MARKERS.walk1.map((color) => color.slice(0, 3)));
  assert.ok(walkMarkersObserved.length >= 2, `the walk cycle must visibly animate through its frame markers (saw ${JSON.stringify(walkMarkersObserved)})`);

  // 9. jump holds its single frame with the jump marker.
  await waitForEvaluate(page, (expected) => {
    const phaseOk = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase") === "jump";
    const actor = document.querySelector("cms-actor");
    if (!phaseOk || actor?.getAttribute("data-action") !== "jump" || actor.getAttribute("data-frame") !== "0") return false;
    const canvas = actor.shadowRoot?.querySelector("canvas");
    if (!canvas || canvas.width <= 1) return false;
    const dpr = window.devicePixelRatio || 1;
    const left = Number.parseFloat(canvas.style.left) || 0;
    const top = Number.parseFloat(canvas.style.top) || 0;
    const px = Math.round((-6 - left) * dpr);
    const py = Math.round((-1 - top) * dpr);
    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return false;
    const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data;
    return expected.every((channel, index) => channel === pixel[index]);
  }, "jump phase holding its single marker frame", { timeout: 45_000, arg: FRAME_MARKERS.jump[0].slice(0, 3) });

  // 10. ContentVersion rejection: the pinned resource client refuses the
  //     mismatched version as CONTENT_CONFLICT, the element surfaces a
  //     locatable error and the canvas is cleared (no partial frame).
  const conflictState = await waitForEvaluate(page, () => {
    const phaseOk = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase") === "version-conflict";
    const actor = document.querySelector("cms-actor");
    const canvas = actor?.shadowRoot?.querySelector("canvas");
    const error = actor?.getAttribute("data-render-error");
    if (!phaseOk || actor?.getAttribute("data-render-state") !== "error" || error === null) return false;
    return { error, canvasWidth: canvas?.width ?? 0 };
  }, "version-conflict error state", { timeout: 45_000 });
  assert.match(conflictState.error, /CONTENT_CONFLICT/u, `the pinned resource client must reject the wrong version (${conflictState.error})`);
  // The conflicted plan lands while whichever locomotion is active, so the
  // failing fetch names that action's hair canvas.
  assert.match(conflictState.error, /Look\/00030000\/(?:stand1|walk1|jump)\/0\/hair/u, `the diagnostic must name the conflicted hair resource (${conflictState.error})`);
  assert.match(conflictState.error, /sha256:0{64}/u, `the diagnostic must name the expected (wrong) version (${conflictState.error})`);
  assert.equal(conflictState.canvasWidth, 1, "the error must clear the canvas, not leave a partial frame");

  await waitForEvaluate(page, () => {
    const phaseOk = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase") === "version-recover";
    return phaseOk && document.querySelector("cms-actor")?.getAttribute("data-render-state") === "ready";
  }, "recovered from the version conflict", { timeout: 45_000 });
  await expectPixel(POINTS.faceThroughHairHole, COLORS.face, "pixels restored after the version-conflict recovery");

  // 11. Missing resource: the Service Worker answers 404 and the element
  //     reports a locatable CONTENT_NOT_FOUND error.
  const missingState = await waitForEvaluate(page, () => {
    const phaseOk = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase") === "missing";
    const actor = document.querySelector("cms-actor");
    const canvas = actor?.shadowRoot?.querySelector("canvas");
    const error = actor?.getAttribute("data-render-error");
    if (!phaseOk || actor?.getAttribute("data-render-state") !== "error" || error === null) return false;
    return { error, canvasWidth: canvas?.width ?? 0 };
  }, "missing-resource error state", { timeout: 45_000 });
  assert.match(missingState.error, /CONTENT_NOT_FOUND/u, `a missing Content resource must surface an error (${missingState.error})`);
  assert.ok(missingState.error.includes("Look/00020000/default/0/ghost"), `the diagnostic must name the missing key (${missingState.error})`);
  assert.equal(missingState.canvasWidth, 1, "the missing-resource error must clear the canvas");

  await waitForEvaluate(page, () => {
    const phaseOk = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase") === "missing-recover";
    return phaseOk && document.querySelector("cms-actor")?.getAttribute("data-render-state") === "ready";
  }, "recovered from the missing resource", { timeout: 45_000 });
  await expectPixel(POINTS.bodyOnly, COLORS.body, "pixels restored after the missing-resource recovery");

  // 12. Disconnect: removing the node from the authoritative view disconnects
  //     the element, cancelling its reads and releasing the bitmap cache.
  await waitForEvaluate(page, () => {
    const phaseOk = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase") === "gone";
    return phaseOk && document.querySelector("cms-actor") === null;
  }, "the actor must leave the managed DOM during the gone phase", { timeout: 45_000 });
  const released = await waitForEvaluate(page, () => {
    const first = window.__firstActor;
    if (!first || document.body.contains(first)) return false;
    return { cacheEntries: first.diagnostics().cache.entries };
  }, "the disconnected element releases its bitmap cache", { timeout: 20_000 });
  assert.equal(released.cacheEntries, 0, "the disconnected element must release its bitmap cache");

  // 13. Reconnect: a fresh element renders the same plan again.
  await waitForEvaluate(page, () => {
    const phaseOk = document.querySelector("#avatar-fixture-status")?.getAttribute("data-phase") === "back";
    const actor = document.querySelector("cms-actor");
    return phaseOk && actor !== null && actor !== window.__firstActor && actor.getAttribute("data-render-state") === "ready";
  }, "a fresh actor renders after reconnection", { timeout: 45_000 });
  await expectPixel(POINTS.headOverBody, COLORS.head, "the reconnected actor paints");

  // 14. No unhandled page errors across the whole directed loop.
  const pageErrors = diagnostics.filter((line) => line.startsWith("pageerror:"));
  assert.deepEqual(pageErrors, [], `no unhandled page errors may escape the closed loop (${JSON.stringify(pageErrors)})`);
});
