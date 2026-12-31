import {BATTLESHIP, GRENADE, CHARGE_MS} from '../../../../../src/simulation/skills/captain.mjs';
import {heroCast,heroToggle,releaseHero} from '../../../../../src/simulation/skills/hero.mjs';
import {paladinCast, PALADIN, MAGNET_REUSE_MS, startMagnet, advanceMagnet} from '../../../../../src/simulation/skills/paladin.mjs';
import {dawnCast,openCombo,advanceOrbit} from '../../../../../src/simulation/skills/dawn-warrior.mjs';
import {advanceBowPose, bowSupported, isBowAttack, PULSE} from '../../../../../src/simulation/skills/bow.mjs';
import {ICE_ARROW, PHOENIX, isCrossbowAttack} from '../../../../../src/simulation/skills/crossbow.mjs';
import {startPartner, endPartner, stepPartner, transferPartner} from '../../../../../src/simulation/skills/shadow-partner.mjs';
import {magicStartDenied, skillOperation} from '../../../../../src/simulation/skills/cast-admission.mjs';
import {armBomb,MESO_BOMB} from '../../../../../src/simulation/skills/meso-skills.mjs';
/** World Travel logical body/action rules. No Renderer, MSC or paint readiness.
 * Identity strings, skill IDs, timers and adoption rules remain product policy.
 */
import { advanceActionState } from '../../../../../src/simulation/execution/action-state.mjs';
import {advanceCharge,isChargedAttack,isPunchMovement,mobileCast,punchSupported} from '../../../../../src/simulation/skills/held-skill.mjs';
import {activeForm,resolveSkillCommand,FORM_ATTACKS} from './form-skills.mjs';
// Frozen M8 fixtures have no form plan.
export const SKILL_BY_BUTTON = Object.freeze({
  west: "5121003",
  east: "5121004",
  north: "5121005",
});

// PRODUCT-DECISION: presentation-only timing until weapon stats/combat are wired.
// Speed 6 preserves source delays. Reuse = scaled body + the v62 extra addend;
// this deliberately does not claim the native action-record deadline formula.
// See design/architecture/M8.1-SNATCH-DEMOLITION-ALIGNMENT.md.
export const ATTACK_PRESENTATIONS = Object.freeze({
  "5121004": Object.freeze({ action: "demolition", extraReuseMs: 900 }),
  "5121005": Object.freeze({ action: "snatch", extraReuseMs: 500 }),
});
export const PRESENTATION_ATTACK_SPEED = 6;

export const MORPH_ACTIONS = Object.freeze([
  "stand", "walk", "jump", "prone", "fly", "sit", "ladder", "rope", "snatch", "demolition",
]);

export const AVATAR_BODY_KEY = "player:adventure:avatar";
export const MORPH_BODY_KEY = "player:adventure:morph";

// GMS062 CAvatar::SetMorph (00444e82): rebuild the new body, then fade its
// layers from zero to their normal opacity over 500ms. This is not an action.
export const MORPH_BODY_FADE_MS = 500;
export const TRANSFORM_EFFECT_NAMES = Object.freeze(["Transform", "TransformOnLadder"]);

export function clipDuration(clip) {
  return (clip?.frames ?? []).reduce((total, frame) => total + (frame.durationMs > 0 ? frame.durationMs : 0), 0);
}

/** OpenMS per-frame speed mapping; immutable source clips remain untouched. */
export function attackClipAtSpeed(clip, speed) {
  if (!Number.isInteger(speed) || speed < 2 || speed > 10) throw new TypeError("attack speed must be 2..10");
  return Object.freeze({ ...clip, frames: Object.freeze(clip.frames.map((frame) => Object.freeze({
    ...frame, durationMs: Math.max(1, Math.trunc(frame.durationMs * (speed + 10) / 16)),
  }))) });
}

/**
 * One action name for publish and for the elapsed reset.
 * A skill body wins. Morph uses stand/walk. Avatar keeps stand1/walk1.
 */
