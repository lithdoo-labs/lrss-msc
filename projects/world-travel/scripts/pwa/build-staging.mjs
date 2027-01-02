#!/usr/bin/env node
/**
 * Stage only below the product dist directory, with a checked framework pin.
 * Both source inputs and file fixtures use the same public LoomRealm builder.
 * Verify the payload, install the product shell and seal the candidate in a
 * separate directory before replacing a previously qualified release.
 */
import { execFileSync } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { assertRepositoryFrameworkPin, buildAdventureIslandInstallationBundle } from "./build-installation-bundle.mjs";
import { INSTALL_BASE_PATH, assertInstallShell, writeInstallShell } from "./install-shell.mjs";
import { assertProductStatistics } from '../../../../tools/pwa/product-budget.mjs';
import { assertInstallationBudget } from './assert-installation-budget.mjs';
import { inspectStage, releaseNumber, sealProduct } from '../../../../tools/pwa/offline-release.mjs';
import { bundleJsonChunks } from '../../../../tools/pwa/payload-records.mjs';
import {verifyFieldKeys} from '../m11/scope.mjs';
import { buildFromPayload } from "./build-from-payload.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** Pinned product identity — never overridable from the command line. */
export const STAGING_APP_ID = "adventure-island";
export const STAGING_BASE_PATH = INSTALL_BASE_PATH;

const GENERIC_BUILDER = join("apps", "pwa", "scripts", "build-bundle.mjs");
const GENERIC_BUILDER_HELPERS = Object.freeze([
  join("apps", "pwa", "scripts", "build-bundle-core.mjs"),
  join("apps", "pwa", "scripts", "build-identity.mjs"),
  join("apps", "pwa", "scripts", "pwa-bundle-id.mjs"),
]);
const REQUIRED_BUILT_ARTIFACTS = Object.freeze([
  join("game-libs", "game-common-controls", "dist", "browser", "device-input.browser.js"),
  join("game-libs", "game-common-controls", "dist", "browser", "controls-settings.browser.js"),
]);
const RUNTIME_ARTIFACTS = Object.freeze([
  "index.html",
  "window.js",
  "session-worker.js",
  "worker-runner.js",
  "service-worker.js",
]);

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
        + 'this tool never upgrades or downloads the submodule itself',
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

