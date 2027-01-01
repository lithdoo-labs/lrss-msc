import {ASSASSINATE} from '../../../../../../src/simulation/skills/assassinate.mjs';
import {HERO} from '../../../../../../src/simulation/skills/hero.mjs';
import {DAWN} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
const business=new WeakMap();
export const attackBusiness=result=>business.get(result);
/** Formal attack owner: called once after MapSession.tick and before incoming contact. */
import { createMapAttackState, prepareMapAttackCancellation } from "../map-attack-runtime.mjs";
import { beginPlayerAttack, cancelPlayerAttack, playerAttackTiming, retainFieldEffects } from "./player-attack-state.mjs";
import { createAttackFeedback, advanceAttackFeedback, commitAttackFeedback, clearAttackFeedback, attackFeedbackSlots, retainFieldFeedback } from "./attack-feedback.mjs";

export function createPlayerAttackRuntime(runtime, options) {
  const state = createMapAttackState(runtime, options);
  return { state, feedback: createAttackFeedback({ ...options, runtime, timing: playerAttackTiming(state) }) };
}

export function resumeFieldAttack(next, previous) {
  if (!previous.state.companion && !previous.state.areas) return next;
  const state = retainFieldEffects(next.state, previous.state);
  return {...next, state, feedback:retainFieldFeedback(next.feedback, state),
    ...(previous.bodyKey && {bodyKey:previous.bodyKey})};
}

export function admitPlayerAttack(owner, activeCast, admission) {
  const result = beginPlayerAttack(owner.state, activeCast, admission);
  if (!result.accepted) throw new Error(`admitted presentation has no attack: ${result.reason}`);
  return { ...owner, state: result.state, ...(activeCast.bodyKey && {bodyKey:activeCast.bodyKey}) };
}

/** A candidate only. Install it after successful Portal publication, or at a Morph boundary. */
export function cancelPlayerAttackRuntime(owner, { numbers = false, runtime = null } = {}) {
  if (!runtime) return { state: cancelPlayerAttack(owner.state), feedback: clearAttackFeedback(owner.feedback, { numbers }) };
  const ticket = prepareMapAttackCancellation(runtime, owner.state,
    (draft, result) => clearAttackFeedback(commitAttackFeedback(owner.feedback, draft, result), { numbers }));
  return { state: ticket.state, feedback: ticket.feedback, ticket };
}

export function stepPlayerAttackRuntime(session, owner, { presentation, player, support, eventSequence, atMs, morphExpired }) {
  const {fixedStepMs} = playerAttackTiming(owner.state);
  if (atMs === undefined) atMs = presentation.elapsedMs + fixedStepMs;
  const runtime = session.active.runtime;
  const expired = morphExpired ?? (presentation.activeBody.kind === "morph" && presentation.morphRemainingMs !== null && presentation.morphRemainingMs <= fixedStepMs);
  const changed = owner.bodyKey ? owner.bodyKey !== presentation.activeBody.key : !presentation.summon && !owner.state.companion && presentation.activeBody.kind !== 'morph';
  const cast = owner.state.cast;
  const noFinish = cast?.skillId === ASSASSINATE && cast.castSerial !== presentation.castSerial;
  const dawn=cast?.dawn;
  const lostCombo=dawn?.id===DAWN.panic && dawn.comboSerial!==(presentation.comboSerial ?? presentation.combo?.serial);
  const lostFinal=cast?.hero?.id===HERO.final && !presentation.finalAttack;
  const cancelled = !owner.dispelledCast && (expired || changed || lostCombo || lostFinal);
  let feedback = advanceAttackFeedback(owner.feedback, runtime, atMs);
  if (cancelled) feedback = clearAttackFeedback(feedback);
  const result = session.settleAttack(owner.state, { sceneEpoch: presentation.sceneEpoch,
    mapGeneration: runtime.instanceGeneration, atMs, player: { worldX: player.worldX, worldY: player.worldY },
    ...(presentation.bowSerial && {bowSerial:presentation.bowSerial}),
    ...(player.facing && {castFacing:player.facing}),
    ...(presentation.summon && {summon:{toggle:presentation.summon,support}}),
    cancel: cancelled ? "morph-expired" : noFinish ? "no-finisher" : null, eventSequence, numberSlots: attackFeedbackSlots(feedback) },
  (draft, outcome, prior = feedback) => commitAttackFeedback(prior, draft, outcome));
  if (result.kind === "stale") throw new Error("formal attack tick is stale");
  const stepped={ owner: { ...(owner.bodyKey && {bodyKey:owner.bodyKey}), state: result.state, feedback: result.feedback ?? feedback,
    ...(owner.dispelledCast && result.state.cast && { dispelledCast: true }) },
    eventSequence: result.eventSequence, error: result.state.error };
  const advanced=owner.state.cast && (!result.state.cast || result.state.cast.nextNodeIndex!==owner.state.cast.nextNodeIndex);
  business.set(stepped,Object.freeze({...(result.catches && {catches:result.catches}),...(result.released && {released:result.released}),outcomes:result.outcomes,reactions:result.reactions,settlements:result.settlements,
    status:result.state.error?'error':cancelled&&owner.state.cast?'cancelled':result.outcomes.some(o=>o.kind==='damage')?'applied':result.catches?.some(row=>row.success)?'control':advanced?'miss':'noop',
    reason:result.state.error?.code??(cancelled&&owner.state.cast?'morph-expired':advanced&&!result.outcomes.length&&!result.catches?.length?'empty-selection':null)}));
  return stepped;
}