export function displayedBodyAction({ kind, locomotion, ropeLadder, avatarAction, skillAction }) {
  if (skillAction) return skillAction;
  if (kind === "morph") return locomotionActionName(locomotion, ropeLadder);
  return avatarAction;
}

export function locomotionActionName(locomotion, ropeLadder = false) {
  if (locomotion === "climb") return ropeLadder ? "ladder" : "rope";
  if (locomotion === "jump" || locomotion === "fall") return "jump";
  if (locomotion === "swim") return "fly";
  if (locomotion === "sit") return "sit";
  if (locomotion === "prone") return "prone";
  if (locomotion === "walk") return "walk";
  return "stand";
}

export function createBodyActionState(sceneEpoch = 0) {
  return {sceneEpoch,bodySerial:1,castSerial:0,
    activeBody:{kind:'avatar',morphId:null,key:AVATAR_BODY_KEY},
    locomotionElapsedMs:0,morphRemainingMs:0,morphSpeedBonus:0,morphJumpBonus:0,
    elapsedMs:0,activeCast:null,reuseDeadlineBySkill:{},revision:0};
}

// Transfer at final departure, never at the beginning of an asynchronous fetch.
// The destination combat simulation starts at zero and owns a fresh cast sequence.
export function prepareBodyArrival(previous, next) {
  if (previous.partner?.active) next.partner = transferPartner(previous.partner);
  if (previous.pickpocketMs > 0) next.pickpocketMs = previous.pickpocketMs;
  if (previous.darkSightMs > 0) next.darkSightMs = previous.darkSightMs;
  if (previous.stanceMs > 0) next.stanceMs = previous.stanceMs;
  if (previous.finalAttack) {
    next.finalAttack = true;
    next.castSerial = Math.max(next.castSerial,previous.castSerial);
  }
  if (previous.enchant) next.enchant = previous.enchant;
  if (previous.energy) {
    next.energy = true;
    next.energySerial = next.castSerial = previous.castSerial;
  }
  if (previous.combo) {
    next.combo={...previous.combo};
    next.orbit=advanceOrbit(null,next.combo,0);
    next.castSerial=Math.max(next.castSerial,previous.castSerial);
  }
  if (previous.summon) {
    next.summon = {...previous.summon};
    next.castSerial = Math.max(next.castSerial,previous.summon.serial);
  }
  for (const [id,deadline] of Object.entries(previous.reuseDeadlineBySkill)) {
    const remaining = deadline - previous.elapsedMs;
    if (remaining > 0) next.reuseDeadlineBySkill[id] = next.elapsedMs + remaining;
  }
  if (previous.activeBody.kind === 'morph' && (previous.morphRemainingMs === null || previous.morphRemainingMs > 0)) {
    next.activeBody = {kind:'morph',morphId:previous.activeBody.morphId,key:allocateBodyKey(next,'morph')};
    next.morphRemainingMs = previous.morphRemainingMs;
    next.morphJumpBonus = previous.morphJumpBonus;
    next.morphSpeedBonus = previous.morphSpeedBonus;
  }
  return next;
}

export function morphStatsFromLevelRows(rows) {
  const first = (rows ?? []).find((row) => Number(row.level) === 1) ?? rows?.[0];
  const properties = first?.properties ?? {};
  const time = Number(properties.time);
  const speed = Number(properties.speed);
  const jump = Number(properties.jump);
  if (!Number.isFinite(time) || time <= 0 || !Number.isFinite(speed) || !Number.isFinite(jump)) {
    throw new TypeError("5121003 level 1 must include time, speed, and jump");
  }
  return Object.freeze({ timeMs: time * 1000, speed, jump });
}

/**
 * A Render node key is consumed for the whole domain once it leaves the tree.
 * The field plan's avatar key stays only while that node is still on screen.
 * Every later body, including the form that follows a cancelled morph, gets a new key.
 */
export function allocateBodyKey(state, kind) {
  if (state === null || typeof state !== "object") throw new TypeError("presentation state is required");
  const prefix = kind === "morph" ? MORPH_BODY_KEY : AVATAR_BODY_KEY;
  state.bodySerial = (state.bodySerial ?? 0) + 1;
  const epoch = Number.isSafeInteger(state.sceneEpoch) ? state.sceneEpoch : 0;
  return `${prefix}:e${epoch}:b${state.bodySerial}`;
}

