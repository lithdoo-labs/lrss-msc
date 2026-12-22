// These operations only touch the prepared receiver's freeze clock.
// Hit reactions, stun, recoil and death each keep their own timing.
export function applyFreeze(target, durationMs, boss) {
  if (!boss && durationMs > 0) target.freezeMs = durationMs;
}

export function advanceFreeze(target, deltaMs) {
  if (!target.freezeMs) return false;
  if (target.freezeMs <= deltaMs) delete target.freezeMs;
  else target.freezeMs -= deltaMs;
  return true;
}
