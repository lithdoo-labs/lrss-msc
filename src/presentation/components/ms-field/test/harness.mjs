import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FSDB_NAMES_URL, launchChromium, preparePresentation, presentationDocument, readFsdbNamesModule, rendererDistInternal, waitFor } from "../../cms-actor/test/harness.mjs";

const componentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rendererDist = path.resolve(rendererDistInternal, "..");
export const SCRIPT_PATH = "/presentation/ms-field/ms-field.browser.js";
export const INSTALLATION_ID = "ms-field";
export const BEARER = "Bearer field-token";

export { launchChromium, preparePresentation, waitFor };

/** Full canonical 222000000 static scene: 297 map paint units + one ms-avatar canvas. */
export const CANONICAL_VISUAL_HOST_COUNT = 298;

/**
 * Wait until every visual host is ready and the resource client has drained.
 * Does not require the full FieldPlan closure to be fetched — only first-frame reads.
 */
export async function waitForFullCanonicalFieldReady(page, {
  hostCount = CANONICAL_VISUAL_HOST_COUNT,
  timeout = 240_000,
} = {}) {
  await waitFor(page, (expectedHosts) => {
    const scene = document.querySelector("ms-scene-view");
    if (scene?.diagnostics().state !== "ready") return false;
    const hosts = [
      ...document.querySelectorAll("ms-map-back, ms-map-batch, ms-map-object, ms-portal-visual, ms-avatar"),
    ];
    if (hosts.length !== expectedHosts) return false;
    if (!hosts.every((host) => host.diagnostics().state === "ready")) return false;
    return (window.__resourceActive ?? 0) === 0;
  }, "full field scene ready", timeout, hostCount);
}

function sha256(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

export function walkResources(node, sink) {
  const image = node.data?.image;
  if (image?.resource) sink.push(image.resource);
  const pages = node.data?.sprites?.pages;
  if (pages) {
    for (const page of Object.values(pages)) {
      if (page?.resource) sink.push(page.resource);
    }
  }
  const frames = node.data?.frames;
  if (Array.isArray(frames)) {
    for (const frame of frames) {
      if (frame?.image?.resource) sink.push(frame.image.resource);
    }
  }
  for (const child of node.children ?? []) walkResources(child, sink);
}

const FSDB_BY_NAMESPACE = (gameRoot) => Object.freeze({
  "resource.Map": path.join(gameRoot, "content", "[FSDB]adventure", "[resource]Map"),
  "resource.Avatar": path.join(gameRoot, "content", "[FSDB]adventure", "[resource]Avatar"),
});

export async function loadResourceIndex(root, gameRoot, scriptBytes, {mapOnly = false} = {}) {
  const refs = [];
  walkResources(root, refs);
  const unique = new Map();
  for (const ref of refs) unique.set(`${ref.namespace}\0${ref.key}`, ref);
  const roots = FSDB_BY_NAMESPACE(gameRoot);
  const index = new Map();
  for (const ref of unique.values()) {
    const fsdbRoot = roots[mapOnly ? "resource.Map" : ref.namespace];
    if (!fsdbRoot) throw new Error(`unsupported resource namespace ${ref.namespace}`);
    const filePath = path.join(fsdbRoot, `${ref.key.split("/").join(path.sep)}.png`);
    const bytes = await readFile(filePath);
    index.set(`${ref.namespace}\0${ref.key}`, {
      bytes,
      mime: "image/png",
      contentVersion: ref.contentVersion,
    });
  }
  index.set(`resource.Presentation\0ms-field/ms-field.browser.js`, {
    bytes: scriptBytes,
    mime: "text/javascript",
    contentVersion: sha256(scriptBytes),
  });
  return index;
}

export async function startFieldServer({ index, scriptBytes, resourceDelayMs = new Map() }) {
  const metrics = {
    totalContentReads: 0,
    maxConcurrentContentReads: 0,
    activeContentReads: 0,
    statusCounts: new Map(),
  };
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    try {
      if (url.pathname === "/") {
        response.setHeader("content-type", "text/html");
        response.end(presentationDocument({
          head: "<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#ff00ff}</style>",
        }));
        return;
      }
      if (url.pathname === FSDB_NAMES_URL) {
        response.setHeader("content-type", "text/javascript");
        response.end(await readFsdbNamesModule());
        return;
      }
      if (url.pathname.startsWith("/packages/renderer/dist/") && url.pathname.endsWith(".js")) {
        const relative = decodeURIComponent(url.pathname.slice("/packages/renderer/dist/".length));
        const file = path.resolve(rendererDist, relative);
        const fromRoot = path.relative(rendererDist, file);
        if (fromRoot.startsWith("..") || path.isAbsolute(fromRoot) || !existsSync(file)) {
          response.statusCode = 404;
          response.end();
          return;
        }
        response.setHeader("content-type", "text/javascript");
        response.end(await readFile(file));
        return;
      }
      if (url.pathname === "/field/store-bridge.mjs") {
        response.setHeader("content-type", "text/javascript");
        response.end(await readFile(path.join(componentRoot, "src", "store-bridge.mjs")));
        return;
      }
      if (url.pathname === SCRIPT_PATH) {
        response.setHeader("content-type", "text/javascript");
        response.end(scriptBytes);
        return;
      }
      const resourcePrefix = `/_lr/v1/games/${INSTALLATION_ID}/databases/`;
      if (url.pathname.startsWith(resourcePrefix)) {
        if (request.headers.authorization !== BEARER) {
          response.statusCode = 401;
          response.end();
          return;
        }
        const route = url.pathname.slice(resourcePrefix.length).split("/");
        const marker = route.indexOf("$db");
        if (marker < 1 || route[marker + 1] !== "resources") {
          response.statusCode = 404;
          response.end();
          return;
        }
        const segments = route.slice(marker + 2).map((part) => decodeURIComponent(part));
        const namespace = segments.shift();
        const key = segments.join("/");
        const identity = `${namespace}\0${key}`;
        const entry = index.get(identity);
        metrics.totalContentReads += 1;
        metrics.activeContentReads += 1;
        metrics.maxConcurrentContentReads = Math.max(metrics.maxConcurrentContentReads, metrics.activeContentReads);
        const finish = () => {
          metrics.activeContentReads -= 1;
        };
        try {
          if (!entry) {
            metrics.statusCounts.set(404, (metrics.statusCounts.get(404) ?? 0) + 1);
            response.statusCode = 404;
            response.end();
            return;
          }
          const delay = resourceDelayMs.get(identity) ?? 0;
          if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
          metrics.statusCounts.set(200, (metrics.statusCounts.get(200) ?? 0) + 1);
          response.setHeader("content-type", entry.mime);
          response.setHeader("x-loom-content-version", entry.contentVersion);
          response.setHeader("etag", `"${entry.contentVersion}"`);
          response.end(entry.bytes);
        } finally {
          finish();
        }
        return;
      }
      response.statusCode = 404;
      response.end();
    } catch {
      response.statusCode = 500;
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    origin: `http://127.0.0.1:${address.port}`,
    metrics,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      // This hook runs before page teardown; Chromium may retain a speculative
      // connection that has never sent an HTTP request and is not an idle request.
      server.closeAllConnections();
    }),
  };
}

