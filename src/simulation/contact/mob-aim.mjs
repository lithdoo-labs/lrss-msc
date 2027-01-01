// GMS062 005cb531, 005cbe9b and 005cdf7c. The target frame, not the
// player's feet, determines admission and the point chosen at cast start.
export function mobAttackOrigin(source, facing, [sx,sy]) {
  return {worldX:source.worldX + (facing === 'left' ? sx : -sx),worldY:source.worldY + sy};
}

const midpoint = (a,b) => Math.trunc((a+b)/2);
function nearX(target, sign) {
  const center = midpoint(target.left,target.right);
  return sign > 0 ? Math.min(target.left+10,center) : Math.max(target.right-10,center);
}

export function mobAttackReaches(type, source, facing, sp, radius, target) {
  const {worldX:x,worldY:y} = mobAttackOrigin(source,facing,sp);
  const forward = facing === 'left' ? -1 : 1;
  const sign = forward * Math.sign(radius);
  const range = Math.abs(radius);
  for (let d=0;d<range;d+=20) {
    const a = x+sign*d, b = x+sign*Math.min(d+20,range);
    const height = Math.trunc(d/4);
    if (target.left >= Math.max(a,b) || target.right <= Math.min(a,b) ||
        target.top >= y+height+1 || target.bottom <= y-height) continue;
    // Only type 1 queues a delayed hit against the selected target.
    if (type === 2) return true;
    const aimY = Math.max(target.top,Math.min(y,target.bottom));
    return Math.hypot(nearX(target,forward)-x,aimY-y) <= range+10;
  }
  return false;
}

export function lockMobProjectile(source, facing, sp, target, priorFacing = facing) {
  const origin = mobAttackOrigin(source,facing,sp);
  const sign = facing === 'left' ? -1 : 1;
  // 005cb531 keeps the original facing in -0x54 when the opposite
  // attack strip wins. Only the emission point follows the new facing.
  const dx = nearX(target,priorFacing === 'left' ? -1 : 1)-origin.worldX;
  if (sign*dx < 1) return {origin,direction:{x:sign,y:0}};
  const aimY = origin.worldY < target.top+10 ? target.top+10
    : origin.worldY > target.bottom-10 ? target.bottom-10 : midpoint(target.top,target.bottom);
  let dy = aimY-origin.worldY;
  // 005ce2eb..33c tests the absolute INTEGER quotient before applying
  // the slope from 008ecb60. A slope of 0.9 therefore passes unchanged.
  const slope = .6;
  if (Math.abs(Math.trunc(dy/dx)) > slope)
    dy = Math.trunc(origin.worldY+Math.sign(dy)*Math.abs(dx)*slope)-origin.worldY;
  const distance = Math.hypot(dx,dy);
  return {origin,direction:{x:dx/distance,y:dy/distance}};
}

// 005ce36d..005ce3df converts the two absolute destination coordinates
// separately. Truncating just the displacement is different across zero.
// Keep the nominal radius for the flight clock and the original aim for saves.
export function mobProjectileVector({origin,direction}, radius) {
  return {
    x: Math.trunc(origin.worldX + direction.x * radius) - origin.worldX,
    y: Math.trunc(origin.worldY + direction.y * radius) - origin.worldY,
  };
}

export function mobProjectilePosition(origin, vector, progress) {
  return {worldX:origin.worldX + vector.x * progress, worldY:origin.worldY + vector.y * progress};
}
