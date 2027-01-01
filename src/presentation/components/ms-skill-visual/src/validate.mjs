import { SKILL_VISUAL_LIMITS } from "./limits.mjs";
import { permittedMobSkillImage } from "./mob-skill-permissions.mjs";

const SKILL_CONTENT_VERSION = /^sha256:[0-9a-f]{64}$/;
const ACTION_NAME = /^[A-Za-z][A-Za-z0-9]{0,31}$/;

/** Effect-only Mob capability. Body/skill/regen paths never enter the skill cache. */
export const isMobOrdinaryAuxResource = ref => ref?.namespace === 'resource.Mob'
  && typeof ref.key === 'string' && /^mob\/[0-9]+\/attack[1-9][0-9]*\/(hit|effect|ball|areaWarning)\/[0-9]+$/u.test(ref.key);

function fail(message) {
  const error = new TypeError(message);
  error.code = "INPUT_INVALID";
  throw error;
}

function integer(value, label, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(`${label} is outside ${min}..${max}`);
  return value;
}

function skillResourceRef(visualFrame, label, effect = false) {
  const resource = visualFrame.resource;
  if (!resource || typeof resource !== "object" || Array.isArray(resource)) fail(`${label} must be an object`);
  for (const key of ["namespace", "key", "contentVersion"]) {
    if (typeof resource[key] !== "string" || resource[key].length === 0) fail(`${label}.${key} is required`);
  }
  if (!SKILL_CONTENT_VERSION.test(resource.contentVersion)) fail(`${label}.contentVersion is invalid`);
  if (resource.namespace !== "resource.Skill" && !(effect && (resource.namespace === "resource.Effect"
      || isMobOrdinaryAuxResource(resource) || permittedMobSkillImage(visualFrame)))) {
    fail(`${label}.namespace is not allowed`);
  }
}

// Cropped pieces share a page. The authored frame retains its full size and
// origin for mirroring, so every slice needs both page and local bounds.
function slices(value) {
  const {pieces,width,height,pageWidth,pageHeight} = value;
  if ("sourceX" in value || "sourceY" in value || !Array.isArray(pieces) ||
      !pieces.length || pieces.length > 128) fail("invalid effect slices");
  integer(pageWidth, "pageWidth", 1, SKILL_VISUAL_LIMITS.maxDimension);
  integer(pageHeight, "pageHeight", 1, SKILL_VISUAL_LIMITS.maxDimension);
  if (pageWidth * pageHeight > SKILL_VISUAL_LIMITS.maxPixels) fail("effect page exceeds budget");
  let pixels = 0;
  for (const piece of pieces) {
    if (!Array.isArray(piece) || piece.length !== 6) fail("invalid effect slice");
    const [x,y,w,h,dx,dy] = piece;
    integer(w, "slice width", 1, width);
    integer(h, "slice height", 1, height);
    integer(x, "slice source x", 0, pageWidth-w);
    integer(y, "slice source y", 0, pageHeight-h);
    integer(dx, "slice destination x", 0, width-w);
    integer(dy, "slice destination y", 0, height-h);
    pixels += w*h;
  }
  if (pixels > width*height) fail("effect slices exceed frame area");
}

function frame(value, label, effect = false) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object`);
  const allowed = new Set(["durationMs", "width", "height", "origin", "resource", "pageWidth", "pageHeight", "sourceX", "sourceY"]);
  if (effect) allowed.add("pieces");
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail(`${label}.${key} is not allowed`);
  integer(value.durationMs, `${label}.durationMs`, 0, SKILL_VISUAL_LIMITS.maxDurationMs);
  integer(value.width, `${label}.width`, 1, SKILL_VISUAL_LIMITS.maxDimension);
  integer(value.height, `${label}.height`, 1, SKILL_VISUAL_LIMITS.maxDimension);
  if (value.width * value.height > SKILL_VISUAL_LIMITS.maxPixels) fail(`${label} pixel budget exceeded`);
  if (!Array.isArray(value.origin) || value.origin.length !== 2) fail(`${label}.origin must be a pair`);
  integer(value.origin[0], `${label}.origin.x`, -SKILL_VISUAL_LIMITS.maxCoordinate, SKILL_VISUAL_LIMITS.maxCoordinate);
  integer(value.origin[1], `${label}.origin.y`, -SKILL_VISUAL_LIMITS.maxCoordinate, SKILL_VISUAL_LIMITS.maxCoordinate);
  if ("pieces" in value) {
    if (value.resource?.namespace !== "resource.Skill") fail("unsupported sprite sheet");
    slices(value);
  } else if (["pageWidth", "pageHeight", "sourceX", "sourceY"].some(key => key in value)) {
    if (value.resource?.namespace !== "resource.Skill") fail("unsupported sprite sheet");
    integer(value.pageWidth, "pageWidth", value.width, SKILL_VISUAL_LIMITS.maxDimension);
    integer(value.pageHeight, "pageHeight", value.height, SKILL_VISUAL_LIMITS.maxDimension);
    integer(value.sourceX, "sourceX", 0, value.pageWidth - value.width);
    integer(value.sourceY, "sourceY", 0, value.pageHeight - value.height);
  }
  skillResourceRef(value, `${label}.resource`, effect);
}

function clip(value, label, effect = false) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object`);
  if (value.sourceFacing !== "left" && value.sourceFacing !== "right") fail(`${label}.sourceFacing is invalid`);
  const mode = value.playback?.mode;
  if (mode !== "loop" && mode !== "hold" && mode !== "suffix-loop") fail(`${label}.playback.mode is invalid`);
  if (!Array.isArray(value.frames) || value.frames.length === 0 || value.frames.length > SKILL_VISUAL_LIMITS.maxFrames) {
    fail(`${label}.frames is outside the budget`);
  }
  value.frames.forEach((item, index) => frame(item, `${label}.frames.${index}`, effect));
}