/** Require an untracked path below dist. Validate before construction and
 * again before swapping directories so neither path can cross a symlink. */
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
      throw new Error(`refusing to hand a symlinked staging path to the generic builder: ${directory}`);
    }
    if (!facts.isDirectory()) {
      throw new Error(`the staging path exists but is not a directory: ${directory}`);
    }
  }
  const tracked = execFileSync("git", ["-C", game, "ls-files", "--", stagingDir],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  if (tracked !== "") {
    throw new Error(`refusing to stage into a directory containing Git-tracked files: ${stagingDir}`);
  }
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

/** Default payload step: the safe, deterministic product generator. */
async function defaultRunPayloadBuilder({ gameRoot, frameworkRoot, outputFile }) {
  return buildAdventureIslandInstallationBundle({ gameRoot, frameworkRoot, outputFile });
}

function defaultRunGenericBuilder({ builderScript, payload, stagingDir }) {
  return buildFromPayload({
    builderScript, payload, outputDir: stagingDir, appId: STAGING_APP_ID, basePath: STAGING_BASE_PATH,
  });
}

/** Verifies the generic builder's REAL outputs against the product inputs. */
async function verifyStagingOutput(stagingDir, payload) {
  const generation = JSON.parse(await readFile(join(stagingDir, "generation.json"), "utf8"));
  if (generation.appId !== STAGING_APP_ID || generation.basePath !== STAGING_BASE_PATH || generation.version !== 1
    || typeof generation.generation !== "string" || generation.generation.length === 0) {
    throw new Error(`generation.json does not describe the pinned Adventure Island staging product: ${JSON.stringify(generation)}`);
  }
  const {launch, distribution, statistics} = await inspectStage(stagingDir, {payload});
  const bundle = {...payload, bundleId: launch.bundleId};
  for (const artifact of RUNTIME_ARTIFACTS) {
    const facts = await pathFacts(join(stagingDir, artifact));
    if (facts === null || !facts.isFile()) {
      throw new Error(`the generic builder output is missing ${artifact}`);
    }
  }
  await assertInstallShell(stagingDir, bundle);
  return { generation, bundle, distribution, statistics };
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
 * Builder overrides are for file-path tests. Only the programmatic source build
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
    ? join(game, "dist", "staging", STAGING_APP_ID)
    : resolveGameRoot(isolatedStagingDir);
  const builder = builderScript === undefined ? join(framework, GENERIC_BUILDER) : resolveGameRoot(builderScript);

  // Preconditions — all fail closed before anything is written or deleted.
  const frameworkSha = assertRepositoryFrameworkPin(game, framework);
  await assertGenericBuilderPresent(framework, builder);
  await assertFrameworkBuildArtifacts(framework);
  await assertSafeStagingDirectory(game, stagingDir);
  if (fromPayload && (runPayloadBuilder === defaultRunPayloadBuilder || builderScript !== undefined ||
      runGenericBuilder !== defaultRunGenericBuilder || payloadOutputFile !== undefined)) {
    throw new TypeError("fromPayload requires an object builder without builder or file overrides");
  }

  const productTarget = relative(join(root, "dist", "staging", STAGING_APP_ID), stagingDir) === "";
  if (productTarget && !fromPayload) throw new Error("Use the full source build for World Travel staging");
  const payloadSummary = await runPayloadBuilder({ gameRoot: game, frameworkRoot: framework,
    ...(!fromPayload && { outputFile: payloadPath }) });
  const payloadFile = fromPayload ? undefined : payloadSummary.outputFile ?? payloadPath;
  const payload = fromPayload ? payloadSummary.payload : JSON.parse(await readFile(payloadFile, "utf8"));
  if (!payload) throw new TypeError("Expected a World Travel payload object");
  // Diagnostic builds may replace bootstrap, but must keep every map.
  const fields = payload.content.filter(e => e.namespace === "struct.AdventureFieldPlan");
  if (productTarget || (fromPayload && fields.length)) verifyFieldKeys(fields.map(e => e.key));
  assertInstallationBudget(payload);
  assertPublishableBundleContent(payload);

  await assertSafeStagingDirectory(game, stagingDir);
  await mkdir(dirname(stagingDir), { recursive: true });
  const outputDir = await mkdtemp(join(dirname(stagingDir), ".travel-build-"));
  try {
    const product = await runGenericBuilder({
      builderScript: builder, payloadPath: payloadFile, payload, stagingDir: outputDir,
    });
    if (product?.statistics) assertProductStatistics(product.statistics, STAGING_APP_ID);
    await writeInstallShell(outputDir, payload);
    const verified = await verifyStagingOutput(outputDir, payload);
    if (product?.outputDir !== outputDir || product.bundleId !== verified.bundle.bundleId ||
        product.generation !== verified.generation.generation || product.appId !== STAGING_APP_ID ||
        product.basePath !== STAGING_BASE_PATH) throw new Error("Unexpected LoomRealm build receipt");
    await sealProduct(product, release);
    const previousStagingDir = await publishCandidate(game, outputDir, stagingDir);
    return Object.freeze({
      release,
      distribution: verified.distribution,
      statistics: verified.statistics,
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
    await rm(outputDir, { recursive: true, force: true });
    throw error;
  }
}

function resolveGameRoot(value) {
  const candidate = String(value);
  if (candidate.length === 0) throw new TypeError("game root must be a non-empty path");
  return isAbsolute(candidate) ? candidate : resolve(candidate);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.error("Usage: node scripts/pwa/build-staging.mjs is internal. Use npm run pwa:staging to build all maps.");
  process.exitCode = 2;
}
