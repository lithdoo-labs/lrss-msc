import {BATTLESHIP, GRENADE} from '../../../../../../src/simulation/skills/captain.mjs';
import {HERO,heroTrack} from '../../../../../../src/simulation/skills/hero.mjs';
import {paladinTrack, advanceMagnet} from '../../../../../../src/simulation/skills/paladin.mjs';
import {dawnTrack,advanceOrbit,orbitFrame} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
import {advanceBowPose} from '../../../../../../src/simulation/skills/bow.mjs';
import {chargeBarTiming} from '../../../../../../src/presentation/projection/charge-bar.mjs';
import {advanceCharge,mobileCast,heldAction} from '../../../../../../src/simulation/skills/held-skill.mjs';
import {stepPartner} from '../../../../../../src/simulation/skills/shadow-partner.mjs';
import {castPose, castSnapshot, castPlacement, advanceEffect, visibleAge} from '../../../../../../src/simulation/skills/cast-effects.mjs';
/**
 * M8.1 skill presentation state. The subsystem owns time and admission.
 * Components only display the nodes this module publishes.
 */
import { nextClipBoundaryMs, seekClipPresentation } from "../../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs";
import { presentationTimingAttrs } from "../../../../../../src/presentation/components/ms-avatar/src/presentation-attrs.mjs";

import { freezeDeep, isDeeplyFrozen } from "../../combat/mob/mob-contract.mjs";
import { buildPlayerContactPlan } from "../../combat/contact/contact-plan.mjs";
import { loadDamageGlyphPlan } from "./damage-glyph-plan.mjs";

import { createBodyActionState, setBodyAction, endMorph as endBodyMorph,
  tickMorph as tickBodyMorph, applyAdmission as applyBodyAdmission,
  AVATAR_BODY_KEY, MORPH_BODY_FADE_MS, MORPH_ACTIONS, TRANSFORM_EFFECT_NAMES,
  ATTACK_PRESENTATIONS, morphStatsFromLevelRows, locomotionActionName, clipDuration, advanceCastAction } from '../../avatar/avatar-body-action.mjs';
export { SKILL_BY_BUTTON, ATTACK_PRESENTATIONS, PRESENTATION_ATTACK_SPEED, MORPH_ACTIONS,
  AVATAR_BODY_KEY, MORPH_BODY_KEY, MORPH_BODY_FADE_MS, TRANSFORM_EFFECT_NAMES,
  attackClipAtSpeed, displayedBodyAction,
  locomotionActionName, morphStatsFromLevelRows, allocateBodyKey, admitSkill } from '../../avatar/avatar-body-action.mjs';
import {effectOpacity} from '../../../../../../src/presentation/components/ms-skill-visual/src/effect-opacity.mjs';
import {particleClip} from '../../../../../../src/simulation/skills/skill-particles.mjs';
import {activeForm} from '../../avatar/form-skills.mjs';
import {skillImage} from '../../../../../../src/presentation/components/ms-skill-visual/src/skill-resource-cache.mjs';
const SOURCE_FACING = "left";
export function createPresentationState(sceneEpoch=0) {
  return {...createBodyActionState(sceneEpoch),effectSerial:0,bodyOpacity:255,
    bodyFade:null,transformEffect:null,effects:[]};
}
// Keep plan clips stable across speculative ticks so projection only sends timing
// updates. Restored or caller-owned mutable clips still need an isolated copy.
function forkTrack(track) {
  if (!track || !isDeeplyFrozen(track.clip)) return structuredClone(track);
  const {clip, ...live} = track;
  return {...structuredClone(live), clip};
}
export function forkPresentation({activeCast, effects, transformEffect, ...state}) {
  const next = structuredClone(state);
  if (activeCast) {
    const {body, ...cast} = activeCast;
    next.activeCast = {...structuredClone(cast), body:forkTrack(body)};
  } else next.activeCast = activeCast;
  next.effects = effects.map(forkTrack);
  next.transformEffect = forkTrack(transformEffect);
  return next;
}

