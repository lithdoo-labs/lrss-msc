import {writePayload} from '../../../../tools/pwa/payload-records.mjs';
import {installedBundleDigest} from '../../../../tools/pwa/offline-release.mjs';
import {createReadStream} from 'node:fs';
import {fieldIds, manifestSha256, verifyFieldKeys} from '../m11/scope.mjs';
/**
 * From-source build: the WZ originals are the build input.
 *
 *   source-assets/cms079/*.wz  ──generate──▶  content  ≡  reviewed content (admission)
 *   content + repository sources ──view──▶  source view (platform-independent bytes)
 *   view ──M8.5 base──▶ M8.6 package ──M8.7 NPC delta──▶ M8.7 package ──hub──▶ PWA staging
 *
 * No frozen `.work` package is read: the M8.6 DR-01 overlay and the M8.7 NPC
 * staging are regenerated from the WZ archives, their reviewed identities are
 * verified by the milestone compilers, and every executable is bundled from the
 * source view. The build also emits the fixtures the env-gated tests need.
 *
 *   node --max-old-space-size=6144 scripts/source-build/build.mjs
 *     [--m10 0|1|2|3|4] [--m11 0|1|2|3|4|5|6] [--out DIR] [--cache DIR] [--wz-root DIR] [--parser-checkout DIR] [--payload-only] [--cache-helios]
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  CONTENT_SCRIPT_SOURCE_BINDINGS, assertExecutableGraph, assertRepositoryFrameworkPin, bundleExecutableSource,
  buildAdventureIslandInstallationBundle,
} from "../pwa/build-installation-bundle.mjs";
import { assertInstallationBudget } from "../pwa/assert-installation-budget.mjs";
import { buildAdventureIslandPwaStaging } from "../pwa/build-staging.mjs";
import { buildM86IsolatedContent } from "../m86/build-isolated-content.mjs";
import { collectCompleteInputs } from "../m86/build-complete-skills.mjs";
import { deriveCompleteSkills, serializeCompleteSkills } from "../m86/derive-complete-skills.mjs";
import { buildHandoffOverlay } from "../m86/build-handoff-overlay.mjs";
import { measurementPayload } from "../m86/cost-candidate.mjs";
import { collectStageFiles } from "../m87/build-content.mjs";
import { deriveNpcContent, materializeNpcContent, serializeNpcContent } from "../m87/derive-content.mjs";
import { buildFormSkills } from '../test-hub/form-skills.mjs';
import { buildInitialAvatar } from '../test-hub/initial-avatar.mjs';
import { extractWorldMapSource } from '../test-hub/world-map-content.mjs';
import { audioBuilder } from '../test-hub/audio-content.mjs';
import { buildTestHubPayload } from "../test-hub/build.mjs";
import { auditHubCosts, readReviewedEnvelopes } from "../test-hub/audit-costs.mjs";
import { FLOW_FIELD_COUNTS } from "../test-hub/refresh-flow-fields.mjs";
import { verifyInstalledHub } from "../test-hub/verify.mjs";
import { collectRenderResources } from "../../../../src/presentation/rendering/render-preparation.mjs";
import { OBJ_FLOW_POLICY } from "../../../../src/presentation/projection/map-adapter/obj-flow-geometry.mjs";
import { admitContent, admittedStamp } from "./admit.mjs";
import { exportProductInput } from "./product-input.mjs";
import { ensureParserView } from "./parser-view.mjs";
import { ensureSourceView, loadReviewedPins } from "./source-view.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const GENERATOR = join(ROOT, "scripts/source-build/generate.py");
const LOCK = join(ROOT, "scripts/source-build/requirements.lock");
const M86_BUDGET = join(ROOT, "design/references/M8.6-DR07-FINAL.json");
const WORKER = "subsystems/adventure-map.mjs";
const PYTHON = process.env.PYTHON ?? "python";
/** View inputs the staged generators read; their identity keys the local generation cache. */
const GENERATOR_INPUTS = ["scripts/wz_fsdb/", "scripts/test-hub/import-source.py", "scripts/test-hub/derive-back.py",
  "design/references/M8.3-DAMAGE-CONTENT-AUDIT.json"];
