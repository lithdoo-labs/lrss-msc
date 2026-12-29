import {isUndead} from './undead.mjs';

export const HEAL = '2301002';

// The caster always occupies a slot, including at full HP. Reserve friendly
// slots before selecting monsters. Both games currently have one local player.
export function healTargets(level, allyCount = 1) {
  const {lt, rb, mobCount, hp} = level;
  const area = {lt:lt.map(n=>Math.trunc(n*3/5)), rb:rb.map(n=>Math.trunc(n*3/5))};
  return {area, maxTargets:Math.max(0, mobCount - allyCount),
    heal:{lt, rb, recipients:mobCount, hpPercent:hp}};
}

export function canHitWithSpell(id, templateId) {
  return id !== HEAL || isUndead(templateId);
}
