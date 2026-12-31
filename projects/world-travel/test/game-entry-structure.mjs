// Shared structural checks for the root game and legacy smoke entries.
// Mirrors LoomRealm revision 93648192323bf5f57996b7b54cbae641d8a53fdb.
import assert from "node:assert/strict";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MODULE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ENCODER = new TextEncoder();

export const readText = (url) => readFile(url, "utf8");

// ---------------------------------------------------------------------------
// Structural validation mirroring the pinned LoomRealm rules
// ---------------------------------------------------------------------------

/** Mirrors the subsystem key rules shared by game-package, both launchers. */
function assertSubsystemKeyShape(key, label) {
  assert.equal(typeof key, "string", `${label}: subsystem key must be a string`);
  assert.ok(key.length > 0, `${label}: subsystem key must not be empty`);
  let encodable = true;
  try {
    encodeURIComponent(key);
  } catch {
    encodable = false;
  }
  assert.ok(encodable, `${label}: subsystem key contains unpaired surrogates`);
  assert.ok(
    ENCODER.encode(key).length <= 256,
    `${label}: subsystem key exceeds 256 UTF-8 bytes`,
  );
}

/** Mirrors validateLogicalModule (launch.hostra.json) / validatePwaLogicalModule. */
function assertLogicalModuleShape(module, label) {
  assert.equal(typeof module, "string", `${label}: module must be a string`);
  assert.ok(module.length > 0, `${label}: module must not be empty`);
  assert.ok(ENCODER.encode(module).length <= 512, `${label}: module exceeds 512 UTF-8 bytes`);
  assert.ok(module.endsWith(".mjs"), `${label}: module must end with .mjs`);
  assert.ok(!module.includes("\\"), `${label}: module must not contain backslashes`);
  assert.ok(!module.includes(":"), `${label}: module must not contain ":"`);
  const segments = module.split("/");
  assert.ok(
    !segments.some((segment) => segment === "" || segment === "." || segment === ".."),
    `${label}: module contains an empty, ".", or ".." segment`,
  );
  for (const segment of segments) {
    assert.match(segment, MODULE_SEGMENT, `${label}: invalid module segment "${segment}"`);
  }
}

/** Mirrors parseGameEntryV1 (frameworks/loom-realm/packages/game-package/src/validate.ts). */
export function validateGameEntryStructural(text, label) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    assert.fail(`${label}: not valid JSON (${cause.message})`);
  }
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label}: Game Entry must be a JSON object`,
  );
  const keys = Object.keys(value);
  for (const required of ["formatVersion", "initial", "subsystems"]) {
    assert.ok(keys.includes(required), `${label}: missing required key "${required}"`);
  }
  for (const key of keys) {
    assert.ok(
      ["formatVersion", "initial", "subsystems", "state"].includes(key),
      `${label}: unknown top-level key "${key}"`,
    );
  }
  assert.equal(value.formatVersion, 1, `${label}: formatVersion must be 1`);

  const initial = value.initial;
  assert.ok(
    initial !== null && typeof initial === "object" && !Array.isArray(initial),
    `${label}: initial must be an object`,
  );
  assert.deepEqual(
    Object.keys(initial).sort(),
    ["input", "subsystem"],
    `${label}: initial must have exactly "subsystem" and "input"`,
  );
  assert.equal(typeof initial.subsystem, "string", `${label}: initial.subsystem must be a string`);

  assert.ok(Array.isArray(value.subsystems), `${label}: subsystems must be an array`);
  const seen = new Set();
  for (const descriptor of value.subsystems) {
    assert.ok(
      descriptor !== null && typeof descriptor === "object" && !Array.isArray(descriptor),
      `${label}: subsystem descriptor must be an object`,
    );
    assert.deepEqual(Object.keys(descriptor), ["key"], `${label}: descriptor must have exactly "key"`);
    assertSubsystemKeyShape(descriptor.key, label);
    assert.ok(!seen.has(descriptor.key), `${label}: duplicate subsystem key "${descriptor.key}"`);
    seen.add(descriptor.key);
  }
  assert.ok(
    seen.has(initial.subsystem),
    `${label}: initial subsystem "${initial.subsystem}" is not declared`,
  );

  if ("state" in value) {
    // Deep Shared State semantics belong to @loomrealm/shared-state; only the
    // structural contract of the optional state section is checked here.
    const state = value.state;
    assert.ok(
      state !== null && typeof state === "object" && !Array.isArray(state),
      `${label}: state must be an object`,
    );
    assert.deepEqual(Object.keys(state), ["records"], `${label}: state must have exactly "records"`);
    assert.ok(Array.isArray(state.records), `${label}: state.records must be an array`);
  }
  return value;
}

/** Mirrors parsePwaLaunchManifestV1 / parseHostraLaunchManifest. */
export function validateLaunchManifestStructural(text, label) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    assert.fail(`${label}: not valid JSON (${cause.message})`);
  }
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label}: launch manifest must be a JSON object`,
  );
  assert.deepEqual(
    Object.keys(value).sort(),
    ["formatVersion", "subsystems"],
    `${label}: launch manifest must have exactly "formatVersion" and "subsystems"`,
  );
  assert.equal(value.formatVersion, 1, `${label}: formatVersion must be 1`);
  assert.ok(Array.isArray(value.subsystems), `${label}: subsystems must be an array`);
  const seen = new Set();
  for (const binding of value.subsystems) {
    assert.ok(
      binding !== null && typeof binding === "object" && !Array.isArray(binding),
      `${label}: subsystem binding must be an object`,
    );
    assert.deepEqual(
      Object.keys(binding).sort(),
      ["key", "module"],
      `${label}: binding must have exactly "key" and "module"`,
    );
    assertSubsystemKeyShape(binding.key, label);
    assert.ok(!seen.has(binding.key), `${label}: duplicate binding key "${binding.key}"`);
    seen.add(binding.key);
    assertLogicalModuleShape(binding.module, label);
  }
  return value;
}