export function displayedBodyOpacity(state) {
  const fade = state.bodyFade;
  const opacity = fade ? Math.round(fade.targetOpacity * fade.elapsedMs / fade.durationMs) : state.bodyOpacity;
  return state.darkSightMs > 0 ? Math.round(opacity * 128 / 255) : opacity;
}

/** Reapplying the same form leaves its body, action and fade intact. */
function bodyChanged(state, {plan,locomotion,facing}) {
  state.effects = [];
  if (plan?.forms?.armed) {
    if (state.activeBody.kind === 'morph') attackStarted(state,{skillId:BATTLESHIP,facing},plan);
    return;
  }
  state.bodyFade = { ready: false, elapsedMs: 0, durationMs: MORPH_BODY_FADE_MS, targetOpacity: state.bodyOpacity };
  // The web climb anchor uses the ladder-origin sequence; selection is frozen
  // at creation, as is facing. Subsequent motion only updates its world origin.
  const name = locomotion === "climb" ? "TransformOnLadder" : "Transform";
  const effect = plan?.transformEffects?.[name];
  state.transformEffect = effect ? {
    ...effect, name, facing, ready: false, elapsedMs: 0,
    key: `player:adventure:transform:e${state.sceneEpoch}:fx${++state.effectSerial}`,
    orderSerial: state.effectSerial,
  } : null;
}
export function setPresentationBody(state, kind, morphId=null, context) {
  return setBodyAction(state,kind,morphId,context,bodyChanged);
}
/** Ignore late or duplicate paint acknowledgements from replaced bodies/maps. */
export function markPresentationBodyReady(state, binding) {
  if (!state.bodyFade || state.bodyFade.ready || binding?.bodyKey !== state.activeBody.key
    || binding.sceneEpoch !== state.sceneEpoch) return false;
  state.bodyFade.ready = true;
  return true;
}

export function markTransformEffectReady(state, binding, failed = false) {
  const effect = state.transformEffect;
  if (!effect || binding?.effectKey !== effect.key || binding.sceneEpoch !== state.sceneEpoch) return false;
  if (failed) state.transformEffect = null; // A failed cosmetic must not hide the new body forever.
  else effect.ready = true;
  return true;
}

export function endMorph(state,context) { return endBodyMorph(state,context,bodyChanged); }
export function tickMorph(state,deltaMs,context) { return tickBodyMorph(state,deltaMs,context,bodyChanged); }
export function movementEffect(state, plan, {id, facing, origin}) {
  const orderSerial = ++state.effectSerial;
  return {...plan.effects[id], skillId:id, elapsedMs:0, facing, origin, orderSerial,
    key:'player:adventure:skill:e'+state.sceneEpoch+':fx'+orderSerial};
}
function attackStarted(state,admission,plan,player) {
  if (admission.skillId === GRENADE) return; // The keydown clip belongs to the hold only.
  const {columns=[],tiles=[],tracks:layers,...primary} = admission.hero?.id===HERO.final ? plan.effects.finalSwing : plan.effects[admission.skillId];
  if (admission.empty) state.effects.push(movementEffect(state,plan,{id:'catchFail',facing:'left',
    origin:player && {worldX:player.worldX,worldY:player.worldY-80}}));
  const {wave} = admission;
  const tracks = layers ?? (wave ? [primary,...columns.slice(0,wave.waveSteps-1)] : [primary,...tiles]);
  for (const {particle, ...track} of tracks) {
    if (admission.hero ? !heroTrack(track,admission.hero) : admission.paladin ? !paladinTrack(track,admission.paladin) : !dawnTrack(track,admission.dawn)) continue;
    if (track.anchor === 'snapshot') {
      track.prepare = plan.specs?.[admission.skillId]?.prepare;
      track.castOrigin = player;
    }
    if (particle) {
      track.clip = freezeDeep(particleClip(track.clip, particle, state.castSerial));
      if (!track.anchor) track.origin = player;
    }
    state.effects.push({ ...track, skillId: admission.skillId,
      ...(wave && {origin:{worldX:wave.originX,worldY:wave.originY}}),
      elapsedMs: 0, facing: particle ? 'left' : admission.facing,
      key: `player:adventure:skill:e${state.sceneEpoch}:fx${++state.effectSerial}`, orderSerial: state.effectSerial });
  }
}
export function applyAdmission(state,admission,plan,context) {
  return applyBodyAdmission(state,admission,plan,context,bodyChanged,attackStarted);
}

