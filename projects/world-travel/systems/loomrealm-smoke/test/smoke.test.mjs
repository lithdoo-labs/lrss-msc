// Headless smoke validation for the empty LoomRealm application scaffold.
//
// Deterministic base layer (no build, no network, no browser):
//   - both platform entries declare the identical minimal Game Entry V1;
//   - the PWA and Hostra launch compositions resolve against their
//     installation roots;
//   - the no-op smoke subsystem imports, constructs, and completes Frames;
//   - the pinned loom-realm submodule references this scaffold relies on
//     are present.
//
// Optional deep layer (auto-enabled when the checked-out loom-realm submodule
// has been built with `npm install && npm run build:packages` inside
// loom-realm/): the same documents are validated through the real pinned
// LoomRealm APIs, and the empty application is actually booted through real
// Main + Hostra hosting until the initial Frame completes.
//
// Structural mirrors are cross-checked against the canonical Adventure Island
// entry and the new pinned generic LoomRealm PWA payload validator; the retired
// examples/PokeMan/ fixture is intentionally no longer a runtime dependency.

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { access, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertJoinedBindings,
  readShimReexportTargets,
  readText,
  resolveInstallationModuleFile,
  validateGameEntryStructural,
  validateLaunchManifestStructural,
} from "../../../test/game-entry-structure.mjs";

const repoRoot = new URL("../../../", import.meta.url);
const appsPwaRoot = new URL("apps/pwa/", repoRoot);
const appsHostraRoot = new URL("apps/hostra/", repoRoot);
const smokeSystemRoot = new URL("systems/loomrealm-smoke/", repoRoot);
const sharedSubsystemUrl = new URL("subsystem.mjs", smokeSystemRoot);
const loomRealmRoot = new URL("../../frameworks/loom-realm/", repoRoot);

const EXPECTED_GAME_ENTRY = Object.freeze({
  formatVersion: 1,
  initial: Object.freeze({ subsystem: "smoke", input: null }),
  subsystems: Object.freeze([{ key: "smoke" }]),
});
const EXPECTED_LAUNCH_MANIFEST = Object.freeze({
  formatVersion: 1,
  subsystems: Object.freeze([{ key: "smoke", module: "subsystems/smoke.mjs" }]),
});

// ---------------------------------------------------------------------------
// Deterministic base validation
// ---------------------------------------------------------------------------

test("both platform entries declare the identical minimal Game Entry V1 topology", async () => {
  const pwaGameText = await readText(new URL("game.json", appsPwaRoot));
  const hostraGameText = await readText(new URL("game.json", appsHostraRoot));
  const pwaGame = validateGameEntryStructural(pwaGameText, "apps/pwa/game.json");
  const hostraGame = validateGameEntryStructural(hostraGameText, "apps/hostra/game.json");

  assert.deepEqual(pwaGame, EXPECTED_GAME_ENTRY, "apps/pwa/game.json is not the minimal smoke Game Entry");
  assert.deepEqual(hostraGame, EXPECTED_GAME_ENTRY, "apps/hostra/game.json is not the minimal smoke Game Entry");
  assert.deepEqual(pwaGame, hostraGame, "the two platform entries must be the same empty application");
  assert.equal("state" in pwaGame, false, "the empty application carries no initial Shared State");
  assert.equal(pwaGame.initial.input, null, "the empty application starts from a null Frame input");
});

