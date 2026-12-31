#!/usr/bin/env node
/**
 * Adventure Island PWA staging orchestration — Stage 4B-0 (product side).
 *
 * Fail-closed orchestration around the pinned LoomRealm builder and offline finalizer.
 *
 *   1. Preconditions are verified BEFORE anything is written: the checked-out
 *      LoomRealm HEAD must equal the repository Gitlink (the only trusted
 *      pin; never auto-updated or downloaded here), the generic builder
 *      script plus its helpers must actually exist in the submodule, and the
 *      builder's required build artifacts (game-common-controls browser
 *      bundle, esbuild toolchain) must be present. Any missing precondition
 *      exits non-zero with upgrade/build guidance.
 *   2. The default path builds the small v1 payload file. An explicit M11
 *      source build can hand over the v1 object directly.
 *   3. The default path invokes the REAL generic builder CLI with pinned arguments
 *      (--app-id adventure-island --base-path /pwa/v2/world-travel/) and a
 *      single fixed, untracked staging directory
 *      <repo>/dist/staging/adventure-island/ — no CLI override exists. The
 *      generic builder recursively deletes that directory, so the existing
 *      path chain is verified symlink-free, untracked, and outside every
 *      protected tree BEFORE the builder is spawned. Object builds use the
 *      same upstream validation, generation and packing functions in a new
 *      directory. Only a verified and sealed build may replace its target.
 *   4. The builder's real outputs are verified: generation.json
 *      (appId/basePath), installation-index.json and verified packs (matching the
 *      product payload), index.html and the four runtime scripts.
 *   5. The builder receipt binds these outputs to the final product shell.
 *      Chromium installation and offline restarts run separately in CI.
 *
 * No production ports, Docker, reverse proxy, or deployment is touched.
 */
import { spawnSync } from "node:child_process";
import { execFileSync } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { assertRepositoryFrameworkPin, buildAdventureIslandInstallationBundle } from "./build-installation-bundle.mjs";
import { INSTALL_BASE_PATH, assertInstallShell, writeInstallShell } from "./install-shell.mjs";
import { assertInstallationBudget } from './assert-installation-budget.mjs';
import { inspectStage, releaseNumber, sealProduct } from '../../../../tools/pwa/offline-release.mjs';
import { bundleJsonChunks } from '../../../../tools/pwa/payload-records.mjs';
import { buildFromPayload } from "./build-from-payload.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** Pinned product identity — never overridable from the command line. */
export const STAGING_APP_ID = "adventure-island";
export const STAGING_BASE_PATH = INSTALL_BASE_PATH;

const GENERIC_BUILDER = join("apps", "pwa", "scripts", "build-bundle.mjs");
const GENERIC_BUILDER_HELPERS = Object.freeze([
  join("apps", "pwa", "scripts", "build-identity.mjs"),
  join("apps", "pwa", "scripts", "pwa-bundle-id.mjs"),
]);
const REQUIRED_BUILT_ARTIFACTS = Object.freeze([
  join("game-libs", "game-common-controls", "dist", "browser", "device-input.browser.js"),
]);
const RUNTIME_ARTIFACTS = Object.freeze([
  "index.html",
  "window.js",
  "session-worker.js",
  "worker-runner.js",
  "service-worker.js",
]);
/** Verified upstream revision that provides the generic builder. */
const UPSTREAM_GENERIC_BUILDER_REVISION = "93648192323bf5f57996b7b54cbae641d8a53fdb";

const SENSITIVE_MARKERS = Object.freeze(["research", "glm-work", "task/"]);

/** M8.5 retains validated Mob.wz source-location labels in JSON/validators. No raw archive is published. */
export function assertNoRawArchiveEntries(payload){
  for(const entry of payload.content??[]){
    if(/\.(?:wz|raw)(?:$|[/\\])/iu.test(`${entry.namespace}/${entry.key}`)||/wz|octet-stream/iu.test(entry.mime??''))
      throw new Error('raw WZ/archive Content is not publishable');
    if(entry.kind==='resource'&&Buffer.from(entry.body??'','base64').subarray(0,4).toString('ascii')==='PKG1')
      throw new Error('raw WZ archive bytes are not publishable');
  }
}

