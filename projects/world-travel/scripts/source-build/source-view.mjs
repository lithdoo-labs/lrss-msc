/**
 * Source view: the platform-independent build root for the from-source pipeline.
 *
 * Every byte the build reads comes from this isolated copy of the repository:
 *
 *   - text without a reviewed identity is stored LF, so a CRLF Windows checkout
 *     and an LF Linux checkout produce the same inputs;
 *   - a file with a reviewed identity (milestone records, the formal FSDB, the
 *     test-hub admission) is restored to exactly those bytes, and only when its
 *     LF or CRLF variant reproduces the recorded SHA-256;
 *   - the content tree is planned from the WZ-regenerated files that were
 *     admitted against the reviewed content, so the build consumes WZ output;
 *     files no WZ step writes are taken from the commit and listed by `admit`;
 *   - the formal 6,310-file FSDB that M8.6/M8.7 reviewed is provided separately
 *     from the Free Market overlay that later extended three Obj frame groups.
 *
 * The view lives below the repository `.work/` directory: the staged importers
 * resolve their repository root from their own location and refuse any staging
 * outside `<repository>/.work`.
 */

import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { collectSharedSources, compareCodePoints, listFiles } from "./shared-sources.mjs";
import { SIMULATION_FILE, parseSimulationConfig } from "../../../shared/game-flow/simulation-config.node.mjs";
import { CONTENT_SCRIPT_SOURCE_BINDINGS } from "../pwa/build-installation-bundle.mjs";
import { repositoryBytes, reviewedBytes, sha256Hex, treeStamp } from "./reviewed.mjs";

export { compareCodePoints };
export const FORMAL_IDENTITY_PATH = "design/references/FORMAL-FSDB-FILE-IDENTITY.json";
export const REVIEWED_PINS_PATH = "scripts/source-build/reviewed-pins.json";
export const FORMAL_CONTENT = "content/[FSDB]adventure";
export const isProductionContent = path => !path.startsWith("content/test-hub/baseline/");
export const CONTENT_SCOPE = ["content/[FSDB]adventure", "content/test-hub"];
const ROOT_DOCUMENTS = ["content/initial-avatar.json", "content/skills.json", "game.json", "launch.pwa.json", "presentation.json", "package.json"];
const SOURCE_TREES = ["systems", "subsystems", "libs", "scripts/wz_fsdb", "scripts/test-hub"];
const STAMP_FILE = ".source-view.json";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** sha256 over `path`, NUL and the 32 raw digest bytes of every file, paths in code-point order. */
export function treeIdentity(fileSha256) {
  const hash = createHash("sha256");
  for (const path of Object.keys(fileSha256).sort(compareCodePoints)) {
    hash.update(path).update("\0").update(Buffer.from(fileSha256[path], "hex"));
  }
  return { files: Object.keys(fileSha256).length, sha256: hash.digest("hex") };
}

/** True for PNG bytes; every other content file is UTF-8 text. */
export const isPng = (bytes) => bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG);

async function readInput(repoRoot, path) {
  const facts = await lstat(join(repoRoot, path));
  if (!facts.isFile() || facts.isSymbolicLink()) throw new TypeError(`not a regular repository file: ${path}`);
  return readFile(join(repoRoot, path));
}

/**
 * Reviewed bytes of one formal file. The Free Market test hub appended rows to
 * three Obj frame groups; the reviewed file is then a row prefix of the current
 * file and is recovered by exact identity, never by trusting the prefix.
 *
 * @returns {{bytes: Buffer, extended: boolean}} `extended` is true only when the
 *   row-prefix recovery reproduced the reviewed identity.
 */
function formalBytes(name, bytes, expected) {
  const label = `${FORMAL_CONTENT}/${name}`;
  if (sha256Hex(bytes) === expected) return { bytes: Buffer.from(bytes), extended: false };
  try {
    return { bytes: reviewedBytes(bytes, expected, label), extended: false };
  } catch (error) {
    if (!name.endsWith(".jsonl")) throw error;
    const rows = bytes.toString("utf8").replace(/\r\n/gu, "\n").split("\n");
    if (rows.at(-1) === "") rows.pop();
    for (let count = rows.length - 1; count >= 1; count -= 1) {
      const text = `${rows.slice(0, count).join("\n")}\n`;
      for (const candidate of [Buffer.from(text, "utf8"), Buffer.from(text.replace(/\n/gu, "\r\n"), "utf8")]) {
        if (sha256Hex(candidate) === expected) return { bytes: candidate, extended: true };
      }
    }
    throw new TypeError(`formal FSDB file is neither the reviewed bytes nor an append-only extension: ${label}`);
  }
}