export function setBodyAction(state, kind, morphId = null, { plan, locomotion, facing = "left" } = {}, changed) {
  if (state.activeBody.kind === kind && state.activeBody.morphId === morphId) return false;
  state.activeBody = { kind, morphId, key: allocateBodyKey(state, kind) };
  state.activeCast = null;
  state.locomotionElapsedMs = 0;
  changed?.(state, {plan,locomotion,facing});
  state.revision += 1;
  return true;
}

export function endMorph(state, context, changed) {
  if (state.activeBody.kind !== "morph") return false;
  state.morphRemainingMs = 0;
  state.morphSpeedBonus = 0;
  state.morphJumpBonus = 0;
  setBodyAction(state, "avatar", null, context, changed);
  return true;
}

/** Subtract one physics tick. At zero the form ends and any skill sequence ends with it. */
export function tickMorph(state, deltaMs, context, changed) {
  if (state.activeBody.kind !== "morph") return false;
  const delta = Math.max(0, Math.floor(deltaMs));
  if (state.morphRemainingMs === null) return false;
  state.morphRemainingMs = Math.max(0, state.morphRemainingMs - delta);
  return state.morphRemainingMs === 0 && endMorph(state, context, changed);
}

function reject(code) {
  return Object.freeze({ accepted: false, code });
}

// The held snapshot arrives before the button event on a different channel.
// A tick between those two deliveries must not swallow an actual release.
// Blur sends just the snapshot. The next snapshot supersedes this candidate.
export function grenadeReleaseInput() {
  let pending;
  return {
    snapshot(state, down, epoch) {
      pending = undefined;
      if (state.grenadeAt === undefined || down.includes('north')) return;
      pending = {start:state.grenadeAt, epoch};
      state.grenadeAt = undefined;
    },
    event(state, event, epoch) {
      if (event.button !== 'north' || event.repeat) return;
      if (event.action === 'up' && pending && pending.epoch === epoch) state.grenadeAt = pending.start;
      pending = undefined;
    },
  };
}

// Only a real release consumes the charge. A denied release still ends the hold.
export function takeGrenadeCharge(state) {
  const start = state.grenadeAt;
  state.grenadeAt = undefined;
  return start === undefined ? undefined : Math.min(CHARGE_MS, state.elapsedMs - start);
}

/**
 * First-press admission. A rejection drops only the request.
 * @param {object} state
 * @param {{ button: string, repeat?: boolean, locomotion: string, plan: object|null }} request
 */
