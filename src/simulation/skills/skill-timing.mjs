export const THROW_INTERVAL_MS = 120;
export const THROW_LINE_PX = 30;

// GMS062 0079D11C. Keep the feedback clock in step with each muzzle.
export function lineIntervalMs(id) {
  return id === '5210000' ? 240 : THROW_INTERVAL_MS;
}

// Savage Blow resolves once. Its six lines appear in order above the first hit.
export const SAVAGE_BLOW = Object.freeze({id:'4201005', lineStepMs:120, lineStepPx:30});

// Each target has its own sequence. Targets at the cap share one deadline.
export function impactOffset(targetIndex, lineIndex, {targetStepMs, targetCapMs, lineStepMs}) {
  return Math.min(targetIndex * targetStepMs, targetCapMs) + lineIndex * lineStepMs;
}

// A held key alone cannot arm repetition on arrival or after a control reset.
export function repeatAttack(previous, pressed, held, eligible) {
  let button = held.includes(previous) && eligible(previous) ? previous : null;
  for (const key of pressed) if (held.includes(key) && eligible(key)) button = key;
  return button;
}
