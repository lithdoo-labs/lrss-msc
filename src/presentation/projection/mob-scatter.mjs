import {particleClip} from '../../simulation/skills/skill-particles.mjs';

// The two source clocks share a parent delay. Quantize the observation only,
// never the births. Late paints must still show the original age of each wave.
function scatter(spec, frames) {
  const {delay, start, duration, interval, count, lt, rb, x, y, fall, variants} = spec;
  if (![delay, start, duration, interval, count, x, y, fall, ...lt, ...rb].every(Number.isSafeInteger) ||
      delay < 0 || start < 0 || duration < start || interval <= 0 || count <= 0 || fall <= 0 ||
      lt.length !== 2 || rb.length !== 2 || rb[0] <= lt[0] || rb[1] <= lt[1] ||
      count * (1 + Math.floor((duration - start) / interval)) > 256 ||
      !variants.length || !variants.every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new TypeError('Invalid mob scatter window');
  }
  let first = 0, longest = 0;
  const spans = variants.map(size => {
    const end = first + size;
    const span = {first, end};
    let ms = 0;
    for (; first < end; first++) {
      const age = frames[first]?.durationMs;
      if (!Number.isSafeInteger(age) || age < 1) throw new TypeError('Invalid mob scatter frame');
      ms += age;
    }
    longest = Math.max(longest, ms);
    return span;
  });
  if (first !== frames.length) throw new TypeError('Unbound mob scatter frame');
  const waves = [];
  for (let time = start; time <= duration; time += interval) {
    waves.push({at:delay + time, left:lt[0], top:lt[1], w:rb[0]-lt[0], h:rb[1]-lt[1]});
  }
  return {waves, count, variants:spans, longest};
}

export function mobScatterTiming(spec, frames) {
  const {waves, longest} = scatter(spec, frames);
  return {startMs:waves[0].at, endMs:waves.at(-1).at + longest};
}

// One retained surface per cast. The renderer mirrors the complete field
// around the source's locked origin, including the frame origins and drift.
export function mobScatterClip(clip, spec, serial) {
  const plan = scatter(spec, clip.frames);
  const {x, y, fall} = spec;
  // 0043093c samples Y, X and the variant before adjusting that particle's
  // fall time and vertical travel. Only the two reviewed type-2 effects use
  // these parameters. Never perturb the action clock or combat RNG.
  const travel = x===105 && y===130 && fall===400 ? sample=>({
    driftY:y + Math.trunc((20-sample(41))*x/y), travelMs:fall+sample(300)-150,
    // 00430b72..00430be8. Both 079 effects omit the layer alpha override.
    alpha:128+sample(64),
  }) : undefined;
  const result = particleClip(clip, plan, serial, travel);
  return {...result, particles:{...result.particles, motion:{dx:clip.sourceFacing === 'left' ? -x : x, dy:y, durationMs:fall}}};
}
