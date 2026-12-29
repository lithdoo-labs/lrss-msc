export const RAY_START = 50;

// 007AB5C5 / 005D5850. Distances identify search strips, not exact
// contact points. Stable target order resolves ties within the first strip.
export function rayContact(x, y, facing, range, boxes, startX = RAY_START) {
  const left = facing === 'left';
  for (let start = startX; start < range; start += 20) {
    const end = Math.min(start + 20, range), height = Math.max(1, Math.trunc(start / 4));
    for (const box of boxes) {
      const near = left ? x - box.right : box.left - x;
      const far = left ? x - box.left : box.right - x;
      if (near < end && far > start && box.top < y + height && box.bottom > y - height)
        return {distance:start, box};
    }
  }
  return null;
}

export function rayDistance(x, y, facing, range, boxes) {
  return rayContact(x, y, facing, range, boxes)?.distance ?? Infinity;
}

// 005C5BBC: narrow reference strip, independent of the widening search.
// Move a disjoint edge just far enough to include one pixel of the body.
export function aimAxis(lo,hi,min,max) {
  if (hi <= min) hi = min + 1;
  if (lo >= max) lo = max - 1;
  return Math.trunc((Math.max(lo,min) + Math.min(hi,max))/2);
}

export function projectileAim(spec,origin,facing,boxes) {
  const x = origin.worldX, y = origin.worldY + spec.top;
  const box = rayContact(x,y,facing,spec.range,boxes,spec.start)?.box;
  if (!box) return null;
  const left = facing === 'left';
  const start = spec.start ?? RAY_START;
  return {box:{...box}, point:{
    x:aimAxis(x + (left ? -spec.range : start), x + (left ? -start : spec.range),box.left,box.right),
    y:aimAxis(y,y+1,box.top,box.bottom),
  }};
}
