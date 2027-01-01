import {bindAvatarCatalog} from "../../../projection/avatar-catalog.mjs";
import {worldTravelRoot} from "../../../../../tests/helpers/world-travel-fixture.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { chooseBackCanvas } from "../src/elements.mjs";
import { buildFieldProjection } from "../src/field-project.mjs";
import { RESOURCE_READ_CONCURRENCY } from "../src/resource-read-pool.mjs";
import { buildCanonicalAdventureAvatarContent } from "../../../../../projects/world-travel/scripts/pwa/read-adventure-fsdb.mjs";
import { buildCanonicalAdventureFieldPlanContent } from "../../../../../projects/world-travel/scripts/pwa/read-adventure-field-plan.mjs";
import { validateFieldTree } from "../src/validate.mjs";
import {
  M7_6_VIEWPORT_BUDGETS,
  M7_7_BACK_ANIM_BUDGETS,
  M7_PORTAL_BUDGETS,
} from "../../../../../projects/world-travel/systems/adventure-map/validation/portal-budgets.mjs";
import { projectViewportRelayoutUpdates } from "../../../../../projects/world-travel/systems/adventure-map/presentation/field/viewport-view-projection.mjs";
import {
  BEARER,
  INSTALLATION_ID,
  SCRIPT_PATH,
  launchChromium,
  loadResourceIndex,
  walkResources,
  openFieldPage,
  preparePresentation,
  startFieldServer,
  waitFor,
} from "./harness.mjs";

const componentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = worldTravelRoot;
const scriptBytes = await readFile(path.join(componentRoot, "browser", "ms-field.browser.js"));

let chromium;

before(async () => {
  chromium = await launchChromium();
});

after(async () => {
  await chromium?.close().catch(() => {});
});

test("real map field tree keeps player between paint units in WebProjector", { timeout: 120_000 }, async (t) => {
  const { plan: avatarPlan } = await buildCanonicalAdventureAvatarContent({ gameRoot: repoRoot });
  const projection = await buildFieldProjection({
    gameRoot: repoRoot,
    paintUnitCap: 20,
    viewport: { width: 96, height: 96 },
    avatarPlan,
  });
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
  });
  await page.evaluate((tree) => window.__open(tree), projection.root);
  await waitFor(page, () => {
    const scene = document.querySelector("ms-scene-view");
    const player = document.querySelector("ms-world-item");
    const avatar = document.querySelector("ms-avatar");
    return scene?.diagnostics().state === "ready"
      && player?.diagnostics().state === "ready"
      && avatar?.getAttribute("data-render-state") === "ready"
      && document.querySelectorAll("ms-map-batch, ms-map-back").length > 0;
  }, "field scene ready");
  const inspected = await page.evaluate(() => {
    const scene = document.querySelector("ms-scene-view");
    const keys = [...scene.children].map((node) => node.localName);
    const playerIndex = keys.indexOf("ms-world-item");
    return {
      keys,
      playerIndex,
      hasBatchBefore: keys.slice(0, playerIndex).some((name) => name === "ms-map-batch" || name === "ms-map-back"),
      hasBatchAfter: keys.slice(playerIndex + 1).some((name) => name === "ms-map-batch" || name === "ms-map-back"),
      camera: [scene.getAttribute("camera-x"), scene.getAttribute("camera-y")],
      dpr: window.devicePixelRatio,
    };
  });
  assert.ok(inspected.playerIndex > 0);
  assert.equal(inspected.hasBatchBefore && inspected.hasBatchAfter, true);
  assert.equal(inspected.dpr, 1);
  assert.deepEqual(page.__pageErrors, []);
  assert.deepEqual(await page.evaluate(() => window.__presentationFailures), []);
});

test("camera update keeps static batch paint counts stable", { timeout: 120_000 }, async (t) => {
  const projection = await buildFieldProjection({
    gameRoot: repoRoot,
    paintUnitCap: 20,
    viewport: { width: 96, height: 96 },
  });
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
  });
  await page.evaluate((tree) => window.__open(tree), projection.root);
  await waitFor(page, () => {
    const scene = document.querySelector("ms-scene-view");
    const batches = [...document.querySelectorAll("ms-map-batch")];
    const backs = [...document.querySelectorAll("ms-map-back")];
    return scene?.diagnostics().state === "ready"
      && batches.length > 0
      && batches.every((batch) => batch.diagnostics().state === "ready")
      && backs.every((back) => back.diagnostics().state === "ready");
  }, "field ready");
  const before = await page.evaluate(() => {
    const readBacks = () => [...document.querySelectorAll("ms-map-back")].map((host) => {
      const canvas = host.shadowRoot.querySelector("canvas");
      const style = getComputedStyle(host);
      const context = canvas.getContext("2d");
      const pixel = canvas.width > 0 && canvas.height > 0
        ? Array.from(context.getImageData(0, 0, 1, 1).data)
        : [];
      return {
        paints: host.diagnostics().paintCommits,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        hostWidth: Number.parseFloat(style.width),
        hostHeight: Number.parseFloat(style.height),
        transform: canvas.style.transform,
        pixel,
      };
    });
    return {
      paints: [...document.querySelectorAll("ms-map-batch")].map((batch) => batch.diagnostics().paintCommits),
      backs: readBacks(),
      devicePixelRatio: window.devicePixelRatio || 1,
    };
  });
  await page.evaluate(() => window.__update([{
    op: "update",
    key: "scene:map222000000",
    attrs: { set: { "camera-x": "10", "camera-y": "12" } },
  }]));
  await waitFor(page, () => document.querySelector("ms-scene-view").getAttribute("camera-x") === "10", "camera moved");
  const after = await page.evaluate(() => {
    const batches = [...document.querySelectorAll("ms-map-batch")];
    const scene = document.querySelector("ms-scene-view");
    return {
      paints: batches.map((batch) => batch.diagnostics().paintCommits),
      cameraTransform: getComputedStyle(scene.shadowRoot.querySelector(".world-plane")).transform,
      backs: [...document.querySelectorAll("ms-map-back")].map((host) => {
        const canvas = host.shadowRoot.querySelector("canvas");
        const style = getComputedStyle(host);
        const context = canvas.getContext("2d");
        const pixel = canvas.width > 0 && canvas.height > 0
          ? Array.from(context.getImageData(0, 0, 1, 1).data)
          : [];
        return {
          paints: host.diagnostics().paintCommits,
          canvasWidth: canvas.width,
          canvasHeight: canvas.height,
          hostWidth: Number.parseFloat(style.width),
          hostHeight: Number.parseFloat(style.height),
          transform: canvas.style.transform,
          pixel,
        };
      }),
    };
  });
  assert.deepEqual(after.paints, before.paints);
  assert.equal(after.cameraTransform, "matrix(1, 0, 0, 1, -10, -12)");
  assert.equal(after.backs.length, before.backs.length);
  for (let index = 0; index < before.backs.length; index += 1) {
    const earlier = before.backs[index];
    const later = after.backs[index];
    assert.equal(later.paints, earlier.paints);
    const widened = earlier.canvasWidth > earlier.hostWidth * before.devicePixelRatio + 1
      || earlier.canvasHeight > earlier.hostHeight * before.devicePixelRatio + 1;
    if (!widened) continue;
    assert.deepEqual(later.pixel, earlier.pixel);
    assert.equal(later.canvasWidth, earlier.canvasWidth);
    assert.equal(later.canvasHeight, earlier.canvasHeight);
    assert.match(later.transform, /^translate\(/);
  }

  const batch = projection.root.children.find((child) => child.tag === "ms-map-batch");
  const nextRank = batch.attrs["stack-rank"] === "1" ? "2" : "1";
  await page.evaluate(({ key, rank }) => window.__update([{
    op: "update",
    key,
    attrs: { set: { "stack-rank": rank } },
  }]), { key: batch.key, rank: nextRank });
  await waitFor(
    page,
    (rank) => document.querySelector("ms-map-batch")?.getAttribute("stack-rank") === rank,
    "batch stack rank moved",
    20_000,
    nextRank,
  );
  const afterRank = await page.evaluate(() => {
    const host = document.querySelector("ms-map-batch");
    return {
      paints: [...document.querySelectorAll("ms-map-batch")].map((batch) => batch.diagnostics().paintCommits),
      zIndex: getComputedStyle(host).zIndex,
    };
  });
  assert.deepEqual(afterRank.paints, before.paints);
  assert.equal(afterRank.zIndex, nextRank);
});