/**
 * Advance one sample. Wall-clock delta does not move a climbing body.
 * A climb step is the movement step that actually changed world Y.
 */
export function advancePresentation(state, { plan, player, deltaMs = 0, climbStepMs = 0, climbing = false } = {}) {
  const delta = Math.max(0, Math.floor(deltaMs));
  const climbStep = Math.max(0, Math.floor(climbStepMs));
  state.elapsedMs += delta;
  if (state.stanceMs > 0) state.stanceMs=Math.max(0,state.stanceMs-delta);
  if (state.orbit || state.combo) state.orbit=advanceOrbit(state.orbit,state.combo,delta);
  if (state.partner) state.partner = stepPartner(state.partner,delta,player,state.activeCast?.facing);
  if (state.darkSightMs > 0) state.darkSightMs = Math.max(0,state.darkSightMs-delta);
  if (state.pickpocketMs > 0) state.pickpocketMs = Math.max(0,state.pickpocketMs-delta);
  const effectReady = !state.transformEffect || state.transformEffect.ready;
  const bodyReady = !state.bodyFade || state.bodyFade.ready;
  if (state.transformEffect?.ready && bodyReady) {
    state.transformEffect.elapsedMs += delta;
    if (state.transformEffect.elapsedMs >= state.transformEffect.durationMs) state.transformEffect = null;
  }
  if (state.bodyFade?.ready && effectReady) {
    state.bodyFade.elapsedMs = Math.min(state.bodyFade.durationMs, state.bodyFade.elapsedMs + delta);
    if (state.bodyFade.elapsedMs === state.bodyFade.durationMs) state.bodyFade = null;
  }
  state.effects = state.effects.map(effect => advanceEffect(effect,delta,player)).filter((effect) => effect.elapsedMs < effect.durationMs);
  const cast = state.activeCast;
  if (player && cast?.body.prepare) {
    const snapshot = castSnapshot(cast.body.prepare,cast.elapsedMs,cast.elapsedMs+delta,player);
    if (snapshot?.facing) cast.facing = snapshot.facing;
  }
  if (mobileCast(state)) state.locomotionElapsedMs += delta;
  if (state.magnet) state.magnet=advanceMagnet(state.magnet,delta);
  else if (!advanceCharge(cast,delta) && !advanceBowPose(cast,delta)) {
    const next=advanceCastAction(state,delta,climbStep,climbing,plan);
    if (next) attackStarted(state,next,plan,player);
  }
  return state;
}

export function nextPresentationDelay(state, locomotionClip) {
  const delays = [];
  if (state.activeCast && !state.magnet) {
    const remain = state.activeCast.body.durationMs - state.activeCast.elapsedMs;
    if (remain > 0) delays.push(remain);
    const {clip,elapsedMs} = bodyPose(state.activeCast);
    const frame = nextClipBoundaryMs(clip, elapsedMs);
    if (frame !== null) delays.push(frame);
  } else if (!state.magnet && locomotionClip) {
    const frame = nextClipBoundaryMs(locomotionClip, state.locomotionElapsedMs);
    if (frame !== null) delays.push(frame);
  }
  for (const effect of state.effects) {
    const remain = effect.durationMs - effect.elapsedMs;
    if (remain > 0) delays.push(remain);
    const local = effect.elapsedMs - (effect.startMs ?? 0);
    const frame = local < 0 ? -local : nextClipBoundaryMs(effect.clip, local);
    if (frame !== null) delays.push(frame);
  }
  if (delays.length === 0) return null;
  return Math.max(1, Math.min(...delays));
}