for (const [platform, root] of [["PWA", appsPwaRoot], ["Hostra", appsHostraRoot]]) {
  test(`the ${platform} launch composition resolves against the ${platform} installation root`, async () => {
    const name = platform.toLowerCase();
    const label = `apps/${name}`;
    const launch = `launch.${name}.json`;
    const manifest = validateLaunchManifestStructural(await readText(new URL(launch, root)), `${label}/${launch}`);
    const game = validateGameEntryStructural(await readText(new URL("game.json", root)), `${label}/game.json`);
    assert.deepEqual(manifest, EXPECTED_LAUNCH_MANIFEST);
    assertJoinedBindings(game, manifest, label);

    const physical = await resolveInstallationModuleFile(root, "subsystems/smoke.mjs", label);
    assert.ok(physical.endsWith(path.join("apps", name, "subsystems", "smoke.mjs")));

    const targets = await readShimReexportTargets(new URL("subsystems/smoke.mjs", root), label);
    const shared = await realpath(fileURLToPath(sharedSubsystemUrl));
    assert.deepEqual(
      await Promise.all(targets.map((target) => realpath(target))),
      targets.map(() => shared),
      `${label}/subsystems/smoke.mjs must re-export systems/loomrealm-smoke/subsystem.mjs`,
    );
  });
}

test("the no-op subsystem imports, constructs, and completes Frames deterministically", async () => {
  const used = [];
  const deny = (capability) => () => {
    used.push(capability);
    throw new Error(`the smoke subsystem must not use ${capability}`);
  };
  const scope = Object.freeze({
    signal: new AbortController().signal,
    state: Object.freeze({
      read: deny("state.read"), readInitial: deny("state.readInitial"), list: deny("state.list"),
      scan: deny("state.scan"), commit: deny("state.commit"), subscribe: deny("state.subscribe"),
    }),
    events: Object.freeze({ publish: deny("events.publish"), subscribe: deny("events.subscribe") }),
    content: Object.freeze({ record: deny("content.record"), group: deny("content.group"), resource: deny("content.resource") }),
    viewport: Object.freeze({ current: null, subscribe: deny("viewport.subscribe") }),
    presentationEvents: Object.freeze({ createListener: deny("presentationEvents.createListener") }),
    createRenderDomain: deny("createRenderDomain"),
  });
  const frame = Object.freeze({
    id: "smoke-frame-1",
    params: null,
    signal: new AbortController().signal,
    call: deny("frame.call"),
  });

  const sharedModule = await import(sharedSubsystemUrl.href);
  const pwaShim = await import(new URL("subsystems/smoke.mjs", appsPwaRoot).href);
  const hostraShim = await import(new URL("subsystems/smoke.mjs", appsHostraRoot).href);

  assert.equal(typeof sharedModule.default, "function", "subsystem default export must be a factory function");
  assert.equal(pwaShim.default, sharedModule.default, "the PWA shim must forward the shared factory");
  assert.equal(hostraShim.default, sharedModule.default, "the Hostra shim must forward the shared factory");
  assert.equal(pwaShim.SMOKE_SUBSYSTEM_KEY, "smoke");
  assert.equal(pwaShim.SMOKE_FRAME_VALUE, sharedModule.SMOKE_FRAME_VALUE);

  const definition = sharedModule.default(scope);
  assert.equal(typeof definition.frame, "function", "the definition must expose frame()");

  const first = definition.frame(frame);
  assert.deepEqual(first, { type: "completed", value: { status: "ok", subsystem: "smoke" } });
  assert.equal(Object.isFrozen(first), true, "FrameOutcome must be frozen like @loomrealm/subsystem completed()");
  assert.deepEqual(definition.frame(frame), first, "the no-op subsystem must complete every Frame identically");
  assert.deepEqual(used, [], "the no-op subsystem must not touch any scope capability or call other subsystems");
});

