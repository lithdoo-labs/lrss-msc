/** Keep World Travel on the pinned framework's public, receipt-producing API.
 * Both file-backed and M11 inputs have already passed the product checks.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { productShell } from "../../../../tools/pwa/product-update.mjs";

export async function buildFromPayload({
  frameworkRoot, payload, appId, basePath, outputDir,
  builderScript = join(frameworkRoot, "apps", "pwa", "scripts", "build-bundle.mjs"),
}) {
  const { buildPwaBundle } = await import(pathToFileURL(builderScript).href);
  return buildPwaBundle({ payload, appId, basePath, outputDir, shell: productShell });
}
