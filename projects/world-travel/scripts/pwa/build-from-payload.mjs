/**
 * M11 receives an already assembled v1 object. Use the pinned framework's
 * validator and v2 packer directly, without a second whole-file JSON pass.
 * World Travel supplies its own index.html after the runtime receipt is built.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function buildFromPayload({ frameworkRoot, payload, appId, basePath, outputDir }) {
  const pwa = join(frameworkRoot, "apps", "pwa");
  const load = file => import(pathToFileURL(join(pwa, file)).href);
  const { validatePwaBundlePayload } = await load("scripts/build-bundle.mjs");
  const { deriveProductGeneration, emitProductArtifacts } = await load("scripts/build-identity.mjs");
  const { buildPacks } = await load("scripts/build-packs.mjs");
  const { pwaBundleId } = await load("scripts/pwa-bundle-id.mjs");
  const { buildReceipt } = await load("scripts/finalize-offline-release.mjs");
  const { launchPath, wire } = await load("src/offline-format.mjs");
  validatePwaBundlePayload(payload);

  // Order, output names and bundle mode participate in the shell generation.
  const entries = ["window", "session-worker", "worker-runner", "service-worker"].map(name => ({
    input: join(pwa, "src", (name === "window" || name === "service-worker" ? "bundle-" : "") + name + "-entry.ts"),
    output: name + ".js",
  }));
  const definitions = { __LOOMREALM_BUNDLE__: "true" };
  const generation = await deriveProductGeneration(entries, pwa, definitions);
  await emitProductArtifacts(entries, outputDir, pwa, generation, definitions);
  const { index, packBytes } = await buildPacks(outputDir, payload);
  const bundleId = pwaBundleId(generation, index.sha256);
  await writeFile(join(outputDir, launchPath), wire({ bundleId, index, packBytes, presentation: payload.presentation }));
  await writeFile(join(outputDir, "generation.json"), wire({ version: 1, generation, appId, basePath }));
  const product = { outputDir, appId, basePath, generation, bundleId };
  return { ...product, receipt: await buildReceipt(product) };
}
