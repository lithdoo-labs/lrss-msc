import {iceAffinity} from './ice-affinity.mjs';

// OpenMS statusEligible: I1 and I2 exclude freeze. This is a status
// qualification only. No elemental multiplier enters either game's attack.
export function canFreeze(templateId, boss) {
  const ice = iceAffinity[Number(templateId)];
  return !boss && ice !== 1 && ice !== 2;
}

// These operations only touch the prepared receiver's freeze clock.
// Hit reactions, stun, recoil and death each keep their own timing.
export function applyFreeze(target, durationMs, boss, templateId) {
  if (canFreeze(templateId,boss) && durationMs > 0) target.freezeMs = durationMs;
}

export function advanceFreeze(target, deltaMs) {
  if (!target.freezeMs) return false;
  if (target.freezeMs <= deltaMs) delete target.freezeMs;
  else target.freezeMs -= deltaMs;
  return true;
}