test("field scene commits drawable pixels on ms-avatar and finite canvases", { timeout: 120_000 }, async (t) => {
  const { plan: avatarPlan } = await buildCanonicalAdventureAvatarContent({ gameRoot: repoRoot });
  const projection = await buildFieldProjection({
    gameRoot: repoRoot,
    paintUnitCap: 20,
    viewport: { width: 96, height: 96 },
    avatarPlan,
  });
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
  });
  await page.evaluate((tree) => window.__open(tree), projection.root);
  await waitFor(page, () => {
    const scene = document.querySelector("ms-scene-view");
    const avatar = document.querySelector("ms-avatar");
    return scene?.diagnostics().state === "ready"
      && avatar?.getAttribute("data-render-state") === "ready"
      && document.querySelectorAll("ms-map-batch, ms-map-back").length > 0;
  }, "field scene ready");
  const pixels = await page.evaluate(() => {
    const sample = (element) => {
      const canvas = element?.shadowRoot?.querySelector("canvas");
      if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
      const ctx = canvas.getContext("2d");
      const x = Math.min(4, canvas.width - 1);
      const y = Math.min(4, canvas.height - 1);
      const d = ctx.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2], d[3]];
    };
    const canvases = [...document.querySelectorAll("ms-map-batch, ms-map-back, ms-avatar")]
      .map((element) => element.shadowRoot?.querySelector("canvas"))
      .filter((canvas) => canvas && canvas.width > 0 && canvas.height > 0);
    const pixelArea = canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0);
    return {
      avatar: sample(document.querySelector("ms-avatar")),
      pixelArea,
      canvasCount: canvases.length,
    };
  });
  assert.ok(pixels.canvasCount > 0);
  assert.ok(pixels.pixelArea > 0, "field scene should allocate finite local canvas pixels");
  assert.ok(Array.isArray(pixels.avatar), "ms-avatar should commit non-empty canvas pixels");
  assert.ok(pixels.avatar[3] > 0, "ms-avatar pixels should be visible");
  assert.deepEqual(page.__pageErrors, []);
  assert.deepEqual(await page.evaluate(() => window.__presentationFailures), []);
});

function minimalStandaloneEvidenceTree(fullRoot) {
  const order = ["ms-map-back", "ms-map-batch", "ms-map-object", "ms-world-item", "ms-portal-visual"];
  const children = [];
  for (const tag of order) {
    const child = fullRoot.children.find((unit) => unit.tag === tag);
    if (child) children.push(child);
  }
  const root = structuredClone(fullRoot);
  root.children = children.map((child, index) => ({
    ...child,
    attrs: Object.freeze({ ...child.attrs, "stack-rank": String(index + 1) }),
  }));
  assert.equal(validateFieldTree(root).ok, true);
  return root;
}

test("standalone map objects and portal visuals paint first-frame pixels in DOM stack-rank order", { timeout: 120_000 }, async (t) => {
  const projection = await buildFieldProjection({
    gameRoot: repoRoot,
    paintUnitCap: 298,
    viewport: { width: 96, height: 96 },
  });
  const tree = minimalStandaloneEvidenceTree(projection.root);
  const index = await loadResourceIndex(tree, repoRoot, scriptBytes);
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
  });
  await page.evaluate((opened) => window.__open(opened), tree);
  await waitFor(page, () => {
    const scene = document.querySelector("ms-scene-view");
    const objects = [...document.querySelectorAll("ms-map-object, ms-portal-visual")];
    return scene?.diagnostics().state === "ready"
      && objects.length > 0
      && objects.every((element) => element.diagnostics().state === "ready");
  }, "standalone units ready", 20_000);
  const evidence = await page.evaluate(() => {
    const scene = document.querySelector("ms-scene-view");
    const childTags = [...scene.children].map((node) => node.localName);
    const ranks = [...scene.children].map((node) => Number(node.getAttribute("stack-rank")));
    const sampleOpaque = (element) => {
      const canvas = element.shadowRoot?.querySelector("canvas");
      if (!canvas || canvas.width === 0 || canvas.height === 0) return 0;
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) count += 1;
      return count;
    };
    const standalone = [...document.querySelectorAll("ms-map-object, ms-portal-visual")];
    return {
      childTags: childTags.slice(0, 12),
      ranks,
      objectCount: document.querySelectorAll("ms-map-object").length,
      portalCount: document.querySelectorAll("ms-portal-visual").length,
      opaquePixels: standalone.map((element) => sampleOpaque(element)),
    };
  });
  assert.ok(evidence.objectCount > 0);
  assert.ok(evidence.portalCount > 0);
  assert.ok(evidence.opaquePixels.every((count) => count > 0), "standalone canvases must commit nontransparent pixels");
  for (let index = 1; index < evidence.ranks.length; index += 1) {
    assert.ok(evidence.ranks[index] > evidence.ranks[index - 1], "stack-rank must increase with DOM child order");
  }
});

test("initial standalone resource failure stays hidden with an empty canvas", { timeout: 120_000 }, async (t) => {
  const projection = await buildFieldProjection({
    gameRoot: repoRoot,
    paintUnitCap: 90,
    viewport: { width: 96, height: 96 },
  });
  const root = structuredClone(projection.root);
  const standalone = root.children.find((child) => child.tag === "ms-map-object" || child.tag === "ms-portal-visual");
  assert.ok(standalone, "projection must include a standalone paint unit");
  const frameImage = standalone.data?.phase === "sequence"
    ? standalone.data.frames[0].image
    : standalone.tag === "ms-map-object" || standalone.data?.phase === "loop"
      ? standalone.data.frames[0].image
      : standalone.data.image;
  frameImage.resource.key = "missing/frame";
  frameImage.resource.contentVersion = `sha256:${"0".repeat(64)}`;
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
  });
  await page.evaluate((tree) => window.__open(tree), root);
  await waitFor(page, () => {
    const target = [...document.querySelectorAll("ms-map-object, ms-portal-visual")]
      .find((element) => element.diagnostics().state === "failed");
    return target?.shadowRoot?.querySelector("canvas")?.width === 0;
  }, "failed standalone unit cleared");
  const proof = await page.evaluate(() => {
    const target = [...document.querySelectorAll("ms-map-object, ms-portal-visual")]
      .find((element) => element.diagnostics().state === "failed");
    const canvas = target?.shadowRoot?.querySelector("canvas");
    return {
      state: target?.diagnostics().state ?? null,
      width: canvas?.width ?? 0,
      visible: getComputedStyle(target).visibility,
    };
  });
  assert.equal(proof.state, "failed");
  assert.equal(proof.width, 0);
  assert.equal(proof.visible, "hidden");
});

