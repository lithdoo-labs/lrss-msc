import { prepareExecutionResult } from '../../../../../src/simulation/skills/skill-execution.mjs';
import { hasOrdinaryCombat } from "./mob/mob-skill-content.mjs";
/** Business transaction adapter; the formal owner supplies the feedback preflight. */
import { requireMob } from "./mob/mob-contract.mjs";
import { validateMapRuntime, forkAttackTarget, mobPosition, mobActionFrame, mobFacing } from "../map/map-runtime-state.mjs";
import { combatTargetSlots } from './mob/mob-placement.mjs';
import { mapLookups } from '../map/map-simulation-plan.mjs';
import { nameDurationMs } from './mob/mob-display.mjs';
import { applyMagnetControl, applyMobCombatReaction, sameMobTargetContext } from './mob/mob-combat-state.mjs';
import { planPlayerAttack, createAttackMapState, reuseAttackMapState, createPlayerAttackState, playerAttackTiming, synchronizePlayerAttackMap, stepPlayerAttackTick, rejectPlayerAttackTick, finishPlayerAttack } from "./player/player-attack-state.mjs";

import { mapRuntimeFor } from '../map/lrss-map-runtime.mjs';

/** Compatibility entry: the LRSS map owns candidate and execution isolation. */
export function prepareMapBusinessCandidate(runtime, work) {
  return mapRuntimeFor(runtime).prepare(work);
}
function readMap(runtime, state) {
  const previous = state && reuseAttackMapState(state, runtime);
  if (previous) return previous;
  return createAttackMapState({ plan: runtime.plan, instanceGeneration: runtime.instanceGeneration,
    simulationTimeMs:runtime.simulationTimeMs,
    attackRngState: runtime.attackRngState, mobs: runtime.mobs.map(m => ({ instanceId: m.instanceId,
      ...(m.combat.retirementReason && {retirementReason:m.combat.retirementReason}),
      ...(m.summon && {summonPlacement:m.summon.placement}), placementId: m.placementId, templateId: m.templateId, life: m.combat.life, skillHitCount: m.combat.skillHitCount })) });
}

export function createMapAttackState(runtime, { contentPlan, sceneEpoch, atMs = 0, eventSequence = 0, lastCastSerial = 0, timing }) {
  validateMapRuntime(runtime);
  if (hasOrdinaryCombat(runtime.plan)) requireMob(runtime.combatContext?.sceneEpoch === sceneEpoch, 'v4 attack owner has foreign target context');
  const previous = mapRuntimeFor(runtime).executionOwner, context = runtime.combatContext;
  requireMob(!previous || sceneEpoch > previous.sceneEpoch || (hasOrdinaryCombat(runtime.plan)
    && sceneEpoch === previous.sceneEpoch && context?.playerSessionToken === previous.combatContext?.playerSessionToken
    && context.contextRevision > previous.combatContext.contextRevision), "runtime already has an attack owner");
  const state = createPlayerAttackState({ map: readMap(runtime), contentPlan, sceneEpoch, atMs, eventSequence, lastCastSerial, timing });
  mapRuntimeFor(runtime).executionOwner = { sceneEpoch, atMs, simulationTimeMs: runtime.simulationTimeMs,
    ...(hasOrdinaryCombat(runtime.plan) ? { combatContext: { ...context } } : {}) };
  return state;
}

export function planMapAttack(runtime,state,admission,player) {
  return planPlayerAttack(state,readMap(runtime,state),admission,player,mapAttackTargetViews(runtime));
}

export function mapAttackTargetViews(runtime) {
  return runtime.mobs.filter(m => m.combat.life === "alive").map(m => {
    const position = mobPosition(runtime.plan, m);
    return { instanceId: m.instanceId, worldX: position.worldX, worldY: position.worldY,
      facing: mobFacing(runtime.plan, m), action: m.action, frameIndex: mobActionFrame(runtime.plan, m).frameIndex };
  });
}

/** Apply only a DR-02 reaction on a private draft, before any live mutation. */
function react(plan, mob, reaction, count, context, timing) {
  if (hasOrdinaryCombat(plan)) { applyMobCombatReaction(plan, mob, reaction, count, context, timing); return; }
  const c = mob.combat, incomingFacing = reaction.direction === 1 ? "left" : "right";
  const facing = reaction.terminal && c.pose === "hit" ? mobFacing(plan, mob) : incomingFacing;
  c.life = reaction.terminal ? "dying" : "alive"; c.skillHitCount = count;
  c.pose = reaction.terminal ? "die" : "hit"; c.reactionFacing = facing;
  c.recoil = reaction.recoil === "replace" ? { direction: reaction.direction, elapsedMs: 0 }
    : reaction.recoil === "clear" ? null : c.recoil;
  mob.action = reaction.action; mob.actionElapsedMs = 0;
  if (mob.motion.kind === "free") mob.motion.velocityX = mob.motion.velocityY = 0;
}