export async function openFieldPage(t, { chromium, origin, prepared, installationId, bearer, viewport = { width: 96, height: 96 } }) {
  const page = await chromium.newPage({ viewport, deviceScaleFactor: 1 });
  page.__pageErrors = [];
  page.on("pageerror", (error) => page.__pageErrors.push(String(error?.message ?? error)));
  t.after(() => page.close().catch(() => {}));
  await page.goto(origin);
  await page.evaluate(async ({ origin: pageOrigin, prepared: pagePrepared, installationId: pageInstallationId, bearer: pageBearer }) => {
    const { bootstrapWebPresentation } = await import(`${pageOrigin}/packages/renderer/dist/internal/web-presentation-bootstrap.js`);
    const { createRendererResourceClient } = await import(`${pageOrigin}/packages/renderer/dist/internal/resource-client.js`);
    const { WebProjector } = await import(`${pageOrigin}/packages/renderer/dist/internal/web-projector.js`);
    const { RendererRenderStore } = await import(`${pageOrigin}/packages/renderer/dist/internal/render-store.js`);
    const { createSpikeProjection } = await import(`${pageOrigin}/field/store-bridge.mjs`);
    const lifetime = new AbortController();
    const token = String(pageBearer).replace(/^Bearer\s+/, "");
    const inner = createRendererResourceClient({ origin: pageOrigin, installationId: pageInstallationId, token }, lifetime.signal);
    window.__resourceCalls = [];
    window.__resourceActive = 0;
    window.__resourceMaxActive = 0;
    window.__presentationFailures = [];
    const resourceClient = {
      async resource(databasePath, namespace, key, expectedContentVersion, signal) {
        const record = { databasePath, namespace, key, expectedContentVersion, aborted: false };
        window.__resourceCalls.push(record);
        window.__resourceActive += 1;
        window.__resourceMaxActive = Math.max(window.__resourceMaxActive, window.__resourceActive);
        signal?.addEventListener("abort", () => { record.aborted = true; }, { once: true });
        try {
          return await inner.resource(databasePath, namespace, key, expectedContentVersion, signal);
        } finally {
          window.__resourceActive -= 1;
        }
      },
    };
    await bootstrapWebPresentation(window, pagePrepared, () => {
      const projector = new WebProjector({
        document,
        resourceClient,
        reportFailure: (cause) => window.__presentationFailures.push(String(cause?.message ?? cause)),
      });
      const projection = createSpikeProjection({
        store: new RendererRenderStore(1),
        projector,
        sessionId: "session-field",
        subsystemKey: "field",
        domainId: "field",
      });
      window.__open = (roots) => projection.open(Array.isArray(roots) ? roots : [roots]);
      window.__replace = (roots) => projection.replace(Array.isArray(roots) ? roots : [roots]);
      window.__update = (ops) => projection.update(ops);
      window.__teardown = () => {
        projector.teardown();
        lifetime.abort();
      };
    });
  }, { origin, prepared, installationId, bearer });
  assert.deepEqual(page.__pageErrors, []);
  return page;
}