test("the legacy smoke game and executable satisfy the real generic PWA payload contract", async () => {
  // The canonical ROOT entry is now base → adventure-map (validated by
  // test/game-entry.test.mjs and test/pwa-bundle.test.mjs). This legacy smoke
  // fixture validates the payload contract against the apps/pwa installation.
  const gameEntryText = await readText(new URL("game.json", appsPwaRoot));
  const launchManifestText = await readText(new URL("launch.pwa.json", appsPwaRoot));
  const game = validateGameEntryStructural(gameEntryText, "apps/pwa/game.json");
  const manifest = validateLaunchManifestStructural(launchManifestText, "apps/pwa/launch.pwa.json");
  assert.deepEqual(game, EXPECTED_GAME_ENTRY);
  assert.deepEqual(manifest, EXPECTED_LAUNCH_MANIFEST);
  assertJoinedBindings(game, manifest, "apps/pwa");

  // The new framework no longer ships examples/PokeMan/. Instead validate the
  // product against its ACTUAL generic PWA builder, not a stale example tree.
  const { validatePwaBundlePayload } = await import(
    new URL("apps/pwa/scripts/build-bundle.mjs", loomRealmRoot).href
  );
  const source = await readText(sharedSubsystemUrl);
  const presentation = JSON.parse(await readText(new URL("presentation.json", repoRoot)));
  const { CONTENT_SCRIPT_SOURCE_BINDINGS } = await import("../../../scripts/pwa/build-installation-bundle.mjs");
  const content = await Promise.all(presentation.scripts.map(async ({databasePath, namespace, key}) => {
    const resource = "resource." + namespace;
    const file = CONTENT_SCRIPT_SOURCE_BINDINGS[["resource", resource, key].join("\0")];
    assert.ok(file, key);
    const bytes = await readFile(new URL(file, repoRoot));
    assert.ok(bytes.length, key);
    return { databasePath, kind: "resource", namespace: resource, key,
      mime: "text/javascript; charset=utf-8", encoding: "base64", body: bytes.toString("base64") };
  }));
  const payload = {
    formatVersion: 1,
    gameEntryText,
    launchManifestText,
    presentation,
    executables: [{
      logicalModule: "subsystems/smoke.mjs",
      mime: "text/javascript",
      source,
      contentVersion: "sha256:" + createHash("sha256").update(source).digest("hex"),
    }],
    content,
  };
  assert.equal(validatePwaBundlePayload(payload), payload);
  assert.throws(() => validatePwaBundlePayload({...payload, content: content.slice(1)}),
    /Missing or invalid PWA presentation resource/);
});

