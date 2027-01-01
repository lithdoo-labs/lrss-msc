import {INCOMING_RULES_VERSION} from '../../../../../../src/simulation/contact/target-context.mjs';
/** M8.5 PRODUCT-DECISION; CMS079 source facts do not establish these gameplay mappings. */
import { freezeDeep } from "./mob-contract.mjs";
export const MOB_ORDINARY_POLICY = freezeDeep({
  "policyId": "m85-mob-combat-v1",
  "snapshotFormat": 4,
  "mapSimulationPlanFormat": 4,
  "ordinaryAttackContentFormat": 1,
  // Existing plans and snapshots are quantized for this content version.
  "tickMs": 20,
  "missingDelayOverrideMs": 100,
  "aggroLeaseMs": 12000,
  "disengageDistancePx": 600,
  "blockedTimeoutMs": 2000,
  "chaseStopDistancePx": 16,
  "recoveryAfterBodyMs": 1000,
  "projectileDefaultSpeedPxPerSec": 240,
  "projectileSourceBulletSpeedScale": 1,
  "projectileMaxPerMob": 1,
  "sourceEffectMaxPerMob": 1,
  "incomingHitEffectMax": 1,
  "maxPopulation": 128,
  "newAuxiliarySlotsFormula": "2 * admittedPopulation + 1",
  "incomingProtectionMs": 1500,
  "incomingAmount": "equal-probability MISS or integers 1..200; shared existing incoming result/jitter streams",
  "aggroTrigger": "committed positive player-attack node; MISS does not acquire or refresh",
  "sourceNonlethalHit": "retain ordinary-attack pose and pending impact; independent hit/recoil clock",
  "death": "cancel own pending attack, projectile and source effect before incoming arbitration",
  "attackAdmission": "engaged target + scene ready + no Portal preparing + pose free + zero recovery + geometric eligibility; no firstAttack admission",
  "returnPolicy": "clear target and resume patrol at current legal position; no home teleport or heal",
  "mobSkillEnabled": false,
  "diseaseEnabled": false,
  "jumpAttackMotionEnabled": false,
  "mpConsumptionEnabled": false,
  "nativeDamageFormulaEnabled": false,
  "playerAttackPolicyId": "m85-player-attack-v3",
  "playerAttackContentFormat": 2,
  "playerAttackGameplay": "CR-01 unchanged; only snapshot/marker/tick-order metadata revised",
  "incomingPolicyId": INCOMING_RULES_VERSION,
  "targetContext": "logical player id + private Frame-session token + sceneEpoch + successful-Portal revision",
  "bodyExitMinAfterReleaseMs": 20,
  "delayOverrideUnknownPathPolicy": "reject-publication",
  "ordinaryEffects": "ms-effect with resource.Mob auxiliary whitelist; no platform ABI additions",
  "incomingMaxCandidatesFormula": "2 * admittedPopulation <= 256; ordinary and contact may share source identity",
  "blockedPredicate": "no ordinary geometry or contact reach and cannot approach; pause during cooldown/protection/empty player frame/hit/attack; reset on reachable or positive node",
  "initialAttackSerial": 1,
  "attackAutonomousMovement": "pause; zero free patrol velocity at start; retain one recoil integration",
  "firstAttackEnabled": false,
  "aggroReturnHealsOrResetsSkillCount": false,
  "ordinaryAuxiliaryPreparation": "ms-mob auxiliaryResources union with body actions in existing scene preparation; no new independent skill domain"
});

// Only the derived maps opt into this cross-version candidate. Keep the
// original M8.5 policy byte-for-byte compatible with existing installations.
const proactiveRange = Object.freeze({horizontalPx:10, verticalPx:3, maxCost:40});
export function withProactivePolicy(policy) {
  return {...policy, firstAttackEnabled:true, proactiveRange,
    aggroTrigger:'positive player hit, or reviewed firstAttack with ordinary reach or weighted proximity',
    attackAdmission:'engaged target, ready, no travel, available body and attack geometry'};
}

// The two integer divisions in GMS062 005ce8c6 are separate. WT uses
// absolute foot-point offsets, so fractional map origins cannot bias a side.
export function inProactiveRange(range, source, target) {
  return Math.floor(Math.abs(target.worldX - source.worldX) / range.horizontalPx)
    + Math.floor(Math.abs(target.worldY - source.worldY) / range.verticalPx) <= range.maxCost;
}