export async function loadReviewedPins(repoRoot) {
  return JSON.parse(await readFile(join(repoRoot, REVIEWED_PINS_PATH), "utf8"));
}

export async function loadFormalIdentity(repoRoot) {
  const identity = JSON.parse(await readFile(join(repoRoot, FORMAL_IDENTITY_PATH), "utf8"));
  if (identity.path !== FORMAL_CONTENT || typeof identity.fileSha256 !== "object" || identity.fileSha256 === null) {
    throw new TypeError("unsupported formal FSDB identity record");
  }
  const actual = treeIdentity(identity.fileSha256);
  if (actual.files !== identity.files || actual.sha256 !== identity.treeIdentity) {
    throw new TypeError("formal FSDB identity record does not reproduce its own tree identity");
  }
  return identity;
}

/**
 * Compute every view file in memory: a `files` map for the game root and the
 * separate `formalFiles` map. Nothing is resolved from disk afterwards, so the
 * result can be stamped and compared before anything is written.
 *
 * `content` (path -> bytes) replaces the committed bytes of the content tree
 * with admitted WZ-regenerated bytes; a missing entry falls back to the commit.
 */
export async function planSourceView(repoRoot, { content } = {}) {
  const [pins, formal] = await Promise.all([loadReviewedPins(repoRoot), loadFormalIdentity(repoRoot)]);
  const pinned = new Map(Object.entries(pins.files).map(([path, fact]) => [path, fact.sha256]));
  const files = new Map();
  // Validate and stamp the very bytes that the isolated bundle builder reads.
  try {
    const bytes = await readInput(repoRoot, SIMULATION_FILE);
    parseSimulationConfig(bytes.toString("utf8"), join(repoRoot, SIMULATION_FILE));
    files.set(SIMULATION_FILE, repositoryBytes(bytes, SIMULATION_FILE));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const reviewed = new Set();
  const fromCommit = [];
  const isContent = (path) => CONTENT_SCOPE.some((directory) => path.startsWith(`${directory}/`));
  const source = async (path) => {
    const regenerated = content?.get(path);
    if (regenerated !== undefined) return regenerated;
    if (isContent(path)) fromCommit.push(path);
    return readInput(repoRoot, path);
  };
  const put = async (path) => {
    const bytes = await source(path);
    if (pinned.has(path)) {
      files.set(path, reviewedBytes(bytes, pinned.get(path), path));
      reviewed.add(path);
    } else files.set(path, repositoryBytes(bytes, path));
  };

  // 1. Content: the formal FSDB at its reviewed identity plus the test-hub overlay
  //    and the reviewed test-hub records.
  const contentPaths = [];
  for (const directory of CONTENT_SCOPE) contentPaths.push(...(await listFiles(repoRoot, directory)).filter(isProductionContent));
  const formalFiles = new Map();
  const extended = [];
  const overlay = [];
  for (const path of contentPaths) {
    const formalPath = path.startsWith(`${FORMAL_CONTENT}/`);
    const name = path.slice(FORMAL_CONTENT.length + 1);
    const expected = formalPath ? formal.fileSha256[name] : pinned.get(path);
    const bytes = await source(path);
    if (!formalPath) {
      if (expected !== undefined) {
        files.set(path, reviewedBytes(bytes, expected, path));
        reviewed.add(path);
      } else files.set(path, repositoryBytes(bytes, path));
      continue;
    }
    const view = repositoryBytes(bytes, path);
    if (expected === undefined) {
      overlay.push(name);
      files.set(path, view);
      continue;
    }
    const restored = formalBytes(name, bytes, expected);
    formalFiles.set(name, restored.bytes);
    reviewed.add(path);
    if (restored.extended) {
      extended.push(name);
      files.set(path, view);
    } else files.set(path, restored.bytes);
  }
  const missing = Object.keys(formal.fileSha256).length - formalFiles.size;
  if (missing !== 0) throw new TypeError(`${missing} formal FSDB files are missing from content`);
  const identity = treeIdentity(Object.fromEntries([...formalFiles].map(([name, bytes]) => [name, sha256Hex(bytes)])));
  if (identity.files !== formal.files || identity.sha256 !== formal.treeIdentity) {
    throw new TypeError(`formal FSDB tree identity differs from the reviewed record: ${JSON.stringify(identity)}`);
  }

  // 2. Root documents, build sources, staged importers and the records they verify against.
  for (const directory of SOURCE_TREES) {
    for (const path of await listFiles(repoRoot, directory)) await put(path);
  }
  await collectSharedSources(repoRoot, files);
  for (const path of ROOT_DOCUMENTS) await put(path);
  await put("research/scripts/audit_m87_npc.py");
  const references = (await listFiles(repoRoot, "design/references")).filter((path) =>
    /\/M8[^/]*\.json$/u.test(path) || pinned.has(path) || path === FORMAL_IDENTITY_PATH);
  for (const path of references) await put(path);
  for (const artifact of new Set(Object.values(CONTENT_SCRIPT_SOURCE_BINDINGS))) {
    if (artifact.startsWith("../../frameworks/loom-realm/")) await put(artifact);
  }
  for (const path of pinned.keys()) if (!files.has(path)) await put(path);

  return { files, formalFiles, reviewed, extended, overlay, fromCommit, formalIdentity: identity, stamp: sourceViewStamp(files, formalFiles) };
}

export function sourceViewStamp(files, formalFiles) {
  const stamp = createHash("sha256");
  for (const path of [...files.keys()].sort(compareCodePoints)) {
    stamp.update(path).update("\0").update(sha256Hex(files.get(path))).update("\n");
  }
  for (const name of [...formalFiles.keys()].sort(compareCodePoints)) {
    stamp.update("formal/[FSDB]adventure/").update(name).update("\0").update(sha256Hex(formalFiles.get(name))).update("\n");
  }
  return stamp.digest("hex");
}

async function writeTree(root, prefix, files, concurrency = 64) {
  const entries = [...files];
  let next = 0;
  const worker = async () => {
    while (next < entries.length) {
      const [path, bytes] = entries[next];
      next += 1;
      const target = join(root, prefix, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, worker));
}

/**
 * Materialize (or reuse) the source view at `<parent>/view`. A view is reused
 * only when its stamp equals the stamp of the current plan; any input change
 * replaces the whole directory, including anything staged below its `.work`.
 */
export async function ensureSourceView({ repoRoot, parent, content } = {}) {
  const plan = await planSourceView(repoRoot, { content });
  const viewRoot = resolve(parent, "view");
  const directory = join(viewRoot, "projects", "world-travel");
  const stampPath = join(directory, STAMP_FILE);
  const current = await readFile(stampPath, "utf8").then((text) => JSON.parse(text), () => null);
  if (current?.stamp !== plan.stamp) {
    await rm(viewRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    await mkdir(directory, { recursive: true });
    await writeTree(directory, "", plan.files);
    await writeTree(directory, "formal/[FSDB]adventure", plan.formalFiles);
    await mkdir(join(directory, ".work"), { recursive: true });
    const record = { stamp: plan.stamp, files: plan.files.size, formal: plan.formalFiles.size };
    await writeFile(stampPath, `${JSON.stringify(record, null, 2)}\n`);
  }
  const real = await realpath(directory);
  return {
    directory: real,
    stamp: plan.stamp,
    gameRoot: real,
    formalFsdb: join(real, "formal", "[FSDB]adventure"),
    workRoot: join(real, ".work"),
    formalIdentity: plan.formalIdentity,
    extended: plan.extended,
    overlay: plan.overlay,
    fromCommit: plan.fromCommit,
    fileCount: plan.files.size,
    /** `prefixes` selects part of the view; the stamp covers path and identity of every selected file. */
    stampOf: (...prefixes) => treeStamp([...plan.files].filter(([path]) => prefixes.some((prefix) => path.startsWith(prefix)))
      .map(([path, bytes]) => [path, sha256Hex(bytes)])),
  };
}
