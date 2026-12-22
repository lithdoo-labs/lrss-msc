import {readInstallation} from '../../../tools/pwa/offline-release.mjs';
// Headless validation for the Stage 4B staging orchestration
// (scripts/pwa/build-staging.mjs).
//
// Coverage:
//   - the current pinned LoomRealm generic builder is used after the framework
//     workspace and required browser artifacts are installed/built; missing
//     prerequisites fail closed before any staging write or deletion;
//   - against isolated git fixtures (real gitlink via --cacheinfo 160000) and
//     a faithful stub of the upstream generic builder (including its
//     recursive rm of the output directory): pinned CLI arguments
//     (--app-id adventure-island --base-path /pwa/v2/world-travel/), fixed
//     staging target, post-build verification of generation.json /
//     V2 installation index, packs, runtime scripts and payload consistency;
//   - negative paths: missing builder, missing built artifacts, Gitlink
//     mismatch, submodule not checked out, symlinked staging directory
//     (target itself or an ancestor) with the sentinel intact and the stub
//     never invoked (no deletion possible), Git-tracked staging content,
//     wrong appId / missing bundleId / missing runtime script in the
//     builder output;
//   - a REAL integration test that runs only when the pinned LoomRealm
//     actually provides the generic builder — until the maintainer updates
//     the Gitlink it reports an explicit skip, never a pass.
//
// The stub is a test double for deterministic unit tests only; nothing here
// claims a real staging build or any Chromium/Service-Worker E2E.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { access, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { probePwaLinks } from "./pwa-content-fixture.mjs";
import { verifyStaging } from "../scripts/pwa/verify-staging.mjs";
import { fileURLToPath } from "node:url";

import { STAGING_APP_ID, STAGING_BASE_PATH, buildAdventureIslandPwaStaging } from "../scripts/pwa/build-staging.mjs";
import { assertInstallShell } from "../scripts/pwa/install-shell.mjs";
import { buildAdventureIslandInstallationBundle, CONTENT_SCRIPT_SOURCE_BINDINGS, buildCanonicalAdventurePwaContent } from "../scripts/pwa/build-installation-bundle.mjs";
import {
  AVATAR_PLAN_KEY,
  AVATAR_PLAN_NAMESPACE,
} from "../scripts/pwa/read-adventure-fsdb.mjs";
import {
  FIELD_PLAN_KEY,
  FIELD_PLAN_NAMESPACE,
} from "../systems/adventure-map/map/field-plan-model.mjs";

const repoRoot = new URL("../", import.meta.url);
const repoRootPath = fileURLToPath(repoRoot);
const stagingScriptPath = fileURLToPath(new URL("../scripts/pwa/build-staging.mjs", import.meta.url));
const canonicalAdventure = await buildCanonicalAdventurePwaContent();
const CANONICAL_CONTENT_COUNT = canonicalAdventure.entries.length + Object.keys(CONTENT_SCRIPT_SOURCE_BINDINGS).length;

// Absolute sources for the fixture payload builder: esbuild resolves the
// pinned framework workspace from the REAL repository sources, so isolated
// fixtures never need a node_modules of their own.
const EXECUTABLE_ABSOLUTE_SOURCES = Object.freeze({
  "subsystems/base.mjs": fileURLToPath(new URL("../systems/base/subsystem.mjs", import.meta.url)),
  "subsystems/adventure-map.mjs": fileURLToPath(new URL("../systems/adventure-map/subsystem.mjs", import.meta.url)),
});

const readText = (target) => readFile(target, "utf8");

function runGit(directory, ...args) {
  return execFileSync(
    "git",
    ["-C", directory, "-c", "user.email=fixture@example.invalid", "-c", "user.name=fixture", ...args],
    { encoding: "utf8" },
  ).trim();
}

function runCli(args) {
  return spawnSync(process.execPath, [stagingScriptPath, ...args], { cwd: repoRootPath, encoding: "utf8" });
}

async function makeTempDir(prefix = "adventure-staging-") {
  return mkdtemp(path.join(tmpdir(), prefix));
}