test("failed standalone replacement keeps last-good pixels, geometry, and paint count", { timeout: 120_000 }, async (t) => {
  const projection = await buildFieldProjection({
    gameRoot: repoRoot,
    paintUnitCap: 298,
    viewport: { width: 96, height: 96 },
  });
  const goodTree = minimalStandaloneEvidenceTree(projection.root);
  const index = await loadResourceIndex(goodTree, repoRoot, scriptBytes);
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
  });
  await page.evaluate((opened) => window.__open(opened), goodTree);
  await waitFor(page, () => {
    const target = document.querySelector("ms-map-object");
    return target?.diagnostics().state === "ready" && target.shadowRoot?.querySelector("canvas")?.width > 0;
  }, "map object ready", 20_000);
  const before = await page.evaluate(() => {
    const target = document.querySelector("ms-map-object");
    const canvas = target.shadowRoot.querySelector("canvas");
    const style = getComputedStyle(target);
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque += 1;
    return {
      paintCommits: target.diagnostics().paintCommits,
      width: canvas.width,
      height: canvas.height,
      opaque,
      left: style.left,
      top: style.top,
      hostWidth: style.width,
      hostHeight: style.height,
    };
  });
  const objectNode = goodTree.children.find((child) => child.tag === "ms-map-object");
  const badData = structuredClone(objectNode.data);
  badData.frames[0].image.resource.key = "missing/frame";
  badData.frames[0].image.resource.contentVersion = `sha256:${"0".repeat(64)}`;
  await page.evaluate(({ key, data }) => window.__update([{ op: "update", key, data: { set: data } }]), {
    key: objectNode.key,
    data: badData,
  });
  await waitFor(page, () => document.querySelector("ms-map-object")?.diagnostics().state === "failed", "replacement failed");
  const after = await page.evaluate(() => {
    const target = document.querySelector("ms-map-object");
    const canvas = target.shadowRoot.querySelector("canvas");
    const style = getComputedStyle(target);
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque += 1;
    return {
      state: target.diagnostics().state,
      paintCommits: target.diagnostics().paintCommits,
      width: canvas.width,
      height: canvas.height,
      opaque,
      left: style.left,
      top: style.top,
      hostWidth: style.width,
      hostHeight: style.height,
    };
  });
  assert.equal(after.state, "failed");
  assert.equal(after.paintCommits, before.paintCommits);
  assert.equal(after.width, before.width);
  assert.equal(after.height, before.height);
  assert.equal(after.opaque, before.opaque);
  assert.equal(after.left, before.left);
  assert.equal(after.top, before.top);
  assert.equal(after.hostWidth, before.hostWidth);
  assert.equal(after.hostHeight, before.hostHeight);
});

test("Obj flow camera attrs retain decoded frames and static paint commits", { timeout: 120_000 }, async (t) => {
  const { plan } = await buildCanonicalAdventureFieldPlanContent({
    gameRoot: repoRoot,
    mapId: "230030200",
  });
  const tree = structuredClone(plan.root);
  const flowObjects = tree.children.filter(
    (child) => child.tag === "ms-map-object" && child.data?.source?.flow === 1,
  );
  assert.equal(flowObjects.length, 11);
  flowObjects.forEach((object, index) => { object.attrs["stack-rank"] = String(index + 1); });
  tree.children = flowObjects;
  assert.equal(validateFieldTree(tree).ok, true);
  const flowObject = flowObjects[0];

  const index = await loadResourceIndex(tree, repoRoot, scriptBytes);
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
    viewport: { width: 1000, height: 700 },
  });
  await page.evaluate((opened) => window.__open(opened), tree);
  await waitFor(page, () => {
    const objects = [...document.querySelectorAll("ms-map-object")];
    return objects.length === 11
      && objects.every((object) => object.diagnostics().state === "ready")
      && window.__resourceActive === 0;
  }, "Obj flow hosts ready", 30_000);
  const fishCanvasWidths = await page.evaluate(() => [...document.querySelectorAll("ms-map-object")]
    .map((host) => host.shadowRoot?.querySelector("canvas")?.width ?? 0));
  assert.equal(fishCanvasWidths.length, 11);
  assert.ok(fishCanvasWidths.every((width) => width > 0 && width < 200),
    `flow fish must stay on their own sprite, got ${fishCanvasWidths.join(",")}`);
  assert.ok(server.metrics.maxConcurrentContentReads <= RESOURCE_READ_CONCURRENCY);
  t.diagnostic(`Obj flow max concurrent Content reads ${server.metrics.maxConcurrentContentReads}/${RESOURCE_READ_CONCURRENCY}`);
  const before = await page.evaluate(() => document.querySelector("ms-map-object").diagnostics());
  const beforeLeft = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector("ms-map-object")).left));
  const nextWorldX = Number(flowObject.attrs["world-x"]) + 25;
  await page.evaluate(({ key, worldX }) => window.__update([{
    op: "update",
    key,
    attrs: { set: { "world-x": String(worldX) } },
  }]), { key: flowObject.key, worldX: nextWorldX });
  await waitFor(page, (expected) => getComputedStyle(document.querySelector("ms-map-object")).left === `${expected}px`, "Obj flow moved", 20_000, beforeLeft + 25);
  const after = await page.evaluate(() => document.querySelector("ms-map-object").diagnostics());
  assert.equal(after.state, "ready");
  assert.equal(after.resourceReads, before.resourceReads, "camera-only attrs must not reload Obj frames");
  assert.equal(after.paintCommits, before.paintCommits, "camera-only attrs must not repaint Obj pixels");
  assert.ok(after.animationPaints >= before.animationPaints);
  assert.deepEqual(page.__pageErrors, []);
});