export function measureJsonBytes(value) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export function validateMorphData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("ms-morph data must be an object");
  const allowed = new Set(["presentation", "actions"]);
  for (const key of Object.keys(data)) if (!allowed.has(key)) fail(`ms-morph data.${key} is not allowed`);
  const names = Object.keys(data.actions ?? {});
  if (names.length === 0 || names.length > SKILL_VISUAL_LIMITS.maxActions) fail("ms-morph actions are outside the budget");
  const resources = new Set();
  for (const name of names) {
    if (!ACTION_NAME.test(name)) fail(`ms-morph action ${name} is invalid`);
    clip(data.actions[name], `actions.${name}`);
    for (const item of data.actions[name].frames) resources.add(`${item.resource.namespace}\0${item.resource.key}\0${item.resource.contentVersion}`);
  }
  if (resources.size > SKILL_VISUAL_LIMITS.maxResources) fail("ms-morph resource budget exceeded");
  if (measureJsonBytes(data) > SKILL_VISUAL_LIMITS.maxDataBytes) fail("ms-morph data budget exceeded");
  return data;
}

// A particle effect references disjoint subclips in one retained frame table.
// Bound its composite surface before the renderer allocates a canvas.
export function particleBounds({particles, frames}) {
  const {sprites, serial, mist, motion} = particles;
  if (mist !== undefined && (mist !== true || frames.some(f => !f.durationMs))) fail('invalid mist timing');
  if (motion !== undefined) {
    if (mist || !motion || Object.keys(motion).sort().join() !== 'durationMs,dx,dy' ||
        frames.some(f => !f.durationMs)) fail('invalid particle motion');
    integer(motion.durationMs, 'particle travel time', 1, SKILL_VISUAL_LIMITS.maxDurationMs);
    for (const delta of [motion.dx, motion.dy])
      integer(delta, 'particle displacement', -SKILL_VISUAL_LIMITS.maxCoordinate, SKILL_VISUAL_LIMITS.maxCoordinate);
  }
  integer(serial, "particle serial", 0, Number.MAX_SAFE_INTEGER);
  if (!Array.isArray(sprites) || !sprites.length || sprites.length > 256) fail("invalid particle count");
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  let previous = 0;
  let minDy = motion?.dy ?? 0, maxDy = minDy;
  for (const {at, first, end, x, y, phaseMs, driftY, travelMs, alpha} of sprites) {
    if (driftY !== undefined || travelMs !== undefined || alpha !== undefined) {
      if (!motion || Math.abs(motion.dx)!==105 || motion.dy!==130 || motion.durationMs!==400)
        fail('unsupported particle travel');
      integer(driftY,'particle vertical travel',114,146);
      integer(travelMs,'particle travel time',250,549);
      if (alpha !== undefined) integer(alpha,'particle alpha',128,191);
      minDy=Math.min(minDy,driftY);
      maxDy=Math.max(maxDy,driftY);
    }
    if (mist) {
      integer(phaseMs, 'mist phase', 0, SKILL_VISUAL_LIMITS.maxDurationMs);
      if (at !== 0 || end !== first+1) fail('invalid mist variant');
    }
    previous = integer(at, "particle start", previous, SKILL_VISUAL_LIMITS.maxDurationMs);
    integer(first, "particle first", 0, frames.length - 1);
    integer(end, "particle end", first + 1, frames.length);
    integer(x, "particle x", -SKILL_VISUAL_LIMITS.maxCoordinate, SKILL_VISUAL_LIMITS.maxCoordinate);
    integer(y, "particle y", -SKILL_VISUAL_LIMITS.maxCoordinate, SKILL_VISUAL_LIMITS.maxCoordinate);
    for (let i = first; i < end; i++) {
      const {origin, width, height} = frames[i];
      left = Math.min(left, x - origin[0]);
      top = Math.min(top, y - origin[1]);
      right = Math.max(right, x - origin[0] + width);
      bottom = Math.max(bottom, y - origin[1] + height);
    }
  }
  if (motion) {
    left += Math.min(0, motion.dx);
    right += Math.max(0, motion.dx);
    top += Math.min(0, minDy);
    bottom += Math.max(0, maxDy);
  }
  const width = right - left, height = bottom - top;
  if (width > SKILL_VISUAL_LIMITS.maxDimension || height > SKILL_VISUAL_LIMITS.maxDimension ||
      width * height > SKILL_VISUAL_LIMITS.maxPixels) fail("particle canvas exceeds budget");
  return {left, top, width, height};
}

