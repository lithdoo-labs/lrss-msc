// 007B3C0F / 008044EB. A release-to-cast hold owns the skill button, but
// does not lock walking. A sustained volley or an actual attack still does.
export function mobileCast(state) {
  return !!state?.magnet || state?.activeCast?.chargeMs !== undefined;
}

export function heldAge(state, nowMs) {
  const cast = state?.activeCast;
  if (cast?.chargeMs !== undefined) return cast.chargeAgeMs ?? cast.chargeMs;
  if (state?.magnet) return state.magnet.ageMs ?? state.magnet.elapsedMs;
  const start = state?.grenadeAt ?? state?.chargeStartedAt;
  return start === undefined ? null : Math.max(0,nowMs-start);
}

// The equipped dash redirects to a 1 ms walk frame. After that one-shot,
// allow normal locomotion and the 5 s combat standby timer (007BB368).
export function heldAction(state, nowMs, locomotion, ordinary, aboard) {
  const age = heldAge(state,nowMs);
  if (age === null) return null;
  if (aboard || locomotion !== 'stand') return ordinary;
  if (age < 1) return 'dash';
  return age < 5000 ? 'alert' : ordinary;
}
