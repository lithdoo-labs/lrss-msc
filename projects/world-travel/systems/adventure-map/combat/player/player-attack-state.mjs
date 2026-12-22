import {playerDefinitions} from '../../hosts/logical-definitions.mjs';
import {launchProjectile, advanceProjectile} from '../../../../../../src/simulation/skills/projectile.mjs';
import { targetViews, selectAttack, resolveAttackNode, resolveAttackTermination } from './player-attack-resolver.mjs';
import { executionNodeDue,advanceExecution } from '../../../../../../src/simulation/skills/skill-execution.mjs';
/** Pure DR-02 transactions. No Movement, MapSession, DOM, clocks or scheduler imports.
 * The owner must commit state + map + shared eventSequence + outcomes together.
 * Map is a transaction read/compute view; DR-03 commits it into MapSession's sole live roster.
 */
import { freezeDeep, list, number, oneOf, record, requireMob } from "../mob/mob-contract.mjs";
import { validateMapSimulationPlan } from "../../map/map-simulation-plan.mjs";
import { validatePlayerAttackContentPlan } from "./player-attack-content-plan.mjs";
import { restoreAttackRandom } from "./player-attack-random.mjs";
import { assertAdoptedValue } from './player-attack-policy.mjs';

export const PLAYER_ATTACK_TICK_MS = 20;
const states = new WeakMap(), maps = new WeakSet();
const ownMap = value => { Object.freeze(value.mobs); Object.freeze(value); maps.add(value); return value; };
const ownState = (value, context) => { Object.freeze(value); states.set(value, context); return value; };
const contextOf = state => { const context = states.get(state); requireMob(context, "expected owned attack state"); return context; };
const clock = value => { number(value, 0, Number.MAX_SAFE_INTEGER - 20, true); requireMob(value % 20 === 0, "attack time must be a 20ms boundary"); };
const instanceIdFor = (plan, generation, placementId) => `mob:${plan.mapId}:${generation}:${placementId}`;

/** Minimal life/count read view; map-attack-runtime owns the motion/reaction commit. */
export function createAttackMapState({ plan: inputPlan, instanceGeneration, attackRngState, mobs = null }) {
  const plan = validateMapSimulationPlan(inputPlan);
  number(instanceGeneration, 1, Number.MAX_SAFE_INTEGER, true);
  const supplied = mobs ?? plan.placements.map(p => ({ instanceId: instanceIdFor(plan, instanceGeneration, p.placementId),
    placementId: p.placementId, templateId: p.templateId, life: "alive", skillHitCount: 0 }));
  const placements=[...plan.placements,...supplied.filter(m=>m.summonPlacement && plan.formatVersion===5).map(m=>m.summonPlacement)];
  requireMob(list(supplied,128).length === placements.length, "attack map requires complete population");
  const byPlacement = new Map();
  for (const mob of supplied) {
    record(mob, ["instanceId", "placementId", "templateId", "life", "skillHitCount"],plan.formatVersion===5 ? ["summonPlacement"] : []);
    requireMob(!byPlacement.has(mob.placementId), "duplicate attack placement"); byPlacement.set(mob.placementId, mob);
    oneOf(mob.life, ["alive", "dying", "retired"]); number(mob.skillHitCount, 0, 3, true);
    requireMob(mob.life === "alive" ? mob.skillHitCount < 3 : mob.skillHitCount === 3, "inconsistent attack life/count");
  }
  const copied = placements.map(p => {
    const mob = byPlacement.get(p.placementId);
    requireMob(mob && mob.instanceId === instanceIdFor(plan, instanceGeneration, p.placementId)
      && mob.templateId === p.templateId, "attack population identity mismatch");
    return Object.freeze({ ...mob });
  });
  return ownMap({ plan, instanceGeneration, revision: 0, attackRngState: restoreAttackRandom(attackRngState), mobs: copied });
}

