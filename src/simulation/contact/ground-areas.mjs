import {mobFootholdOrder} from './mob-foothold-order.mjs';

// GMS062 005cb531 accepts type 3/4 when now - last successful start > 2499.
// 005cdf7c records that start only after resolving a real column.
export const groundAreaCooldownMs = 2500;

/** Preserve holes in the WZ grid until the no-replacement draw is complete.
 * Ground candidates are sampled at the caster's foot, in world coordinates.
 * The default orientation matches the original fixed altar convention. */
export function groundColumns(segments, x, y, {start, areaCount, lt, rb}, direction = 1, support = 'nearest') {
  const width = rb[0] - lt[0];
  if (!(width > 0) || !Number.isSafeInteger(areaCount) || areaCount < 1 ||
      ![1, -1].includes(direction) || !['nearest','first'].includes(support)) throw new RangeError('invalid ground attack grid');
  // 005ce588 reads the head of the height list. BB Pianus Q14 and
  // pre-pursuit WT maps retain their nearest-floor contract.
  const floors = support === 'first' ? mobFootholdOrder(segments) : segments;
  return Array.from({length: areaCount}, (_, i) => {
    const worldX = x + direction * (width * (start + i) + Math.trunc(width/2));
    let nearest = null, distance = Infinity;
    for (const s of floors) {
      if (s.x1 >= s.x2 || s.x1 > worldX || s.x2 < worldX) continue;
      const height = s.y1 + Math.trunc((s.y2 - s.y1) * (worldX - s.x1) / (s.x2 - s.x1));
      const delta = Math.abs(height - y);
      if (delta <= 100 && delta < distance) {
        nearest = {worldX, worldY: height};
        if (support === 'first') break;
        distance = delta;
      }
    }
    return nearest;
  });
}

export function drawGroundAreas(columns, count, nextIndex) {
  if (!Number.isSafeInteger(count) || count < 1 || count > columns.length) throw new RangeError('invalid area count');
  const pool = columns.map((_,i)=>i), chosen = new Set();
  for (let i = 0; i < count; i++) {
    const index = nextIndex(pool.length);
    if (!Number.isSafeInteger(index) || index < 0 || index >= pool.length) throw new RangeError('invalid area draw');
    const [column] = pool.splice(index, 1);
    chosen.add(column);
  }
  // 005cb531 builds a bit mask. 005cdf7c visits set bits in grid order.
  return columns.filter((point,i)=>point && chosen.has(i));
}

// A warning may outlive the hit, or disappear before the impact. Release on
// the first crossed simulation boundary only, independently of the body clip.
export function groundAreaStep(age, stepMs, attackAfter, warningMs) {
  return {
    release: age - stepMs < attackAfter && age >= attackAfter,
    finished: age >= Math.max(attackAfter, warningMs),
  };
}

export function intersectsGroundAreas(areas, {lt, rb}, facing, player) {
  const left = facing === 'left' ? lt[0] : -rb[0];
  const right = facing === 'left' ? rb[0] : -lt[0];
  return areas.some(({worldX, worldY, rect}) => rect
    ? rect.left < player.right && rect.right > player.left && rect.top < player.bottom && rect.bottom > player.top
    : worldX + left < player.right && worldX + right > player.left &&
      worldY + lt[1] < player.bottom && worldY + rb[1] > player.top);
}
