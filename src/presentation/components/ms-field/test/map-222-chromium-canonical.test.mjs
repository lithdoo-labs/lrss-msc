import {worldTravelRoot} from "../../../../../tests/helpers/world-travel-fixture.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { buildFieldProjection } from "../src/field-project.mjs";
import { buildCanonicalAdventureAvatarContent } from "../../../../../projects/world-travel/scripts/pwa/read-adventure-fsdb.mjs";
import { validateFieldTree } from "../src/validate.mjs";
import {
  CANONICAL_FIELD_BUDGETS,
  MEASURED_CANVAS_COUNT,
  MEASURED_FIELD_PLAN_RESOURCE_CLOSURE,
  MEASURED_FIRST_FRAME_UNDERLYING_READS,
  MEASURED_MAX_LOCAL_CANVAS_PIXELS,
  collectFieldPlanResourceClosure,
} from "./canonical-budgets.mjs";
import {
  BEARER,
  INSTALLATION_ID,
  SCRIPT_PATH,
  launchChromium,
  loadResourceIndex,
  openFieldPage,
  preparePresentation,
  startFieldServer,
  waitFor,
  waitForFullCanonicalFieldReady,
} from "./harness.mjs";

const componentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = worldTravelRoot;
const scriptBytes = await readFile(process.env.MS_FIELD_CANONICAL_SCRIPT ?? path.join(componentRoot, "browser", "ms-field.browser.js"));

let chromium;

before(async () => {
  chromium = await launchChromium();
});

after(async () => {
  await chromium?.close().catch(() => {});
});

