import {PALADIN} from '../../../../../../src/simulation/skills/paladin.mjs';
import {DAWN,dawnHitAge} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
/** Bounded business feedback. No DOM, ready callbacks, wall clock or random draws. */
import {throwAnchor} from '../../../../../../src/simulation/skills/throwing.mjs';
import {assassinateLineDelay} from '../../../../../../src/simulation/skills/assassinate.mjs';
import {SAVAGE_BLOW, lineIntervalMs, bishopImpactDelay} from '../../../../../../src/simulation/skills/skill-timing.mjs';
import {GRENADE} from '../../../../../../src/simulation/skills/captain.mjs';
import {impactAnchor} from '../../../../../../src/simulation/skills/cast-effects.mjs';
import { resolveSimulationTiming } from '../../../../../../src/simulation/timing/simulation-timing.mjs';
import { freezeDeep, MobContractError, number, oneOf, requireMob } from "../mob/mob-contract.mjs";
import { validatePlayerAttackContentPlan } from "./player-attack-content-plan.mjs";
import { mapLookups } from "../../map/map-simulation-plan.mjs";
import { combatTargetSlots } from '../mob/mob-placement.mjs';
import { mobActionFrame, mobPosition, mobFacing } from "../../map/map-runtime-state.mjs";
import { layoutDamageNumber } from "../../presentation/combat/damage-number-projection.mjs";
import { contactWorldRect, validateContactPoint } from "../contact/contact-geometry.mjs";

const clocks = new WeakMap();
const own = (state, timing) => { freezeDeep(state); clocks.set(state, timing); return state; };
function timingOf(state) {
  const timing = clocks.get(state);
  requireMob(timing, "expected owned attack feedback");
  return timing;
}
function clock(atMs, {fixedStepMs}) {
  number(atMs, 0, Number.MAX_SAFE_INTEGER - fixedStepMs, true);
  if (atMs % fixedStepMs !== 0) throw new MobContractError(`feedback requires ${fixedStepMs}ms time`);
}
const assertMap = (state, runtime) => requireMob(runtime.instanceGeneration === state.mapGeneration
  && runtime.plan.mapId === state.mapId, "foreign feedback map");

/** M8.5 reactions overlap attack occupancy; legacy policy retains its hit pose rule. */
export const attackFeedbackReactionActive = (content, mob) => content.policy.marker === 'reaction-active'
  ? mob.combat.reactionRemainingMs > 0 : mob.combat.pose === 'hit';
export function createAttackFeedback({ contentPlan, runtime, sceneEpoch, atMs = 0, timing }) {
  const sessionTiming = resolveSimulationTiming(timing);
  number(sceneEpoch, 0, Number.MAX_SAFE_INTEGER, true); clock(atMs, sessionTiming);
  return own({ contentPlan: validatePlayerAttackContentPlan(contentPlan), sceneEpoch, mapId: runtime.plan.mapId,
    mapGeneration: runtime.instanceGeneration, atMs, lastEventSequence: 0, lastSettledCastSerial: 0, numbers: [], hits: [], markers: [] }, sessionTiming);
}

/** Missing main boxes hold the last anchor; no image-size fallback. */
export function attackAnchor(runtime, mob, type, previous, hit) {
  const template = mapLookups(runtime.plan).templates.get(mob.templateId);
  const timing = mobActionFrame(runtime.plan, mob), rect = timing && template.contact.actions[mob.action][timing.frameIndex].mainRect;
  if (!rect) return previous;
  const p = mobPosition(runtime.plan, mob), facing = mobFacing(runtime.plan, mob);
  if (hit) return throwAnchor(hit,p.worldX,p.worldY,contactWorldRect(rect,template.mirroring === 'fixed' ? 'left' : facing,p));
  const {x, y} = impactAnchor(rect, type, facing);
  return { worldX: p.worldX + x,
    worldY: p.worldY + y - (type === 'mob' ? 12 : 0) };
}

