import { copyFile, cp, mkdir, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildFromPayload } from "../scripts/pwa/build-from-payload.mjs";
import { writeInstallShell } from "../scripts/pwa/install-shell.mjs";
import { createGameServer, prefix } from "../scripts/test-hub/serve.mjs";
import { sealProduct } from "../../../tools/pwa/offline-release.mjs";

// Build a complete isolated release so the browser sees the same sealed
// shell, paged index and packs as it would for a regular staging directory.
export async function servePwaFixture(t, payload) {
  const work = await mkdtemp(join(tmpdir(), "adventure-pwa-fixture-"));
  const outputDir = join(work, "staging");
  let server;
  t.after(async () => {
    if (server?.listening) {
      await new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      });
    }
    await rm(work, { recursive: true, force: true });
  });
  const product = await buildFromPayload({
    frameworkRoot: fileURLToPath(new URL("../../../frameworks/loom-realm", import.meta.url)),
    appId: "adventure-island", basePath: prefix, outputDir, payload,
  });
  await writeInstallShell(outputDir, payload);
  await sealProduct(product);
  server = createGameServer(outputDir);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return { bundleId: product.bundleId, url: "http://127.0.0.1:" + server.address().port + prefix };
}

export async function copyPwaControls(sourceRoot, fixtureRoot) {
  const controls = "frameworks/loom-realm/game-libs/game-common-controls/dist/browser";
  await mkdir(join(fixtureRoot, controls), { recursive: true });
  for (const name of ["device-input.browser.js", "controls-settings.browser.js"]) {
    await copyFile(join(sourceRoot, "../..", controls, name), join(fixtureRoot, controls, name));
  }
}

/** The map inventory and map FSDB tables are build inputs alongside the published closure. */
export async function copyPwaContentInputs(sourceRoot, fixtureRoot, contentSources) {
  const fsdb = join("content", "[FSDB]adventure");
  for (const entry of await readdir(join(sourceRoot, fsdb), { withFileTypes: true })) {
    if (entry.isDirectory() && /^\[(struct|group)\]map\./u.test(entry.name)) {
      await cp(join(sourceRoot, fsdb, entry.name), join(fixtureRoot, fsdb, entry.name), { recursive: true });
    }
  }
  for (const file of ["scripts/wz_fsdb/village-walk-map-ids.txt", ...contentSources]) {
    const dest = join(fixtureRoot, file);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(join(sourceRoot, file), dest);
  }
}

// Windows may allow junctions but deny ordinary symlinks. Both are real
// reparse points reported by lstat as links. Keep file links where supported.
export async function probePwaLinks() {
  const dir = await mkdtemp(join(tmpdir(), "adventure-pwa-link-probe-"));
  try {
    const target = join(dir, "missing");
    const link = join(dir, "link");
    try {
      await symlink(target, link, "file");
      return { ok: true, directoryType: "dir", outputType: "file" };
    } catch (error) {
      if (process.platform !== "win32" || error.code !== "EPERM") throw error;
      await symlink(target, link, "junction");
      return { ok: true, directoryType: "junction", outputType: "junction" };
    }
  } catch (error) {
    if (!["EPERM", "ENOSYS", "EACCES", "ENOTSUP"].includes(error.code)) throw error;
    return { ok: false, reason: `filesystem links unavailable (${error.code})` };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Keep links in the listing without following them when checking for side effects.
export async function snapshotTree(root) {
  const entries = [];
  const walk = async (dir, prefix) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const relativePath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      entries.push(`${entry.isDirectory() ? "d" : entry.isSymbolicLink() ? "l" : "f"} ${relativePath}`);
      if (entry.isDirectory()) await walk(join(dir, entry.name), relativePath);
    }
  };
  await walk(root, "");
  return entries.sort();
}