test("retiring Obj flow releases leases and closes idle bitmaps when retention is disabled", { timeout: 120_000 }, async (t) => {
  const { plan } = await buildCanonicalAdventureFieldPlanContent({
    gameRoot: repoRoot,
    mapId: "230030200",
  });
  const tree = structuredClone(plan.root);
  const flowObject = tree.children.find(
    (child) => child.tag === "ms-map-object" && child.data?.source?.flow === 1,
  );
  assert.ok(flowObject?.data.frames.length > 1);
  flowObject.attrs["stack-rank"] = "1";
  tree.children = [flowObject];
  const index = await loadResourceIndex(tree, repoRoot, scriptBytes);
  const delayed = flowObject.data.frames[1].image.resource;
  const resourceDelayMs = new Map([[`${delayed.namespace}\0${delayed.key}`, 5_000]]);
  const server = await startFieldServer({ index, scriptBytes, resourceDelayMs });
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
    viewport: { width: 1000, height: 700 },
  });
  await page.evaluate(() => {
    window.__bitmapCloses = 0;
    const close = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function trackedClose() {
      window.__bitmapCloses += 1;
      return close.call(this);
    };
  });
  await page.evaluate((opened) => window.__open(opened), tree);
  await waitFor(page, () => window.__resourceCalls.length >= 2, "second Obj frame read started", 20_000);
  await page.evaluate(() => {
    const client = document.querySelector("ms-map-object")._context.resources;
    const service = globalThis[Symbol.for("adventure-island.render-resources.v1")].clients.get(client);
    service.configure({ idleTtlMs: 0 });
    window.__retiredResourceService = service;
  });
  await page.evaluate(() => window.__replace([]));
  await waitFor(page, () => (
    document.querySelector("ms-map-object") === null
      && window.__resourceActive === 0
      && window.__bitmapCloses >= 1
      && window.__retiredResourceService.diagnostics().refs === 0
      && window.__retiredResourceService.diagnostics().bytes === 0
  ), "retired Obj stale bitmap closed", 20_000);
  assert.deepEqual(page.__pageErrors, []);
});

test("M7.6 relayout during Content load cannot restore stale viewport geometry", { timeout: 90_000 }, async (t) => {
  const { plan } = await buildCanonicalAdventureFieldPlanContent({
    gameRoot: repoRoot,
    mapId: "230030200",
  });
  const tree = structuredClone(plan.root);
  const tiledBacks = tree.children.filter((child) => child.tag === "ms-map-back" && child.data?.layout?.tileHorizontal);
  const back = tiledBacks[0];
  const otherBack = tiledBacks[1];
  const single = tree.children.find(child => child.tag === "ms-map-back" && child.data.source.type === 0);
  assert.ok(back?.data?.draw);
  assert.ok(otherBack);
  assert.equal(single.data.mode, "local-animation");
  tree.children = [back, otherBack, single];
  tree.children.forEach((child, index) => {
    child.attrs["stack-rank"] = String(index + 1);
  });
  const index = await loadResourceIndex(tree, repoRoot, scriptBytes);
  const delayedRefs = [];
  walkResources(tree, delayedRefs);
  const resourceDelayMs = new Map(delayedRefs.map((ref) => [`${ref.namespace}\0${ref.key}`, 750]));
  const server = await startFieldServer({ index, scriptBytes, resourceDelayMs });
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
    viewport: { width: 1000, height: 700 },
  });
  await page.evaluate((opened) => window.__open(opened), tree);
  await waitFor(page, () => (
    document.querySelectorAll("ms-map-back, ms-map-object").length === 3
      && window.__resourceActive > 0
  ), "M7.6 delayed Content reads start", 20_000);
  const camera = {
    cameraX: Number(tree.attrs["camera-x"]),
    cameraY: Number(tree.attrs["camera-y"]),
  };
  const relayout = projectViewportRelayoutUpdates(tree.children, { width: 800, height: 600 }, camera);
  await page.evaluate((ops) => window.__update(ops), relayout.map((node) => ({ op: "update", ...node })));
  await page.setViewportSize({ width: 800, height: 600 });
  await waitFor(page, () => (
    [...document.querySelectorAll("ms-map-back, ms-map-object")]
      .every((host) => host.diagnostics().state === "ready")
      && window.__resourceActive === 0
  ), "M7.6 delayed hosts ready at latest viewport", 60_000);
  const latestGeometry = await page.evaluate(() => [...document.querySelectorAll("ms-map-back, ms-map-object")]
    .map((host) => ({
      tag: host.localName,
      hostWidth: getComputedStyle(host).width,
      canvasWidth: host.shadowRoot.querySelector("canvas").style.width,
    })));
  const fittedWidth = (layout) => {
    const chosen = chooseBackCanvas(layout, layout.canvasWidth, layout.canvasHeight, 1);
    return `${chosen.w}px`;
  };
  assert.deepEqual(latestGeometry, tree.children.map((child) => {
    const patch = relayout.find((node) => node.key === child.key);
    const layout = patch?.data?.set?.layout ?? child.data.layout;
    return {
      tag: "ms-map-back",
      hostWidth: `${layout.canvasWidth}px`,
      canvasWidth: fittedWidth(layout),
    };
  }));

  // A second resize moves the untiled host without clearing its bitmap or
  // restarting the animation that finished loading during the first resize.
  const first = relayout.find(patch => patch.key === single.key);
  const live = {...single, attrs: {...single.attrs, ...first.attrs.set}, data: {...single.data, ...first.data.set}};
  const mobile = {width: 829, height: 481};
  const [patch] = projectViewportRelayoutUpdates([live], mobile, camera);
  await page.setViewportSize(mobile);
  const result = await page.evaluate(async update => {
    const host = document.querySelectorAll("ms-map-back")[2];
    const canvas = host.shadowRoot.querySelector("canvas");
    const start = host._presentationStart;
    const reads = host.diagnostics().resourceReads;
    let resets = 0;
    const observer = new MutationObserver(records => { resets += records.length; });
    observer.observe(canvas, {attributes: true, attributeFilter: ["width", "height"]});
    const before = host._validated.layout.viewportHeight;
    window.__update([{op: "update", ...update}]);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    observer.disconnect();
    const rect = host.getBoundingClientRect();
    return {before, after: host._validated.layout.viewportHeight, x: rect.x, y: rect.y,
      retained: host._presentationStart === start && host.shadowRoot.querySelector("canvas") === canvas,
      reads: host.diagnostics().resourceReads - reads, resets};
  }, patch);
  assert.deepEqual(result, {before: 600, after: 481,
    x: Number(patch.attrs.set["view-x"]) - camera.cameraX, y: Number(patch.attrs.set["view-y"]) - camera.cameraY,
    retained: true, reads: 0, resets: 0});

  const beforeDrawChange = await page.evaluate(() => document.querySelector("ms-map-back").diagnostics());
  const nextDraw = structuredClone(back.data.draw);
  nextDraw.opacity = nextDraw.opacity === 255 ? 254 : nextDraw.opacity + 1;
  await page.evaluate(({ key, draw }) => window.__update([{
    op: "update",
    key,
    data: { set: { draw } },
  }]), { key: back.key, draw: nextDraw });
  await waitFor(page, (before) => {
    const diagnostics = document.querySelector("ms-map-back")?.diagnostics();
    return diagnostics?.state === "ready"
      && diagnostics.resourceReads === before.resourceReads + 1
      && diagnostics.paintCommits === before.paintCommits + 1;
  }, "Back draw change invalidates its content signature", 20_000, beforeDrawChange);
  assert.deepEqual(page.__pageErrors, []);
});