export function createPlayerAttackState({ map, contentPlan, sceneEpoch, atMs = 0, eventSequence = 0, lastCastSerial = 0 }) {
  requireMob(maps.has(map), "expected owned attack map");
  number(sceneEpoch, 0, Number.MAX_SAFE_INTEGER, true); clock(atMs);
  number(eventSequence, 0, Number.MAX_SAFE_INTEGER, true); number(lastCastSerial, 0, Number.MAX_SAFE_INTEGER, true);
  const context = { map, content: validatePlayerAttackContentPlan(contentPlan), mapPlan: map.plan,
    definitions: new Map(Object.keys(contentPlan.skills).map(id=>[id,playerDefinitions(contentPlan).get(id)])),
    placements: new Map(map.plan.placements.map(p => [p.placementId, p])), templates: new Map(map.plan.templates.map(t => [t.templateId, t])) };
  assertAdoptedValue(context.content.basePolicy ?? context.content.policy, map.plan.attackPolicy);
  return ownState({ sceneEpoch, mapGeneration: map.instanceGeneration, atMs, mapRevision: map.revision,
    eventSequenceFloor: eventSequence, lastCastSerial, cast: null, error: null }, context);
}

/** Rebase a transaction's read view after MapSession motion/retirement, never its counters or RNG.
 * The view is a disposable input snapshot; MapSession remains the live population owner.
 */
export function synchronizePlayerAttackMap(state, map) {
  const context = contextOf(state), previous = context.map;
  requireMob(maps.has(map) && map.plan === previous.plan && map.instanceGeneration === previous.instanceGeneration,
    "cannot rebase attack onto another map generation");
  requireMob(JSON.stringify(map.attackRngState) === JSON.stringify(previous.attackRngState), "attack random state changed outside transaction");
  requireMob(map.mobs.every((mob, i) => {
    const old = previous.mobs[i]?.instanceId===mob.instanceId ? previous.mobs[i] : previous.mobs.find(m=>m.instanceId===mob.instanceId);
    if (!old) return mob.summonPlacement && mob.life==="alive" && mob.skillHitCount===0;
    return mob.instanceId === old.instanceId && mob.skillHitCount === old.skillHitCount
      && (mob.life === old.life || old.life === "dying" && mob.life === "retired");
  }), "attack population changed outside transaction");
  return ownState({ ...state, mapRevision: map.revision }, { ...context, map });
}

/** Owner-side reaction validation failed before committing the transaction. */
export function rejectPlayerAttackTick(state, atMs, eventSequence, error) {
  const context = contextOf(state);
  clock(atMs); requireMob(atMs === state.atMs + 20, "invalid rejected attack tick");
  number(eventSequence, state.eventSequenceFloor, Number.MAX_SAFE_INTEGER, true);
  return finishPlayerAttack(ownState({ ...state, atMs, eventSequenceFloor: eventSequence,
    error: Object.freeze({ code: "ATTACK_SETTLEMENT_INVALID", message: String(error.message) }) }, context), "error");
}

export function planPlayerAttack(state,map,admission,player,targets) {
  const context = contextOf(state);
  requireMob(map.plan === context.mapPlan && map.instanceGeneration === state.mapGeneration,'foreign attack map');
  return selectAttack(context,map,admission.skillId,admission.facing,player,targets);
}

/** Register a NEW existing activeCast, after M8.1 admission. No independent key/reuse/body gate. */
export function beginPlayerAttack(state, activeCast, { ready, crossMapPreparing, selection = null }) {
  const context = contextOf(state);
  oneOf(ready, [true, false]); oneOf(crossMapPreparing, [true, false]);
  requireMob(activeCast && activeCast.sceneEpoch === state.sceneEpoch, "foreign activeCast scene");
  number(activeCast.serial, 1, Number.MAX_SAFE_INTEGER, true);
  if (activeCast.serial <= state.lastCastSerial) return Object.freeze({ accepted: false, state, reason: "consumed-cast" });
  oneOf(activeCast.skillId, Object.keys(context.content.skills)); oneOf(activeCast.facing, ["left", "right"]);
  requireMob(activeCast.attackSpeed === 6 && activeCast.startedAtMs === state.atMs && activeCast.elapsedMs === 0, "attack must register at existing cast birth");
  const registered = ownState({ ...state, lastCastSerial: activeCast.serial }, context);
  if (!ready || crossMapPreparing || state.error || state.cast) return Object.freeze({ accepted: false, state: registered, reason: "closed-or-busy" });
  const cast = freezeDeep({ sceneEpoch: state.sceneEpoch, mapGeneration: state.mapGeneration,
    castSerial: activeCast.serial, skillId: activeCast.skillId, startedAtMs: activeCast.startedAtMs,
    elapsedMs: 0, facing: activeCast.facing, nextNodeIndex: 0, selection, targetSummaries: [] });
  return Object.freeze({ accepted: true, reason: "registered", state: ownState({ ...state, lastCastSerial: activeCast.serial, cast }, context) });
}