export function admitSkill(state, request) {
  if (request.repeat === true) return reject("repeat");
  const command = request.plan?.forms && resolveSkillCommand(request.plan,state.activeBody,request.button,state.combo ?? state.enchant ?? state.energy ?? state.summon);
  if (command?.kind === 'blocked') return reject('wrong-form');
  const skillId = request.plan?.forms ? command?.skillId : SKILL_BY_BUTTON[request.button];
  if (!skillId) return reject("unbound");
  if (!request.plan) return reject("missing-plan");
  // Grenades charge on the movement clock. An East hold keeps its cast
  // and its original skill identity until the matching release.
  const release = request.action === 'up' && skillId !== GRENADE && command?.kind !== 'magnet';
  if (release && (!isChargedAttack(skillId) || state.activeCast?.chargeMs === undefined ||
      state.activeCast.skillId !== skillId)) return reject('not-charging');
  if (skillOperation(command, state.summon) === 'dismiss') return Object.freeze({accepted:true,kind:'dismiss',skillId});
  const climbing = request.locomotion === "climb";
  if (state.stunnedUntil > state.elapsedMs) return reject("stunned");
  if (request.action === 'up' && command?.kind === 'magnet') {
    if (!state.magnet || state.magnet.serial !== state.activeCast?.serial || climbing)
      return reject('not-preparing');
    return Object.freeze({accepted:true,kind:'releaseMagnet',skillId,facing:request.facing ?? state.activeCast.facing,
      magnet:state.magnet,attackSpeed:PRESENTATION_ATTACK_SPEED});
  }
  if (state.activeCast && !release) return reject("busy");
  if (command?.kind === 'energy') return climbing ? reject('climb')
    : Object.freeze({accepted:true,...command,facing:request.facing ?? 'left'});
  if (state.grenadeAt !== undefined && skillId !== BATTLESHIP) return reject('charging');
  if (skillId === GRENADE && request.chargeMs === undefined) {
    if (climbing || request.action === 'up') return reject('not-chargeable');
    return {accepted:true,kind:'charge',skillId};
  }
  if (skillId === BATTLESHIP && command.kind === 'enter' && ['jump','fall'].includes(request.locomotion))
    return reject('ground-only');
  if (request.plan.hero && command?.kind !== 'attack') {
    if (climbing) return reject('climb');
    const toggle = heroToggle(command.kind,state,request.plan.hero,state.castSerial+1);
    if (!toggle) return reject('not-ready');
    return Object.freeze({accepted:true,...command,toggle,facing:request.facing ?? 'left'});
  }
  if (command?.kind === 'magnet' || command?.kind === 'enchant' || command?.kind === 'endEnchant') {
    if (climbing) return reject('climb');
    if (command.kind === 'magnet' && state.reuseDeadlineBySkill[skillId] > state.elapsedMs) return reject('reuse');
    return Object.freeze({accepted:true,...command,facing:request.facing ?? 'left'});
  }
  if (skillId === MESO_BOMB) {
    if (climbing) return reject('climb');
    if (!(state.pickpocketMs > 0))
      return {accepted:true,kind:'pickpocket',skillId:request.plan.pickpocket.id,facing:request.facing};
    const bomb = request.drops && armBomb(request.drops,request.movement,request.facing);
    return {accepted:true,kind:'attack',skillId,bomb,facing:request.facing,attackSpeed:PRESENTATION_ATTACK_SPEED};
  }
  if (command?.kind === 'attack' && state.darkSightMs > 0) return reject('hidden');
  if (command?.kind === 'darkSight') {
    if (climbing) return reject('climb');
    if (state.darkSightMs > 0 && command.revealAttack && request.selectReveal) {
      const attack = {accepted:true, kind:'attack', skillId:command.revealAttack.id,
        facing:request.facing, attackSpeed:PRESENTATION_ATTACK_SPEED};
      const selection = request.selectReveal(attack);
      if (selection?.targets.length) return {...attack, revealSelection:selection};
    }
    return Object.freeze({accepted:true,kind:state.darkSightMs > 0 ? 'reveal' : 'darkSight',skillId,facing:request.facing});
  }
  if (command?.kind === 'shadowPartner' || command?.kind==='combo' || command?.kind==='endCombo') {
    if (climbing) return reject('climb');
    if (command.kind === 'shadowPartner' && state.partner?.active)
      return Object.freeze({accepted:true,kind:'endPartner',skillId});
    return Object.freeze({accepted:true,...command,facing:request.facing});
  }
  if (command && command.kind !== 'attack' && command.kind !== 'summon') {
    if (climbing) return reject('climb');
    return Object.freeze({accepted:true,...command});
  }
  if (skillId === "5121003") {
    if (climbing) return reject("climb");
    return Object.freeze({ accepted: true, skillId });
  }
  if (!command && (state.activeBody.kind !== "morph" || state.activeBody.morphId !== "1001")) return reject("requires-super-transform");
  if (climbing) return reject("climb");
  const spec = (command ? request.plan.specs ?? FORM_ATTACKS : ATTACK_PRESENTATIONS)[skillId];
  if (isPunchMovement(skillId)) {
    if (request.fieldLimit & 2) return reject('field-limit');
    if (request.movement && !punchSupported(request.movement)) return reject('ground-only');
  }
  if ((isBowAttack(skillId) || isCrossbowAttack(skillId)) && request.movement && !bowSupported(request.movement)) return reject('ground-only');
  if (skillId === PHOENIX && request.movement && !request.movement.grounded) return reject('ground-only');
  const canUseAirPose = command && !spec.groundOnly && spec.form === 'normal';
  if (!canUseAirPose && ['jump','fall'].includes(request.locomotion)) return reject('ground-only');
  // Travel's legacy pose gate excludes swimming. The captain can fire either
  // weapon and release a grenade in water without standing on a foothold.
  const denied = request.plan.forms?.armed && request.locomotion === 'swim'
    ? null : magicStartDenied(skillId, request.movement, request.locomotion ?? 'unknown');
  if (denied) return reject(denied);
  if ((skillId === "5121005" || skillId === "1321003" || skillId === "4211002" || skillId === PULSE || skillId === ICE_ARROW) && (request.fieldLimit & 2)) return reject("field-limit");
  const clip = activeForm(request.plan,state.activeBody)?.actions?.[spec.action];
  if ((!command && request.plan.morph?.id !== "1001") || !(clipDuration(clip) > 0)
    || !(request.plan.effects?.[skillId]?.durationMs > 0)) return reject("missing-plan");
  if ((state.reuseDeadlineBySkill[skillId] ?? 0) > state.elapsedMs) return reject("reuse");
  if (isChargedAttack(skillId)) {
    const facing = release ? request.facing ?? state.activeCast.facing : request.facing === 'right' ? 'right' : 'left';
    return Object.freeze({accepted:true,skillId,facing,attackSpeed:PRESENTATION_ATTACK_SPEED,
      ...(release ? {kind:'attack',chargeMs:state.activeCast.chargeMs,prone:request.locomotion==='prone'} : {kind:'charge'})});
  }
  const hero = spec.hero && heroCast(spec.hero,state,state.castSerial+1);
  if (spec.hero && !hero) return reject('wrong-form');
  const paladin = spec.paladin && paladinCast(spec.paladin,state.enchant,state.castSerial+1);
  if (spec.paladin && !paladin) return reject('wrong-form');
  const dawn = spec.dawn && dawnCast(spec.dawn,state.combo,state.castSerial+1);
  if (spec.dawn && !dawn) return reject('wrong-form');
  return Object.freeze({ accepted: true, ...(hero && {hero}), ...(paladin && {paladin}), ...(dawn && {dawn}), ...(command && {kind:command.kind}), ...(state.partner?.active && {partner:state.partner}), ...(request.locomotion === 'prone' && {prone:true}),
    ...(skillId === GRENADE && {chargeMs:request.chargeMs}), skillId, facing: request.facing === "right" ? "right" : "left",
    attackSpeed: PRESENTATION_ATTACK_SPEED });
}