// Isolated "project root" fixture: canonical documents, both subsystem
// sources, browser artifacts, a protected research/ tree and a real gitlink
// (git update-index --cacheinfo 160000) pointing at the embedded framework
// repository — exactly the pin contract of a real checkout.
async function makeStagingFixture() {
  const game = await makeTempDir("adventure-staging-fixture-");
  await mkdir(path.join(game, "research"), { recursive: true });
  await writeFile(path.join(game, "research", "keep.txt"), "sentinel-content\n", "utf8");
  for (const name of ["game.json", "launch.pwa.json", "presentation.json"]) {
    await copyFile(fileURLToPath(new URL(name, repoRoot)), path.join(game, name));
  }
  for (const physical of [
    "systems/base/subsystem.mjs",
    "systems/adventure-map/subsystem.mjs",
    "systems/adventure-map/presentation/field/field-scene-runtime.mjs",
    "systems/adventure-map/map/field-plan-model.mjs",
  ]) {
    const target = path.join(game, physical);
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(path.join(repoRootPath, physical), target);
  }
  await mkdir(path.join(game, "components", "ms-viewport", "browser"), { recursive: true });
  await copyFile(
    fileURLToPath(new URL("../../src/presentation/components/ms-viewport/browser/ms-viewport.browser.js", repoRoot)),
    path.join(game, "components", "ms-viewport", "browser", "ms-viewport.browser.js"),
  );
  await mkdir(path.join(game, "components", "ms-field", "browser"), { recursive: true });
  await copyFile(
    fileURLToPath(new URL("../../src/presentation/components/ms-field/browser/ms-field.browser.js", repoRoot)),
    path.join(game, "components", "ms-field", "browser", "ms-field.browser.js"),
  );
  await mkdir(path.join(game, "components", "ms-avatar", "browser"), { recursive: true });
  await copyFile(
    fileURLToPath(new URL("../../src/presentation/components/ms-avatar/browser/ms-avatar.browser.js", repoRoot)),
    path.join(game, "components", "ms-avatar", "browser", "ms-avatar.browser.js"),
  );
  await mkdir(path.join(game, "components", "ms-skill-visual", "browser"), { recursive: true });
  await copyFile(
    fileURLToPath(new URL("../../src/presentation/components/ms-skill-visual/browser/ms-skill-visual.browser.js", repoRoot)),
    path.join(game, "components", "ms-skill-visual", "browser", "ms-skill-visual.browser.js"),
  );
  await mkdir(path.join(game, "components", "cms-actor", "browser"), { recursive: true });
  await mkdir(path.join(game, "components", "ms-mob", "browser"), { recursive: true });
  await mkdir(path.join(game, "components", "ms-npc", "browser"), { recursive: true });
  await copyFile(path.join(repoRootPath,'../../src/presentation/components','ms-npc','browser','ms-npc.browser.js'),path.join(game,'components','ms-npc','browser','ms-npc.browser.js'));
  await copyFile(
    path.join(repoRootPath, "../../src/presentation/components", "ms-mob", "browser", "ms-mob.browser.js"),
    path.join(game, "components", "ms-mob", "browser", "ms-mob.browser.js"),
  );
  await copyFile(
    fileURLToPath(new URL("../../src/presentation/components/cms-actor/browser/cms-actor.browser.js", repoRoot)),
    path.join(game, "components", "cms-actor", "browser", "cms-actor.browser.js"),
  );
  const controlsSegments = "frameworks/loom-realm/game-libs/game-common-controls/dist/browser/device-input.browser.js".split("/");
  await mkdir(path.dirname(path.join(game, ...controlsSegments)), { recursive: true });
  await copyFile(
    path.join(repoRootPath, "../..", ...controlsSegments),
    path.join(game, ...controlsSegments),
  );


  const framework = path.join(game, "frameworks/loom-realm");
  await mkdir(path.join(framework, "apps", "pwa"), { recursive: true });
  await writeFile(path.join(framework, "apps", "pwa", "README.md"), "fixture framework\n", "utf8");
  runGit(framework, "init", "-q");
  runGit(framework, "add", "-A");
  runGit(framework, "commit", "-q", "-m", "fixture framework");
  const frameworkSha = runGit(framework, "rev-parse", "HEAD");

  runGit(game, "init", "-q");
  runGit(game, "update-index", "--add", "--cacheinfo", `160000,${frameworkSha},frameworks/loom-realm`);
  runGit(game, "add", "game.json", "launch.pwa.json", "presentation.json", "systems");
  runGit(game, "commit", "-q", "-m", "fixture game");
  return { game, framework, frameworkSha };
}