test("canonical 222000000 full WebProjector scene: all visual canvases, ranks, budgets, camera", { timeout: 360_000 }, async (t) => {
  const { plan: avatarPlan } = await buildCanonicalAdventureAvatarContent({ gameRoot: repoRoot });
  const projection = await buildFieldProjection({
    gameRoot: repoRoot,
    viewport: { width: 800, height: 600 },
    avatarPlan,
  });
  assert.equal(validateFieldTree(projection.root).ok, true);
  assert.equal(projection.root.children.length, 298);
  assert.equal(collectFieldPlanResourceClosure(projection.root).size, MEASURED_FIELD_PLAN_RESOURCE_CLOSURE);

  const index = await loadResourceIndex(projection.root, repoRoot, scriptBytes);
  const server = await startFieldServer({ index, scriptBytes });
  t.after(() => server.close());
  const prepared = await preparePresentation({
    origin: server.origin,
    index,
    configPath: path.join(componentRoot, "presentation.json"),
    scriptPath: SCRIPT_PATH,
  });
  const page = await openFieldPage(t, {
    chromium,
    origin: server.origin,
    prepared,
    installationId: INSTALLATION_ID,
    bearer: BEARER,
    viewport: { width: 800, height: 600 },
  });

  const readyStarted = Date.now();
  await page.evaluate((tree) => window.__open(tree), projection.root);
  await waitForFullCanonicalFieldReady(page, { timeout: CANONICAL_FIELD_BUDGETS.maxReadyMs });
  const readyMs = Date.now() - readyStarted;
  assert.ok(readyMs < CANONICAL_FIELD_BUDGETS.maxReadyMs,
    `ready took ${readyMs}ms (budget ${CANONICAL_FIELD_BUDGETS.maxReadyMs}ms)`);
  t.diagnostic(`canonical browser ready ${readyMs}ms / ${CANONICAL_FIELD_BUDGETS.maxReadyMs}ms budget`);

  const evidence = await page.evaluate(() => {
    const opaqueSample = (canvas) => {
      if (!canvas || canvas.width === 0 || canvas.height === 0) return 0;
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 3; i < data.length; i += 16) if (data[i] > 0) count += 1;
      return count;
    };
    const scene = document.querySelector("ms-scene-view");
    const hosts = [
      ...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual, ms-avatar"),
    ];
    const canvases = hosts.map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
    let maxWidth = 0;
    let maxHeight = 0;
    let maxLocalCanvasPixels = 0;
    let totalPixels = 0;
    const perHost = hosts.map((host) => {
      const canvas = host.shadowRoot?.querySelector("canvas");
      const diag = host.diagnostics();
      const layout = host._validated?.layout;
      const outsideRepeat = (repeat, anchor, step, size, extent, margin) => repeat
        && !Array.from({length:101},(_,i)=>i-50).some(i=>anchor+i*step+size>-margin&&anchor+i*step<extent-margin);
      const offscreenRepeat = host.localName === 'ms-map-back' && Boolean(layout)
        && (outsideRepeat(layout.tileHorizontal,host._paintedAnchorX,layout.tileStepX,layout.frameWidth,host._canvasCssW,host._marginX)
          || outsideRepeat(layout.tileVertical,host._paintedAnchorY,layout.tileStepY,layout.frameHeight,host._canvasCssH,host._marginY));
      if (canvas && canvas.width > 0 && canvas.height > 0) {
        maxWidth = Math.max(maxWidth, canvas.width);
        maxHeight = Math.max(maxHeight, canvas.height);
        const pixels = canvas.width * canvas.height;
        maxLocalCanvasPixels = Math.max(maxLocalCanvasPixels, pixels);
        totalPixels += pixels;
      }
      return {
        tag: host.localName,
        placementId: host._data?.placementId,
        state: diag.state,
        width: canvas?.width ?? 0,
        height: canvas?.height ?? 0,
        opaqueSample: opaqueSample(canvas),
        offscreenRepeat,
      };
    });
    const ranks = [...scene.children].map((node) => Number(node.getAttribute("stack-rank")));
    const playerIndex = [...scene.children].map((node) => node.localName).indexOf("ms-world-item");
    const uniqueCalls = new Map();
    for (const call of window.__resourceCalls ?? []) {
      uniqueCalls.set(`${call.namespace}\0${call.key}\0${call.expectedContentVersion}`, true);
    }
    return {
      canvasCount: canvases.length,
      hostCount: hosts.length,
      maxWidth,
      maxHeight,
      maxLocalCanvasPixels,
      totalPixels,
      perHost,
      ranks,
      playerIndex,
      dpr: window.devicePixelRatio,
      clientMaxActive: window.__resourceMaxActive ?? 0,
      clientCallCount: window.__resourceCalls?.length ?? 0,
      clientUniqueReads: uniqueCalls.size,
      resourceActive: window.__resourceActive ?? 0,
    };
  });

  assert.equal(evidence.resourceActive, 0);
  assert.equal(evidence.dpr, 1);
  assert.equal(evidence.hostCount, MEASURED_CANVAS_COUNT);
  assert.equal(evidence.canvasCount, MEASURED_CANVAS_COUNT);
  assert.ok(evidence.perHost.every((host) => host.state === "ready"), "every visual host must be ready");
  assert.ok(evidence.perHost.every((host) => host.width > 0 && host.height > 0), "every visual canvas must be finite");
  assert.ok(evidence.perHost.every((host) => host.opaqueSample > 0 || host.offscreenRepeat), JSON.stringify(evidence.perHost.filter(h=>!h.opaqueSample&&!h.offscreenRepeat)));

  assert.ok(evidence.maxWidth <= CANONICAL_FIELD_BUDGETS.maxCanvasWidth);
  assert.ok(evidence.maxHeight <= CANONICAL_FIELD_BUDGETS.maxCanvasHeight);
  // The historical constant measures logical batch bounds. The renderer's
  // existing one-pixel edge bleed adds two device pixels to each edge at DPR1.
  const largestBatch=projection.root.children.filter(n=>n.tag==='ms-map-batch').map(n=>n.data.bounds)
    .sort((a,b)=>b.w*b.h-a.w*a.h)[0];
  assert.equal(largestBatch.w*largestBatch.h,MEASURED_MAX_LOCAL_CANVAS_PIXELS);
  assert.equal(evidence.maxLocalCanvasPixels,(largestBatch.w+2)*(largestBatch.h+2));
  assert.ok(evidence.maxLocalCanvasPixels <= CANONICAL_FIELD_BUDGETS.maxLocalCanvasPixels);
  assert.ok(evidence.totalPixels <= CANONICAL_FIELD_BUDGETS.maxTotalLocalPixels);
  assert.ok(evidence.canvasCount <= CANONICAL_FIELD_BUDGETS.maxVisualCanvases);

  for (let index = 1; index < evidence.ranks.length; index += 1) {
    assert.ok(evidence.ranks[index] > evidence.ranks[index - 1], "stack-rank must increase with DOM child order");
  }
  assert.ok(evidence.playerIndex > 0 && evidence.playerIndex < evidence.ranks.length - 1);

  assert.equal(evidence.clientUniqueReads, MEASURED_FIRST_FRAME_UNDERLYING_READS);
  assert.equal(evidence.clientCallCount, evidence.clientUniqueReads,
    "immutable Content identities must dedupe underlying client reads");
  // M8.x readSharedResource reserves two priority reads in addition to the
  // historical eight ordinary reads. The original ordinary cap stays intact.
  const currentPoolLimit=CANONICAL_FIELD_BUDGETS.maxReadConcurrency+2;
  assert.ok(evidence.clientMaxActive <= currentPoolLimit);
  assert.ok(evidence.clientMaxActive < CANONICAL_FIELD_BUDGETS.belowPwaContentLimit);
  assert.ok(server.metrics.maxConcurrentContentReads <= currentPoolLimit);
  assert.ok(server.metrics.maxConcurrentContentReads < CANONICAL_FIELD_BUDGETS.belowPwaContentLimit);
  assert.equal(server.metrics.totalContentReads, MEASURED_FIRST_FRAME_UNDERLYING_READS);

  const beforePaints = await page.evaluate(() => [...document.querySelectorAll("ms-map-batch, ms-map-back")]
    .map((host) => host.diagnostics().paintCommits));
  await page.evaluate(() => window.__update([{
    op: "update",
    key: "scene:map222000000",
    attrs: { set: { "camera-x": "15", "camera-y": "18" } },
  }]));
  await waitFor(page, () => document.querySelector("ms-scene-view").getAttribute("camera-x") === "15", "camera moved");
  const afterCamera = await page.evaluate(() => ({
    paints: [...document.querySelectorAll("ms-map-batch, ms-map-back")].map((host) => host.diagnostics().paintCommits),
    cameraTransform: getComputedStyle(document.querySelector("ms-scene-view").shadowRoot.querySelector(".world-plane")).transform,
  }));
  assert.deepEqual(afterCamera.paints, beforePaints);
  assert.equal(afterCamera.cameraTransform, "matrix(1, 0, 0, 1, -15, -18)");

  const beforeWorldMove = await page.evaluate(() => ({
    staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
      .map((host) => host.diagnostics().paintCommits),
    avatarRounds: document.querySelector("ms-avatar").diagnostics().paintRounds,
  }));
  await page.evaluate(() => window.__update([{
    op: "update",
    key: "player:adventure",
    attrs: { set: { "world-x": "1340", "world-y": "220" } },
  }]));
  await waitFor(page, () => {
    const player = document.querySelector("ms-world-item");
    return player?.getAttribute("world-x") === "1340"
      && player.getAttribute("world-y") === "220";
  }, "player world host moved");
  const afterWorldMove = await page.evaluate(() => ({
    staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
      .map((host) => host.diagnostics().paintCommits),
    avatarRounds: document.querySelector("ms-avatar").diagnostics().paintRounds,
    hostLeft: getComputedStyle(document.querySelector("ms-world-item")).left,
    hostTop: getComputedStyle(document.querySelector("ms-world-item")).top,
  }));
  assert.deepEqual(afterWorldMove.staticPaints, beforeWorldMove.staticPaints,
    "world position updates must not repaint static map canvases");
  assert.equal(afterWorldMove.avatarRounds, beforeWorldMove.avatarRounds,
    "world position updates must not repaint the local avatar canvas");
  assert.equal(afterWorldMove.hostLeft, "1340px");
  assert.equal(afterWorldMove.hostTop, "220px");

  const playerIndex = projection.root.children.findIndex((child) => child.key === "player:adventure");
  const nextDepthNode = projection.root.children[playerIndex + 1];
  const playerRank = projection.root.children[playerIndex].attrs["stack-rank"];
  const nextRank = nextDepthNode.attrs["stack-rank"];
  const beforeDepthChange = await page.evaluate(() => ({
    staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
      .map((host) => host.diagnostics().paintCommits),
    avatarRounds: document.querySelector("ms-avatar").diagnostics().paintRounds,
  }));
  await page.evaluate(({ nextKey, playerRankValue, nextRankValue }) => window.__update([
    { op: "update", key: "player:adventure", attrs: { set: { "stack-rank": nextRankValue } } },
    { op: "update", key: nextKey, attrs: { set: { "stack-rank": playerRankValue } } },
  ]), { nextKey: nextDepthNode.key, playerRankValue: playerRank, nextRankValue: nextRank });
  await waitFor(page, (rank) => document.querySelector("ms-world-item")?.getAttribute("stack-rank") === rank,
    "player depth rank moved", 20_000, nextRank);
  const afterDepthChange = await page.evaluate(() => ({
    staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
      .map((host) => host.diagnostics().paintCommits),
    avatarRounds: document.querySelector("ms-avatar").diagnostics().paintRounds,
  }));
  assert.deepEqual(afterDepthChange.staticPaints, beforeDepthChange.staticPaints,
    "stack-rank updates must not repaint static map canvases");
  assert.equal(afterDepthChange.avatarRounds, beforeDepthChange.avatarRounds,
    "stack-rank updates must not repaint the local avatar canvas");

  const beforeAction = await page.evaluate(() => ({
    staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
      .map((host) => host.diagnostics().paintCommits),
    avatarRounds: document.querySelector("ms-avatar").diagnostics().paintRounds,
  }));
  await page.evaluate(() => window.__update([{
    op: "update",
    key: "player:adventure:avatar",
    attrs: { set: { action: "walk1", facing: "left", "frame-index": "1", "elapsed-ms": "180" } },
  }]));
  await waitFor(page, () => {
    const avatar = document.querySelector("ms-avatar");
    return avatar?.getAttribute("data-action") === "walk1"
      && avatar.getAttribute("data-frame") === "1"
      && avatar.diagnostics().paintPending === false;
  }, "avatar action frame projected");
  const afterAction = await page.evaluate(() => ({
    staticPaints: [...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual")]
      .map((host) => host.diagnostics().paintCommits),
    avatarRounds: document.querySelector("ms-avatar").diagnostics().paintRounds,
  }));
  assert.deepEqual(afterAction.staticPaints, beforeAction.staticPaints,
    "avatar action updates must not repaint static map canvases");
  assert.ok(afterAction.avatarRounds > beforeAction.avatarRounds,
    "avatar action updates must repaint the local avatar canvas");

  assert.deepEqual(page.__pageErrors, []);
  assert.deepEqual(await page.evaluate(() => window.__presentationFailures), []);
});