/** Test fixtures: environment variable -> file name below `<out>/fixtures`. */
export const FIXTURES = Object.freeze({
  M85_SOURCE_BASE: "m85-base.json",
  M86_DR02_CANDIDATE: "m86-isolated.json",
  M86_COMPLETE_CANDIDATE: "complete-skills.json",
  M86_HANDOFF_BUNDLE: "m86-package.json",
  M87_DR02_CANDIDATE: "m87-candidate.json",
  M87_NPC_PLANS: "m87-plans.json",
});
const OPTIONS = { "--out": "out", "--cache": "cache", "--wz-root": "wzRoot", "--parser-checkout": "parserCheckout" };
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const id = (e) => `${e.namespace}/${e.key}`;
const decode = (e) => JSON.parse(Buffer.from(e.body, "base64"));
const exists = (path) => stat(path).then(() => true, () => false);
const run = promisify(execFile);

async function fileHash(path) {
  const hash = createHash('sha256');
  for await (const block of createReadStream(path)) hash.update(block);
  return hash.digest('hex');
}

function parseArguments(argv) {
  const options = { out: join(ROOT, ".work/source-build/out"), cache: join(ROOT, ".work/source-build/cache"),
    wzRoot: resolve(ROOT, "../../source-assets/cms079"), parserCheckout: process.env.WZ_PYTHON_CHECKOUT,
    m10: 4, payloadOnly: false, verify: false, noCache: false };
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index];
    if (name === "--m10" && ["0","1","2","3","4"].includes(argv[index+1])) options.m10 = Number(argv[++index]);
    else if (name === "--m11") {
      if (!/^[0-6]$/u.test(argv[++index])) throw new Error("Expected M11 batch 0 through 6");
      options.m11 = Number(argv[index]);
    }
    else if (name === "--payload-only") options.payloadOnly = true;
    else if (name === "--verify") options.verify = true;
    else if (name === "--no-cache") options.noCache = true;
    else if (name === "--cache-helios") options.cacheHelios = true;
    else if (OPTIONS[name] !== undefined && argv[index + 1] !== undefined) options[OPTIONS[name]] = resolve(argv[++index]);
    else throw new Error(`unknown or incomplete argument: ${name}`);
  }
  if (options.m11 !== undefined && options.m10 !== 4) throw new Error("M11 requires the M10.4 baseline");
  if (!options.verify && options.parserCheckout === undefined) {
    throw new Error("pass --parser-checkout DIR (a wz-python checkout) or set WZ_PYTHON_CHECKOUT");
  }
  return options;
}

function stagingDirectory({m11}) {
  return join(ROOT, m11 ? `dist/m11/native-${m11}/adventure-island` : 'dist/staging/adventure-island');
}

async function auditVerifiedHub(verified, options) {
  const {payload, report: {sha256: fileSha256, fileBytes}} = verified;
  const scope = options.m10 === 4 ? verifyFieldKeys(payload.content
    .filter(e => e.namespace === 'struct.AdventureFieldPlan').map(e => e.key), options.m11) : null;
  const {skillEnvelope, m86Map} = await readReviewedEnvelopes(M86_BUDGET);
  const costs = await auditHubCosts({helios: true, m10: options.m10, m11: options.m11, payload, fileSha256, fileBytes, skillEnvelope, m86Map});
  if (scope && (costs.maps.length !== scope.maps || costs.pairs.length !== scope.pairs)) {
    throw new Error("Incomplete M11 resource audit");
  }
  return costs;
}

/** Re-verify the installed staging against the package of the last from-source build in `--out`. */
async function verifyOnly(options) {
  const payload = JSON.parse(await readFile(join(options.out, "m87-package.json"), "utf8"));
  const view = await ensureSourceView({ repoRoot: ROOT, parent: resolve(options.cache, "..") });
  const stagingDir = stagingDirectory(options);
  const verified = await verifyInstalledHub({ m10:options.m10, m11:options.m11, victoriaRoot:join(options.out,'victoria'), stagingDir, gameRoot: view.directory, base: payload, heliosRoot: join(options.out, "helios") });
  const costs = await auditVerifiedHub(verified, options);
  console.log(JSON.stringify({ installation: verified.report, flow: { regeneratedMaps: verified.flow.maps.length, legacyFlow1: verified.flow.legacyFlow1 },
    costs: { loadouts: costs.loadouts, maps: costs.maps.length, pairs: costs.pairs.length, peakSceneRgba: costs.peakScene.scene.rgba, peakNpcRgba: costs.peakNpc.npc.rgba } }));
}

