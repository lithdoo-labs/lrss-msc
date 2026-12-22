/**
 * Product install shell laid on top of LoomRealm's generic PWA builder.
 *
 * The generic builder ships a browser page titled "LoomRealm PWA" and does
 * not emit a web app manifest. Chrome and Edge only offer Install (an app
 * in the Start menu, not a browser shortcut) when this page links a manifest
 * with a name, start_url, scope, and real 192 and 512 PNG icons, and when
 * display is fullscreen, standalone, minimal-ui, or window-controls-overlay.
 * display fullscreen is what opens that installed app over the whole screen
 * without a second click on the in-game fullscreen button.
 * viewport-fit=cover paints that window through the status-bar inset,
 * so the activity window background stays behind the game.
 */
import { decodePng, encodePng, paintIcon as paintProductIcon } from "../../../../tools/pwa/product-icon.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { startupStatusHtml } from "../../../../tools/pwa/startup-status.mjs";

import {productScope} from "../../../../tools/pwa/product-scope.mjs";
export const INSTALL_BASE_PATH = productScope("world-travel");
export const INSTALL_NAME = "Adventure Island";
export const INSTALL_SHORT_NAME = "Adventure";
export const INSTALL_DISPLAY = "fullscreen";
export const INSTALL_THEME_COLOR = "#1860a8";
export const INSTALL_MANIFEST = "manifest.json";
export const INSTALL_ICONS = Object.freeze([
  Object.freeze({ file: "icons/icon-192.png", size: 192 }),
  Object.freeze({ file: "icons/icon-512.png", size: 512 }),
]);

export { decodePng, encodePng };
export const paintIcon = size => paintProductIcon(size, "world-travel");

export function installManifest() {
  return {
    id: INSTALL_BASE_PATH,
    name: INSTALL_NAME,
    short_name: INSTALL_SHORT_NAME,
    lang: "en",
    start_url: INSTALL_BASE_PATH,
    scope: INSTALL_BASE_PATH,
    display: INSTALL_DISPLAY,
    display_override: [INSTALL_DISPLAY, "standalone"],
    background_color: INSTALL_THEME_COLOR,
    theme_color: INSTALL_THEME_COLOR,
    icons: INSTALL_ICONS.map(({ file, size }) => ({
      src: file + "?v=2030000",
      sizes: `${size}x${size}`,
      type: "image/png",
      purpose: "any",
    })),
  };
}

export function installIndexHtml(bundle) {
  return [
    "<!doctype html>",
    "<html lang=\"en\">",
    "<head>",
    "<meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\">",
    `<meta name="theme-color" content="${INSTALL_THEME_COLOR}">`,
    "<meta name=\"mobile-web-app-capable\" content=\"yes\">",
    "<meta name=\"apple-mobile-web-app-capable\" content=\"yes\">",
    "<meta name=\"apple-mobile-web-app-status-bar-style\" content=\"black-translucent\">",
    `<meta name="apple-mobile-web-app-title" content="${INSTALL_SHORT_NAME}">`,
    `<title>${INSTALL_NAME}</title>`,
    `<link rel="manifest" href="./${INSTALL_MANIFEST}">`,
    "<link rel=\"icon\" href=\"./icons/icon-192.png?v=2030000\" sizes=\"192x192\" type=\"image/png\">",
    "<link rel=\"apple-touch-icon\" href=\"./icons/icon-192.png?v=2030000\">",
    "</head>",
    `<body>${startupStatusHtml(bundle)}<script type="module" src="./bootstrap.js"></script></body>`,
    "</html>",
    "",
  ].join("\n");
}

/** Write manifest.json, both icons, and the page that links them. */
export async function writeInstallShell(stagingDir, bundle) {
  const manifest = installManifest();
  await writeFile(join(stagingDir, "bootstrap.js"), await readFile(new URL("../../../../tools/pwa/product-bootstrap.mjs", import.meta.url)));
  await writeFile(join(stagingDir, INSTALL_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  for (const icon of INSTALL_ICONS) {
    const file = join(stagingDir, icon.file);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, encodePng(icon.size, icon.size, paintIcon(icon.size)));
  }
  await writeFile(join(stagingDir, "index.html"), installIndexHtml(bundle), "utf8");
  return manifest;
}

/** Fail unless the staging page is an installable fullscreen app. */
export async function assertInstallShell(stagingDir, bundle) {
  const html = await readFile(join(stagingDir, "index.html"), "utf8");
  if (html !== installIndexHtml(bundle)) throw new Error("index.html is not the Adventure Island install shell");
  const manifest = JSON.parse(await readFile(join(stagingDir, INSTALL_MANIFEST), "utf8"));
  const expected = installManifest();
  if (JSON.stringify(manifest) !== JSON.stringify(expected)) {
    throw new Error("manifest.json does not describe the fullscreen Adventure Island install");
  }
  for (const icon of INSTALL_ICONS) {
    const decoded = decodePng(await readFile(join(stagingDir, icon.file)));
    if (decoded.width !== icon.size || decoded.height !== icon.size) {
      throw new Error(`${icon.file} is ${decoded.width}x${decoded.height}, expected ${icon.size}`);
    }
    if (!decoded.rgba.equals(paintIcon(icon.size))) throw new Error(icon.file + " does not match the return scroll");
  }
}
