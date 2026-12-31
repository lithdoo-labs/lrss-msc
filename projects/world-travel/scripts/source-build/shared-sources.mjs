/** Shared inputs for the isolated World Travel build. Paths are game-relative. */
import { lstat, readFile, readdir } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { repositoryBytes } from "./reviewed.mjs";

const SKIPPED_SEGMENTS = new Set(["test", "tests", "node_modules", "__pycache__", ".tmp-fsdb"]);
/** UTF-8 byte order; equals Python's code-point order for these ASCII paths. */
export function compareCodePoints(a, b) {
  return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

async function walk(root, directory, files) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (SKIPPED_SEGMENTS.has(entry.name) || entry.name.startsWith(".git")) continue;
    const path = join(directory, entry.name);
    const facts = await lstat(path);
    const rel = relative(root, path).split(sep).join("/");
    if (facts.isSymbolicLink()) throw new TypeError(`source view refuses symlinks: ${rel}`);
    if (facts.isDirectory()) await walk(root, path, files);
    else if (facts.isFile()) files.push(rel);
  }
}

export async function listFiles(repoRoot, directory) {
  const files = [];
  await walk(repoRoot, join(repoRoot, directory), files);
  return files.sort(compareCodePoints);
}

export async function collectSharedSources(gameRoot, files) {
  // A stale alias may also be a text file on a checkout with core.symlinks=false.
  // Do not materialize a second instance of a component or of Simulation.
  for (const shared of ["msc", "src/simulation", "src/presentation", "src/content",
    "projects/shared/game-flow", "projects/shared/game-settings"]) {
    const root = resolve(gameRoot, "../..", shared);
    for (const name of await listFiles(root, ".")) {
      if (shared === "msc" && !name.startsWith("components/") && !name.startsWith("compat/")) continue;
      if (shared === "msc" && name.startsWith("components/") && !name.startsWith("components/ms-map-adapter/")) {
        throw new TypeError(`unexpected legacy source: ${name}`);
      }
      const path = `../../${shared}/${name}`;
      files.set(path, repositoryBytes(await readFile(join(root, name)), path));
    }
  }
}