/** Fixture payload step: same builder, absolute (repo) executable sources. */
function fixturePayloadBuilder({ gameRoot, frameworkRoot, outputFile }) {
  return buildAdventureIslandInstallationBundle({
    gameRoot,
    frameworkRoot,
    outputFile,
    executableSources: EXECUTABLE_ABSOLUTE_SOURCES,
    adventureContent: () => canonicalAdventure,
    contentScriptSources: Object.fromEntries(Object.entries(CONTENT_SCRIPT_SOURCE_BINDINGS).map(([id,p])=>[id,p.replace('../../src/presentation/','').replace('../../frameworks/','frameworks/')])),
  });
}

// A faithful stub of the upstream generic builder: records its arguments,
// recursively deletes the output directory (like the real builder), then
// writes the documented artifact set. `stub-mode` selects verification
// negatives. Test double only — never counts as a real staging build.
const STUB_BUILDER_SOURCE = `
import { buildPacks } from "${new URL('../../../frameworks/loom-realm/apps/pwa/scripts/build-packs.mjs',import.meta.url).href}";
import { pwaBundleId } from "${new URL('../../../frameworks/loom-realm/apps/pwa/scripts/pwa-bundle-id.mjs',import.meta.url).href}";
import { buildReceipt } from "${new URL('../../../frameworks/loom-realm/apps/pwa/scripts/finalize-offline-release.mjs',import.meta.url).href}";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const parsed = {};
for (let i = 0; i + 1 < args.length; i += 2) parsed[args[i]] = args[i + 1];
await writeFile(join(here, "stub-args.json"), JSON.stringify(parsed, null, 2) + "\\n");

const mode = await readFile(join(here, "stub-mode"), "utf8").catch(() => "ok");
const payload = JSON.parse(await readFile(parsed["--bundle"], "utf8"));
const out = parsed["--output-dir"];
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const generation = {
  version: 1,
  generation: "pwa-v1-" + "b".repeat(32),
  appId: parsed["--app-id"],
  basePath: parsed["--base-path"],
};
if (mode === "wrong-appid") generation.appId = "other-app";
const {index, packBytes} = await buildPacks(out, payload);
const bundle = {bundleId: pwaBundleId(generation.generation, index.sha256),index,packBytes,presentation:payload.presentation};
if (mode === "no-bundleid") delete bundle.bundleId;
await writeFile(join(out, "installation-launch.json"), JSON.stringify(bundle) + "\\n");
await writeFile(join(out, "index.html"), "<!doctype html>\\n");
await writeFile(join(out, "generation.json"), JSON.stringify(generation) + "\\n");
for (const artifact of ["window.js", "session-worker.js", "worker-runner.js", "service-worker.js"]) {
  if (mode === "missing-script" && artifact === "window.js") continue;
  await writeFile(join(out, artifact), "// stub artifact\\n");
}
const product = {appId:generation.appId, basePath:generation.basePath, generation:generation.generation, bundleId:bundle.bundleId, outputDir:out};
if (mode === 'ok') product.receipt = await buildReceipt(product);
console.log(JSON.stringify(product));
`.trimStart();

async function installStubBuilder(framework) {
  const scripts = path.join(framework, "apps", "pwa", "scripts");
  await mkdir(scripts, { recursive: true });
  await writeFile(path.join(scripts, "build-identity.mjs"), "export const GENERATION_PLACEHOLDER = 1;\n", "utf8");
  await writeFile(path.join(scripts, "pwa-bundle-id.mjs"), "export function pwaBundleId() { return \"x\"; }\n", "utf8");
  await writeFile(path.join(scripts, "build-bundle.mjs"), STUB_BUILDER_SOURCE, "utf8");
  const controls = path.join(framework, "game-libs", "game-common-controls", "dist", "browser");
  await mkdir(controls, { recursive: true });
  await writeFile(path.join(controls, "device-input.browser.js"), "// built browser artifact\n", "utf8");
  const esbuild = path.join(framework, "apps", "pwa", "node_modules", "esbuild");
  await mkdir(esbuild, { recursive: true });
  await writeFile(path.join(esbuild, "package.json"), "{\"name\":\"esbuild\"}\n", "utf8");
}