// Skills are deep-frozen when admitted into an owned feedback snapshot.
const lifetimes = new WeakMap();
function hitLifetime(skill) {
  let lifetime = lifetimes.get(skill);
  if (lifetime === undefined) {
    lifetime = -Infinity;
    for (const name of Object.keys(skill.effects)) {
      if (name.startsWith('hit')) lifetime = Math.max(lifetime, skill.effects[name].durationMs);
    }
    lifetimes.set(skill, lifetime);
  }
  return lifetime;
}

function lookupTarget(runtime) {
  let slots;
  return id => runtime.mobs[(slots ??= combatTargetSlots(runtime)).get(id)];
}

/** Advance OLD records after mob motion, before committing this tick's outcomes. */
export function advanceAttackFeedback(state, runtime, atMs) {
  const timing = timingOf(state), {fixedStepMs} = timing;
  assertMap(state, runtime); clock(atMs, timing);
  if (atMs !== state.atMs + fixedStepMs)
    throw new MobContractError(`feedback must execute each ${fixedStepMs}ms tick exactly once`);
  if (!state.numbers.length && !state.hits.length && !state.markers.length && !state.bursts) {
    return own({ ...state, atMs }, timing);
  }
  const target = lookupTarget(runtime);
  const update = (records, type) => {
    if (!records.length) return records;
    const next = [];
    for (const record of records) {
      const mob = target(record.targetInstanceId), ageMs = record.ageMs + fixedStepMs;
      const skill = state.contentPlan.skills[record.skillId];
      if (record.catchTrack) {
        const effect = state.contentPlan.skills[PALADIN.magnet].effects[record.catchTrack];
        if (mob?.combat.life === 'alive' && ageMs < effect.durationMs)
          next.push({...record, ageMs, anchor:attackAnchor(runtime,mob,'mob',record.anchor)});
        continue;
      }
      // Committed flashes finish at the last anchor even on a killing cast.
      if (record.keepHit && mob && mob.combat.life !== 'alive') {
        if (ageMs < skill.effects.hit.durationMs) next.push({...record, ageMs});
        continue;
      }
      if (mob?.combat.life !== 'alive') continue;
      if (type === 'mob' ? (skill.stun ? !mob.combat.stunMs : !attackFeedbackReactionActive(state.contentPlan, mob))
        : ageMs >= hitLifetime(skill)) continue;
      next.push({ ...record, ageMs, anchor: attackAnchor(runtime, mob, type, record.anchor, record.throwPoint) });
    }
    return next;
  };
  // A delayed line samples the moving receiver only on its first visible tick.
  // Already displayed labels and the committed damage record stay fixed.
  const numbers = state.numbers.length ? [] : state.numbers;
  for (const n of state.numbers) {
    const ageMs = n.ageMs + fixedStepMs;
    if (ageMs >= 1000) continue;
    if (ageMs !== 0 || !n.follow) {
      numbers.push({...n,ageMs});
      continue;
    }
    const {follow,...row} = n, mob = target(row.outcome.targetInstanceId);
    if (mob?.combat.life !== 'alive') {
      numbers.push({...row,ageMs});
      continue;
    }
    const now = mobPosition(runtime.plan,mob), start = row.outcome.numberAnchor;
    numbers.push({...row,ageMs,anchor:{worldX:start.worldX + (now.worldX-follow.worldX),
      worldY:start.worldY + (now.worldY-follow.worldY)}});
  }
  const {bursts, ...rest} = state;
  const active = bursts?.map(b => ({...b,elapsedMs:b.elapsedMs+fixedStepMs}))
    .filter(b => b.elapsedMs < state.contentPlan.skills[GRENADE].effects.special.durationMs);
  return own({ ...rest, atMs, numbers, ...(active?.length && {bursts:active}),
    hits: update(state.hits, "hit"), markers: update(state.markers, "mob") }, timing);
}

