import assert from 'node:assert/strict';

// Sequence encounters regenerate before hits. A skill can then heal survivors.
// Cap overkill against the HP available at impact, even on a five-second tick.
export function hitTotals(hp, mob, time, dealt) {
  const age = time - mob.spawnedAt;
  const regen = hp && age > 0 && age % 5000 === 0 ? Math.min(mob.maxHP - hp, mob.recovery) : 0;
  const damage = Math.min(hp + regen, dealt);
  const skill = mob.hp - (hp + regen - damage);
  assert.ok(skill >= 0 && (mob.hp || !skill), 'Unexpected HP change at ' + time);
  return {damage, healing: regen + skill};
}
