/** Pure fixed-step contact reducer plus a small owner-side atomic commit guard.
 * Movement, skill state, renderer readiness protocol and pixel layout stay outside.
 */
import { DEFAULT_SIMULATION_TIMING, MAX_CATCH_UP_TICKS, resolveSimulationTiming } from '../timing/simulation-timing.mjs';
import { freezeDeep, id, list, number, oneOf, record, requireMob } from './mob-contract.mjs';
import { assertContactRandom, drawContactAmount, drawContactJitter } from './contact-random.mjs';
import { contactPairIntersection, validateContactMotion, validateContactPoint, validateContactShape } from './contact-geometry.mjs';

export const CONTACT_TICK_MS = DEFAULT_SIMULATION_TIMING.fixedStepMs;
export const CONTACT_PROTECTION_MS = 1500;
export const CONTACT_ALERT_MS = 5000;
export const CONTACT_NUMBER_MS = 1000;
export const CONTACT_MAX_NUMBERS = 8;
export const CONTACT_RULES_VERSION = 'contact-preview-v1';
const admissions = ['closed', 'loading', 'ready', 'error'];
// The clock belongs to the session. Keep it out of snapshots and tick input.
const clocks = new WeakMap();
// Nested RNG sources/outcomes are already owned and immutable; do not walk a
// replay source's whole input tape again on every business tick.
const own = (value, clock) => {
  for (const entry of value.numbers) Object.freeze(entry);
  Object.freeze(value.numbers); Object.freeze(value); clocks.set(value, clock); return value;
};
function clockOf(state) {
  const clock = clocks.get(state);
  requireMob(clock !== undefined, 'expected owned contact state');
  return clock;
}

export function createContactState({ resultRandom, jitterRandom, timing, sceneEpoch = 0,
  targetId = 'player:adventure', admission = 'loading', nextTick = 0, eventSequence = 0 }) {
  const { fixedStepMs } = resolveSimulationTiming(timing);
  const clock = Object.freeze({ fixedStepMs, maxTick: Math.floor(Number.MAX_SAFE_INTEGER / fixedStepMs) });
  assertContactRandom(resultRandom); assertContactRandom(jitterRandom);
  requireMob(resultRandom.id !== jitterRandom.id, 'result and jitter streams need independent identities');
  number(sceneEpoch, 0, Number.MAX_SAFE_INTEGER, true); id(targetId); oneOf(admission, admissions);
  number(nextTick, 0, clock.maxTick, true); number(eventSequence, 0, Number.MAX_SAFE_INTEGER, true);
  return own({ sceneEpoch, targetId, admission, nextTick, eventSequence, geometryRevision: 0,
    resultRandom, jitterRandom, protectionRemainingMs: 0, lastOutcomeKind: null,
    alertRemainingMs: 0, blinkPhase: 0, blinkRemainderMs: 0, numbers: [] }, clock);
}

export function setContactAdmission(state, admission) {
  const clock = clockOf(state); oneOf(admission, admissions);
  return state.admission === admission ? state : own({ ...state, admission }, clock);
}

/** The scene owner supplies the shared outgoing/incoming sequence floor. */
export function synchronizeContactSequence(state, eventSequence) {
  const clock = clockOf(state); number(eventSequence, state.eventSequence, Number.MAX_SAFE_INTEGER, true);
  return eventSequence === state.eventSequence ? state : own({ ...state, eventSequence }, clock);
}
/** Called only on a successful business transition, never on a failed Portal. */
export function resetContactContext(state, { kind, sceneEpoch = state.sceneEpoch }) {
  const clock = clockOf(state); oneOf(kind, ['body', 'teleport', 'scene']);
  number(sceneEpoch, 0, Number.MAX_SAFE_INTEGER, true);
  requireMob(kind === 'scene' ? sceneEpoch > state.sceneEpoch : sceneEpoch === state.sceneEpoch, 'invalid contact context epoch');
  requireMob(state.geometryRevision < Number.MAX_SAFE_INTEGER, 'contact geometry revision exhausted');
  return own({ ...state, sceneEpoch, geometryRevision: state.geometryRevision + 1,
    admission: kind === 'scene' ? 'loading' : state.admission, numbers: kind === 'body' ? state.numbers : [] }, clock);
}