export function validateEffectData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("ms-effect data must be an object");
  if (!data.clip || Object.keys(data).some((key) => key !== "clip" && key !== "presentation")) fail("ms-effect data must contain clip and optional presentation");
  if (data.presentation !== undefined) {
    const binding = data.presentation;
    const keys = binding?.notifyReady === false ? "effectKey,notifyReady,sceneEpoch" : "effectKey,sceneEpoch";
    if (!binding || Object.keys(binding).sort().join() !== keys
      || typeof binding.effectKey !== "string" || !binding.effectKey
      || !Number.isSafeInteger(binding.sceneEpoch) || binding.sceneEpoch < 0) fail("ms-effect presentation is invalid");
  }
  clip(data.clip, "clip", true);
  const {frames, zoom} = data.clip;
  if (zoom !== undefined) {
    if (data.clip.playback.mode !== 'hold' || data.clip.particles || data.clip.rotatePeriod ||
        !Array.isArray(zoom) || zoom.length !== frames.length) fail('invalid effect zoom track');
    for (const [i,span] of zoom.entries()) {
      if (span === null) continue;
      const {width,height,durationMs,resource} = frames[i];
      if (!durationMs || resource.namespace !== 'resource.Skill' || !span ||
          Object.keys(span).sort().join() !== 'z0,z1') fail('invalid effect zoom frame');
      const scale = Math.max(integer(span.z0,'z0',1,200),integer(span.z1,'z1',1,200))/100;
      const w = Math.ceil(width*scale), h = Math.ceil(height*scale);
      if (w > SKILL_VISUAL_LIMITS.maxDimension || h > SKILL_VISUAL_LIMITS.maxDimension ||
          w*h > SKILL_VISUAL_LIMITS.maxPixels) fail('effect zoom exceeds visual budget');
    }
  }
  const phase=data.clip.rotateStartTurns;
  if (phase !== undefined && (!Number.isFinite(phase) || Math.abs(phase)>.5 || data.clip.rotatePeriod===undefined))
    fail("rotation phase requires a period and an angle in [-0.5,0.5] turns");
  if (data.clip.rotatePeriod !== undefined) {
    integer(data.clip.rotatePeriod, "clip.rotatePeriod", 1, SKILL_VISUAL_LIMITS.maxDurationMs);
    const [f] = data.clip.frames;
    // An odd-width source uses the integer center (31 px, origin 15).
    if (data.clip.frames.length !== 1 || data.clip.particles ||
        Math.floor(f.width/2) !== f.origin[0] || Math.floor(f.height/2) !== f.origin[1])
      fail("rotation requires one centered frame");
  }
  if (data.clip.particles !== undefined) {
    if (data.clip.frames.some(f=>"pieces" in f)) fail("unsupported particle slices");
    particleBounds(data.clip);
  }
  if (data.clip.fixedSurface !== undefined) {
    const {frames, particles, fixedSurface} = data.clip;
    if (fixedSurface !== true || particles || frames.some(f=>f.width>438 || f.height>309)) {
      fail('fixed effect surface exceeds reviewed 438x309 budget');
    }
  }
  if (measureJsonBytes(data) > SKILL_VISUAL_LIMITS.maxDataBytes) fail("ms-effect data budget exceeded");
  return data;
}