function bodyPose({body, elapsedMs}) {
  const pose = castPose(body.action, elapsedMs - (body.offsetMs ?? 0), body.prepare);
  return {...pose, clip:pose.action === body.action ? body.clip : body.prepare.clip};
}

export function presentationPhase(state, { locomotion, ropeLadder = false, avatarClip, avatarAction, plan }) {
  const charging = state.grenadeAt !== undefined;
  const aboard = state.activeBody.morphId === '1932000';
  const motion = state.activeBody.kind === 'morph' ? locomotionActionName(locomotion,ropeLadder) : avatarAction ?? plan?.locomotionActions?.[locomotion] ?? 'stand1';
  const hold = heldAction(state,state.elapsedMs,locomotion,motion,aboard);
  const skillBody = hold
    ? {action:hold,clip:activeForm(plan,state.activeBody).actions[hold],elapsedMs:state.locomotionElapsedMs}
    : state.activeCast && bodyPose(state.activeCast);
  const action = skillBody
    ? skillBody.action
    : (state.activeBody.kind === "morph"
      ? locomotionActionName(locomotion, ropeLadder)
      : (avatarAction ?? "stand1"));
  const elapsed = skillBody ? skillBody.elapsedMs : state.locomotionElapsedMs;
  const clip = skillBody
    ? skillBody.clip
    : (state.activeBody.kind === "morph" ? activeForm(plan,state.activeBody)?.actions?.[action] : avatarClip);
  const timing = clip ? presentationTimingAttrs(clip, elapsed) : { "frame-index": "0", "elapsed-ms": String(elapsed) };
  const sought = clip ? seekClipPresentation(clip, elapsed) : { frameIndex: 0 };
  const effects = state.effects.filter(e => visibleAge(e,e.elapsedMs) !== null).map((effect) => ({
    ...effect, ...castPlacement(effect,effect), timing: presentationTimingAttrs(effect.clip, visibleAge(effect,effect.elapsedMs)),
  }));
  if (charging) {
    const track = plan.effects[GRENADE].tracks[0];
    effects.push({...track, key:'player:adventure:charge:e'+state.sceneEpoch+':'+state.grenadeAt,
      orderSerial:state.castSerial+1,componentIndex:4,
      timing:presentationTimingAttrs(track.clip,(state.elapsedMs-state.grenadeAt)%track.durationMs)});
  }
  if (state.energy && plan?.energy) {
    const aura = plan.effects.energyAura;
    effects.push({...aura, relation:'before', facing:'left',
      key:'player:adventure:energy:e'+state.sceneEpoch+':'+state.energySerial,
      orderSerial:state.energySerial,componentIndex:6,
      timing:presentationTimingAttrs(aura.clip,state.elapsedMs % aura.durationMs)});
  }
  const gauge = plan?.effects?.chargeBar;
  const gaugeTiming = gauge && chargeBarTiming(state,state.elapsedMs);
  // The bar belongs to the actor's status layer, above Piercing Arrow's light.
  if (gaugeTiming) effects.push({...gauge, facing:'left', timing:gaugeTiming, effectClass:'status',
    key:'player:adventure:meter:e'+state.sceneEpoch+':'+(state.grenadeAt ?? state.castSerial),
    orderSerial:state.castSerial+2,componentIndex:5});
  if (state.transformEffect) effects.push({
    ...state.transformEffect,
    visible: state.transformEffect.ready && (!state.bodyFade || state.bodyFade.ready),
    presentation: { sceneEpoch: state.sceneEpoch, effectKey: state.transformEffect.key },
    timing: presentationTimingAttrs(state.transformEffect.clip, state.transformEffect.elapsedMs),
  });
  return Object.freeze({
    bodyKey: state.activeBody.key,
    bodyKind: state.activeBody.kind,
    facing: state.activeCast?.facing ?? null,
    opacity: String(displayedBodyOpacity(state)),
    action,
    elapsedMs: elapsed,
    frameIndex: sought.frameIndex,
    timing,
    effects: Object.freeze(effects),
  });
}