export function validateContactTickInput(state, input) {
  clockOf(state);
  record(input, ['tick', 'sceneEpoch', 'geometryRevision', 'player', 'candidates'], ['stanceMs','blindSources']);
  if (input.stanceMs !== undefined) number(input.stanceMs,0,50000,true);
  if (input.blindSources !== undefined) for (const key of list(input.blindSources,128)) id(key);
  requireMob(input.tick === state.nextTick && input.sceneEpoch === state.sceneEpoch
    && input.geometryRevision === state.geometryRevision, 'stale contact tick or context');
  const player = input.player;
  record(player, ['targetId', 'frame', 'motion', 'numberAnchor']);
  requireMob(player.targetId === state.targetId, 'foreign contact target');
  validateContactShape(player.frame); validateContactMotion(player.motion);
  if (player.numberAnchor !== null) validateContactPoint(player.numberAnchor);
  const ids = new Set(), orders = new Set(), placements = new Set();
  for (const candidate of list(input.candidates, 128)) {
    record(candidate, ['instanceId', 'sourcePlacementId', 'sourceOrder', 'sceneEpoch', 'active', 'frame', 'motion']);
    id(candidate.instanceId); id(candidate.sourcePlacementId); number(candidate.sourceOrder, 0, 1_000_000, true);
    number(candidate.sceneEpoch, 0, Number.MAX_SAFE_INTEGER, true); oneOf(candidate.active, [true, false]);
    oneOf(candidate.frame?.eligible, [true, false]); validateContactShape(candidate.frame); validateContactMotion(candidate.motion);
    if (candidate.sceneEpoch !== state.sceneEpoch || !candidate.active) continue;
    requireMob(!ids.has(candidate.instanceId) && !orders.has(candidate.sourceOrder) && !placements.has(candidate.sourcePlacementId), 'ambiguous active contact candidates');
    ids.add(candidate.instanceId); orders.add(candidate.sourceOrder); placements.add(candidate.sourcePlacementId);
  }
}

/** Returns new state and a single immutable outcome; never mutates any input. */
export function stepContactTick(state, input) {
  validateContactTickInput(state, input);
  requireMob(state.nextTick < clockOf(state).maxTick, 'contact tick counter exhausted');
  let reason = 'no-contact', selected = null, intersection = null;
  if (state.admission !== 'ready') reason = 'admission-closed';
  else if (state.protectionRemainingMs > 0) reason = 'protected';
  else if (input.player.frame.mainRect === null) reason = 'empty-player-body';
  else if (input.player.numberAnchor === null) reason = 'anchor-unavailable';
  else for (const candidate of [...input.candidates].sort((a, b) => a.sourceOrder - b.sourceOrder)) {
    if (!candidate.active || candidate.sceneEpoch !== state.sceneEpoch || !candidate.frame.eligible) continue;
    intersection = contactPairIntersection(input.player.frame, input.player.motion, candidate.frame, candidate.motion);
    if (intersection) { selected = candidate; break; }
  }
  return settleIncomingSelection(state, { player: input.player, selected, intersection, reason,
    stanceMs:input.stanceMs, blindSources:input.blindSources });
}