export function cancelPlayerAttack(state) {
  const context = contextOf(state);
  requireMob(!state.cast?.targetSummaries.length, "positive cast requires transactional settlement");
  if (!state.cast && !state.projectile) return state;
  const {projectile, ...rest} = state;
  return ownState({...rest,cast:null},context);
}

/** Owner acknowledges a repaired error; the consumed serial/old queue is never restored. */
export function clearPlayerAttackError(state) {
  const context = contextOf(state);
  return state.error ? ownState({ ...state, error: null }, context) : state;
}


const result = (kind, state, map, eventSequence, outcomes = [], reactions = [], settlements = []) => Object.freeze({ kind, state, map, eventSequence,
  outcomes: Object.freeze(outcomes), reactions: Object.freeze(reactions), settlements: Object.freeze(settlements) });

/** Complete the cast once, using committed positive summaries, never current geometry or new RNG. */
export function finishPlayerAttack(state, kind = "stepped") {
  const context = contextOf(state), map = context.map;
  const {replacements,settlements,reactions}=resolveAttackTermination(state,map);
  const nextMap = replacements.size ? ownMap({ ...map, revision: map.revision + 1,
    mobs: map.mobs.map(m => replacements.get(m.instanceId) ?? m) }) : map;
  const {projectile, ...rest} = state;
  return result(kind, ownState({ ...rest, mapRevision: nextMap.revision, cast: null }, { ...context, map: nextMap }),
    nextMap, state.eventSequenceFloor, [], reactions, settlements);
}

/** One synchronous node transaction. A malformed current tick cancels the queue; prior commits survive. */
export function stepPlayerAttackTick(state, map, input, darkness = false) {
  const context = contextOf(state);
  requireMob(maps.has(map), "expected owned attack map");
  const tick = advanceExecution(state,map,input,{context,own:ownState,result,finish:finishPlayerAttack,
    errorCode:'ATTACK_SETTLEMENT_INVALID',definition:context.definitions,
    stale:()=>input?.sceneEpoch !== state.sceneEpoch || input?.mapGeneration !== state.mapGeneration
      || map !== context.map || input?.atMs <= state.atMs,
    validate(progress){
      record(input, ["sceneEpoch", "mapGeneration", "atMs", "player", "targets", "cancel", "eventSequence", "numberSlots"]);
      clock(input.atMs); requireMob(input.atMs === state.atMs + 20, "attack requires every executed 20ms tick");
      progress(input.atMs,state.eventSequenceFloor);
      requireMob(map.revision === state.mapRevision, "attack map transaction revision mismatch");
      number(input.eventSequence, state.eventSequenceFloor, Number.MAX_SAFE_INTEGER, true);progress(input.atMs,input.eventSequence);
      number(input.numberSlots, 0, 8, true); oneOf(input.cancel, [null, "morph-expired", "teleport", "scene-committed", "closed"]);
    },
    resolve({base,cast,nextCast,age,atMs,definition}){
      const schedule=definition.get(cast.skillId).nodes.map(n=>n.atMs);
      if (!executionNodeDue(cast,schedule,age,requireMob)) return result("stepped", ownState({ ...base, cast: freezeDeep(nextCast) }, context), map, input.eventSequence);
      const spec = context.content.skills[cast.skillId].projectile;
      if (spec) {
        const lock = cast.selection?.targets[0];
        const origin = cast.selection ? {worldX:cast.selection.originX,worldY:cast.selection.originY} : input.player;
        const projectile = launchProjectile(spec, cast.skillId, cast.castSerial, cast.facing, origin, lock && {key:lock});
        return result('stepped', ownState({...base, cast:null, projectile:freezeDeep(projectile)}, context), map, input.eventSequence);
      }
      const resolved=resolveAttackNode(context,map,input,state,cast,nextCast,atMs,darkness);
      nextCast=resolved.nextCast;
      const {selected,random,sequence,outcomes,reactions}=resolved;
      const nextMap = selected.length ? ownMap({ ...map, revision: map.revision + 1, attackRngState: random, mobs: map.mobs }) : map;
      const nextState = ownState({ ...base, mapRevision: nextMap.revision, eventSequenceFloor: sequence,
        cast: freezeDeep(nextCast) }, { ...context, map: nextMap });
      if (nextCast.nextNodeIndex === schedule.length) {
        const finished = finishPlayerAttack(nextState);
        return result("stepped", finished.state, finished.map, sequence, outcomes, [...reactions, ...finished.reactions], finished.settlements);
      }
      return result("stepped", nextState, nextMap, sequence, outcomes, reactions);
    },
  });
  if (tick.kind !== 'stepped' || !state.projectile || input.cancel || tick.state.error) return tick;
  try {
    return advanceFlight(tick, input, darkness);
  } catch (error) {
    return rejectPlayerAttackTick(state, input.atMs, input.eventSequence, error);
  }
}

