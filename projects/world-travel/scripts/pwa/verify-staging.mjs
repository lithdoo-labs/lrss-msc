#!/usr/bin/env node
/** Record that the generic staging tree came from this commit and the pinned LoomRealm gitlink. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { assertInstallShell } from "./install-shell.mjs";
import { readInstallation, verifyOfflineRelease } from "../../../../tools/pwa/offline-release.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
}

function gitBlob(cwd, spec) {
  try{return execFileSync("git", ["-C", cwd, "show", spec],{stdio:["ignore","pipe","pipe"]});}catch(e){if(!spec.startsWith("HEAD:./"))throw e;return execFileSync("git",["-C",cwd,"show",spec.replace("HEAD:./","HEAD:")]);}
}

export async function verifyStaging({
  gameRoot = root,
  stagingDir = null,
  expectedSha = null,
  writeProvenance = true,
  legacyFixture = false,
} = {}) {
  const game = resolve(gameRoot);
  const dir = stagingDir ?? join(game, "dist", "staging", "adventure-island");
  const [bundle, generation, serviceWorker] = await Promise.all([
    readInstallation(dir).then(JSON.parse),
    readFile(join(dir, "generation.json"), "utf8").then(JSON.parse),
    readFile(join(dir, "service-worker.js"), "utf8"),
  ]);
  assert.equal(generation.version, 1);
  assert.equal(generation.appId, "adventure-island");
  assert.equal(generation.basePath, "/pwa/v2/world-travel/");
  assert.equal(bundle.formatVersion, 1);
  assert.match(bundle.bundleId ?? "", /^loomrealm-pwa-v2-[0-9a-f]{64}$/);
  // The generic builder fixture predates the settings subsystem. Release checks
  // always require the full product, even if all three manifests omit settings.
  const keys = ["adventure-map", "base"];
  if (!legacyFixture) keys.push("game-settings");
  const entry = JSON.parse(bundle.gameEntryText);
  const launch = JSON.parse(bundle.launchManifestText);
  assert.deepEqual(entry.subsystems.map(subsystem => subsystem.key).sort(), keys, "Unexpected game subsystems");
  const bindings = keys.map(key => ({key, module: "subsystems/" + key + ".mjs"}));
  assert.deepEqual(launch.subsystems.slice().sort((a, b) => a.key.localeCompare(b.key)), bindings);
  assert.deepEqual(bundle.executables.map(entry => entry.logicalModule).sort(), bindings.map(entry => entry.module));
  for (const entry of bundle.executables) {
    assert.equal(entry.mime, "text/javascript");
    assert.equal(entry.contentVersion, `sha256:${sha256(entry.source)}`);
    assert.doesNotMatch(entry.source, /\bfrom\s*["']@loomrealm(?:-game)?\//u);
  }
  assert.ok(bundle.content.some((entry) => entry.kind === "record"
    && entry.namespace === "struct.AdventureAvatarPlan"
    && entry.key === "bootstrap"));
  assert.equal(serviceWorker.includes("Service-Worker-Allowed"), false);
  for (const name of ["index.html", "window.js", "session-worker.js", "worker-runner.js"]) {
    assert.ok((await readFile(join(dir, name))).length > 0, name);
  }
  await assertInstallShell(dir, bundle);
  const offline = await verifyOfflineRelease({read: name => readFile(join(dir, name)),
    basePath: generation.basePath, appId: generation.appId, bundle});

  const gameSha = git(game, ["rev-parse", "HEAD"]);
  const frameworkSha = git(game, ["rev-parse", expectedSha ? "HEAD:frameworks/loom-realm" : ":frameworks/loom-realm"]);
  assert.equal(frameworkSha, git(resolve(game, "../../frameworks/loom-realm"), ["rev-parse", "HEAD"]));
  if (expectedSha) assert.equal(gameSha, expectedSha);
  const record = {
    version: 1,
    repository: "lithdoo-labs/lrss-msc",
    gameCommit: gameSha,
    frameworkCommit: frameworkSha,
    offline,
    gameSha256: sha256(gitBlob(game, "HEAD:./game.json")),
    launchSha256: sha256(gitBlob(game, "HEAD:./launch.pwa.json")),
    presentationSha256: sha256(gitBlob(game, "HEAD:./presentation.json")),
    bundleId: bundle.bundleId,
    contentRecords: bundle.content.length,
    executableCount: bundle.executables.length,
    fsdbRoot: "content/[FSDB]adventure",
  };
  const provenancePath = join(dir, "source-provenance.json");
  try {
    const existing = JSON.parse(await readFile(provenancePath, "utf8"));
    assert.deepEqual(existing, record, "staging provenance does not match this commit");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (!writeProvenance) throw new Error("PWA artifact is missing its provenance record");
    await mkdir(dirname(provenancePath), { recursive: true });
    await writeFile(provenancePath, `${JSON.stringify(record, null, 2)}\n`);
  }
  return record;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await verifyStaging({ expectedSha: process.env.EXPECTED_SHA || null });
  console.log(JSON.stringify(result));
}