async function snapshotTree(root) {
  const entries = [];
  const walk = async (dir, prefix) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const relativePath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      entries.push(`${entry.isDirectory() ? "d" : entry.isSymbolicLink() ? "l" : "f"} ${relativePath}`);
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), relativePath);
    }
  };
  await walk(root, "");
  return entries.sort();
}

const symlinkSupport = await probePwaLinks();

// ---------------------------------------------------------------------------
// Fail-closed behavior on the currently pinned LoomRealm
// ---------------------------------------------------------------------------

test("staging preflight matches the checked-out framework capability", async () => {
  const usage = runCli(["--output-dir", "/tmp/evil"]);
  assert.notEqual(usage.status, 0);
  assert.ok(usage.stderr.includes("Usage: node scripts/pwa/build-staging.mjs"));

  // A generic-builder-capable pin must not be treated as an absent builder.
  // Its real success path is asserted by the explicit integration test below.
  const genericBuilderAvailable = await access(new URL("../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs", repoRoot))
    .then(() => true, () => false);
  if (genericBuilderAvailable) return;

  // On the historical Gitlink without the generic builder, fail closed.
  await assert.rejects(
    () => buildAdventureIslandPwaStaging(),
    /does not contain the generic PWA builder.*93648192323bf5f57996b7b54cbae641d8a53fdb/s,
  );
  const run = runCli([]);
  assert.notEqual(run.status, 0, "the staging CLI must exit non-zero without the generic builder");
  assert.match(run.stderr, /does not contain the generic PWA builder/);
  assert.match(run.stderr, /never upgrades or downloads the submodule itself/);
  assert.doesNotMatch(run.stdout, /Prepared Adventure Island PWA staging/);
  await assert.rejects(access(path.join(repoRootPath, "dist", "staging")), /ENOENT/);
});

// ---------------------------------------------------------------------------
// Deterministic orchestration against git fixtures and the builder stub
// ---------------------------------------------------------------------------