// An impact uses the existing hit/darkness RNG, count settlement and reaction
// transaction. Never substitute the body cast (which may already be another spell).
function advanceFlight(tick, input, darkness) {
  const {state, map} = tick, context = contextOf(state), shot = state.projectile;
  const receivers = [];
  for (const {eligible, mob, bounds} of targetViews(context, map, input.targets).values()) {
    if (eligible) receivers.push({key:mob.instanceId, body:bounds});
  }
  const {next, impacts} = advanceProjectile(shot, PLAYER_ATTACK_TICK_MS, receivers);
  const {projectile, ...base} = state;
  if (next) base.projectile = freezeDeep(next);
  if (!impacts.length) return result('stepped', ownState(base,context),map,tick.eventSequence,
    tick.outcomes,tick.reactions,tick.settlements);
  const cast = {castSerial:shot.serial, skillId:shot.id, facing:shot.facing, nextNodeIndex:0, targetSummaries:[],
    selection:{originX:shot.originX, originY:shot.originY, targets:impacts.map(t=>t.key)}};
  const hit = resolveAttackNode(context,map,input,state,cast,{...cast},input.atMs,darkness);
  const {replacements,settlements,reactions} = resolveAttackTermination({cast:hit.nextCast},map);
  const updated = ownMap({...map,revision:map.revision+1,attackRngState:hit.random,
    mobs:map.mobs.map(m=>replacements.get(m.instanceId) ?? m)});
  const committed = ownState({...base,mapRevision:updated.revision,eventSequenceFloor:hit.sequence},{...context,map:updated});
  return result('stepped',committed,updated,hit.sequence,hit.outcomes,[...hit.reactions,...reactions],settlements);
}

/** Bounded replay of actual per-tick world snapshots, never an end-position shortcut. */
export function stepPlayerAttackTicks(state, map, inputs) {
  list(inputs, 16);
  const outcomes = [], reactions = [], settlements = [];
  let current = result("stepped", state, map, state.eventSequenceFloor);
  for (const input of inputs) {
    current = stepPlayerAttackTick(current.state, current.map, { ...input,
      eventSequence: Number.isSafeInteger(input.eventSequence) && input.eventSequence >= 0 ? Math.max(input.eventSequence, current.eventSequence) : input.eventSequence,
      // Each snapshot gives free slots from feedback predating this batch. New numbers cannot expire within 16 ticks.
      numberSlots: Number.isSafeInteger(input.numberSlots) && input.numberSlots >= 0 && input.numberSlots <= 8 ? input.numberSlots - outcomes.length : input.numberSlots });
    outcomes.push(...current.outcomes); reactions.push(...current.reactions); settlements.push(...current.settlements);
    if (current.kind !== "stepped") break;
  }
  return result(current.kind, current.state, current.map, current.eventSequence, outcomes, reactions, settlements);
}
