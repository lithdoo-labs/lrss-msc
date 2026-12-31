import {advanceOnGround} from './ground-motion.mjs';

// OpenMS skill-rush reference. Accumulate the original 30 ms quanta inside the 20 ms host.
export function startRush(request) {
  const stride = Math.trunc(request.range / 8) * (request.facing === 'left' ? -1 : 1);
  return {stride, ageMs: 0, carryMs: 0};
}

export function stepRush(movement, motion, deltaMs, segments) {
  // Backspin Blow and Screw Punch use authored increments, not Rush's decay.
  if (motion.steps) {
    let carryMs = motion.carryMs + deltaMs, cursor = 0;
    while (carryMs >= 30 && cursor < motion.steps.length) {
      const dx = motion.steps[cursor++];
      const next = advanceOnGround(movement,segments,dx,Math.max(5,Math.abs(dx)/2),true);
      if (!next) return {movement,rush:null};
      movement = next;
      carryMs -= 30;
    }
    return {movement,rush:cursor === motion.steps.length ? null : {steps:motion.steps.slice(cursor),carryMs}};
  }
  let {stride, ageMs, carryMs} = motion;
  carryMs += deltaMs;
  while (carryMs >= 30 && ageMs < 270) {
    const decaying = ageMs >= 90;
    if (decaying) stride = Math.trunc(stride * 0.8);
    const tolerance = decaying ? Math.abs(stride) : Math.max(30, Math.abs(stride));
    const next = advanceOnGround(movement, segments, stride, tolerance);
    if (!next) return {movement, rush: null};
    movement = next;
    carryMs -= 30;
    ageMs += 30;
  }
  return {movement, rush: ageMs >= 270 ? null : {stride, ageMs, carryMs}};
}
