/** Browser-safe, closed Mob appearance/ABI validation. No AI or resource acquisition. */
import { MOB_RENDER_LIMITS } from "./limits.mjs";
import { permittedSkillBody } from "./skill-body-permissions.mjs";

export class MobRenderInputError extends TypeError {
  constructor(message) { super(message); this.code = "INPUT_INVALID"; }
}
function mobCheck(ok, message) { if (!ok) throw new MobRenderInputError(message); }
function mobObject(value) {
  mobCheck(value !== null && typeof value === "object"
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)), "expected a plain Mob record");
}
function mobExact(value, names, optional = []) {
  mobObject(value);
  mobCheck(names.every((key) => Object.hasOwn(value, key))
    && Object.keys(value).every((key) => names.includes(key) || optional.includes(key)), "unexpected or missing Mob field");
}
function mobInteger(value, min, max) {
  mobCheck(Number.isSafeInteger(value) && value >= min && value <= max, "Mob integer exceeds range");
}
function mobIdentifier(value) {
  mobCheck(typeof value === "string" && value.length > 0 && value.length <= MOB_RENDER_LIMITS.maxIdLength
    && !/[\u0000-\u001f\u007f]/u.test(value)
    && !["__proto__", "constructor", "prototype"].includes(value), "invalid Mob identity");
}
const mobFacing = (value) => mobCheck(value === "left" || value === "right", "invalid Mob facing");

/** Shared with business plan admission, preventing a second incompatible frame schema. */
export function validateMobAppearance(data, { ordinary = false, skillTemplate } = {}) {
  mobExact(data, ["mirroring", "actions"]);
  mobCheck(["directional", "fixed"].includes(data.mirroring), "invalid Mob mirroring");
  mobObject(data.actions);
  const names = Object.keys(data.actions);
  mobCheck(names.length > 0 && names.every((name) => ["stand", "move", "fly", "hit1", "die1"].includes(name)
    || (ordinary && (/^attack[1-9][0-9]*$/u.test(name) || name === "regen"
      || (["chase", "jump"].includes(name) && Object.hasOwn(data.actions, "move"))))
    || (typeof skillTemplate === 'string' && permittedSkillBody(skillTemplate, name, data.actions[name]?.frames))), "unsupported Mob action");
  const resources = new Map();
  for (const [name, action] of Object.entries(data.actions)) {
    const reaction = ["hit1", "die1", "regen", "skill1", "skill2", "skill3", "skill4"].includes(name) || (ordinary && /^attack[1-9][0-9]*$/u.test(name));
    mobExact(action, ["sourceFacing", "playback", "frames"]); mobFacing(action.sourceFacing);
    mobExact(action.playback, ["mode"]);
    mobCheck(["loop", "freeze-first", "once"].includes(action.playback.mode), "invalid Mob playback");
    mobCheck(Array.isArray(action.frames) && action.frames.length > 0
      && action.frames.length <= MOB_RENDER_LIMITS.maxFramesPerAction, "Mob action frame limit exceeded");
    let missingDelay = false;
    for (const frame of action.frames) {
      mobExact(frame, ["durationMs", "width", "height", "origin", "resource"]);
      if (frame.durationMs === null) missingDelay = true;
      else mobInteger(frame.durationMs, 1, MOB_RENDER_LIMITS.maxDurationMs);
      mobInteger(frame.width, 1, MOB_RENDER_LIMITS.maxDimension); mobInteger(frame.height, 1, MOB_RENDER_LIMITS.maxDimension);
      mobCheck(Array.isArray(frame.origin) && frame.origin.length === 2, "Mob origin must be a pair");
      for (const n of frame.origin) mobInteger(n, -MOB_RENDER_LIMITS.maxCoordinate, MOB_RENDER_LIMITS.maxCoordinate);
      const ref = frame.resource;
      mobExact(ref, ["namespace", "key", "contentVersion"]); mobIdentifier(ref.key);
      mobCheck(ref.namespace === "resource.Mob" && /^mob\/[0-9]+\/[a-zA-Z0-9]+\/[0-9]+$/u.test(ref.key), "invalid Mob resource reference");
      mobCheck(typeof ref.contentVersion === "string" && /^sha256:[0-9a-f]{64}$/u.test(ref.contentVersion), "invalid Mob resource version");
      const prior = resources.get(ref.key);
      mobCheck(!prior || (prior.width === frame.width && prior.height === frame.height
        && prior.resource.contentVersion === ref.contentVersion), "conflicting Mob image declaration");
      resources.set(ref.key, frame);
    }
    mobCheck(!reaction || !missingDelay, "reaction delay is required");
    mobCheck(action.playback.mode === (reaction ? "once" : missingDelay ? "freeze-first" : "loop"), "incorrect Mob missing-delay policy");
  }
  mobCheck(resources.size <= MOB_RENDER_LIMITS.maxImages, "Mob image count exceeded");
  mobCheck([...resources.values()].reduce((sum, f) => sum + f.width * f.height * 4, 0) <= MOB_RENDER_LIMITS.maxDecodedBytes, "Mob image budget exceeded");
  return data;
}

