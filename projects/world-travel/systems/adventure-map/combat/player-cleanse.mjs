// Match BB's West action on WT's per-slot simulation clocks. Mist impacts,
// banish and dispel are one-shot feedback. Self-stun belongs to the cast.
const delayMs = 1000;
const removable = new Set(['slow', 'stun', 'seal', 'poison', 'curse', 'darkness', 'weaken']);

function eligible(slot, advanceMs) {
  return slot && removable.has(slot.family) && slot.remainingMs > advanceMs &&
    slot.elapsedMs + advanceMs >= delayMs;
}

export function canCleanse(controls, advanceMs = 0) {
  return !!controls && !!(eligible(controls.slow, advanceMs) || eligible(controls.stun, advanceMs) ||
    eligible(controls.seal, advanceMs) || controls.playerEffects.some(slot => eligible(slot, advanceMs)));
}

// Resolve the press against the previous frame before movement and hit tests.
// The regular control phase still advances survivors and applies new hits once.
export function cleanseAtTick(prior, advanceMs) {
  const keep = slot => eligible(slot, advanceMs) ? null : slot;
  return {...prior, slow:keep(prior.slow), stun:keep(prior.stun), seal:keep(prior.seal),
    playerEffects:prior.playerEffects.filter(slot => !eligible(slot, advanceMs))};
}