test("staging orchestrates payload and generic builder with pinned arguments", async () => {
  const fixture = await makeStagingFixture();
  try {
    await installStubBuilder(fixture.framework);
    const summary = await buildAdventureIslandPwaStaging({ gameRoot: fixture.game, frameworkRoot: fixture.framework, runPayloadBuilder: fixturePayloadBuilder });

    // The stub received exactly the pinned CLI arguments.
    const stubArgs = JSON.parse(await readText(path.join(fixture.framework, "apps", "pwa", "scripts", "stub-args.json")));
    const payloadPath = path.join(fixture.game, "dist", "adventure-island-installation-bundle.json");
    const stagingDir = path.join(fixture.game, "dist", "staging", STAGING_APP_ID);
    assert.deepEqual(stubArgs, {
      "--bundle": payloadPath,
      "--app-id": STAGING_APP_ID,
      "--base-path": STAGING_BASE_PATH,
      "--output-dir": stagingDir,
    });
    assert.equal(STAGING_APP_ID, "adventure-island");
    assert.equal(STAGING_BASE_PATH, "/pwa/v2/world-travel/");

    // The payload is the deterministic product input.
    const payload = JSON.parse(await readText(payloadPath));
    assert.equal(payload.formatVersion, 1);
    assert.equal(payload.executables.length, 2);
    assert.deepEqual(
      payload.executables.map((entry) => entry.logicalModule),
      ["subsystems/base.mjs", "subsystems/adventure-map.mjs"],
    );
    // The canonical Content whitelist travels through staging intact: the two
    // classic presentation scripts, the read-only FSDB closure, and the
    // derived bootstrap AvatarPlan record — nothing else may be staged.
    assert.equal(payload.content.length, CANONICAL_CONTENT_COUNT);
    assert.ok(
      payload.content.some((entry) => entry.kind === "resource"
        && entry.namespace === "resource.Presentation"
        && entry.key === "controls/device-input.browser.js"),
      "the staged bundle must carry the pinned Controls classic IIFE",
    );
    assert.ok(
      payload.content.some((entry) => entry.kind === "resource"
        && entry.namespace === "resource.Presentation"
        && entry.key === "ms-field/ms-field.browser.js"),
      "the staged bundle must carry the ms-field classic IIFE",
    );
    assert.ok(
      payload.content.some((entry) => entry.kind === "record"
        && entry.namespace === AVATAR_PLAN_NAMESPACE
        && entry.key === AVATAR_PLAN_KEY),
      "the staged bundle must carry the derived bootstrap AvatarPlan record",
    );
    assert.ok(
      payload.content.some((entry) => entry.kind === "record"
        && entry.namespace === FIELD_PLAN_NAMESPACE
        && entry.key === FIELD_PLAN_KEY),
      "the staged bundle must carry the derived bootstrap AdventureFieldPlan record",
    );
    assert.ok(
      payload.content.some((entry) => entry.kind === "resource"
        && entry.namespace === "resource.Presentation"
        && entry.key === "cms-actor/cms-actor.browser.js"),
      "the staged bundle must retain the cms-actor classic IIFE for Avatar compatibility",
    );
    const identity = entry => [entry.kind, entry.namespace, entry.key].join("\0");
    const expectedIdentities = [
      ...canonicalAdventure.entries.map(identity),
      ...Object.keys(CONTENT_SCRIPT_SOURCE_BINDINGS),
    ].sort();
    assert.deepEqual(payload.content.map(identity).sort(), expectedIdentities, "staging includes exactly the reviewed content identities");

    // The builder output verifies against the product inputs.
    const generation = JSON.parse(await readText(path.join(stagingDir, "generation.json")));
    assert.equal(generation.appId, STAGING_APP_ID);
    assert.equal(generation.basePath, STAGING_BASE_PATH);
    const bundle = JSON.parse(await readInstallation(stagingDir));
    assert.match(bundle.bundleId, /^loomrealm-pwa-v2-[0-9a-f]{64}$/u);
    const { bundleId, ...payloadEcho } = bundle;
    assert.deepEqual(payloadEcho, payload);
    for (const artifact of ["index.html", "window.js", "session-worker.js", "worker-runner.js", "service-worker.js"]) {
      const facts = await lstat(path.join(stagingDir, artifact));
      assert.equal(facts.isFile(), true, `missing runtime artifact ${artifact}`);
    }
    await assertInstallShell(stagingDir);

    assert.equal(summary.appId, STAGING_APP_ID);
    assert.equal(summary.basePath, STAGING_BASE_PATH);
    assert.equal(summary.frameworkSha, fixture.frameworkSha);
    assert.equal(summary.bundleId, bundle.bundleId);

    // A second run succeeds over the stub-deleted staging directory.
    const second = await buildAdventureIslandPwaStaging({ gameRoot: fixture.game, frameworkRoot: fixture.framework, runPayloadBuilder: fixturePayloadBuilder });
    assert.equal(second.bundleId, bundle.bundleId);
  } finally {
    await rm(fixture.game, { recursive: true, force: true });
  }
});

test("staging refuses a Gitlink mismatch and an unchecked-out submodule", async () => {
  const mismatchFixture = await makeStagingFixture();
  try {
    await installStubBuilder(mismatchFixture.framework);
    runGit(mismatchFixture.framework, "commit", "--allow-empty", "-q", "-m", "drift");
    await assert.rejects(
      () => buildAdventureIslandPwaStaging({ gameRoot: mismatchFixture.game, frameworkRoot: mismatchFixture.framework, runPayloadBuilder: fixturePayloadBuilder }),
      /does not match the pinned repository Gitlink/,
    );
  } finally {
    await rm(mismatchFixture.game, { recursive: true, force: true });
  }

  const missingFixture = await makeStagingFixture();
  try {
    await installStubBuilder(missingFixture.framework);
    await rm(path.join(missingFixture.framework, ".git"), { recursive: true, force: true });
    await assert.rejects(
      () => buildAdventureIslandPwaStaging({ gameRoot: missingFixture.game, frameworkRoot: missingFixture.framework, runPayloadBuilder: fixturePayloadBuilder }),
      /not checked out/,
    );
  } finally {
    await rm(missingFixture.game, { recursive: true, force: true });
  }
});