/** Run the generator below the view's `.work`, then move the result into the cache. */
async function generate({ phase, view, parser, options, key, formalFsdb }) {
  const target = join(options.cache, `${phase}-${key.slice(0, 16)}`);
  if (!options.noCache && await exists(join(target, "generation.json"))) return { directory: target, cached: true };
  await rm(target, { recursive: true, force: true });
  const staging = join(view.workRoot, `generate-${phase}`);
  await rm(staging, { recursive: true, force: true });
  const args = ["-X", "utf8", GENERATOR, phase, "--wz-root", options.wzRoot, "--parser-root", parser.directory,
    "--manifest", join(options.wzRoot, "manifest.json"), "--tools", view.directory, "--out", join(staging, "out")];
  if (formalFsdb !== undefined) args.push("--formal-fsdb", formalFsdb);
  await run(PYTHON, args, { cwd: ROOT, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" });
  await mkdir(options.cache, { recursive: true });
  await rename(join(staging, "out"), target);
  await rm(staging, { recursive: true, force: true });
  return { directory: target, cached: false };
}

/** The M8.7 package: inherited M8.6 content, the NPC delta, classic scripts and executables from the view. */
async function composeM87Package({ derived, gameRoot }) {
  const content = new Map(materializeNpcContent({ entries: derived.entries }, derived).map((e) => [id(e), e]));
  for (const [binding, path] of Object.entries(CONTENT_SCRIPT_SOURCE_BINDINGS)) {
    const [kind, namespace, key] = binding.split("\0");
    content.set(`${namespace}/${key}`, { databasePath: "adventure", kind, namespace, key, mime: "text/javascript; charset=utf-8",
      encoding: "base64", body: (await readFile(resolve(gameRoot, path))).toString("base64") });
  }
  const executables = [];
  for (const executable of derived.baseline.executables) {
    const source = executable.logicalModule === WORKER
      ? await bundleExecutableSource(gameRoot, resolve(gameRoot, "systems/adventure-map/subsystem.mjs"), WORKER) : executable.source;
    executables.push({ ...executable, source, contentVersion: `sha256:${sha(source)}` });
  }
  assertExecutableGraph(executables);
  const payload = { ...derived.baseline, presentation: JSON.parse(await readFile(join(gameRoot, "presentation.json"), "utf8")), executables,
    content: [...content.values()].sort((a, b) => a.namespace < b.namespace ? -1 : a.namespace > b.namespace ? 1
      : a.key < b.key ? -1 : a.key > b.key ? 1 : 0) };
  return { payload, budget: assertInstallationBudget(payload) };
}

/**
 * The M8.7 budget audit on the source-built package: every per-map scene closure
 * without NPCs (and excluding the two post-M8.6 flow=2 fish maps' added flow
 * sprites) must reproduce the reviewed M8.6 closure exactly, while the actual
 * full scene (with those flow sprites and NPCs) must stay within every single-
 * map and 7,503 pair budget.
 */
async function auditNpcCosts(payload, envelopes) {
  const images = new Map(payload.content.filter((e) => e.mime === "image/png").map((e) => {
    const bytes = Buffer.from(e.body, "base64");
    return [id(e), { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), raw: bytes.length }];
  }));
  const measure = (set) => { let rgba = 0, raw = 0; for (const key of set) { const i = images.get(key); rgba += 4 * i.width * i.height; raw += i.raw; } return { images: set.size, rgba, raw }; };
  const player = new Set(payload.content.filter((e) => e.mime === "image/png" && ["resource.Skill", "resource.Effect"].includes(e.namespace)).map(id));
  for (const e of payload.content.filter((e) => e.namespace === "struct.AdventureAvatarPlan")) {
    for (const d of collectRenderResources(decode(e))) player.add(id(d.resource));
  }
  const fields = payload.content.filter((e) => e.namespace === "struct.AdventureFieldPlan").map(decode);
  if (fields.length !== 122) throw new Error(`expected 122 M8.7 fields, found ${fields.length}`);
  const sets = [];
  for (const field of fields) {
    const prior = new Set(player);
    for (const d of collectRenderResources({ ...field, npcPlan: null })) prior.add(id(d.resource));
    for (const r of field.mobPlan.preparedImages) prior.add(`${r.namespace}/${r.key}`);
    const priorPreFlow = new Set(prior);
    if (Object.hasOwn(FLOW_FIELD_COUNTS, field.mapId)) {
      const flowNodes = field.root.children.filter((n) => n.data?.source?.policy === OBJ_FLOW_POLICY);
      if (flowNodes.length !== FLOW_FIELD_COUNTS[field.mapId]) throw new Error(`unexpected flow node count on ${field.mapId}`);
      const preFlow = new Set(player);
      for (const d of collectRenderResources({ ...field, npcPlan: null, root: { ...field.root, children: field.root.children.filter((n) => n.data?.source?.policy !== OBJ_FLOW_POLICY) } })) {
        preFlow.add(id(d.resource));
      }
      for (const r of field.mobPlan.preparedImages) preFlow.add(`${r.namespace}/${r.key}`);
      for (const key of prior) if (!preFlow.has(key)) {
        if (!/^resource\.Map\/obj\/acc5\/aquaRoad\/fish\/[0-3]\/[0-6]$/u.test(key)) {
          throw new Error(`unexpected flow-fix resource on ${field.mapId}: ${key}`);
        }
        priorPreFlow.delete(key);
      }
    }
    const actual = measure(priorPreFlow), reviewed = envelopes.m86Map(field.mapId).scene;
    if (actual.images !== reviewed.images || actual.rgba !== reviewed.rgba || actual.raw !== reviewed.raw) {
      throw new Error(`reconstructed M86 resource closure differs on ${field.mapId}: actual=${JSON.stringify(actual)} reviewed=${JSON.stringify(reviewed)}`);
    }
    const npc = new Set(field.npcPlan.resourceManifest.map(id));
    for (const r of field.npcPlan.resourceManifest) {
      const image = images.get(id(r));
      if (!image || image.width !== r.width || image.height !== r.height) throw new Error(`NPC image missing or resized: ${id(r)}`);
    }
    const n = measure(npc), whole = measure(new Set([...prior, ...npc])), wholePreFlow = new Set([...priorPreFlow, ...npc]);
    if (n.images > 384 || n.rgba > 48 * 1024 * 1024 || whole.rgba > 256 * 1024 * 1024 || whole.raw > 64 * 1024 * 1024) {
      throw new Error(`NPC budget exceeded on ${field.mapId}`);
    }
    sets.push({ mapId: field.mapId, npc, whole: new Set([...prior, ...npc]), wholePreFlow });
  }
  let pairs = 0, peak = 0;
  for (let i = 0; i < sets.length; i += 1) for (let j = i; j < sets.length; j += 1) {
    const scene = measure(new Set([...sets[i].whole, ...sets[j].whole]));
    const preFlowScene = measure(new Set([...sets[i].wholePreFlow, ...sets[j].wholePreFlow]));
    const npc = measure(new Set([...sets[i].npc, ...sets[j].npc]));
    const reviewed = envelopes.scenePair(sets[i].mapId, sets[j].mapId);
    if (reviewed === undefined || preFlowScene.rgba !== reviewed + npc.rgba) throw new Error(`pair budget differs: ${sets[i].mapId}/${sets[j].mapId}`);
    if (scene.rgba > 256 * 1024 * 1024 || scene.raw > 64 * 1024 * 1024 || npc.images > 512 || npc.rgba > 64 * 1024 * 1024) {
      throw new Error(`NPC pair budget exceeded: ${sets[i].mapId}/${sets[j].mapId}`);
    }
    pairs += 1; peak = Math.max(peak, scene.rgba);
  }
  return { maps: sets.length, pairs, peakSceneRgba: peak };
}

const writeJson = async (path, value) => writeFile(path, JSON.stringify(value, null, 2) + "\n");

// Map generation is independent of MSC. Only retain a completed map tree.
// All fixtures, admission and budget reports must be generated afresh.
export async function prepareSourceOutput({out, cacheHelios, noCache}) {
  const root = join(out, "helios");
  const marker = join(root, "cache-key.txt");
  const enabled = cacheHelios && !noCache;
  const restored = enabled && await exists(marker);
  if (restored) {
    for (const name of await readdir(out)) {
      if (name !== "helios") await rm(join(out, name), {recursive: true, force: true});
    }
  } else await rm(out, {recursive: true, force: true});
  return {
    root,
    async generate(key, build) {
      if (restored && await readFile(marker, "utf8") === key && await exists(join(root, "corridor.txt"))) return true;
      if (restored) await rm(root, {recursive: true, force: true});
      await build();
      if (enabled) await writeFile(marker, key);
      return false;
    },
  };
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const manifest = options.m11 === undefined ? null : await fileHash(join(options.wzRoot, 'manifest.json'));
  if (manifest && manifest !== manifestSha256) throw new Error('CMS079 manifest changed for M11: ' + manifest);
  if (options.verify) return verifyOnly(options);
  const started = Date.now();
  const report = { formatVersion: 1, route: "wz-source", steps: {}, fixtures: {} };
  if (manifest) report.m11 = {batch: options.m11, manifestSha256: manifest,
    scopeSha256: sha(JSON.stringify(fieldIds(options.m11))), node: process.version, phases: {}};
  // Sample the orchestrator separately from WZ subprocesses and the PWA CLI.
  // maxRSS is a lifetime high-water mark, not a per-phase measurement.
  const measure = async (name, run) => {
    if (!report.m11) return run();
    const start = performance.now();
    const stats = {rssBytes: 0, heapUsedBytes: 0, samples: 0};
    const sample = () => {
      const {rss, heapUsed} = process.memoryUsage();
      stats.rssBytes = Math.max(stats.rssBytes, rss);
      stats.heapUsedBytes = Math.max(stats.heapUsedBytes, heapUsed);
      stats.samples++;
    };
    sample();
    const timer = setInterval(sample, 200);
    try { return await run(); }
    finally {
      clearInterval(timer);
      sample();
      report.m11.phases[name] = {...stats, elapsedMs: Math.round(performance.now() - start)};
    }
  };
  const step = async (name, run) => {
    const begin = Date.now();
    const facts = await measure(name, run);
    report.steps[name] = { ...facts, seconds: Number(((Date.now() - begin) / 1000).toFixed(1)) };
    console.log(`[source-build] ${name} ${JSON.stringify(facts)} (${report.steps[name].seconds}s)`);
  };
  const workRoot = resolve(options.cache, "..");
  const out = options.out;
  const fixtures = join(out, "fixtures");
  const helios = await prepareSourceOutput(options);
  await mkdir(fixtures, { recursive: true });

  let frameworkSha;
  await step("repository", async () => ({ frameworkSha: (frameworkSha = assertRepositoryFrameworkPin(ROOT)) }));
  const pins = await loadReviewedPins(ROOT);
  const generatorKey = sha(Buffer.concat([await readFile(join(options.wzRoot, "manifest.json")),
    Buffer.from(sha(await readFile(GENERATOR)) + sha(await readFile(LOCK)), "utf8")]));
  const parser = await ensureParserView({ checkout: options.parserCheckout, parent: workRoot, pins: pins.parser });
  await step("parser", async () => ({ revision: parser.revision, files: parser.files }));

  const seed = await ensureSourceView({ repoRoot: ROOT, parent: workRoot });
  const toolsStamp = seed.stampOf(...GENERATOR_INPUTS);
  await step("source-view", async () => ({ files: seed.fileCount, stamp: seed.stamp, formal: seed.formalIdentity, extended: seed.extended.length }));

  const generation = { view: seed, parser, options, toolsStamp, generatorKey };
  const content = await measure("generate-content", () => generate({ ...generation, phase: "content", key: sha(generatorKey + parser.stamp + toolsStamp) }));
  const admitted = await admitContent({ repoRoot: ROOT, generated: join(content.directory, "content/[FSDB]adventure"),
    testHub: join(content.directory, "test-hub") });
  report.admission = admitted.report;
  await step("admission", async () => {
    const differences = [...admitted.report.differences,
      ...admitted.report.outsideScope.map((path) => `${path}: outside the reviewed content scope`)];
    if (differences.length !== 0) throw new Error(`the WZ-regenerated content differs from the reviewed content:\n${differences.slice(0, 40).join("\n")}`);
    return { cached: content.cached, files: admitted.report.files, exact: admitted.report.exact, lineEndingsOnly: admitted.report.lineEndingsOnly,
      rowOrderKept: admitted.report.rowOrderKept.length, handMaintained: admitted.report.handMaintained.length,
      reviewedOnly: admitted.report.reviewedOnly.length, content: admittedStamp(admitted.content) };
  });
  // The view planned from the WZ output must be byte-identical to the view planned from the commit.
  const fromWz = await ensureSourceView({ repoRoot: ROOT, parent: workRoot, content: admitted.content });
  if (fromWz.stamp !== seed.stamp) throw new Error("the source view built from the WZ output differs from the view built from the commit");
  await step("source-view-from-wz", async () => ({ identical: true, files: fromWz.fileCount, regenerated: admitted.content.size, fromCommit: fromWz.fromCommit.length }));

  const stages = await measure("generate-stages", () => generate({ ...generation, phase: "stages", formalFsdb: seed.formalFsdb,
    key: sha(generatorKey + parser.stamp + toolsStamp + seed.formalIdentity.sha256) }));
  const stageReport = JSON.parse(await readFile(join(stages.directory, "generation.json"), "utf8"));
  await step("stages", async () => ({ cached: stages.cached, skillFiles: stageReport.skillFiles, npcFiles: stageReport.npcFiles,
    skillContentIdentity: stageReport.skill.contentIdentity, npcCounts: stageReport.npc.counts }));

  const heliosRoot = helios.root;
  await step("helios", async () => {
    const key = options.cacheHelios && !options.noCache && sha(generatorKey + parser.stamp + toolsStamp + seed.stampOf("content/") + options.m10
      + sha(await readFile(join(ROOT, "scripts/m10/maps.json")))
      + sha(await readFile(join(ROOT, "design/references/M9-HELIOS-ROUTE.json"))));
    const cached = await helios.generate(key, () =>
      run(PYTHON, ["-B", "-X", "utf8", join(ROOT, "scripts/wz_fsdb/build_helios_slice.py"),
        "--parser-root", parser.directory, "--wz-root", options.wzRoot, "--game-root", seed.directory,
        "--out", heliosRoot, "--west", "--m10", String(options.m10)], {cwd: ROOT, encoding: "utf8", maxBuffer: 2 * 1024 * 1024}));
    return { cached, m10: options.m10, maps: (await readFile(join(heliosRoot, "corridor.txt"), "utf8")).trim().split(/\s+/u) };
  });

  const victoriaRoot = join(out, "victoria");
  if (options.m11) await step("victoria", async () => {
    await run(PYTHON, ["-B", "-X", "utf8", join(ROOT, "scripts/wz_fsdb/import_victoria.py"),
      "--parser-root", parser.directory, "--wz-root", options.wzRoot, "--out", victoriaRoot,
      "--stage", String(options.m11)], {cwd:ROOT, encoding:"utf8", maxBuffer:2*1024*1024});
    return {batch:options.m11, maps:fieldIds(options.m11).slice(fieldIds(0).length)};
  });

  await step("real-actor-fixture", async () => {
    const {stdout} = await run(PYTHON, ["-X", "utf8", join(ROOT, "scripts/source-build/real-actor.py"),
      "--wz-root", options.wzRoot, "--parser-root", parser.directory, "--tools", seed.directory,
      "--out", join(out, "real-actor")], {cwd: ROOT, encoding: "utf8", maxBuffer: 2 * 1024 * 1024});
    return JSON.parse(stdout.trim().split("\n").at(-1));
  });

  const m85Path = join(fixtures, FIXTURES.M85_SOURCE_BASE);
  const m85CachePath = join(options.cache, `m85-base-${sha(seed.stamp + frameworkSha).slice(0, 16)}.json`);
  await step("m85-base", async () => {
    if (!options.noCache && await exists(m85CachePath)) {
      const bytes = await readFile(m85CachePath);
      await writeFile(m85Path, bytes);
      const parsed = JSON.parse(bytes.toString("utf8"));
      return { cached: true, content: parsed.content.length, executables: parsed.executables.map((e) => e.logicalModule) };
    }
    const built = await buildAdventureIslandInstallationBundle({ gameRoot: seed.directory, frameworkRoot: join(ROOT, "../../frameworks/loom-realm"),
      verifyGitlink: false, outputFile: join(seed.directory, "dist/m85-base.json") });
    await rename(built.outputFile, m85Path);
    if (!options.noCache) {
      await mkdir(options.cache, { recursive: true });
      await writeFile(m85CachePath, await readFile(m85Path));
    }
    return { cached: false, content: built.contentCount, executables: built.executableModules };
  });

  let complete, baselineText;
  await step("m86", async () => {
    const { candidate } = await buildM86IsolatedContent({ stage: join(stages.directory, "skill/[FSDB]adventure"), gameRoot: seed.directory,
      sourceFsdb: seed.formalFsdb, python: PYTHON });
    const isolated = join(fixtures, FIXTURES.M86_DR02_CANDIDATE);
    await writeJson(isolated, candidate);
    const inputs = await collectCompleteInputs(isolated, { gameRoot: seed.directory });
    const derivedSkills = await deriveCompleteSkills(inputs);
    complete = serializeCompleteSkills(inputs, derivedSkills);
    await writeFile(join(fixtures, FIXTURES.M86_COMPLETE_CANDIDATE), JSON.stringify(complete));
    const m86 = await buildHandoffOverlay(measurementPayload(JSON.parse(await readFile(m85Path, "utf8")), complete), { gameRoot: seed.directory });
    baselineText = JSON.stringify(m86);
    await writeFile(join(fixtures, FIXTURES.M86_HANDOFF_BUNDLE), baselineText);
    return { content: m86.content.length, sourceStamp: complete.sourceStamp, contentStamp: complete.contentStamp,
      skillStamp: derivedSkills.skill.compatibilityStamp };
  });

  let derived;
  await step("m87", async () => {
    const inputs = { baselineText, adoptionText: await readFile(join(seed.directory, "design/references/M8.7-ADOPTION-REGISTRY.json"), "utf8"),
      stageFiles: await collectStageFiles(join(stages.directory, "npc/[FSDB]adventure")) };
    derived = await deriveNpcContent(inputs, { sourceBaseline: { completeCandidate: complete, m85BaseText: await readFile(m85Path, "utf8") } });
    const candidate = join(fixtures, FIXTURES.M87_DR02_CANDIDATE);
    await writeFile(candidate, Buffer.from(JSON.stringify(serializeNpcContent(inputs, derived))));
    await writeFile(join(fixtures, FIXTURES.M87_NPC_PLANS), JSON.stringify(derived.plans));
    // Verify the actual serialized bytes in a separate process, through the compiler CLI.
    const { stdout } = await run(process.execPath, ["--max-old-space-size=6144", "scripts/m87/build-content.mjs", "--verify", candidate,
      "--source", join(fixtures, FIXTURES.M86_COMPLETE_CANDIDATE), m85Path], { cwd: ROOT, maxBuffer: 1024 * 1024, encoding: "utf8" });
    return { maps: derived.plans.length, entries: derived.entries.length, contentStamp: derived.contentStamp, verified: JSON.parse(stdout) };
  });
  complete = undefined;
  baselineText = undefined;

  let m87 = await composeM87Package({ derived, gameRoot: seed.directory });
  derived = undefined;
  await writeFile(join(out, "m87-package.json"), JSON.stringify(m87.payload));
  await step("m87-package", async () => ({ content: m87.payload.content.length, executables: m87.payload.executables.map((e) => e.logicalModule),
    budget: m87.budget, npcCosts: await auditNpcCosts(m87.payload, await readReviewedEnvelopes(M86_BUDGET)) }));

  const audio = audioBuilder({gameRoot: seed.directory, wzRoot: options.wzRoot, parser: parser.directory, out,
    mode: process.env.WORLD_TRAVEL_AUDIO ?? 'full'});
  const avatar = await buildInitialAvatar({gameRoot: seed.directory, parser: parser.directory, wzRoot: options.wzRoot, out});
  await step("initial-avatar", async () => avatar.selection);
  const formSkills = await buildFormSkills({gameRoot:seed.directory, parser:parser.directory, wzRoot:options.wzRoot, out});
  const worldMapSource = await extractWorldMapSource({gameRoot: seed.directory, parser: parser.directory, wzRoot: options.wzRoot, out});
  const hubOptions = {m10: options.m10, m11:options.m11, victoriaRoot, avatar, formSkills, worldMapSource, heliosRoot, base: m87.payload, gameRoot: seed.directory, audio, reportDir: out,
    compress: true};
  const payloadPath = options.m11 ? join(out, 'm11-payload.json') : join(ROOT, 'dist/adventure-island-installation-bundle.json');
  const assemble = outputFile => buildTestHubPayload({...hubOptions, outputFile});
  if (options.payloadOnly) {
    const result = await assemble(payloadPath);
    if (options.m11) await writePayload(payloadPath, result.payload);
    await step("hub-payload", async () => ({outputFile:payloadPath, content:result.contentCount, sha256:await fileHash(payloadPath)}));
  } else {
    const productInput = {productRoot:ROOT, gameRoot:seed.directory, payloadPath, viewStamp:seed.stamp};
    let input, first;
    const staging = await measure("stage-including-assembly", () => buildAdventureIslandPwaStaging({
      gameRoot: ROOT, frameworkRoot: join(ROOT, "../../frameworks/loom-realm"),
      fromPayload: Boolean(options.m11), stagingDir: stagingDirectory(options),
      runPayloadBuilder: async ({outputFile}) => {
        const result = await measure("assemble", () => assemble(outputFile));
        if (!options.m11) return result;
        const {payload, logicalPayload, packing} = result;
        first = installedBundleDigest(payload).sha256;
        const manifest = await writePayload(payloadPath, payload);
        report.m11.storage = {packing, manifest, canonicalSha256:first};
        input = await exportProductInput({...productInput, payloadSha256:manifest.sha256, logicalPayload});
        return {payload};
      } }));
    const second = await measure("reassemble", async () => {
      if (options.m11) return installedBundleDigest((await assemble()).payload).sha256;
      first = await fileHash(payloadPath);
      const again = join(out, "hub-payload-again.json");
      await assemble(again);
      const hash = await fileHash(again);
      await rm(again);
      return hash;
    });
    if (first !== second) throw new Error("the hub payload is not deterministic");
    const verified = await measure("verify", () => verifyInstalledHub({
      m10:options.m10, m11:options.m11, victoriaRoot, heliosRoot, stagingDir: staging.stagingDir, gameRoot: seed.directory, base: m87.payload, worldMapSource }));
    const costs = await measure("audit", () => auditVerifiedHub(verified, options));
    await writeJson(join(out, "hub-costs.json"), costs);
    await writeJson(join(out, "flow-fields.json"), verified.flow);
    input ??= await exportProductInput({...productInput, payloadSha256:first});
    await step("product", async () => ({ stagingDir: staging.stagingDir, ...input, deterministic: true, bundleId: staging.bundleId,
      content: staging.contentCount, statistics: staging.statistics, installation: verified.report,
      flow: { regeneratedMaps: verified.flow.maps.length, legacyFlow1: verified.flow.legacyFlow1 },
      costs: { loadouts: costs.loadouts, maps: costs.maps.length, pairs: costs.pairs.length, peakSceneRgba: costs.peakScene.scene.rgba, peakNpcRgba: costs.peakNpc.npc.rgba } }));
  }
  m87 = undefined;
  report.seconds = Number(((Date.now() - started) / 1000).toFixed(1));
  if (report.m11) report.m11.nodeMaxRSSKiB = process.resourceUsage().maxRSS;
  report.fixtures = {
    ...Object.fromEntries(Object.entries(FIXTURES).map(([name, file]) => [name, join(fixtures, file)])),
    SOURCE_VIEW_ROOT: seed.directory,
    CMS_ACTOR_REAL_FSDB: join(out, "real-actor"),
    M86_SKILL_STAGE: join(stages.directory, "skill/[FSDB]adventure"),
    M87_NPC_STAGE: join(stages.directory, "npc/[FSDB]adventure"),
    ...(options.payloadOnly ? {} : { TEST_HUB_BUNDLE: payloadPath }),
  };
  await writeJson(join(out, "source-build.json"), report);
  console.log(`[source-build] done in ${report.seconds}s: ${join(out, "source-build.json")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`source-build: ${error.stack ?? error}`); process.exitCode = 1; });
}
