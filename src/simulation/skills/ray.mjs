// Distance to the first visible edge along a horizontal ray. Equal hits keep source order.
export function rayDistance(x, y, facing, range, boxes) {
  let nearest = Infinity;
  for (const {left, right, top, bottom} of boxes) {
    if (y < top || y > bottom || (facing === 'left' ? left > x : right < x)) continue;
    const distance = Math.max(0, left - x, x - right);
    if (distance <= range) nearest = Math.min(nearest, distance);
  }
  return nearest;
}