/** Shared result/jitter/protection/feedback reduction. Selection is private business input. */
export function settleIncomingSelection(state, { player, selected, intersection, reason,
  rulesVersion = CONTACT_RULES_VERSION, sourceKind, ordinaryIdentity, stanceMs, blindSources }) {
  const clock = clockOf(state);
  const { fixedStepMs } = clock;
  requireMob(state.nextTick < clock.maxTick, 'contact tick counter exhausted');
  let outcome = null, next = { ...state, nextTick: state.nextTick + 1 };
  let numbers = state.numbers;
  if (selected) {
    requireMob(state.eventSequence < Number.MAX_SAFE_INTEGER, 'contact event sequence exhausted');
    requireMob(numbers.length < CONTACT_MAX_NUMBERS, 'contact number capacity exceeded');
    // Both streams advance only in the returned candidate state. Any exception
    // (including jitter exhaustion) leaves the owner and all cursors untouched.
    const direct = !sourceKind || sourceKind === 'ordinary' || sourceKind === 'contact';
    const blinded = direct && blindSources?.includes(selected.instanceId);
    const result = drawContactAmount(state.resultRandom,blinded);
    // The quotient is independent of the damage bucket. A resisted hit still
    // consumes its normal draw, protection and feedback, including on replay.
    const resisted = direct && stanceMs > 0 && result.amount > 0 &&
      Math.floor(result.trace.words.at(-1) / (blinded ? 800 : 201)) % 10 < 9;
    const jitter = drawContactJitter(state.jitterRandom, result.amount === 0 ? 0 : String(result.amount).length);
    const eventSequence = state.eventSequence + 1, kind = result.amount === 0 ? 'miss' : 'damage';
    outcome = freezeDeep({ eventId: `${state.sceneEpoch}:${eventSequence}`, sceneEpoch: state.sceneEpoch,
      tick: state.nextTick, contactAtMs: state.nextTick * fixedStepMs,
      sourcePlacementId: selected.sourcePlacementId, sourceInstanceId: selected.instanceId, targetId: state.targetId,
      rulesVersion, randomTrace: result.trace, kind, amount: result.amount,
      ...(resisted && {resisted:true}), ...(blinded && {blinded:true}),
      ...(sourceKind ? { sourceKind, ...(ordinaryIdentity ?? {}) } : {}),
      reason: 'random-preview', numberAnchor: { ...player.numberAnchor },
      jitter: jitter.values, jitterTrace: jitter.trace, intersection,
      // This is a request for DR-04; no velocity or position is modified here.
      impulseRequest: kind === 'damage' ? { velocityX: player.motion.current.worldX < selected.motion.current.worldX ? -270 : 270, velocityY: -270 } : null });
    next = { ...next, eventSequence, resultRandom: result.source, jitterRandom: jitter.source,
      protectionRemainingMs: CONTACT_PROTECTION_MS, lastOutcomeKind: kind,
      alertRemainingMs: kind === 'damage' ? CONTACT_ALERT_MS : state.alertRemainingMs };
    numbers = [...numbers, { outcome, ageMs: 0 }]; reason = 'accepted';
  }
  next.protectionRemainingMs = Math.max(0, next.protectionRemainingMs - fixedStepMs);
  next.alertRemainingMs = Math.max(0, next.alertRemainingMs - fixedStepMs);
  next.numbers = numbers.map(n => ({ outcome: n.outcome, ageMs: n.ageMs + fixedStepMs })).filter(n => n.ageMs < CONTACT_NUMBER_MS);
  if (next.lastOutcomeKind === 'damage' && next.protectionRemainingMs > 0) {
    const elapsed = next.blinkRemainderMs + fixedStepMs;
    next.blinkPhase = (next.blinkPhase + Math.floor(elapsed / 30)) % 4;
    next.blinkRemainderMs = elapsed % 30;
  }
  return Object.freeze({ state: own(next, clock), outcome, reason, ...(outcome?.resisted && {resisted:true}) });
}

/** The scheduler supplies only actually executed snapshots, at most eight. */
export function stepContactTicks(state, inputs) {
  clockOf(state); list(inputs, MAX_CATCH_UP_TICKS);
  const outcomes = [], decisions = [];
  for (const input of inputs) {
    const result = stepContactTick(state, input); state = result.state;
    if (result.outcome) outcomes.push(result.outcome);
    decisions.push(result.reason);
  }
  return Object.freeze({ state, outcomes: Object.freeze(outcomes), decisions: Object.freeze(decisions) });
}

export function contactFeedback(state, { bodyKind, idle, skillActive }) {
  clockOf(state); oneOf(bodyKind, ['avatar', 'morph']); oneOf(idle, [true, false]); oneOf(skillActive, [true, false]);
  const positive = state.lastOutcomeKind === 'damage' && state.protectionRemainingMs > 0;
  return Object.freeze({ hitRemainingMs: positive ? state.protectionRemainingMs : 0,
    expression: positive && bodyKind === 'avatar' ? 'hit' : 'default',
    bodyTint: positive && state.blinkPhase < 2 ? '#808080' : '#ffffff',
    idleAction: bodyKind === 'avatar' && idle && !skillActive && state.alertRemainingMs > 0 ? 'alert' : null });
}

/** One pending candidate, opaque weak ticket. No consumed-event/retired-key log. */
export function createContactSession(initialState) {
  clockOf(initialState);
  let state = initialState;
  let tickets = new WeakMap();
  const open = () => requireMob(state !== null, 'contact session closed');
  return Object.freeze({
    snapshot() { return state; },
    prepare(inputs) {
      open(); const result = stepContactTicks(state, inputs), ticket = Object.freeze({});
      tickets = new WeakMap(); tickets.set(ticket, { base: state, result }); return ticket;
    },
    commit(ticket) {
      open(); const prepared = tickets.get(ticket); tickets.delete(ticket);
      if (!prepared || prepared.base !== state) return Object.freeze({ kind: 'stale', state, outcomes: Object.freeze([]), decisions: Object.freeze([]) });
      state = prepared.result.state;
      tickets = new WeakMap();
      return Object.freeze({ kind: 'committed', ...prepared.result });
    },
    setAdmission(admission) {
      open(); const next = setContactAdmission(state, admission);
      if (next !== state) tickets = new WeakMap();
      state = next; return state;
    },
    transition(change) { open(); state = resetContactContext(state, change); tickets = new WeakMap(); return state; },
    close() { state = null; tickets = new WeakMap(); },
  });
}