export function validateMobData(data) {
  mobExact(data, ["presentation", "mirroring", "actions"], ["auxiliaryResources", "skillTemplate"]);
  mobExact(data.presentation, ["sceneEpoch", "bodyKey"]);
  mobInteger(data.presentation.sceneEpoch, 0, Number.MAX_SAFE_INTEGER); mobIdentifier(data.presentation.bodyKey);
  if (Object.hasOwn(data, 'skillTemplate')) {
    mobCheck(typeof data.skillTemplate === 'string' && ['skill1','skill2','skill3','skill4'].some(name =>
      permittedSkillBody(data.skillTemplate,name,data.actions?.[name]?.frames)), 'unknown Mob skill template');
  }
  validateMobAppearance({ mirroring: data.mirroring, actions: data.actions },
    { ordinary: data.auxiliaryResources !== undefined, skillTemplate: data.skillTemplate });
  const resources = collectMobRenderResources(data);
  mobCheck(resources.length <= MOB_RENDER_LIMITS.maxImages, "Mob image count exceeded");
  mobCheck(resources.reduce((n, f) => n + f.width * f.height * 4, 0) <= MOB_RENDER_LIMITS.maxDecodedBytes, "Mob image budget exceeded");
  mobCheck(new TextEncoder().encode(JSON.stringify(data)).length <= MOB_RENDER_LIMITS.maxDataBytes, "Mob data byte budget exceeded");
  return data;
}

/** Flat preparation declarations share the body's existing count/decoded-byte budget. */
export function collectMobRenderResources(data) {
  if (!data) return [];
  const resources = new Map();
  const add = (frame) => {
    const ref = frame.resource, prior = resources.get(ref.key);
    mobCheck(!prior || (prior.width === frame.width && prior.height === frame.height
      && prior.resource.contentVersion === ref.contentVersion), "conflicting Mob image declaration");
    resources.set(ref.key, { resource: ref, width: frame.width, height: frame.height });
  };
  const artwork = new Set();
  for (const action of Object.values(data.actions)) for (const frame of action.frames) {
    artwork.add(frame.resource.key.split('/')[1]); add(frame);
  }
  if (data.auxiliaryResources !== undefined) {
    mobCheck(Array.isArray(data.auxiliaryResources) && data.auxiliaryResources.length <= MOB_RENDER_LIMITS.maxImages, "invalid Mob auxiliary list");
    const keys = new Set();
    for (const entry of data.auxiliaryResources) {
      mobExact(entry, ["namespace", "key", "contentVersion", "width", "height"]);
      const match = typeof entry.key === 'string' && /^mob\/([0-9]+)\/(attack[1-9][0-9]*)\/(hit|effect|ball|areaWarning)\/[0-9]+$/u.exec(entry.key);
      mobCheck(entry.namespace === 'resource.Mob' && match && artwork.has(match[1])
        && !keys.has(entry.key), "invalid Mob auxiliary identity");
      mobCheck(/^sha256:[0-9a-f]{64}$/u.test(entry.contentVersion), "invalid Mob auxiliary version");
      mobInteger(entry.width, 1, MOB_RENDER_LIMITS.maxDimension); mobInteger(entry.height, 1, MOB_RENDER_LIMITS.maxDimension);
      keys.add(entry.key);
      const { width, height, ...resource } = entry; add({ width, height, resource });
    }
  }
  return [...resources.values()];
}

export function mobDecimalAttr(value, integerOnly = false, max = Number.MAX_SAFE_INTEGER) {
  const pattern = integerOnly ? /^(?:0|[1-9]\d*)$/u : /^(?:0|[1-9]\d*)(?:\.\d+)?$/u;
  mobCheck(typeof value === "string" && pattern.test(value), "Mob attribute must be a nonnegative decimal string");
  const n = Number(value);
  mobCheck(Number.isFinite(n) && n <= max && (!integerOnly || Number.isSafeInteger(n)), "Mob numeric attribute exceeds range");
  return n;
}

/** Business supplies the frame and age; once actions must agree and cannot wrap. */
export function validateMobAttrs(attrs, data) {
  mobExact(attrs, ["action", "facing", "frame-index", "elapsed-ms"], ["opacity","mob-name","mob-speech"]);
  mobCheck(Object.values(attrs).every((v) => typeof v === "string"), "Mob attrs must all be strings");
  if (attrs["mob-speech"] !== undefined) mobCheck(/^[^\u0000-\u001f\u007f]{0,128}$/u.test(attrs["mob-speech"]), "invalid Mob speech");
  if (attrs["mob-name"] !== undefined) mobCheck(/^[^\u0000-\u001f\u007f]{0,64}$/u.test(attrs["mob-name"]), "invalid Mob name");
  mobCheck(data?.actions && Object.hasOwn(data.actions, attrs.action), "missing Mob action"); mobFacing(attrs.facing);
  const frameIndex = mobDecimalAttr(attrs["frame-index"], true), elapsedMs = mobDecimalAttr(attrs["elapsed-ms"]);
  const opacity = attrs.opacity === undefined ? 255 : mobDecimalAttr(attrs.opacity, true, 255);
  const action = data.actions[attrs.action];
  mobCheck(frameIndex < action.frames.length, "Mob frame-index exceeds action");
  mobCheck(action.playback.mode !== "freeze-first" || (frameIndex === 0 && elapsedMs === 0), "frozen Mob action must use frame and phase zero");
  if (action.playback.mode === "once") {
    const total = action.frames.reduce((sum, frame) => sum + frame.durationMs, 0);
    mobCheck(elapsedMs < total, "once Mob action has ended");
    let phase = elapsedMs, expected = 0;
    while (phase >= action.frames[expected].durationMs) phase -= action.frames[expected++].durationMs;
    mobCheck(frameIndex === expected, "once Mob frame disagrees with age");
  }
  return { action: attrs.action, facing: attrs.facing, frameIndex, elapsedMs, opacity };
}
