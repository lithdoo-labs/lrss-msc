/**
 * Source-route inputs for the env-gated tests.
 *
 * `scripts/source-build/build.mjs` emits fixtures for the env-gated tests. The
 * M8.7 candidate it emits embeds the M8.6 package composed in the same run, so
 * the compiler verifies it through the source route: the complete-skill
 * candidate (`M86_COMPLETE_CANDIDATE`) and the M8.5 base (`M85_SOURCE_BASE`).
 * Without `M85_SOURCE_BASE` the tests keep the historical route and require the
 * frozen reviewed package.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const complete = () => process.env.M86_COMPLETE_CANDIDATE;
const base = () => process.env.M85_SOURCE_BASE;

/** True when the from-source fixtures are configured. */
export const sourceRoute = () => Boolean(base() && complete());

/** Fixture files the source route reads. */
export function sourceFixturePaths() {
  return sourceRoute() ? [resolve(complete()), resolve(base())] : [];
}

/** Extra read permissions and flags the compiler CLI needs on the source route (it bundles the worker). */
export function sourceCliPermissions() {
  return sourceRoute() ? ["--allow-child-process", "--allow-worker", ...["scripts", "systems", "../../msc", "../shared/game-flow", "../shared/game-settings",
    "../../src/simulation", "../../src/content", "../../src/presentation",
    "../../tools/pwa/payload-records.mjs", "../../tools/pwa/product-budget.mjs",
    "subsystems", "libs", "node_modules", "../../node_modules", "../../frameworks/loom-realm",
    "package.json", "game.json", "launch.pwa.json", "presentation.json"].map((path) => "--allow-fs-read=" + resolve(path))] : [];
}

/** Arguments that select the source route on `scripts/m87/build-content.mjs --verify`. */
export function sourceCliArguments() {
  return sourceRoute() ? ["--source", resolve(complete()), resolve(base())] : [];
}

/** Game root for tests that pair from-source M8.6/M8.7 records with freshly projected FieldPlans. */
export function sourceGameRoot() {
  const view = process.env.SOURCE_VIEW_ROOT;
  return view ? { gameRoot: resolve(view), repoRoot: resolve(view) } : {};
}

/** The proof that the M8.6 package inside the M8.7 candidate was composed in the same run. */
export async function sourceBaseline() {
  if (!sourceRoute()) return {};
  const [candidate, m85BaseText] = await Promise.all([complete(), base()].map((path) => readFile(path, "utf8")));
  return { sourceBaseline: { completeCandidate: JSON.parse(candidate), m85BaseText } };
}