test("M7.6 viewport relayout retains decoded Content and bounded animation clocks", { timeout: 180_000 }, async (t) => {
  const { plan } = await buildCanonicalAdventureFieldPlanContent({
    gameRoot: repoRoot,
    mapId: "230030200",
  });
  const tree = structuredClone(plan.root);
  const relayoutHosts = tree.children.filter((child) => (
    (child.tag === "ms-map-back" && child.data?.layout?.tileHorizontal)
    || (child.tag === "ms-map-object" && child.data?.source?.flow === 1)
  ));
  assert.equal(relayoutHosts.filter((child) => child.tag === "ms-map-back").length, 21);
  assert.equal(relayoutHosts.filter((child) => child.data?.source?.flow === 1).length, 11);
  relayoutHosts.forEach((child, index) => {
    child.attrs["stack-rank"] = String(index + 1);
  });
  tree.children = relayoutHosts;
  const index = await loadResourceIndex(tree, repoRoot, scriptBytes);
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
    viewport: { width: 1000, height: 700 },
  });
  await page.evaluate((opened) => window.__open(opened), tree);
  await waitFor(page, () => (
    document.querySelectorAll("ms-map-back, ms-map-object").length === 32
      && [...document.querySelectorAll("ms-map-back, ms-map-object")]
        .every((host) => host.diagnostics().state === "ready")
      && window.__resourceActive === 0
  ), "water relayout hosts ready", 90_000);
  await page.evaluate(() => { window.__settledReads = null; });
  await waitFor(page, () => {
    const reads = [...document.querySelectorAll("ms-map-back, ms-map-object")]
      .reduce((sum, host) => sum + host.diagnostics().resourceReads, 0);
    if (window.__settledReads === reads && window.__resourceActive === 0) return true;
    window.__settledReads = reads;
    return false;
  }, "Obj multi-frame reads settle", 60_000);
  const afterReady = await page.evaluate(() => {
    const hosts = [...document.querySelectorAll("ms-map-back, ms-map-object")];
    const canvases = hosts.map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
    // Legacy anchor-only animations resize to the current frame. Compare a
    // stable peak-frame proxy across arbitrary animation phases; actual live
    // Canvas totals remain checked separately on every relayout above.
    window.__relayoutCanvasProxy = (items) => items.reduce((sum, host) => {
      const canvas = host.shadowRoot?.querySelector("canvas"), frames = host._validated?.frames;
      const pixels = canvas ? canvas.width * canvas.height : 0;
      return sum + (host.localName === "ms-map-object" && !host._validated?.layout && frames?.length
        ? Math.max(...frames.map(f => f.image.source.w * f.image.source.h)) : pixels);
    }, 0);
    const domNodes = document.getElementsByTagName("*").length;
    return {
      resourceReads: hosts.reduce((sum, host) => sum + host.diagnostics().resourceReads, 0),
      paintCommits: hosts.reduce((sum, host) => sum + host.diagnostics().paintCommits, 0),
      backAnims: hosts.filter((host) => host.localName === "ms-map-back")
        .map((host) => host.diagnostics().animationPaints ?? 0),
      objAnims: hosts.filter((host) => host.localName === "ms-map-object")
        .map((host) => host.diagnostics().animationPaints ?? 0),
      domNodes,
      heapProxy: domNodes + window.__relayoutCanvasProxy(hosts) / 1_000,
    };
  });
  let liveChildren = tree.children;
  const camera = {
    cameraX: Number(tree.attrs["camera-x"]),
    cameraY: Number(tree.attrs["camera-y"]),
  };
  const cycles = [
    { width: 800, height: 600 },
    { width: 1000, height: 700 },
    { width: 800, height: 600 },
    { width: 1000, height: 700 },
    { width: 800, height: 600 },
    { width: 1000, height: 700 },
  ];
  let maxEventLoopLagMs = 0;
  for (const size of cycles) {
    const readsBeforeCycle = await page.evaluate(() => [...document.querySelectorAll("ms-map-back, ms-map-object")]
      .reduce((sum, host) => sum + host.diagnostics().resourceReads, 0));
    const relayout = projectViewportRelayoutUpdates(liveChildren, size, camera);
    const ops = relayout.map((node) => ({ op: "update", ...node }));
    await page.evaluate((patchOps) => window.__update(patchOps), ops);
    for (const node of relayout) {
      if (!node.data?.set?.layout) continue;
      const index = liveChildren.findIndex((child) => child.key === node.key);
      if (index < 0) continue;
      const child = liveChildren[index];
      liveChildren[index] = Object.freeze({
        ...child,
        data: Object.freeze({ ...child.data, layout: node.data.set.layout }),
      });
    }
    await page.setViewportSize(size);
    await page.waitForTimeout(80);
    const eventLoopLagMs = await page.evaluate(() => new Promise((resolve) => {
      const started = performance.now();
      setTimeout(() => resolve(performance.now() - started), 0);
    }));
    maxEventLoopLagMs = Math.max(maxEventLoopLagMs, eventLoopLagMs);
    const snap = await page.evaluate((expectedWidth) => {
      const backs = [...document.querySelectorAll("ms-map-back")]
        .filter((host) => Number(getComputedStyle(host).width.replace("px", "")) === expectedWidth);
      const flows = [...document.querySelectorAll("ms-map-object")]
        .filter((host) => Number(getComputedStyle(host).width.replace("px", "")) === expectedWidth);
      const canvases = [...document.querySelectorAll("ms-map-back, ms-map-object")]
        .map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
      return {
        backs: backs.length,
        flows: flows.length,
        backsReady: backs.every((host) => host.diagnostics().state === "ready"),
        flowsReady: flows.every((host) => host.diagnostics().state === "ready"),
        totalPixels: canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height, 0),
      };
    }, size.width);
    assert.ok(snap.backsReady && snap.flowsReady);
    assert.equal(snap.backs, 21);
    assert.equal(snap.flows, 0);
    assert.ok(snap.totalPixels <= M7_PORTAL_BUDGETS.maxWaterMapTotalCanvasPixels);
    await waitFor(page, () => window.__resourceActive === 0, "relayout cycle quiesced", 10_000);
    const readsAfterCycle = await page.evaluate(() => [...document.querySelectorAll("ms-map-back, ms-map-object")]
      .reduce((sum, host) => sum + host.diagnostics().resourceReads, 0));
    assert.equal(readsAfterCycle, readsBeforeCycle,
      "each Back/Obj relayout cycle must retain decoded Content without extra reads");
  }
  await waitFor(page, (before) => {
    const backs = [...document.querySelectorAll("ms-map-back")]
      .map((host) => host.diagnostics().animationPaints ?? 0);
    const objects = [...document.querySelectorAll("ms-map-object")]
      .map((host) => host.diagnostics().animationPaints ?? 0);
    return backs.some((count, index) => count > before.backAnims[index])
      && objects.some((count, index) => count > before.objAnims[index]);
  }, "Back and Obj animation clocks advance after relayout", 10_000, afterReady);
  const afterSoak = await page.evaluate(() => {
    const hosts = [...document.querySelectorAll("ms-map-back, ms-map-object")];
    const canvases = hosts.map((host) => host.shadowRoot?.querySelector("canvas")).filter(Boolean);
    const domNodes = document.getElementsByTagName("*").length;
    return {
      resourceReads: hosts.reduce((sum, host) => sum + host.diagnostics().resourceReads, 0),
      paintCommits: hosts.reduce((sum, host) => sum + host.diagnostics().paintCommits, 0),
      backAnims: hosts.filter((host) => host.localName === "ms-map-back")
        .map((host) => host.diagnostics().animationPaints ?? 0),
      objAnims: hosts.filter((host) => host.localName === "ms-map-object")
        .map((host) => host.diagnostics().animationPaints ?? 0),
      domNodes,
      heapProxy: domNodes + window.__relayoutCanvasProxy(hosts) / 1_000,
    };
  });
  assert.equal(afterSoak.resourceReads, afterReady.resourceReads,
    "viewport relayout must not re-read decoded Content after soak");
  assert.ok(afterSoak.domNodes <= M7_6_VIEWPORT_BUDGETS.maxDomNodeCount);
  assert.ok(afterSoak.heapProxy <= M7_6_VIEWPORT_BUDGETS.maxHeapDomProxyScore);
  assert.ok(Math.abs(afterSoak.heapProxy - afterReady.heapProxy) <= M7_6_VIEWPORT_BUDGETS.maxHeapDomProxyDelta,
    `heap proxy before=${afterReady.heapProxy} after=${afterSoak.heapProxy}`);
  assert.ok(
    afterSoak.paintCommits - afterReady.paintCommits
      <= M7_6_VIEWPORT_BUDGETS.maxWaterMapRelayoutPaintCommitsDelta,
  );
  assert.ok(maxEventLoopLagMs <= M7_6_VIEWPORT_BUDGETS.maxEventLoopLagProxyMs);
  assert.ok(
    afterSoak.backAnims.some((count, index) => count > afterReady.backAnims[index]),
    "a dynamic Back clock must continue advancing across relayout",
  );
  assert.ok(
    afterSoak.objAnims.some((count, index) => count > afterReady.objAnims[index]),
    "a dynamic Obj clock must continue advancing across relayout",
  );
  await page.evaluate(() => {
    window.__retiredRelayoutHosts = [...document.querySelectorAll("ms-map-back, ms-map-object")];
    window.__replace([]);
  });
  await waitFor(page, () => window.__retiredRelayoutHosts.every((host) => (
    !host.isConnected && host.shadowRoot?.querySelector("canvas")?.width === 0
  )), "relayout hosts retire and release canvases", 20_000);
  const detachedCanvasDelta = await page.evaluate(() => window.__retiredRelayoutHosts
    .filter((host) => host.shadowRoot?.querySelector("canvas")?.width > 0).length);
  assert.ok(detachedCanvasDelta <= M7_6_VIEWPORT_BUDGETS.maxDetachedCanvasDelta);
  t.diagnostic(`M7.6 soak cycles ${cycles.length}; retained Content reads ${afterSoak.resourceReads}; paint commits delta ${afterSoak.paintCommits - afterReady.paintCommits}; event-loop lag proxy ${maxEventLoopLagMs.toFixed(1)} ms`);
  assert.deepEqual(page.__pageErrors, []);
});