export function cancelCharge(state) {
  if (state.activeCast?.chargeMs === undefined) return false;
  state.activeCast = null;
  state.locomotionElapsedMs = 0;
  state.revision++;
  return true;
}

export function applyAdmission(state, admission, plan, context = {}, changed, started) {
  if (!admission.accepted) return state;
  if (admission.kind === 'charge' && admission.skillId === GRENADE) {
    state.grenadeAt = state.elapsedMs;
    state.revision++;
    return state;
  }
  if (admission.revealSelection) state.darkSightMs = 0;
  if (admission.kind === 'energy') {
    state.energy = !state.energy;
    state.energySerial = ++state.castSerial;
    if (state.effects) state.effects = state.effects.filter(e=>e.skillId!==admission.skillId);
    if (state.energy) started?.(state,admission,plan,context.player);
    state.revision++;
    return state;
  }
  if (admission.skillId === MESO_BOMB) state.pickpocketMs = 0;
  if (admission.kind === 'endEnchant') {
    state.enchant=null;
    state.revision++;
    return state;
  }
  if (admission.kind === 'magnet' || admission.kind === 'releaseMagnet') {
    const {action} = plan.enchant.magnet;
    const clip = plan.actions[action];
    const preparing = admission.kind === 'magnet';
    if (preparing) {
      state.magnet = startMagnet(++state.castSerial);
      state.reuseDeadlineBySkill[PALADIN.magnet] = state.elapsedMs + MAGNET_REUSE_MS;
    } else {
      state.magnet = null;
      started?.(state,admission,plan,context.player);
    }
    state.activeCast = {bodyKey:state.activeBody.key, serial:state.castSerial, skillId:admission.skillId, sceneEpoch:state.sceneEpoch,
      facing:admission.facing, attackSpeed:PRESENTATION_ATTACK_SPEED, startedAtMs:state.elapsedMs, elapsedMs:0,
      body:{action,clip,durationMs:clipDuration(clip)}, ...(admission.magnet && {magnet:admission.magnet})};
    state.revision++;
    return state;
  }
  if (admission.toggle) {
    Object.assign(state,admission.toggle.patch);
    if (!admission.toggle.skill) {
      state.revision++;
      return state;
    }
  }
  if (admission.kind==='endPartner') {
    state.partner=endPartner(state.partner);
    state.revision++;
    return state;
  }
  if (admission.kind==='endCombo') {
    state.combo=null;
    state.revision++;
    return state;
  }
  if (admission.kind === 'reveal') {
    state.darkSightMs = 0;
    state.revision++;
    return state;
  }
  if (admission.kind === 'dismiss') {
    state.summon = null;
    state.revision++;
    return state;
  }
  if (plan?.forms && admission.kind === 'cancel') {
    if (activeForm(plan,state.activeBody)?.enterSkill === admission.skillId) endMorph(state,{...context,plan},changed);
    return state;
  }
  if (plan?.forms && admission.kind === 'enter') {
    if (state.activeBody.kind !== 'avatar' &&
        !(state.activeBody.morphId === '1100' && admission.target === plan.forms.super)) return state;
    const {stats,morphId} = admission.target;
    state.morphSpeedBonus = stats.speed;
    state.morphJumpBonus = stats.jump;
    // Reviewed form bindings end only on the matching toggle. Legacy clips remain timed.
    state.morphRemainingMs = null;
    setBodyAction(state,'morph',morphId,{...context,plan},changed);
    return state;
  }
  if (admission.skillId !== "5121003") {
    const hidden = admission.kind === 'darkSight';
    const buff = admission.kind==='combo' || admission.kind === 'pickpocket' || admission.kind === 'shadowPartner';
    const spec = admission.toggle?.skill ?? (admission.kind === 'enchant' ? plan.enchant.charges[admission.skillId]
      : admission.volley?.melee ? {...admission.volley.melee,extraReuseMs:0} : buff ? plan[admission.kind] : hidden ? plan.darkSight : (plan.forms ? plan.specs ?? FORM_ATTACKS : ATTACK_PRESENTATIONS)[admission.skillId]);
    if (!spec) throw new TypeError("unknown admitted attack");
    const charging = admission.kind === 'charge' && isChargedAttack(admission.skillId);
    const action = charging ? spec.charge.action : admission.hero?.action ?? admission.paladin?.action ?? admission.dawn?.action ?? admission.volley?.action ?? spec.action;
    const source = activeForm(plan,state.activeBody).actions[action];
    const clip = plan.forms ? source : attackClipAtSpeed(source, admission.attackSpeed);
    const durationMs = clipDuration(clip) + (spec.prepare?.durationMs ?? 0);
    state.activeCast = {
      ...(admission.volley?.channel && {channel:true}),
      ...(plan.forms && {bodyKey:state.activeBody.key}),
      ...(admission.hero && {hero:admission.hero}),
      ...(admission.paladin && {paladin:admission.paladin}),
      ...(admission.dawn && {dawn:admission.dawn}),
      ...(charging && {chargeMs:0}),
      serial: isChargedAttack(admission.skillId) && !charging ? state.activeCast.serial : ++state.castSerial,
      skillId: admission.skillId, sceneEpoch: state.sceneEpoch,
      facing: admission.facing, attackSpeed: admission.attackSpeed,
      startedAtMs: state.elapsedMs, elapsedMs: 0,
      body: { action, clip, durationMs, ...(spec.prepare && {prepare:{...spec.prepare, clip:plan.actions[spec.prepare.action]}}) },
    };
    if (admission.kind === 'summon') state.summon = {id:admission.skillId,serial:state.castSerial};
    if (admission.kind === 'shadowPartner') state.partner = startPartner(spec,state.castSerial);
    else if (admission.kind==='enchant') state.enchant=admission.skillId;
    else if (admission.kind==='combo') state.combo=openCombo(state.castSerial,spec);
    else if (buff) state.pickpocketMs = spec.durationMs;
    else if (hidden) state.darkSightMs = spec.durationMs;
    else if (!admission.toggle && !charging && !state.activeCast.channel) state.reuseDeadlineBySkill[admission.skillId] = state.elapsedMs + durationMs + spec.extraReuseMs;
    if (spec.selfStunMs) state.stunnedUntil = state.elapsedMs + spec.selfStunMs;
    if (!charging && !admission.volley?.melee) started?.(state, admission, plan, context.player);
    state.revision += 1;
    return state;
  }
  if (state.activeBody.kind === "morph") {
    endMorph(state,{ ...context, plan }, changed);
    return state;
  }
  const stats = plan?.morph?.stats ?? { timeMs: 120000, speed: 40, jump: 20 };
  state.morphSpeedBonus = stats.speed;
  state.morphJumpBonus = stats.jump;
  state.morphRemainingMs = stats.timeMs;
  setBodyAction(state, "morph", "1001", { ...context, plan }, changed);
  return state;
}