test("staging refuses missing builder and missing framework build artifacts before any write", async () => {
  const noBuilder = await makeStagingFixture();
  try {
    await assert.rejects(
      () => buildAdventureIslandPwaStaging({ gameRoot: noBuilder.game, frameworkRoot: noBuilder.framework, runPayloadBuilder: fixturePayloadBuilder }),
      /does not contain the generic PWA builder/,
    );
    await assert.rejects(access(path.join(noBuilder.game, "dist", "staging")), /ENOENT/);
  } finally {
    await rm(noBuilder.game, { recursive: true, force: true });
  }

  const noArtifact = await makeStagingFixture();
  try {
    await installStubBuilder(noArtifact.framework);
    await rm(path.join(noArtifact.framework, "game-libs", "game-common-controls", "dist", "browser", "device-input.browser.js"));
    await assert.rejects(
      () => buildAdventureIslandPwaStaging({ gameRoot: noArtifact.game, frameworkRoot: noArtifact.framework, runPayloadBuilder: fixturePayloadBuilder }),
      /required LoomRealm build artifact/,
    );
    await assert.rejects(
      access(path.join(noArtifact.framework, "apps", "pwa", "scripts", "stub-args.json")),
      /ENOENT/,
      "the generic builder must never be invoked when preconditions fail",
    );
    await assert.rejects(access(path.join(noArtifact.game, "dist", "staging")), /ENOENT/);
  } finally {
    await rm(noArtifact.game, { recursive: true, force: true });
  }
});

test("staging refuses a symlinked staging target or ancestor without deleting anything", {
  skip: !symlinkSupport.ok && symlinkSupport.reason,
}, async () => {
  // The staging directory itself is a symlink into the protected tree.
  {
    const fixture = await makeStagingFixture();
    try {
      await installStubBuilder(fixture.framework);
      await mkdir(path.join(fixture.game, "dist", "staging"), { recursive: true });
      await symlink(path.join(fixture.game, "research"), path.join(fixture.game, "dist", "staging", STAGING_APP_ID), symlinkSupport.directoryType);
      const before = await snapshotTree(fixture.game);
      await assert.rejects(
        () => buildAdventureIslandPwaStaging({ gameRoot: fixture.game, frameworkRoot: fixture.framework, runPayloadBuilder: fixturePayloadBuilder }),
        /symlinked staging path|protected/,
      );
      assert.deepEqual(await snapshotTree(fixture.game), before, "nothing may be created or deleted through the symlink");
      await assert.rejects(
        access(path.join(fixture.framework, "apps", "pwa", "scripts", "stub-args.json")),
        /ENOENT/,
        "the builder (which rm -rf's its output dir) must never run against a symlinked target",
      );
    } finally {
      await rm(fixture.game, { recursive: true, force: true });
    }
  }

  // An ancestor of the staging directory is a symlink into the protected tree.
  {
    const fixture = await makeStagingFixture();
    try {
      await installStubBuilder(fixture.framework);
      await mkdir(path.join(fixture.game, "dist"), { recursive: true });
      await symlink(path.join(fixture.game, "research"), path.join(fixture.game, "dist", "staging"), symlinkSupport.directoryType);
      const before = await snapshotTree(fixture.game);
      await assert.rejects(
        () => buildAdventureIslandPwaStaging({ gameRoot: fixture.game, frameworkRoot: fixture.framework, runPayloadBuilder: fixturePayloadBuilder }),
        /symlinked staging path|protected/,
      );
      assert.deepEqual(await snapshotTree(fixture.game), before);
      await assert.rejects(
        access(path.join(fixture.framework, "apps", "pwa", "scripts", "stub-args.json")),
        /ENOENT/,
      );
    } finally {
      await rm(fixture.game, { recursive: true, force: true });
    }
  }
});