test("M7.7 animated Back loops without further Content reads after frame closure", { timeout: 90_000 }, async (t) => {
  const projection = await buildFieldProjection({
    mapId: "230030200",
    gameRoot: repoRoot,
    viewport: { width: 96, height: 96 },
  });
  const back = projection.root.children.find((child) => (
    child.tag === "ms-map-back"
    && child.data?.mode === "local-animation"
    && child.data.frames.length > 1
    && child.data.frames.some((frame) => Number(frame.delay) > 0)
    && child.data.frames.reduce((sum, frame) => sum + (Number(frame.delay) || 0), 0) <= 2_000
  ));
  assert.ok(back);
  const isolatedBack = { ...back, attrs: { ...back.attrs, "stack-rank": "1" } };
  const tree = { ...projection.root, children: [isolatedBack] };
  assert.equal(validateFieldTree(tree).ok, true);
  const index = await loadResourceIndex(tree, repoRoot, scriptBytes);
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
  });
  const readyStarted = performance.now();
  await page.evaluate((root) => window.__open(root), tree);
  await waitFor(page, () => {
    const host = document.querySelector("ms-map-back");
    return host?.diagnostics?.().state === "ready" && (host.diagnostics().animationPaints ?? 0) > 0;
  }, "animated Back host reaches ready and paints", 30_000);
  const readyMs = performance.now() - readyStarted;
  assert.ok(readyMs <= M7_7_BACK_ANIM_BUDGETS.maxWaterMapBrowserReadyMs);
  const afterReady = await page.evaluate(() => {
    const host = document.querySelector("ms-map-back");
    const canvas = host.shadowRoot.querySelector("canvas");
    const style = getComputedStyle(host);
    return {
      resourceReads: host.diagnostics().resourceReads,
      animationPaints: host.diagnostics().animationPaints ?? 0,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      hostLeft: style.left,
      hostTop: style.top,
      hostWidth: style.width,
      hostHeight: style.height,
    };
  });
  assert.ok(afterReady.animationPaints > 0);
  assert.equal(afterReady.resourceReads, back.data.frames.length);
  assert.ok(afterReady.resourceReads <= M7_7_BACK_ANIM_BUDGETS.maxWaterMapBackAnimFrameResources);
  await page.evaluate((target) => { window.__m77AnimationPaintTarget = target; }, afterReady.animationPaints + 2);
  await waitFor(page, () => (
    document.querySelector("ms-map-back")?.diagnostics().animationPaints >= window.__m77AnimationPaintTarget
  ), "animated Back keeps painting", 5_000);
  const afterLoop = await page.evaluate(() => {
    const host = document.querySelector("ms-map-back");
    const canvas = host.shadowRoot.querySelector("canvas");
    const style = getComputedStyle(host);
    return {
      ...host.diagnostics(),
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      hostLeft: style.left,
      hostTop: style.top,
      hostWidth: style.width,
      hostHeight: style.height,
    };
  });
  assert.equal(afterLoop.resourceReads, afterReady.resourceReads);
  assert.ok(afterLoop.animationPaints > afterReady.animationPaints);
  assert.deepEqual(
    [afterLoop.canvasWidth, afterLoop.canvasHeight, afterLoop.hostLeft, afterLoop.hostTop, afterLoop.hostWidth, afterLoop.hostHeight],
    [afterReady.canvasWidth, afterReady.canvasHeight, afterReady.hostLeft, afterReady.hostTop, afterReady.hostWidth, afterReady.hostHeight],
    "Back frame changes must retain one stable local Canvas and host box",
  );
  const maxActive = await page.evaluate(() => window.__resourceMaxActive);
  assert.ok(maxActive <= M7_7_BACK_ANIM_BUDGETS.maxContentReadConcurrency);
  t.diagnostic(`M7.7 isolated Back ready ${readyMs.toFixed(1)}ms; Content concurrency ${maxActive}/${M7_7_BACK_ANIM_BUDGETS.maxContentReadConcurrency}`);
  assert.deepEqual(page.__pageErrors, []);
});