test("the pinned loom-realm APIs this scaffold depends on are present in the submodule", async () => {
  const pinnedFiles = [
    "packages/game-package/src/index.ts",
    "packages/game-package/src/model.ts",
    "packages/game-package/src/validate.ts",
    "packages/game-package/src/snapshot.ts",
    "packages/game-launcher-pwa/src/index.ts",
    "packages/game-launcher-hostra/src/index.ts",
    "packages/game-launcher-hostra/src/manifest.ts",
    "packages/game-launcher-hostra/src/prepare.ts",
    "packages/game-launcher-hostra/src/launch-plan.ts",
    "packages/game-launcher-hostra/src/module-resolver.ts",
    "packages/game-launcher-hostra/src/runner/bootstrap.ts",
    "packages/subsystem/src/index.ts",
    "packages/subsystem/src/model.ts",
    "packages/subsystem/src/outcome.ts",
    "packages/main/src/index.ts",
    "apps/pwa/scripts/build-bundle.mjs",
    "apps/pwa/scripts/build-identity.mjs",
    "apps/pwa/scripts/pwa-bundle-id.mjs",
    "apps/pwa/scripts/run-e2e.mjs",
    "game-libs/game-common-controls/package.json",
    "packages/game-launcher-hostra/test/e2e.test.mjs",
  ];
  for (const file of pinnedFiles) {
    await assert.doesNotReject(
      access(new URL(file, loomRealmRoot)),
      `missing pinned loom-realm file: ${file}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Optional deep validation through the real pinned LoomRealm APIs
// ---------------------------------------------------------------------------

async function tryImportLoomRealmPackage(packagePath) {
  try {
    return await import(new URL(packagePath, loomRealmRoot).href);
  } catch {
    // The submodule is either not built or its workspace dependencies are not
    // installed. The deterministic base layer above still fully applies.
    return null;
  }
}

const gamePackage = await tryImportLoomRealmPackage("packages/game-package/dist/index.js");
const pwaLauncher = await tryImportLoomRealmPackage("packages/game-launcher-pwa/dist/index.js");
const hostraLauncher = await tryImportLoomRealmPackage("packages/game-launcher-hostra/dist/index.js");
// parseHostraLaunchManifest is an internal module of @loomrealm/game-launcher-hostra
// (not re-exported by the package index), so it is imported from its dist file.
const hostraManifestModule = await tryImportLoomRealmPackage("packages/game-launcher-hostra/dist/manifest.js");
const subsystemSdk = await tryImportLoomRealmPackage("packages/subsystem/dist/index.js");
const mainRuntime = await tryImportLoomRealmPackage("packages/main/dist/index.js");
const sharedState = await tryImportLoomRealmPackage("packages/shared-state/dist/index.js");
const sessionEvents = await tryImportLoomRealmPackage("packages/session-events/dist/index.js");

const deepValidationAvailable = Boolean(gamePackage && pwaLauncher && hostraLauncher && hostraManifestModule);
const deepSdkAvailable = deepValidationAvailable && subsystemSdk !== null;
const deepLaunchAvailable = deepValidationAvailable
  && mainRuntime !== null && sharedState !== null && sessionEvents !== null;

const UNBUILT_NOTE = "loom-realm packages are not built; run `npm install && npm run build:packages` inside frameworks/loom-realm/ to enable deep validation";

test("built LoomRealm APIs validate the Game Entry and both launch compositions", { skip: !deepValidationAvailable && UNBUILT_NOTE }, async () => {
  const pwaGameText = await readText(new URL("game.json", appsPwaRoot));
  const hostraGameText = await readText(new URL("game.json", appsHostraRoot));
  const game = gamePackage.parseGameEntryV1(pwaGameText);
  assert.deepEqual(game, EXPECTED_GAME_ENTRY);
  assert.deepEqual(gamePackage.parseGameEntryV1(hostraGameText), game);

  const pwaManifest = pwaLauncher.parsePwaLaunchManifestV1(await readText(new URL("launch.pwa.json", appsPwaRoot)));
  assert.deepEqual(pwaManifest, EXPECTED_LAUNCH_MANIFEST);
  const hostraManifest = hostraManifestModule.parseHostraLaunchManifest(await readText(new URL("launch.hostra.json", appsHostraRoot)));
  assert.deepEqual(hostraManifest, EXPECTED_LAUNCH_MANIFEST);

  const prepared = await hostraLauncher.prepareHostraGame({
    source: { installationRoot: fileURLToPath(appsHostraRoot) },
    runnerPolicy: {
      helloDeadlineMs: 5_000,
      frameDeadlineMs: 5_000,
      terminalCleanupDeadlineMs: 1_000,
      terminationGraceMs: 100,
    },
  });
  assert.deepEqual(prepared.logicalBootstrap.subsystemKeys, ["smoke"]);
  assert.deepEqual(prepared.logicalBootstrap.initial, { subsystemKey: "smoke", input: null });
  assert.ok(Array.isArray(prepared.state.records) && prepared.state.records.length === 0);
  assert.equal(prepared.launchPlan.runtimes.length, 1);
  assert.equal(prepared.launchPlan.runtimes[0].subsystemKey, "smoke");
  assert.equal(prepared.launchPlan.runtimes[0].logicalModule, "subsystems/smoke.mjs");
  assert.ok(prepared.launchPlan.runtimes[0].physicalModule.endsWith(path.join("apps", "hostra", "subsystems", "smoke.mjs")));

  // PWA publication contract: the executable published for the logical module
  // `subsystems/smoke.mjs` is the dependency-free shared implementation (its
  // import graph is empty), exactly like PokeMan publishes bundled
  // dependency-free artifacts instead of its source subsystem files.
  const source = await readText(sharedSubsystemUrl);
  const contentVersion = `sha256:${createHash("sha256").update(source).digest("hex")}`;
  const executableIndex = await pwaLauncher.buildPwaExecutableIndexV1([
    { logicalModule: "subsystems/smoke.mjs", source, contentVersion },
  ]);
  assert.deepEqual(executableIndex, [{ logicalModule: "subsystems/smoke.mjs", contentVersion, imports: [] }]);

  // The installation-root shim's own source must NOT be published as-is: its
  // re-export specifier escapes the PWA installation's logical root, and the
  // pinned graph walker rejects it. This guard keeps the publication
  // substitution above explicit instead of accidental.
  const shimSource = await readText(new URL("subsystems/smoke.mjs", appsPwaRoot));
  const shimContentVersion = `sha256:${createHash("sha256").update(shimSource).digest("hex")}`;
  await assert.rejects(
    pwaLauncher.buildPwaExecutableIndexV1([
      { logicalModule: "subsystems/smoke.mjs", source: shimSource, contentVersion: shimContentVersion },
    ]),
    (error) => {
      assert.equal(error?.code, "SUBSYSTEM_MODULE_OUTSIDE_INSTALLATION");
      return true;
    },
    "publishing the shim source directly must fail the PWA executable graph",
  );
});

test("built LoomRealm SDK agrees with the dependency-free smoke ABI", { skip: !deepSdkAvailable && UNBUILT_NOTE }, async () => {
  const sharedModule = await import(sharedSubsystemUrl.href);
  assert.equal(subsystemSdk.defineSubsystem(sharedModule.default), sharedModule.default);
  const definition = sharedModule.default(Object.freeze({}));
  assert.deepEqual(
    definition.frame(Object.freeze({ id: "f", params: null, signal: new AbortController().signal })),
    subsystemSdk.completed({ status: "ok", subsystem: "smoke" }),
  );
});

test("the empty application boots to a completed Frame through real Main and Hostra", { skip: !deepLaunchAvailable && UNBUILT_NOTE }, async () => {
  const prepared = await hostraLauncher.prepareHostraGame({
    source: { installationRoot: fileURLToPath(appsHostraRoot) },
    runnerPolicy: {
      helloDeadlineMs: 5_000,
      frameDeadlineMs: 5_000,
      terminalCleanupDeadlineMs: 1_000,
      terminationGraceMs: 100,
    },
  });
  const authority = sharedState.createSharedStateAuthority(prepared.state);
  const sessionEventHub = sessionEvents.createSessionEventHub({ onFatal() {} });
  const scheduler = Object.freeze({
    schedule(delayMs, callback) {
      const timer = setTimeout(callback, delayMs);
      return () => clearTimeout(timer);
    },
  });
  const platform = Object.freeze({
    scheduler,
    opaqueMaterial: Object.freeze({ generate: () => randomBytes(32).toString("base64url") }),
    runtimeHosting: hostraLauncher.createHostraRuntimeHosting({
      launchPlan: prepared.launchPlan,
      sharedStateAuthority: authority,
      sessionEventHub,
    }),
    sessionEventsFatal: Object.freeze({ subscribe: () => () => {} }),
  });

  const result = await withDeadline(
    mainRuntime.runMain({
      bootstrap: prepared.logicalBootstrap,
      platform,
      policy: {
        runtimeBootstrapDeadlineMs: 10_000,
        frameDeadlineMs: 10_000,
        shutdownDeadlineMs: 5_000,
        terminationDeadlineMs: 2_000,
      },
    }),
    30_000,
    "Main launch of the empty application",
  );
  assert.deepEqual(result, {
    kind: "root-outcome",
    outcome: { type: "completed", value: { status: "ok", subsystem: "smoke" } },
  });
});

function withDeadline(promise, deadlineMs, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} did not finish within ${deadlineMs}ms`)), deadlineMs);
    timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