export function morphRenderNode({ key, action, facing, timing, actions, sceneEpoch, opacity = "255" }) {
  return Object.freeze({
    key,
    tag: "ms-morph",
    attrs: Object.freeze({
      action,
      facing,
      opacity,
      "frame-index": timing["frame-index"],
      "elapsed-ms": timing["elapsed-ms"],
    }),
    data: Object.freeze({
      presentation: Object.freeze({ sceneEpoch, bodyKey: key }),
      actions,
    }),
    children: Object.freeze([]),
  });
}

export function comboOrbitTracks(orbit, player, clip, sceneEpoch) {
  const tracks = [];
  for (let i = 0; i < orbit.slots.length; i++) {
    const orb = orbitFrame(orbit, i, player);
    if (!orb) continue;
    const frame = orb.book * 6 + orb.frame;
    const key = `player:adventure:orb:e${sceneEpoch}:c${orbit.slots[i].birthSerial}:${i}`;
    tracks.push({key,
      clip,origin:{worldX:orb.x,worldY:orb.y},facing:'left',
      opacity:String(orb.opacity),scale:orb.scale,timing:{'frame-index':String(frame),'elapsed-ms':String(frame*300)},
      orderSerial:0,componentIndex:4+i,relation:'after'});
  }
  return tracks;
}

export function effectRenderNode({ key, instances, worldX, worldY, rank, facing, timing, clip, alpha, opacity, scale, visible = true, presentation }) {
  return Object.freeze({
    key,
    tag: "ms-effect",
    attrs: Object.freeze({
      "world-x": String(worldX),
      "world-y": String(worldY),
      "stack-rank": String(rank),
      visible: String(visible),
      facing,
      "frame-index": timing["frame-index"],
      "elapsed-ms": timing["elapsed-ms"],
      ...(instances !== undefined && {instances}),
      ...(scale !== undefined && {'scale-percent':String(Math.round(100*scale))}),
      ...(opacity !== undefined ? {opacity} : alpha && {opacity:String(effectOpacity(clip,alpha,Number(timing["elapsed-ms"])))})
    }),
    data: Object.freeze({ clip, ...(presentation ? { presentation } : {}) }),
    children: Object.freeze([]),
  });
}

export function rekeyAvatarNode(node, key) {
  const { presentation: _ignored, ...rest } = node.data ?? {};
  return Object.freeze({
    ...node,
    key,
    children: Object.freeze((node.children ?? []).map((child) => Object.freeze({
      ...child,
      key: `${key}:action:${child.attrs?.name ?? "action"}`,
    }))),
    data: Object.freeze(rest),
  });
}

function presentationBinding(data, key, sceneEpoch) {
  if (!data || typeof data !== "object" || data.presentation == null) return null;
  return { ...data.presentation, bodyKey: key, sceneEpoch };
}

/**
 * The next map still carries the field plan's avatar key. That key is consumed
 * once a morph removes it, and inserting it again rejects the replace.
 * Keep it only while it is the body still on screen. Otherwise publish a new one.
 */
