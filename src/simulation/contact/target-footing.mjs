// 062 005c775e tests the foothold (+110), not the separate rope/ladder
// slot. Use only the movement sample that supplied the target rectangle.
export function targetFooting(movement, point) {
  if (!Number.isFinite(point?.worldX) || !Number.isFinite(point.worldY) ||
      (movement?.medium !== 'land' && movement?.medium !== 'water') ||
      movement.worldX !== point.worldX || movement.worldY !== point.worldY) return null;
  const {mode, grounded, contact, ropeContact:rope} = movement;
  if (rope != null) {
    if (mode === 'climb' && grounded === false && contact === null &&
        Number.isSafeInteger(rope.ropeId) && rope.x === point.worldX &&
        rope.y1 <= point.worldY && point.worldY <= rope.y2) return false;
    return null;
  }
  if (grounded === true && Number.isSafeInteger(contact?.footholdId) &&
      mode !== 'climb' && mode !== 'swim' && mode !== 'jump' && mode !== 'fall') return true;
  if (grounded === false && contact === null && (movement.medium === 'water'
      ? mode === 'swim' : mode === 'jump' || mode === 'fall')) return false;
  return null;
}