test("M7.7 retire during later-frame Back load cannot commit stale bitmaps", { timeout: 60_000 }, async (t) => {
  const projection = await buildFieldProjection({
    mapId: "230030200",
    gameRoot: repoRoot,
    viewport: { width: 96, height: 96 },
  });
  const back = projection.root.children.find((child) => child.tag === "ms-map-back" && child.data?.frames?.length > 1);
  assert.ok(back);
  const isolatedBack = { ...back, attrs: { ...back.attrs, "stack-rank": "1" } };
  const tree = { ...projection.root, children: [isolatedBack] };
  assert.equal(validateFieldTree(tree).ok, true);
  const index = await loadResourceIndex(tree, repoRoot, scriptBytes);
  const delayed = back.data.frames[1].image.resource;
  const resourceDelayMs = delayed
    ? new Map([[`${delayed.namespace}\0${delayed.key}`, 5_000]])
    : new Map();
  const server = await startFieldServer({ index, scriptBytes, resourceDelayMs });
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
  });
  await page.evaluate((root) => window.__open(root), tree);
  await waitFor(page, () => document.querySelector("ms-map-back")?.diagnostics()?.resourceReads >= 2,
    "M7.7 later-frame Back load starts", 5_000);
  const emptyTree = { ...tree, key: "scene:m77-empty", children: [] };
  await page.evaluate((root) => {
    window.__retiredBack = document.querySelector("ms-map-back");
    window.__replace(root);
  }, emptyTree);
  await waitFor(page, () => (
    !window.__retiredBack?.isConnected
    && window.__retiredBack?.shadowRoot?.querySelector("canvas")?.width === 0
  ), "retired Back drops canvas", 30_000);
  assert.deepEqual(page.__pageErrors, []);
});

test("M7.7 failed animated Back replacement retains last-good pixels", { timeout: 60_000 }, async (t) => {
  const projection = await buildFieldProjection({
    mapId: "230030200",
    gameRoot: repoRoot,
    viewport: { width: 96, height: 96 },
  });
  const back = projection.root.children.find((child) => child.tag === "ms-map-back" && child.data?.frames?.length > 1);
  assert.ok(back);
  const isolatedBack = { ...back, attrs: { ...back.attrs, "stack-rank": "1" } };
  const tree = { ...projection.root, children: [isolatedBack] };
  assert.equal(validateFieldTree(tree).ok, true);
  const index = await loadResourceIndex(tree, repoRoot, scriptBytes);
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
  });
  await page.evaluate((root) => window.__open(root), tree);
  await waitFor(page, () => document.querySelector("ms-map-back")?.diagnostics()?.state === "ready",
    "M7.7 Back initial paint reaches ready", 30_000);
  const before = await page.evaluate(() => {
    const host = document.querySelector("ms-map-back");
    const canvas = host.shadowRoot.querySelector("canvas");
    return {
      paintCommits: host.diagnostics().paintCommits,
      width: canvas.width,
      height: canvas.height,
      visibility: getComputedStyle(host).visibility,
    };
  });
  const brokenTree = structuredClone(tree);
  brokenTree.children[0].data.frames[1].image.resource.key += "-missing";
  assert.equal(validateFieldTree(brokenTree).ok, true);
  await page.evaluate((root) => window.__replace(root), brokenTree);
  await waitFor(page, () => document.querySelector("ms-map-back")?.diagnostics()?.state === "failed",
    "M7.7 Back replacement reports missing later frame", 30_000);
  const afterFailure = await page.evaluate(() => {
    const host = document.querySelector("ms-map-back");
    const canvas = host.shadowRoot.querySelector("canvas");
    return {
      ...host.diagnostics(),
      width: canvas.width,
      height: canvas.height,
      visibility: getComputedStyle(host).visibility,
    };
  });
  assert.equal(afterFailure.code, "RESOURCE_MISSING");
  assert.equal(afterFailure.paintCommits, before.paintCommits);
  assert.deepEqual(
    [afterFailure.width, afterFailure.height, afterFailure.visibility],
    [before.width, before.height, before.visibility],
  );
  assert.ok(afterFailure.width > 0 && afterFailure.height > 0);
  assert.deepEqual(page.__pageErrors, []);
});

test("a reused object canvas clears both margins and mirrors the smaller pose at its own edge", async t => {
  const page = await chromium.newPage({ deviceScaleFactor: 2 });
  t.after(() => page.close());
  await page.addScriptTag({ content: scriptBytes.toString("utf8") });
  const samples = await page.evaluate(() => {
    const object = document.createElement("ms-map-object");
    const frames = [[12, 10], [10, 9]].map(([w, h], index) => ({
      delay: 100, draw: { flip: index === 1, origin: [0, 0] },
      image: { source: { x: 0, y: 0, w, h } },
    }));
    object._validated = { mode: "local-animation", frames };
    object._box = { worldX: 0, worldY: 0 };
    object._frameBitmaps = frames.map(({ image: { source } }, index) => {
      const sprite = document.createElement("canvas");
      sprite.width = source.w;
      sprite.height = source.h;
      const ctx = sprite.getContext("2d");
      ctx.fillStyle = index ? "#00ff00" : "#ff0000";
      ctx.fillRect(0, 0, index ? 1 : source.w, source.h);
      return sprite;
    });
    const canvas = object.shadowRoot.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    return [0, 1, 0].map(index => {
      object._displayFrame = index;
      object._redrawFrame();
      const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
      return [canvas.width, canvas.height, pixel(0, 0), pixel(19, 17), pixel(20, 17), pixel(19, 18)];
    });
  });
  const red = [255, 0, 0, 255], green = [0, 255, 0, 255], clear = [0, 0, 0, 0];
  const full = [24, 20, red, red, red, red];
  assert.deepEqual(samples, [full, [24, 20, clear, green, clear, clear], full]);
});

test("DPR 4 animation preserves the last source pixel when switching between native and fallback canvases", async t => {
  const page = await chromium.newPage({ deviceScaleFactor: 4 });
  t.after(() => page.close());
  await page.addScriptTag({ content: scriptBytes.toString("utf8") });
  for (const tag of ["ms-map-back", "ms-map-object", "ms-reactor"]) {
    const samples = await page.evaluate(tag => {
      const host = document.createElement(tag);
      host._box = { worldX: 0, worldY: 0 };
      const frames = [480, 575].map(w => ({
        image: { pageWidth: w, pageHeight: 32, source: { x: 0, y: 0, w, h: 32 } },
      }));
      host._validated = { mode: "local-animation", frames };
      host._frameBitmaps = frames.map(({ image }) => {
        const bitmap = document.createElement("canvas");
        bitmap.width = image.pageWidth;
        bitmap.height = image.pageHeight;
        const ctx = bitmap.getContext("2d");
        ctx.fillStyle = "#ff0000";
        ctx.fillRect(bitmap.width - 1, bitmap.height - 1, 1, 1);
        return bitmap;
      });
      const canvas = host.shadowRoot.querySelector("canvas");
      return [0, 1, 0].map(index => {
        host._displayFrame = index;
        if (tag === "ms-map-back") host._redrawBack();
        else host._redrawFrame();
        const ctx = canvas.getContext("2d");
        const edge = ctx.getImageData(canvas.width - 1, canvas.height - 1, 1, 1).data;
        return [canvas.style.width, canvas.width, canvas.height, ctx.getTransform().a, ...edge];
      });
    }, tag);
    const small = ["480px", 1920, 128, 4, 255, 0, 0, 255];
    assert.deepEqual(samples, [small, ["575px", 575, 32, 1, 255, 0, 0, 255], small], tag);
  }
});

