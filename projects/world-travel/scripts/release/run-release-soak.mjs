#!/usr/bin/env node
/**
 * 30-minute release qualification (or shorter bounded cycles).
 *
 * PowerShell example (full qualification):
 *   $env:ADVENTURE_RELEASE_SOAK_MS='1800000'
 *   npm.cmd run release:soak
 *
 * Ordinary bounded dev check (default 6 resize cycles, no duration gate):
 *   node scripts/release/run-release-soak.mjs
 */
import { spawn, spawnSync } from "node:child_process";
import { createGameServer, prefix } from "../test-hub/serve.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const soakTest = path.join(repoRoot, "test", "pwa-release-soak.e2e.test.mjs");
const env = { ...process.env, LOOMREALM_PWA_BASE_PATH: prefix };
if (!env.ADVENTURE_RELEASE_SOAK_MS && !env.ADVENTURE_RELEASE_SOAK_CYCLES) {
  env.ADVENTURE_RELEASE_SOAK_CYCLES = String(6);
}
const qualification = Number(env.ADVENTURE_RELEASE_SOAK_MS ?? 0) > 0
  || Number(env.ADVENTURE_RELEASE_SOAK_CYCLES ?? 0) > 6;

const staging = process.platform === "win32"
  ? spawnSync(
    process.env.ComSpec ?? "C:\\Windows\\System32\\cmd.exe",
    ["/d", "/s", "/c", "npm.cmd run pwa:staging"],
    { cwd: repoRoot, env, stdio: "inherit", shell: false },
  )
  : spawnSync("npm", ["run", "pwa:staging"], { cwd: repoRoot, env, stdio: "inherit", shell: false });
if (staging.error) throw staging.error;
if (staging.status !== 0) process.exit(staging.status ?? 1);

// Serve the product in place. The framework checkout is shared with other builds.
const server = createGameServer();
await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
try {
  env.LOOMREALM_PWA_URL = "http://127.0.0.1:" + server.address().port + prefix;
  const tests = qualification ? [path.join(repoRoot, "test", "pwa-browser.e2e.test.mjs"), soakTest] : [soakTest];
  for (const file of tests) {
    const child = spawn(process.execPath, ["--test", file], { cwd: repoRoot, env, stdio: "inherit" });
    const status = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", code => resolve(code ?? 1));
    });
    if (status !== 0) {
      process.exitCode = status;
      break;
    }
  }
} finally {
  const closed = new Promise(resolve => server.close(resolve));
  server.closeAllConnections();
  await closed;
}
