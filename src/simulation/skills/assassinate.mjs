import {assaultLanding} from './ground-motion.mjs';

// CMS079 422.img. Two releases under one attack serial. See chief-bandit-assassinate-research.md.
export const ASSASSINATE = '4221001';
export const ASSASSINATE_FINISH = 'finish' + ASSASSINATE;
export const FINISH_ACTION = 'assassinationS';

// GMS062 007A867A adds 80, 240, 80 to a running clock. The second release starts a new clock.
export const STRIKE_LEAD_MS = 80;
const displayOffsets = [0, 240, 320];
export const assassinateLineDelay = line => displayOffsets[line];

export function finishDue(cast, finisher, delta) {
  return !!finisher && cast.elapsedMs < finisher.atMs && cast.elapsedMs + delta >= finisher.atMs;
}

// Both hosts supply the original receiver's current eligibility, before any displacement.
// A failed follow-up never vetoes the opening swings or seeks another target.
export function finishLanding(movement, field, facing, finisher, inRange, limit) {
  if (!inRange) return null;
  return assaultLanding({...movement, facing}, field, finisher.distance, limit);
}

// Keep the original attack clock and give the second pose its own local time.
export function finishBody(body, finisher) {
  return {...body, offsetMs:finisher.atMs, durationMs:finisher.atMs + finisher.durationMs};
}