export function validateMorphAttrs(attrs, data) {
  const allowed = ["action", "facing", "frame-index", "elapsed-ms"];
  if (attrs?.opacity !== undefined) allowed.push("opacity");
  if (!attrs || Object.keys(attrs).sort().join() !== allowed.slice().sort().join()) fail("ms-morph attrs are not the closed set");
  if (!data.actions?.[attrs.action]) fail("ms-morph action is missing");
  if (attrs.facing !== "left" && attrs.facing !== "right") fail("ms-morph facing is invalid");
  const frameIndex = Number(attrs["frame-index"]);
  const elapsed = Number(attrs["elapsed-ms"]);
  if (!Number.isSafeInteger(frameIndex) || frameIndex < 0) fail("ms-morph frame-index is invalid");
  if (!Number.isSafeInteger(elapsed) || elapsed < 0) fail("ms-morph elapsed-ms is invalid");
  if (frameIndex >= data.actions[attrs.action].frames.length) fail("ms-morph frame-index exceeds the action");
  const opacity = attrs.opacity === undefined ? 255 : Number(attrs.opacity);
  if (attrs.opacity === "" || !Number.isInteger(opacity) || opacity < 0 || opacity > 255) fail("ms-morph opacity is invalid");
  return { action: attrs.action, facing: attrs.facing, frameIndex, elapsedMs: elapsed, opacity };
}

export function validateEffectAttrs(attrs, data) {
  const allowed = ["elapsed-ms", "facing", "frame-index", "stack-rank", "visible", "world-x", "world-y"];
  if (attrs?.opacity !== undefined) allowed.push('opacity');
  if (attrs?.instances !== undefined) allowed.push('instances');
  if (attrs?.['scale-percent'] !== undefined) allowed.push('scale-percent');
  if (!attrs || Object.keys(attrs).sort().join() !== allowed.sort().join()) fail("ms-effect attrs are not the closed set");
  if (attrs.visible !== "true" && attrs.visible !== "false") fail("ms-effect visible is invalid");
  if (attrs.facing !== "left" && attrs.facing !== "right") fail("ms-effect facing is invalid");
  for (const name of ["world-x", "world-y", "stack-rank"]) {
    const value = Number(attrs[name]);
    if (!Number.isFinite(value)) fail(`ms-effect ${name} is invalid`);
  }
  const frameIndex = Number(attrs["frame-index"]);
  const elapsed = Number(attrs["elapsed-ms"]);
  if (!Number.isSafeInteger(frameIndex) || frameIndex < 0 || frameIndex >= data.clip.frames.length) {
    fail("ms-effect frame-index is invalid");
  }
  if (attrs['scale-percent'] !== undefined) {
    const percent = attrs['scale-percent'], source = data.clip.frames[frameIndex].resource;
    const auxiliary = source?.namespace === 'resource.Effect' &&
      /^mob\/[0-9]+\/attack[1-9][0-9]*\/effect0\/[0-9]+$/u.test(source.key);
    if (typeof percent !== 'string' || !/^[1-9][0-9]{0,2}$/u.test(percent) ||
        Number(percent) > (auxiliary ? 400 : 300)) fail('invalid effect scale');
  }
  if (!Number.isSafeInteger(elapsed) || elapsed < 0) fail("ms-effect elapsed-ms is invalid");
  const opacity = attrs.opacity === undefined ? 255 : Number(attrs.opacity);
  if ((attrs.opacity !== undefined && (typeof attrs.opacity !== 'string' || !/^(0|[1-9][0-9]*)$/u.test(attrs.opacity)))
    || !Number.isInteger(opacity) || opacity < 0 || opacity > 255) fail('ms-effect opacity is invalid');
  let instances;
  if (attrs.instances !== undefined) {
    if (typeof attrs.instances !== 'string' || attrs.instances.length > 512 || data.clip.particles || data.clip.zoom) fail('invalid effect instances');
    try { instances = JSON.parse(attrs.instances); } catch { fail('invalid effect instances'); }
    if (!Array.isArray(instances) || instances.length > 16) fail('invalid instance count');
    const {width,height} = data.clip.frames[frameIndex];
    for (const pair of instances) {
      if (!Array.isArray(pair) || pair.length !== 2) fail('invalid effect offset');
      integer(pair[0],'instance x',0,512-width);
      integer(pair[1],'instance y',0,384-height);
    }
  }
  return { facing: attrs.facing, frameIndex, elapsedMs: elapsed, visible: attrs.visible === "true", opacity,
    ...(instances?.length && {instances}) };
}