test('crowded scene isolates moving sprites without shifting or reordering the field', async t => {
  const page = await chromium.newPage();
  t.after(() => page.close());
  await page.route('http://localhost/', route => route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}));
  await page.goto('http://localhost/');
  await page.addScriptTag({content:scriptBytes.toString('utf8')});
  const result = await page.evaluate(() => {
    const scene = document.createElement('ms-scene-view');
    scene.setAttribute('camera-x','10');
    scene.setAttribute('camera-y','20');
    scene.setAttribute('visible','true');
    const node = tag => scene.appendChild(document.createElement(tag));
    const item = node('ms-world-item'), flash = node('ms-effect'), number = node('ms-damage-number');
    const terrain = node('ms-map-batch');
    for (const [name,value] of Object.entries({'world-x':'66.5','world-y':'32','stack-rank':'56',visible:'true'})) item.setAttribute(name,value);
    item.receiveRenderData({actorVisualId:'mob',anchor:'origin',presentation:{bodyKey:'mob1',sceneEpoch:1}});
    for (let i=0;i<64;i++) (i ? node('ms-world-item') : item).append(document.createElement('ms-mob'));
    scene.receiveRenderData({mapId:'104040002',pixelSnap:'round'});
    document.body.append(scene);
    const measure = () => {
      const box = item.getBoundingClientRect();
      return [[item,flash,number,terrain].map(e=>getComputedStyle(e).willChange),box.x,box.y,getComputedStyle(item).zIndex];
    };
    const many = measure();
    scene.lastElementChild.remove();
    scene.receiveRenderData({mapId:'104040001',pixelSnap:'round'});
    return [many,measure()];
  });
  assert.deepEqual(result,[
    [['transform','transform','transform','auto'],56.5,12,'56'],
    [['auto','auto','auto','auto'],56.5,12,'56'],
  ]);
});

test('world movement keeps the admitted placement until rank, visibility, data or the attribute set changes', async t => {
  const page = await chromium.newPage();
  t.after(() => page.close());
  // World item tint filters use crypto.randomUUID in a secure context.
  await page.route('http://localhost/', route => route.fulfill({contentType:'text/html', body:'<!doctype html><body></body>'}));
  await page.goto('http://localhost/');
  await page.addScriptTag({content: scriptBytes.toString('utf8')});
  const result = await page.evaluate(async () => {
    const item = document.createElement('ms-world-item');
    const presentation = {sceneEpoch:1,bodyKey:'hero'};
    const data = {actorVisualId:'actor', anchor:'feet', presentation};
    for (const [name, value] of Object.entries({'world-x':'4','world-y':'5','stack-rank':'6',visible:'true'})) {
      item.setAttribute(name, value);
    }
    item.receiveRenderData(data);
    document.body.append(item);
    const sample = async () => {
      await Promise.resolve();
      const style = getComputedStyle(item);
      return [item.diagnostics().state, style.left, style.top, style.zIndex, style.visibility];
    };
    const first = await sample();
    const token = item.acquireBodyVisualLease(null, presentation);
    item.commitBodyVisualLease(token);
    item.releaseBodyVisualLease(token, {canvas: document.createElement('canvas')});
    const handoff = item.shadowRoot.querySelector('canvas');
    const held = !handoff.hidden;
    const attrs = item.getAttributeNames.bind(item);
    let scans = 0;
    item.getAttributeNames = () => { scans++; return attrs(); };
    item.setAttribute('world-x','-1.5');
    item.setAttribute('world-y','9');
    const moved = await sample(), motionScans = scans, cleared = handoff.hidden;
    item.setAttribute('world-x','10');
    item.setAttribute('stack-rank','8');
    item.setAttribute('visible','false');
    const hidden = await sample();
    item.setAttribute('world-y','-0');
    const badPosition = await sample();
    item.setAttribute('world-y','12');
    item.setAttribute('visible','true');
    const restored = await sample();
    item.setAttribute('unknown','x');
    item.setAttribute('world-x','13');
    const badAttrs = await sample();
    item.removeAttribute('unknown');
    item.receiveRenderData(data);
    item.setAttribute('world-x','14');
    item.receiveRenderData({...data, anchor:'unknown'});
    const badData = await sample();
    item.receiveRenderData(data);
    item.remove();
    document.body.append(item);
    return {first, moved, motionScans, held, cleared, hidden, badPosition, restored, badAttrs, badData, reconnected:await sample()};
  });
  assert.deepEqual(result.first, ['ready','4px','5px','6','visible']);
  assert.deepEqual(result.moved, ['ready','-1.5px','9px','6','visible']);
  assert.equal(result.held, true);
  assert.equal(result.cleared, true);
  assert.equal(result.motionScans, 0);
  assert.deepEqual(result.hidden, ['ready','10px','9px','8','hidden']);
  for (const invalid of [result.badPosition, result.badAttrs, result.badData]) {
    assert.equal(invalid[0], 'invalid');
    assert.equal(invalid[4], 'hidden');
  }
  assert.deepEqual(result.restored, ['ready','10px','12px','8','visible']);
  assert.deepEqual(result.reconnected, ['ready','14px','12px','8','visible']);
});

test('catalog binding is scoped to the current body and scene, even while morphed', async t => {
  const {plan: avatarPlan} = await buildCanonicalAdventureAvatarContent({gameRoot:repoRoot});
  const {root} = await buildFieldProjection({
    gameRoot:repoRoot, paintUnitCap:20, viewport:{width:96,height:96}, avatarPlan,
  });
  const player = root.children.find(n => n.children[0]?.tag === 'ms-avatar');
  const bound = bindAvatarCatalog(root, player.key, player.children[0]);
  const {avatarCatalog} = bound.children.find(n => n.key === player.key).data;
  const page = await chromium.newPage();
  t.after(() => page.close());
  await page.route('http://localhost/', route => route.fulfill({contentType:'text/html', body:'<!doctype html><body></body>'}));
  await page.goto('http://localhost/');
  await page.addScriptTag({content:scriptBytes.toString('utf8')});
  const result = await page.evaluate(catalog => {
    const host = document.createElement('ms-world-item');
    for (const [k,v] of Object.entries({'world-x':'5','world-y':'7','stack-rank':'2',visible:'true'})) host.setAttribute(k,v);
    document.body.append(host);
    const binding = {bodyKey:'avatar',sceneEpoch:8};
    const morph = {...binding,bodyKey:'morph'};
    const install = presentation => host.receiveRenderData({presentation,avatarCatalog:catalog,anchor:'feet',actorVisualId:'player'});
    // A shallow freeze alone cannot make future visits skip nested validation.
    Object.freeze(catalog);
    install(binding);
    const current = host.getAvatarCatalog(binding) === catalog;
    const staleScene = host.getAvatarCatalog({...binding,sceneEpoch:7});
    const pages = host.getRenderPreparation().resources;
    install(morph);
    const staleBody = host.getAvatarCatalog(binding);
    const retained = host.getRenderPreparation().resources === pages && pages.length > 0;
    catalog.actions.bad = {clip:null};
    install(binding);
    const invalid = host.getRenderPreparation();
    return {current, staleScene, staleBody, retained, state:invalid.state,
      invalidCatalog:host.getAvatarCatalog(binding),invalidPages:invalid.resources.length};
  }, avatarCatalog);
  assert.deepEqual(result, {current:true, staleScene:null, staleBody:null, retained:true,
    state:'invalid',invalidCatalog:null,invalidPages:0});
});
