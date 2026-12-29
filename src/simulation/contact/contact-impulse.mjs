/** DR-04: consume an accepted contact outcome without advancing physics/time.
 * Invoke once after business commit; rendering/retry must not call this module.
 * The older movement-sim applyExternalImpulse may integrate: do not use it here.
 */
import { CONTACT_RULES_VERSION } from './contact-state.mjs';
import { id, number, oneOf, record, requireMob } from './mob-contract.mjs';
import {INCOMING_RULES_VERSION} from './target-context.mjs';

function mergeAxis(current, requested) {
  if (requested < 0 && current > requested) return Math.max(requested, requested + current);
  if (requested > 0 && current < requested) return Math.min(requested, requested + current);
  return current;
}
const quantize = value => Math.round(value * 1000) / 1000;

/** Current Movement state owns medium and drop-through validity. No map lookup,
 * no clamping/teleport, no new jump request and no skill/presentation mutation.
 */
export function mergeContactImpulse(movement, request) {
  record(request, ['velocityX', 'velocityY']);
  for (const value of [request.velocityX, request.velocityY, movement?.velocityX, movement?.velocityY]) {
    requireMob(Number.isFinite(value) && Math.abs(value) <= 1_000_000, 'invalid contact impulse velocity');
  }
  for (const value of [movement.worldX, movement.worldY]) requireMob(Number.isFinite(value), 'invalid contact position');
  oneOf(movement.medium, ['land', 'water']);
  const supported = movement.grounded === true && movement.contact != null;
  const velocityX = quantize(mergeAxis(supported ? 0 : movement.velocityX, request.velocityX));
  const velocityY = quantize(mergeAxis(supported ? 0 : movement.velocityY, request.velocityY));
  const water = movement.medium === 'water';
  return Object.freeze({ ...movement, velocityX, velocityY,
    grounded: false, contact: null, ropeContact: null, seat: null,
    fallTerminalTicks: 0, fallLanding: null,
    mode: water ? 'swim' : velocityY < 0 ? 'jump' : 'fall',
    locomotion: water ? 'swim' : 'jump' });
}

/** Null means no admitted impulse, including MISS.
 * This pure consumer does not maintain a second event-deduplication history;
 * the owner consumes only new outcomes from contact-session.commit().
 */
export function admittedContactImpulse(outcome) {
  if (outcome === null) return null;
  requireMob([CONTACT_RULES_VERSION, INCOMING_RULES_VERSION].includes(outcome?.rulesVersion), 'unknown contact rules');
  if (outcome.rulesVersion === INCOMING_RULES_VERSION) {
    oneOf(outcome.sourceKind, ['contact', 'ordinary', 'mob-mist', 'area']);
    if (outcome.sourceKind === 'area') {
      id(outcome.areaId);
      number(outcome.generation,1,Number.MAX_SAFE_INTEGER,true);
      number(outcome.serial,1,Number.MAX_SAFE_INTEGER,true);
    }
    if (outcome.sourceKind === 'ordinary') number(outcome.castSerial, 1, Number.MAX_SAFE_INTEGER, true);
  }
  oneOf(outcome.kind, ['miss', 'damage']);
  if (outcome.kind === 'miss') {
    requireMob(outcome.amount === 0 && outcome.impulseRequest === null, 'invalid MISS outcome');
    return null;
  }
  number(outcome.amount, 1, 200, true);
  requireMob(outcome.impulseRequest?.velocityY === -270
    && [-270, 270].includes(outcome.impulseRequest?.velocityX), 'invalid damage impulse request');
  return outcome.resisted ? null : outcome.impulseRequest;
}

// Only an admitted impulse detaches a rope. Resistance was resolved once in the reducer.
export function applyContactOutcomeToMovement(movement, outcome) {
  const request = admittedContactImpulse(outcome);
  return request ? mergeContactImpulse(movement, request) : movement;
}
