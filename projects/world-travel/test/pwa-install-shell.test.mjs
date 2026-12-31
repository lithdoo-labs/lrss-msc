import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  INSTALL_BASE_PATH,
  INSTALL_DISPLAY,
  INSTALL_NAME,
  assertInstallShell,
  decodePng,
  encodePng,
  paintIcon,
  writeInstallShell,
} from "../scripts/pwa/install-shell.mjs";

test("icon png bytes round-trip to the same pixels", () => {
  const rgba = paintIcon(48);
  const decoded = decodePng(encodePng(48, 48, rgba));
  assert.equal(decoded.width, 48);
  assert.equal(decoded.height, 48);
  assert.ok(decoded.rgba.equals(rgba));
});

test("install shell is a fullscreen app with 192 and 512 icons", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "adventure-install-shell-"));
  try {
    await writeInstallShell(dir);
    await assertInstallShell(dir);
    const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8"));
    const html = await readFile(path.join(dir, "index.html"), "utf8");
    assert.equal(manifest.name, INSTALL_NAME);
    assert.equal(manifest.short_name, "Adventure");
    assert.equal(manifest.display, INSTALL_DISPLAY);
    assert.deepEqual(manifest.display_override, ["fullscreen", "standalone"]);
    assert.equal(INSTALL_BASE_PATH, "/pwa/v3/world-travel/");
    assert.equal(manifest.start_url, INSTALL_BASE_PATH);
    assert.equal(manifest.scope, INSTALL_BASE_PATH);
    assert.equal(manifest.id, INSTALL_BASE_PATH);
    assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ["192x192", "512x512"]);
    assert.ok(manifest.icons.every((icon) => icon.purpose === "any" && icon.type === "image/png"));
    assert.match(html, /name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/);
    assert.match(html, /rel="manifest" href="\.\/manifest\.json"/);
    assert.match(html, /<script type="module" src="\.\/bootstrap\.js"><\/script>/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