export function crossMapBodyRoot(root, liveBodyKey, nextSceneEpoch) {
  if (!root || !Array.isArray(root.children)) return root;
  const index = root.children.findIndex((child) => child?.key === "player:adventure");
  if (index < 0) return root;
  const world = root.children[index];
  const body = world.children?.[0] ?? null;
  if (!body || body.tag === "ms-morph" || body.key === liveBodyKey) return root;
  const key = `${AVATAR_BODY_KEY}:e${nextSceneEpoch}:b1`;
  const nextBody = rekeyAvatarNode(body, key);
  const bodyBinding = presentationBinding(body.data, key, nextSceneEpoch);
  const worldBinding = presentationBinding(world.data, key, nextSceneEpoch);
  const children = root.children.slice();
  children[index] = {
    ...world,
    data: worldBinding ? { ...world.data, presentation: worldBinding } : world.data,
    children: [{
      ...nextBody,
      data: bodyBinding ? { ...nextBody.data, presentation: bodyBinding } : nextBody.data,
    }],
  };
  return { ...root, children };
}

export function frameFromRow(row, contentVersion, namespace = "resource.Skill") {
  const origin = row.properties?.origin ?? [0, 0];
  return Object.freeze({
    durationMs: Number(row.properties?.delay ?? 0),
    width: row.width,
    height: row.height,
    origin: Object.freeze([origin[0], origin[1]]),
    resource: Object.freeze({
      namespace,
      key: row.resource,
      contentVersion,
    }),
  });
}

export function buildSkillPresentationPlan({ morphFrames, effectFrames, contentVersionFor, morphStats = null, transformFrames = null }) {
  const actions = {};
  for (const name of MORPH_ACTIONS) {
    const rows = morphFrames
      .filter((row) => row.action === name)
      .sort((left, right) => Number(left.frame) - Number(right.frame));
    if (rows.length === 0) throw new TypeError(`morph action ${name} is missing`);
    const mode = name === "jump" || name === "snatch" || name === "demolition" ? "hold" : "loop";
    actions[name] = Object.freeze({
      sourceFacing: SOURCE_FACING,
      playback: Object.freeze({ mode }),
      frames: Object.freeze(rows.map((row) => frameFromRow(row, contentVersionFor(row.resource)))),
    });
  }
  const effects = {};
  for (const skillId of Object.keys(ATTACK_PRESENTATIONS)) {
    const rows = (effectFrames[skillId] ?? [])
      .filter((row) => row.path === "effect")
      .sort((left, right) => Number(left.frame) - Number(right.frame));
    if (rows.length === 0) throw new TypeError(`effect ${skillId} is missing`);
    const frames = Object.freeze(rows.map((row) => frameFromRow(row, contentVersionFor(row.resource))));
    const relation = "after"; // PRODUCT-DECISION: neither Use node has source z.
    effects[skillId] = Object.freeze({
      relation,
      durationMs: clipDuration({ frames }),
      clip: Object.freeze({
        sourceFacing: SOURCE_FACING,
        playback: Object.freeze({ mode: "hold" }),
        frames,
      }),
    });
  }
  const stats = morphStats ?? Object.freeze({ timeMs: 120000, speed: 40, jump: 20 });
  const transformEffects = {};
  if (transformFrames) for (const name of TRANSFORM_EFFECT_NAMES) {
    const rows = [...(transformFrames[name] ?? [])].sort((a, b) => Number(a.frame) - Number(b.frame));
    if (rows.length !== 7 || rows.some((row, index) => row.frame !== String(index))) {
      throw new TypeError(`transform effect ${name} must contain frames 0..6`);
    }
    const frames = Object.freeze(rows.map((row) => frameFromRow(row, contentVersionFor(row.resource, "resource.Effect"), "resource.Effect")));
    transformEffects[name] = Object.freeze({
      relation: "after", durationMs: clipDuration({ frames }),
      clip: Object.freeze({ sourceFacing: SOURCE_FACING, playback: Object.freeze({ mode: "hold" }), frames }),
    });
  }
  return Object.freeze({
    morph: Object.freeze({ id: "1001", stats, actions: Object.freeze(actions) }),
    contact: buildPlayerContactPlan(morphFrames, actions),
    effects: Object.freeze(effects),
    transformEffects: Object.freeze(transformEffects),
    avatarActions: Object.freeze({}),
  });
}

