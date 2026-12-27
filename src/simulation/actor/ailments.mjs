// Milliseconds on the owning simulation clock. No DOM, scene, controls or monster dependencies.
export const ailmentKinds = Object.freeze(['stun', 'weakness', 'darkness', 'seal', 'curse', 'slow']);

export function applyAilment(active, kind, now, durationMs, delayMs, activeMotionScale) {
  if (kind === 'slow' && !(Number.isFinite(activeMotionScale) && activeMotionScale > 0 && activeMotionScale <= 1)) {
    throw new RangeError('Invalid active motion scale');
  }
  if (!ailmentKinds.includes(kind) || ![now, durationMs, delayMs].every(n => Number.isSafeInteger(n) && n >= 0)
      || !durationMs) throw new TypeError('Invalid ailment');
  // Refresh the expiry without postponing removal indefinitely under repeated hits.
  const previous = active.find(row => row.kind === kind && row.until > now);
  const entry = {kind, since: previous?.since ?? now, removable: previous?.removable ?? now + delayMs,
    until: Math.max(previous?.until ?? 0, now + durationMs)};
  if (kind === 'slow') entry.activeMotionScale = activeMotionScale;
  return [...active.filter(row => row.kind !== kind && row.until > now), entry];
}

export function stepAilments(active, now, cleansePressed = false) {
  return active.filter(row => row.until > now && (!cleansePressed || row.removable > now));
}

export function ailmentPolicy(active, now) {
  const live = active.filter(row => row.until > now);
  const has = kind => live.some(row => row.kind === kind);
  const stunned = has('stun');
  return {stunned, canJump: !stunned && !has('weakness'), canCast: !stunned && !has('seal'),
    activeMotionScale: live.find(row => row.kind === 'slow')?.activeMotionScale ?? 1,
    dark: has('darkness'), canCleanse: live.some(row => row.removable <= now)};
}

export function ailmentIntent(policy, intent) {
  if (policy.stunned) return {left: false, right: false, up: false, down: false, jump: false, facing: null};
  return policy.canJump ? intent : {...intent, jump: false};
}

export function missesInDarkness(policy, rollPercent, missPercent) {
  return policy.dark && rollPercent(100) < missPercent;
}