/** Pure node candidate: preflight before its owner's final synchronous commit. No partial feedback on error. */
export function commitAttackFeedback(state, runtime, { outcomes, reactions, catches, settlements = [], state:attack, periodic = false, burst }) {
  const timing = timingOf(state); assertMap(state, runtime);
  const bomb = outcomes?.[0]?.skillId === '4211006';
  requireMob(Array.isArray(outcomes) && outcomes.length <= (periodic ? 128 : bomb ? 30 : outcomes[0]?.skillId===DAWN.driver ? 32 : 15) && Array.isArray(reactions), "invalid feedback node");
  // A cast can move a projectile or retire an area without settling a hit.
  if (!outcomes.length && !reactions.length && (catches == null || (Array.isArray(catches) && !catches.length)) && !settlements.length && !burst
    && state.projectile === attack?.projectile && state.volleys === attack?.volleys
    && state.companion === attack?.companion && state.areas === attack?.areas && state.grenades === attack?.grenades) return state;
  const reacted = new Set();
  const target = lookupTarget(runtime), requests = new Map(reactions.filter(r => !r.terminal).map(r => [r.eventId, r]));
  requireMob(requests.size === reactions.filter(r => !r.terminal).length, "duplicate reaction");
  let sequence = state.lastEventSequence, hits = [...state.hits], markers = [...state.markers];
  const numbers = [...state.numbers], targets = new Map();
  for (const attempt of catches ?? []) {
    const {targetInstanceId,castSerial,success}=attempt;
    const mob=target(targetInstanceId);
    const anchor=attackAnchor(runtime,mob,'mob',null);
    if (anchor) hits.push({key:`attack:e${state.sceneEpoch}:c${castSerial}:${targetInstanceId}:catch`,
      skillId:PALADIN.magnet,castSerial,targetInstanceId,ageMs:0,facing:'left',anchor,
      catchTrack:success ? 'catchSuccess' : 'catchFail'});
  }
  for (const outcome of outcomes) {
    requireMob(outcome.sceneEpoch === state.sceneEpoch && outcome.mapGeneration === state.mapGeneration
      && outcome.committedAtMs === state.atMs, "stale feedback outcome");
    const parts = outcome.eventId.split(":");
    requireMob(parts.length === 2 && parts[0] === String(state.sceneEpoch) && /^[1-9][0-9]*$/.test(parts[1]), "invalid feedback event");
    number(Number(parts[1]), sequence + 1, Number.MAX_SAFE_INTEGER, true); sequence = Number(parts[1]);
    number(outcome.castSerial, 1, Number.MAX_SAFE_INTEGER, true);
    const mob = target(outcome.targetInstanceId), skill = state.contentPlan.skills[outcome.skillId];
    const count = targets.get(outcome.targetInstanceId) ?? 0;
    const first = outcomes[0];
    requireMob(mob && skill && first.skillId === outcome.skillId && first.castSerial === outcome.castSerial &&
      first.nodeIndex === outcome.nodeIndex && count < (skill.lines ?? 1) * (outcome.partnerLine && skill.throwing ? 2 : 1), "foreign/duplicate feedback target");
    targets.set(mob.instanceId, count + 1);
    if (periodic) requireMob(skill.zone || skill.poison || skill.summon, 'invalid ongoing source');
    requireMob((periodic && skill.zone) || targets.size <= skill.maxTargets, 'feedback target limit exceeded');
    const snapshot = freezeDeep(structuredClone(outcome));
    layoutDamageNumber(snapshot, state.contentPlan.glyphs);
    validateContactPoint(snapshot.numberAnchor);
    const savage = outcome.skillId === SAVAGE_BLOW.id;
    const ageMs = outcome.delay!==undefined ? -outcome.delay : skill.finisher && count ? -assassinateLineDelay(count)
      : outcome.throwPoint ? -lineIntervalMs(outcome.skillId) * count : (savage || bomb) && count ? -SAVAGE_BLOW.lineStepMs * count
      : -bishopImpactDelay(outcome.skillId,targets.size-1) || 0;
    const follow = (outcome.delay>0 || outcome.perLineSound && count) && mob.combat.life === 'alive' && mobPosition(runtime.plan,mob);
    numbers.push({ outcome: snapshot, ageMs,
      ...(follow && {follow:{worldX:follow.worldX,worldY:follow.worldY}}) });
    const request = requests.get(outcome.eventId);
    if (outcome.kind === "miss") { requireMob(!request, "MISS cannot create effects"); continue; }
    if (bomb && reacted.has(mob.instanceId)) continue;
    if (bomb) reacted.add(mob.instanceId);
    requireMob(request && request.targetInstanceId === mob.instanceId && !request.terminal, "missing/mismatched reaction");
    requests.delete(outcome.eventId); oneOf(request.direction, [-1, 1]);
    const dying = mob.combat.life === 'dying';
    if (dying && !outcome.hitAnchor) continue;
    requireMob(dying || (mob.combat.life === "alive" && attackFeedbackReactionActive(state.contentPlan, mob)),
      "nonlethal feedback requires active reaction");
    if (!skill.effects.hit || (periodic && skill.poison)) continue;
    const facing = request.direction === -1 ? "left" : "right", targetInstanceId = mob.instanceId;
    const base = { castSerial: outcome.castSerial, skillId: outcome.melee && !['bow','crossBow'].includes(skill.throwing?.weapon) ? '4111005' : outcome.skillId, targetInstanceId, facing, ageMs,
      ...(outcome.throwPoint && {throwPoint:outcome.throwPoint}), ...(savage && {variant:count % 3}),
      ...(outcome.variant!==undefined && {variant:outcome.variant}),
      ...(outcome.skillId==='5121001' && {ageMs:skill.nodeTimesMs?.[outcome.nodeIndex] ?? state.contentPlan.policy.skills['5121001'].nodeTimesMs[outcome.nodeIndex]}),
      ...(outcome.delay!==undefined && {variant:outcome.variant,
        ageMs:dawnHitAge(outcome.skillId,outcome.delay)}) };
    // Single-flash skills coalesce all lines on a target. Only effects with
    // independent lifetimes need the event identity in both keys.
    const perEvent = outcome.skillId==='5101003' || periodic || savage || outcome.throwPoint || outcome.skillId===DAWN.brandish;
    const key = `attack:e${state.sceneEpoch}:c${outcome.castSerial}:${targetInstanceId}:hit` + (perEvent ? ':' + outcome.eventId : '');
    const openingOnly = state.contentPlan.basePolicy && ['5121004','5121007'].includes(outcome.skillId);
    if ((outcome.skillId!==DAWN.driver || outcome.line===0) && (!openingOnly || outcome.nodeIndex === 0) && !hits.some(e => e.key === key)) {
      const point = dying ? outcome.hitAnchor : attackAnchor(runtime, mob, "hit", null, outcome.throwPoint); requireMob(point, "missing initial hit anchor");
      hits.push({ ...base, key, anchor: point, ...(perEvent && {eventSequence:sequence}), ...(outcome.hitAnchor && {keepHit:true}) });
    }
    if (!skill.effects.mob || (skill.stun && !request.stunMs)) continue;
    const point = attackAnchor(runtime, mob, "mob", null); requireMob(point, "missing initial marker anchor");
    const markerKey = markers.find(e => e.targetInstanceId === targetInstanceId)?.key
      ?? `attack:e${state.sceneEpoch}:${targetInstanceId}:mob:${outcome.eventId}`;
    markers = markers.filter(e => e.targetInstanceId !== targetInstanceId);
    markers.push({castSerial:base.castSerial,skillId:base.skillId,targetInstanceId,facing,ageMs:0,key:markerKey,anchor:point});
  }
  const settledTargets = new Set();
  const settledSerial = settlements[0]?.castSerial ?? state.lastSettledCastSerial;
  // A projectile can arrive after a later, instant spell has settled.
  // Only the shot still owned by this feedback snapshot may settle out of order.
  const inFlight = state.projectile?.serial === settledSerial && state.projectile.id === outcomes[0]?.skillId &&
    outcomes[0]?.castSerial === settledSerial;
  if (settlements.length && !periodic && !burst && !outcomes[0]?.throwPoint) number(settledSerial, inFlight ? 1 : state.lastSettledCastSerial + 1, Number.MAX_SAFE_INTEGER, true);
  for (const settled of settlements) {
    requireMob(settled.castSerial === settledSerial, "mixed cast settlements");
    const mob = target(settled.targetInstanceId);
    requireMob(mob && !settledTargets.has(mob.instanceId), "foreign/duplicate settlement"); settledTargets.add(mob.instanceId);
    number(settled.countBefore, 0, 2, true);
    requireMob(settled.countAfter === settled.countBefore + 1 && mob.combat.skillHitCount === settled.countAfter
      && settled.lethal === (settled.countAfter === 3), "invalid skill count settlement");
    if (settled.lethal) {
      requireMob(mob.combat.life === "dying", "settlement requires dying target");
      hits = hits.filter(e => e.keepHit || e.targetInstanceId !== mob.instanceId);
      markers = markers.filter(e => e.targetInstanceId !== mob.instanceId);
    }
  }
  requireMob(reactions.filter(r => r.terminal).every(r => settlements.some(s => s.lethal && s.targetInstanceId === r.targetInstanceId)),
    "unmatched terminal reaction");
  requireMob(requests.size === 0, "unmatched reaction");
  const markerLimit = state.contentPlan.markerLimit ?? 8;
  const limit = state.contentPlan.numberLimit ?? 8, hitLimit = state.contentPlan.hitCapacity ?? 8;
  if (state.contentPlan.basePolicy) {
    // A single cast can fill the number queue. Never discard its first lines.
    if (numbers.length > limit) numbers.splice(0,numbers.length-limit);
    if (hits.length > hitLimit) hits.splice(0,hits.length-hitLimit);
    if (markers.length > markerLimit) markers.splice(0,markers.length-markerLimit);
  }
  requireMob(numbers.length <= limit && hits.length <= hitLimit && markers.length <= markerLimit, "attack feedback capacity exceeded");
  const {projectile, volleys, areas, companion, grenades, ...rest} = state;
  return own({ ...rest, lastEventSequence: sequence, lastSettledCastSerial: periodic ? state.lastSettledCastSerial : Math.max(state.lastSettledCastSerial,settledSerial),
    ...(attack?.grenades && {grenades:attack.grenades}),
    ...(burst && {bursts:[...(state.bursts ?? []), {...burst,elapsedMs:0}]}),
    ...(attack?.volleys && {volleys:attack.volleys}),
    ...(attack?.companion && {companion:attack.companion}),
    ...(attack?.areas && {areas:attack.areas}),
    ...(attack?.projectile && {projectile:attack.projectile}), numbers, hits, markers }, timing);
}

/** Morph clears targets only; successful portal/close also clear numbers. Never reset event deduplication. */
export function clearAttackFeedback(state, { numbers = false } = {}) {
  const timing = timingOf(state); oneOf(numbers, [true, false]);
  const {projectile, volleys, areas, companion, grenades, bursts, ...rest} = state;
  return own({ ...rest, hits: [], markers: [], numbers: numbers ? [] : state.numbers }, timing);
}

export function retainFieldFeedback(state, {areas, companion}) {
  const timing = timingOf(state);
  return own({...state, ...(areas && {areas}), ...(companion && {companion})}, timing);
}

export function attackFeedbackSlots(state) { timingOf(state); return Math.max(0, 8 - state.numbers.length); }
