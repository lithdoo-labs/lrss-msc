import { footholdYAtX } from '../movement/foothold-collision-plan.mjs';

// A level probe checks support at both ends of each propagation step.
export function waveReach(segments, x, y, direction) {
  const supported = (at,sign) => segments.some(segment => {
    if (segment.x1 >= segment.x2) return false;
    const height = footholdYAtX(segment,at);
    const distance = (height-y)*sign;
    return height !== null && distance >= 0 && distance < 30;
  });
  let steps = 0;
  for (;steps < 5;steps++) {
    const next = x + direction*55;
    if (!supported(next,1) && !supported(x,-1)) break;
    x = next;
  }
  return steps ? steps*55+30 : 0;
}