export function applyHeroRelease(state, {hero,hit,follow}) {
  state.combo=releaseHero(state.combo,hero,hit);
  state.orbit=advanceOrbit(state.orbit,state.combo,0);
  if (follow && state.activeCast?.serial===hero.serial && state.finalAttack) {
    state.activeCast.followUp=follow;
    ++state.castSerial;
  }
}

// Both hosts switch pose at the same primary-body boundary. The private
// attack transaction already owns the second swing's locks and new serial.
export function advanceCastAction(state,delta,climbStep,climbing,plan) {
  const previous=state.activeCast, follow=previous?.followUp;
  advanceActionState(state,delta,climbStep,climbing);
  if (!follow || state.activeCast || !state.finalAttack) return;
  const {action,durationMs}=follow;
  state.activeCast={bodyKey:previous.bodyKey,serial:state.castSerial,skillId:follow.id,
    sceneEpoch:state.sceneEpoch,hero:follow,facing:previous.facing,attackSpeed:previous.attackSpeed,
    startedAtMs:previous.startedAtMs+previous.body.durationMs,elapsedMs:0,
    body:{action,clip:plan.actions[action],durationMs}};
  return state.activeCast;
}

export function advanceBodyAction(state, {deltaMs=0,climbStepMs=0,climbing=false,player,plan}={}) {
  const delta=Math.max(0,Math.floor(deltaMs));
  state.elapsedMs+=delta;
  if (state.stanceMs > 0) state.stanceMs=Math.max(0,state.stanceMs-delta);
  if (state.orbit || state.combo) state.orbit=advanceOrbit(state.orbit,state.combo,delta);
  if (state.partner) state.partner = stepPartner(state.partner,delta,player,state.activeCast?.facing);
  if (state.pickpocketMs > 0) state.pickpocketMs = Math.max(0,state.pickpocketMs-delta);
  if (state.darkSightMs > 0) state.darkSightMs = Math.max(0,state.darkSightMs-delta);
  if (mobileCast(state)) state.locomotionElapsedMs += delta;
  if (advanceCharge(state.activeCast,delta) || advanceBowPose(state.activeCast,delta)) return state;
  if (state.magnet) {
    state.magnet = advanceMagnet(state.magnet,delta);
    return state;
  }
  advanceCastAction(state,delta,Math.max(0,Math.floor(climbStepMs)),climbing,plan);
  return state;
}

// Lose preparation on interruption. Only an explicit East release creates a control transaction.
export function cancelMagnet(state) {
  if (!state?.magnet) return;
  state.magnet = null;
  state.activeCast = null;
  state.locomotionElapsedMs = 0;
  state.revision++;
}