/** Publish once for this player's lifetime, before any Morph/effect exists. */
export function skillResourcesRenderNode(plan) {
  const resources = new Map();
  // Current locomotion first, then attack bodies/Use effects and the remaining poses.
  const actions = plan.forms?.super?.actions ?? plan.forms?.armed?.actions ?? plan.morph?.actions ?? {};
  const clips = [actions.stand, actions.walk, actions.jump,
    ...(plan.blasts ?? []),
    ...Object.values(plan.transformEffects).map((effect) => effect.clip),
    actions.snatch, actions.demolition,
    ...Object.values(plan.effects).flatMap(effect=>effect.tracks?.map(t=>t.clip) ?? [effect.clip,...(effect.columns??[]).map(c=>c.clip),...(effect.tiles??[]).map(t=>t.clip)]), ...Object.values(actions),
    ...Object.values(plan.forms?.transform?.actions ?? {})];
  for (const clip of clips) for (const frame of clip?.frames ?? []) {
    const {resource,width,height} = skillImage(frame);
    const key = `${resource.namespace}\0${resource.key}\0${resource.contentVersion}`;
    if (!resources.has(key)) resources.set(key, { resource, width, height });
  }
  for (const { resource, width, height } of plan.damageGlyphs ?? []) {
    const key = `${resource.namespace}\0${resource.key}\0${resource.contentVersion}`;
    if (!resources.has(key)) resources.set(key, { resource, width, height });
  }
  return { key: "player:adventure:skill-resources", tag: "ms-skill-resources", attrs: {},
    data: { resources: [...resources.values()] }, children: [] };
}

export async function loadSkillPresentationPlan(content, signal, { includeDamageGlyphs = false } = {}) {
  const database = "adventure";
  const morph = await content.group(database, "group.skill.MorphFrame", "morph.1001", { signal });
  const level = await content.group(database, "group.skill.Level", "skill.5121003", { signal });
  const morphStats = morphStatsFromLevelRows(level.rows);
  const snatch = await content.group(database, "group.skill.VisualFrame", "skill.5121005", { signal });
  const gold = await content.group(database, "group.skill.VisualFrame", "skill.5121004", { signal });
  const transformFrames = {};
  for (const name of TRANSFORM_EFFECT_NAMES) {
    transformFrames[name] = (await content.group(database, "group.effect.Frame", `basic.${name}`, { signal })).rows;
  }
  const versions = new Map();
  const contentVersionFor = async (key, namespace = "resource.Skill") => {
    const identity = `${namespace}/${key}`;
    if (!versions.has(identity)) {
      const resource = await content.resource(database, namespace, key, { signal });
      if (typeof resource?.contentVersion !== "string") {
        throw new TypeError(`${namespace}/${key} did not return contentVersion`);
      }
      versions.set(identity, resource.contentVersion);
    }
    return versions.get(identity);
  };
  const keys = new Set();
  for (const row of morph.rows) if (MORPH_ACTIONS.includes(row.action)) keys.add(row.resource);
  for (const row of [...snatch.rows, ...gold.rows]) if (row.path === "effect") keys.add(row.resource);
  for (const key of keys) await contentVersionFor(key);
  for (const rows of Object.values(transformFrames)) {
    for (const row of rows) await contentVersionFor(row.resource, "resource.Effect");
  }
  const plan = buildSkillPresentationPlan({
    morphFrames: morph.rows,
    effectFrames: { 5121005: snatch.rows, 5121004: gold.rows },
    contentVersionFor: (key, namespace = "resource.Skill") => versions.get(`${namespace}/${key}`),
    morphStats,
    transformFrames,
  });
  return includeDamageGlyphs ? Object.freeze({ ...plan, damageGlyphs: await loadDamageGlyphPlan(content, signal) }) : plan;
}