export function assertPublishableBundleContent(bundle) {
  assertNoRawArchiveEntries(bundle);
  // Every split is between records, so a marker or path stays in one chunk.
  for (const text of bundleJsonChunks(bundle)) {
    for (const marker of SENSITIVE_MARKERS) {
      if (text.includes(marker)) throw new Error(`the staging bundle unexpectedly contains "${marker}"`);
    }
    if (/(?:^|[/\\"'\x60])\.raw(?=$|[/\\"'\x60])/iu.test(text)) {
      throw new Error('the staging bundle unexpectedly contains a ".raw" path');
    }
  }
}

function insideDirectory(base, candidate) {
  const relativePath = relative(base, candidate);
  return relativePath !== "" && !relativePath.startsWith("..") && !isAbsolute(relativePath);
}

async function pathFacts(target) {
  try {
    return await lstat(target);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

// ---------------------------------------------------------------------------
// Preconditions (all verified before any write)
// ---------------------------------------------------------------------------

async function assertGenericBuilderPresent(framework, builderScript) {
  const facts = await pathFacts(builderScript);
  if (facts === null || !facts.isFile()) {
    throw new Error(
      `the pinned LoomRealm checkout does not contain the generic PWA builder at ${relative(framework, builderScript)}; `
        + `Stage 4B requires a maintainer PR updating the loom-realm Gitlink to a revision with apps/pwa/scripts/build-bundle.mjs `
        + `(verified upstream: ${UPSTREAM_GENERIC_BUILDER_REVISION}); this tool never upgrades or downloads the submodule itself`,
    );
  }
  for (const helper of GENERIC_BUILDER_HELPERS) {
    const helperFacts = await pathFacts(join(framework, helper));
    if (helperFacts === null || !helperFacts.isFile()) {
      throw new Error(`the generic PWA builder is missing its helper ${helper} — the submodule checkout is inconsistent`);
    }
  }
}

async function assertFrameworkBuildArtifacts(framework) {
  for (const artifact of REQUIRED_BUILT_ARTIFACTS) {
    const facts = await pathFacts(join(framework, artifact));
    if (facts === null || !facts.isFile()) {
      throw new Error(
        `required LoomRealm build artifact ${artifact} is missing — run the framework's build `
          + "(`npm install` and the game-libs build) inside the pinned loom-realm checkout first",
      );
    }
  }
  const esbuildLocations = [
    join(framework, "apps", "pwa", "node_modules", "esbuild"),
    join(framework, "node_modules", "esbuild"),
  ];
  if (!esbuildLocations.some((location) => existsSync(join(location, "package.json")))) {
    throw new Error(
      "esbuild is not installed inside the pinned loom-realm checkout (the generic builder bundles its runtime scripts with it) "
        + "— run `npm install` inside frameworks/loom-realm/ first",
    );
  }
}

/**
 * The generic builder recursively deletes the staging directory, so every
 * EXISTING segment of <repo>/dist/staging/adventure-island must be a real
 * directory (no symlinks anywhere in the chain — a symlink would be deleted
 * through), must contain no Git-tracked files, and must stay out of every
 * protected tree. Missing segments are fine (the builder creates them under
 * the validated chain). The same checks protect isolated M11 staging.
 */
async function assertSafeStagingDirectory(game, stagingDir) {
  const distRoot = join(game, "dist");
  if (!insideDirectory(distRoot, stagingDir)) {
    throw new Error(`internal error: the staging directory must live under <repo>/dist/ (fail closed): ${stagingDir}`);
  }
  const relativeToRepo = relative(game, stagingDir).replaceAll("\\", "/");
  for (const forbidden of ["research/", "glm-work/", "task/", "frameworks/", ".github/", "apps/", "systems/"]) {
    if (relativeToRepo === forbidden.slice(0, -1) || relativeToRepo.startsWith(forbidden)) {
      throw new Error(`refusing to stage into a protected tree: ${stagingDir}`);
    }
  }
  const chain = relative(distRoot, stagingDir).split(sep).filter((segment) => segment !== "" && segment !== "." && segment !== "..");
  let current = distRoot;
  const existingChain = [distRoot];
  for (const segment of chain) {
    current = join(current, segment);
    existingChain.push(current);
  }
  for (const directory of existingChain) {
    const facts = await pathFacts(directory);
    if (facts === null) break; // deeper missing segments are created by the builder under the validated chain
    if (facts.isSymbolicLink()) {
      throw new Error(`refusing to hand a symlinked staging path to the generic builder (it would rm -rf through it): ${directory}`);
    }
    if (!facts.isDirectory()) {
      throw new Error(`the staging path exists but is not a directory: ${directory}`);
    }
  }
  const tracked = execFileSync("git", ["-C", game, "ls-files", "--", stagingDir],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  if (tracked !== "") {
    throw new Error(`refusing to stage into a directory containing Git-tracked files (the generic builder would delete them): ${stagingDir}`);
  }
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

/** Default payload step: the safe, deterministic product generator. */
async function defaultRunPayloadBuilder({ gameRoot, frameworkRoot, outputFile }) {
  return buildAdventureIslandInstallationBundle({ gameRoot, frameworkRoot, outputFile });
}

/** Default generic-builder step: the real upstream CLI with pinned arguments. */
function defaultRunGenericBuilder({ builderScript, payloadPath, stagingDir }) {
  const result = spawnSync(
    process.execPath,
    [
      builderScript,
      "--bundle", payloadPath,
      "--app-id", STAGING_APP_ID,
      "--base-path", STAGING_BASE_PATH,
      "--output-dir", stagingDir,
    ],
    { cwd: dirname(builderScript), encoding: "utf8" },
  );
  if (result.error !== undefined) {
    throw new Error(`failed to execute the generic PWA builder: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const details = `${result.stderr}\n${result.stdout}`.trim();
    throw new Error(`the generic PWA builder failed (exit ${result.status}): ${details.slice(-2000)}`);
  }
  return JSON.parse(result.stdout.trimEnd().split("\n").at(-1));
}

/** Verifies the generic builder's REAL outputs against the product inputs. */
async function verifyStagingOutput(stagingDir, payload) {
  const generation = JSON.parse(await readFile(join(stagingDir, "generation.json"), "utf8"));
  if (generation.appId !== STAGING_APP_ID || generation.basePath !== STAGING_BASE_PATH || generation.version !== 1
    || typeof generation.generation !== "string" || generation.generation.length === 0) {
    throw new Error(`generation.json does not describe the pinned Adventure Island staging product: ${JSON.stringify(generation)}`);
  }
  const {launch, distribution} = await inspectStage(stagingDir, {payload});
  const bundle = {...payload, bundleId: launch.bundleId};
  assertPublishableBundleContent(bundle);
  for (const artifact of RUNTIME_ARTIFACTS) {
    const facts = await pathFacts(join(stagingDir, artifact));
    if (facts === null || !facts.isFile()) {
      throw new Error(`the generic builder output is missing ${artifact}`);
    }
  }
  await assertInstallShell(stagingDir, bundle);
  return { generation, bundle, distribution };
}

// A failed build leaves the previous release in place. Preserve its directory
// on successful replacement as well, so rollback never depends on rebuilding.
async function publishCandidate(game, candidate, target) {
  await assertSafeStagingDirectory(game, target);
  const prior = await pathFacts(target);
  const backup = prior ? candidate + "-previous" : undefined;
  if (prior) await rename(target, backup);
  try {
    await rename(candidate, target);
  } catch (error) {
    if (prior) await rename(backup, target);
    throw error;
  }
  return backup;
}

/**
 * Builder overrides are for CLI-path tests. Only the programmatic source build
 * can select fromPayload and supply a payload object and isolated stagingDir.
 */
export async function buildAdventureIslandPwaStaging({
  gameRoot = root,
  frameworkRoot,
  fromPayload = false,
  payloadOutputFile,
  builderScript,
  runPayloadBuilder = defaultRunPayloadBuilder,
  runGenericBuilder = defaultRunGenericBuilder,
  release = releaseNumber(),
  stagingDir: isolatedStagingDir,
} = {}) {
  const game = resolveGameRoot(gameRoot);
  const framework = frameworkRoot === undefined ? join(game, "../../frameworks/loom-realm") : resolveGameRoot(frameworkRoot);
  const payloadPath = payloadOutputFile === undefined
    ? join(game, "dist", "adventure-island-installation-bundle.json")
    : resolveGameRoot(payloadOutputFile);
  const stagingDir = isolatedStagingDir === undefined
    ? join(game, "dist", fromPayload ? "m11/native" : "staging", STAGING_APP_ID)
    : resolveGameRoot(isolatedStagingDir);
  const builder = builderScript === undefined ? join(framework, GENERIC_BUILDER) : resolveGameRoot(builderScript);

  // Preconditions — all fail closed before anything is written or deleted.
  const frameworkSha = assertRepositoryFrameworkPin(game, framework);
  await assertGenericBuilderPresent(framework, builder);
  await assertFrameworkBuildArtifacts(framework);
  await assertSafeStagingDirectory(game, stagingDir);
  if (fromPayload && (runPayloadBuilder === defaultRunPayloadBuilder || builderScript !== undefined ||
      runGenericBuilder !== defaultRunGenericBuilder || payloadOutputFile !== undefined)) {
    throw new TypeError("fromPayload requires an object builder without CLI or file overrides");
  }

  const payloadSummary = await runPayloadBuilder({ gameRoot: game, frameworkRoot: framework,
    ...(!fromPayload && { outputFile: payloadPath }) });
  const payloadFile = fromPayload ? undefined : payloadSummary.outputFile ?? payloadPath;
  const payload = fromPayload ? payloadSummary.payload : JSON.parse(await readFile(payloadFile, "utf8"));
  if (!payload) throw new TypeError("Expected a World Travel payload object");
  assertInstallationBudget(payload); // Protect injected/prebuilt paths before staging deletion.

  let outputDir = stagingDir;
  if (fromPayload) {
    await assertSafeStagingDirectory(game, stagingDir);
    await mkdir(dirname(stagingDir), { recursive: true });
    outputDir = await mkdtemp(join(dirname(stagingDir), ".travel-build-"));
  }
  try {
    const product = fromPayload
      ? await buildFromPayload({ frameworkRoot: framework, payload, outputDir,
          appId: STAGING_APP_ID, basePath: STAGING_BASE_PATH })
      : await runGenericBuilder({ builderScript: builder, payloadPath: payloadFile, stagingDir });
    await writeInstallShell(outputDir, payload);
    const verified = await verifyStagingOutput(outputDir, payload);
    if (product?.outputDir !== outputDir || product.bundleId !== verified.bundle.bundleId ||
        product.generation !== verified.generation.generation || product.appId !== STAGING_APP_ID ||
        product.basePath !== STAGING_BASE_PATH) throw new Error("Unexpected LoomRealm build receipt");
    await sealProduct(product, release);
    const previousStagingDir = fromPayload ? await publishCandidate(game, outputDir, stagingDir) : undefined;
    return Object.freeze({
      release,
      distribution: verified.distribution,
      appId: STAGING_APP_ID,
      basePath: STAGING_BASE_PATH,
      stagingDir,
      ...(previousStagingDir && { previousStagingDir }),
      ...(payloadFile && { payloadOutputFile: payloadFile }),
      executableCount: payload.executables.length,
      contentCount: payload.content.length,
      bundleId: verified.bundle.bundleId,
      generation: verified.generation.generation,
      frameworkSha,
    });
  } catch (error) {
    // Only our newly created scratch directory can be discarded on failure.
    if (fromPayload) await rm(outputDir, { recursive: true, force: true });
    throw error;
  }
}

function resolveGameRoot(value) {
  const candidate = String(value);
  if (candidate.length === 0) throw new TypeError("game root must be a non-empty path");
  return isAbsolute(candidate) ? candidate : resolve(candidate);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length > 2) {
    console.error("Usage: node scripts/pwa/build-staging.mjs   (no arguments; app id, base path, and staging directory are pinned)");
    process.exitCode = 2;
  } else {
    try {
      const result = await buildAdventureIslandPwaStaging();
      console.log("Prepared Adventure Island PWA staging via the LoomRealm generic builder");
      console.log(JSON.stringify(result));
    } catch (cause) {
      console.error(`build-staging: ${cause.message}`);
      console.error("Stage 4B-0 fail closed: nothing was written or deleted. A local staging build is not a Chromium/Service-Worker E2E.");
      process.exitCode = 1;
    }
  }
}
