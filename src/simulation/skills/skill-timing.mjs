import {resolveSimulationTiming} from '../timing/simulation-timing.mjs';

export const THROW_INTERVAL_MS = 120;
export const THROW_LINE_PX = 30;

// GMS062 0079D11C. Keep the feedback clock in step with each muzzle.
export function lineIntervalMs(id) {
  if (id === '5210000') return 240;
  return id === '3111006' ? 60 : THROW_INTERVAL_MS;
}

export const lineInterval = lineIntervalMs;

export function quantizeImpactDelay(delayMs, timing) {
  const {fixedStepMs} = resolveSimulationTiming(timing);
  return Math.ceil(delayMs / fixedStepMs) * fixedStepMs;
}

// Hero and Paladin use the same stagger and cap.
export function warriorImpactDelay(index, timing) {
  return quantizeImpactDelay(Math.min(280, 70 * index), timing);
}

// Savage Blow resolves once. Its six lines appear in order above the first hit.
export const SAVAGE_BLOW = Object.freeze({id:'4201005', lineStepMs:120, lineStepPx:30});

// Each target has its own sequence. Targets at the cap share one deadline.
export function impactOffset(targetIndex, lineIndex, {targetStepMs, targetCapMs, lineStepMs}) {
  return Math.min(targetIndex * targetStepMs, targetCapMs) + lineIndex * lineStepMs;
}

// 062 007ABE3F and 0067CF23. A single hit per target, with staggered visuals only.
export function bishopImpactDelay(id, targetIndex = 0) {
  return id === '2311004' || id === '2301002' || id === '2321003' ? targetIndex * 50 : 0;
}

// A held key alone cannot arm repetition on arrival or after a control reset.
export function repeatAttack(previous, pressed, held, eligible) {
  let button = held.includes(previous) && eligible(previous) ? previous : null;
  for (const key of pressed) if (held.includes(key) && eligible(key)) button = key;
  return button;
}