function prepareResult(runtime, result, prepareFeedback) {
  const names = runtime.plan.mobDisplay && result.outcomes?.length && mapLookups(runtime.plan).templates;
  const changed = names || result.reactions.length || result.settlements.length || result.catches?.some(row=>row.success);
  const draft = { ...runtime, attackRngState: result.map.attackRngState,
    mobs: changed ? runtime.mobs.slice() : runtime.mobs };
  // A target can occur in several batches. Copy it once, before its first
  // write, so later batches see the earlier settlement and rejection is atomic.
  const indices = changed ? combatTargetSlots(runtime) : null;
  const timing = changed ? playerAttackTiming(result.state) : null;
  function writable(id) {
    const index = indices.get(id);
    requireMob(index !== undefined, 'unknown combat target');
    if (draft.mobs[index] === runtime.mobs[index]) draft.mobs[index] = forkAttackTarget(runtime.mobs[index]);
    return draft.mobs[index];
  }
  // Preflight each source against the preceding counts, publish only the final draft.
  let feedback;
  for (const batch of result.batches ?? [result]) {
    // OpenMS exposes the receiver name before the zero-damage branch. A miss
    // can show a label but never grants a reaction or increments the hit count.
    if (names) for (const {targetInstanceId} of batch.outcomes) {
      const target = writable(targetInstanceId);
      if (target.combat.life === 'alive' && names.get(target.templateId).displayName)
        target.combat.nameRemainingMs = nameDurationMs;
    }
    for (const attempt of batch.catches ?? []) if (attempt.success)
      applyMagnetControl(runtime.plan,writable(attempt.targetInstanceId),attempt,runtime.combatContext,timing);
    for (const reaction of batch.reactions) {
      const mob = writable(reaction.targetInstanceId);
      react(runtime.plan, mob, reaction, mob.combat.skillHitCount, runtime.combatContext, timing);
    }
    for (const settled of batch.settlements) writable(settled.targetInstanceId).combat.skillHitCount = settled.countAfter;
    feedback = prepareFeedback?.(draft,batch,feedback);
  }
  if (changed && draft.mobs.some(m=>m.summon)) {
    draft.mobs=draft.mobs.filter(m=>!m.summon || m.summon.kind==='successor' || draft.mobs[indices.get(m.summon.owner)]?.combat.life==='alive');
  }
  if (changed) validateMapRuntime(draft);
  return { draft, feedback };
}

/** No live writes until the caller's Portal publication succeeds. */
export function prepareMapAttackCancellation(runtime, state, prepareFeedback = null) {
  const owner = mapRuntimeFor(runtime).executionOwner;
  requireMob(owner && owner.sceneEpoch === state.sceneEpoch && owner.atMs === state.atMs
    && owner.simulationTimeMs === runtime.simulationTimeMs, "stale attack cancellation");
  if (hasOrdinaryCombat(runtime.plan)) requireMob(sameMobTargetContext(owner.combatContext, runtime.combatContext), 'stale attack target context');
  const result = finishPlayerAttack(synchronizePlayerAttackMap(state, readMap(runtime,state)));
  const prepared = prepareResult(runtime, result, prepareFeedback);
  let committed = false;
  return { state: result.state, runtime: prepared.draft, feedback: prepared.feedback, settlements: result.settlements,
    assertCurrent() { requireMob(!committed && mapRuntimeFor(runtime).executionOwner === owner, "stale attack cancellation"); },
    commit() { runtime.mobs = prepared.draft.mobs; runtime.attackRngState = prepared.draft.attackRngState;
      mapRuntimeFor(runtime).executionOwner = { ...owner }; committed = true; } };
}

/** Call after exactly one motion tick. Returned state/sequence/feedback must be retained by the caller.
 * The transient DR-02 map is only a read/compute view: all persistent fields commit here together.
 */
export function stepMapAttackTick(runtime, state, input, prepareFeedback = null, darkness = false) {
  const owner = mapRuntimeFor(runtime).executionOwner;
  const stale = () => Object.freeze({ kind: "stale", state, eventSequence: state.eventSequenceFloor,
    outcomes: Object.freeze([]), reactions: Object.freeze([]) });
  if (!owner || state.sceneEpoch !== owner.sceneEpoch || state.atMs !== owner.atMs
    || (hasOrdinaryCombat(runtime.plan) && !sameMobTargetContext(runtime.combatContext, owner.combatContext))
    || input.sceneEpoch !== owner.sceneEpoch || input.mapGeneration !== runtime.instanceGeneration
    || input.atMs <= state.atMs || runtime.simulationTimeMs !== owner.simulationTimeMs + playerAttackTiming(state).fixedStepMs) return stale();
  const map = readMap(runtime,state), rebased = synchronizePlayerAttackMap(state, map);
  // A cast can spend many ticks winding up or moving a locked volley. Build
  // geometry only for a reader, at most once before this tick commits.
  let targets;
  let result = stepPlayerAttackTick(rebased, map, {
    ...input, get targets() { return targets ??= mapAttackTargetViews(runtime); },
  }, darkness);
  if (result.kind === "stale") return stale();
  const resolved=prepareExecutionResult(result,
    outcome=>prepareResult(runtime,outcome,prepareFeedback),
    error=>rejectPlayerAttackTick(rebased,result.state.atMs,input.eventSequence,error));
  result=resolved.result;
  const prepared=resolved.prepared;
  let feedback;
  runtime.mobs = prepared.draft.mobs; feedback = prepared.feedback;
  runtime.attackRngState = result.map.attackRngState;
  mapRuntimeFor(runtime).executionOwner = { ...owner, atMs: result.state.atMs, simulationTimeMs: runtime.simulationTimeMs };
  const { map: _readView, batches, ...committed } = result;
  return Object.freeze({ ...committed, feedback });
}