/** Mirrors joinBindings (frameworks/loom-realm/packages/game-launcher-hostra/src/launch-plan.ts). */
export function assertJoinedBindings(game, manifest, label) {
  const gameKeys = new Set(game.subsystems.map(({ key }) => key));
  const manifestKeys = new Set(manifest.subsystems.map(({ key }) => key));
  for (const key of gameKeys) {
    assert.ok(manifestKeys.has(key), `${label}: subsystem "${key}" has no platform binding`);
  }
  for (const key of manifestKeys) {
    assert.ok(gameKeys.has(key), `${label}: binding "${key}" is not declared by the Game Entry`);
  }
}

/** Mirrors canonicalizeInstallationRoot + resolveInstallationModule. */
export async function resolveInstallationModuleFile(installationRootUrl, logicalModule, label) {
  const canonicalRoot = await realpath(fileURLToPath(installationRootUrl));
  assert.ok((await stat(canonicalRoot)).isDirectory(), `${label}: installation root is not a directory`);

  const lexical = path.resolve(canonicalRoot, ...logicalModule.split("/"));
  const relative = path.relative(canonicalRoot, lexical);
  assert.ok(
    relative !== "" && !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`),
    `${label}: module "${logicalModule}" escapes the installation root`,
  );
  const canonical = await realpath(lexical);
  assert.ok((await stat(canonical)).isFile(), `${label}: module "${logicalModule}" is not a regular file`);
  assert.ok(canonical.endsWith(".mjs"), `${label}: module "${logicalModule}" must resolve to a .mjs file`);
  const canonicalRelative = path.relative(canonicalRoot, canonical);
  assert.ok(
    canonicalRelative !== "" && !path.isAbsolute(canonicalRelative)
      && canonicalRelative !== ".." && !canonicalRelative.startsWith(`..${path.sep}`),
    `${label}: canonical module for "${logicalModule}" escapes the installation root`,
  );
  return canonical;
}

/** Resolves the `export ... from "..."` targets of an installation shim module. */
export async function readShimReexportTargets(shimUrl, label) {
  const source = await readText(shimUrl);
  const specifiers = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(specifiers.length > 0, `${label}: shim has no re-export targets`);
  return specifiers.map((specifier) => path.resolve(path.dirname(fileURLToPath(shimUrl)), specifier));
}