test("staging refuses a staging directory containing Git-tracked files", async () => {
  const fixture = await makeStagingFixture();
  try {
    await installStubBuilder(fixture.framework);
    const tracked = path.join(fixture.game, "dist", "staging", STAGING_APP_ID, "keep.txt");
    await mkdir(path.dirname(tracked), { recursive: true });
    await writeFile(tracked, "tracked content\n", "utf8");
    runGit(fixture.game, "add", "-f", "dist/staging/adventure-island/keep.txt");
    runGit(fixture.game, "commit", "-q", "-m", "track staging file");
    await assert.rejects(
      () => buildAdventureIslandPwaStaging({ gameRoot: fixture.game, frameworkRoot: fixture.framework, runPayloadBuilder: fixturePayloadBuilder }),
      /Git-tracked files/,
    );
    assert.equal(await readText(tracked), "tracked content\n");
    await assert.rejects(access(path.join(fixture.framework, "apps", "pwa", "scripts", "stub-args.json")), /ENOENT/);
  } finally {
    await rm(fixture.game, { recursive: true, force: true });
  }
});

test("staging verifies the builder's real output and fails on divergence", async () => {
  const fixture = await makeStagingFixture();
  const scripts = () => path.join(fixture.framework, "apps", "pwa", "scripts");
  try {
    await installStubBuilder(fixture.framework);
    const build = () => buildAdventureIslandPwaStaging({ gameRoot: fixture.game, frameworkRoot: fixture.framework, runPayloadBuilder: fixturePayloadBuilder });

    await writeFile(path.join(scripts(), "stub-mode"), "wrong-appid", "utf8");
    await assert.rejects(build, /generation\.json does not describe the pinned Adventure Island staging product/);

    await writeFile(path.join(scripts(), "stub-mode"), "no-bundleid", "utf8");
    await assert.rejects(build, /Unexpected offline fields|Invalid PWA launch/);

    await writeFile(path.join(scripts(), "stub-mode"), "missing-script", "utf8");
    await assert.rejects(build, /missing window\.js/);

    // Recovery: with a faithful builder output the same fixture succeeds.
    await rm(path.join(scripts(), "stub-mode"), { force: true });
    await assert.doesNotReject(build);
  } finally {
    await rm(fixture.game, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Real integration — requires the pinned LoomRealm workspace and generated
// SDK artifacts to be installed/built. CI prepares them and rejects skips.
// ---------------------------------------------------------------------------

const realBuilderPresent = await (async () => {
  try {
    await access(new URL("../../frameworks/loom-realm/apps/pwa/scripts/build-bundle.mjs", repoRoot));
    return true;
  } catch {
    return false;
  }
})();

test("real generic-builder integration produces a verifiable staging directory", {
  skip: !realBuilderPresent
    && "requires the pinned LoomRealm generic builder and its generated SDK artifacts; run npm ci and npm run build:bundle inside frameworks/loom-realm first",
}, async (t) => {
  // dist/staging/adventure-island is the product output of the from-source build;
  // the integration test stages the canonical legacy payload into its own directory.
  const isolated = path.join(repoRootPath, "dist", `staging-test-${process.pid}`);
  t.after(() => rm(isolated, { recursive: true, force: true }));
  const result = await buildAdventureIslandPwaStaging({
    payloadOutputFile: path.join(isolated, "adventure-island-installation-bundle.json"),
    stagingDir: path.join(isolated, "staging", STAGING_APP_ID),
  });
  assert.equal(result.appId, STAGING_APP_ID);
  assert.equal(result.basePath, STAGING_BASE_PATH);
  const expectedSha = runGit(repoRootPath, "rev-parse", "HEAD");
  // A legacy payload must never qualify as the current three-subsystem product.
  await assert.rejects(verifyStaging({ stagingDir: result.stagingDir, expectedSha }), /Unexpected game subsystems/);
  const options = { stagingDir: result.stagingDir, legacyFixture: true };
  const provenance = await verifyStaging(options);
  assert.equal(provenance.bundleId, result.bundleId);
  assert.equal(provenance.contentRecords, CANONICAL_CONTENT_COUNT);
  assert.equal(provenance.executableCount, result.executableCount);
  assert.deepEqual(await verifyStaging({ ...options, writeProvenance: false }), provenance);
  const generation = JSON.parse(await readText(path.join(result.stagingDir, "generation.json")));
  assert.equal(generation.appId, STAGING_APP_ID);
  assert.equal(generation.basePath, STAGING_BASE_PATH);
  for (const artifact of ["index.html", "window.js", "session-worker.js", "worker-runner.js", "service-worker.js"]) {
    await access(path.join(result.stagingDir, artifact));
  }
});
