import { isDeeplyFrozen } from './mob-contract.mjs';

/** Summons own their spawn placement. Authored placements are indexed once per immutable map. */
const indices=new WeakMap();

export function mobPlacement(plan,mob) {
  if (mob.summon) return mob.summon.placement;
  let byId=indices.get(plan);
  if (!byId) {
    byId=new Map(plan.placements.map(p=>[p.placementId,p]));
    indices.set(plan,byId);
  }
  return byId.get(mob.placementId);
}

// Cache only the authored identities, never the mutable population. A plan
// can be revisited with another generation, so bound it to one index per plan.
const orderedSlots = new WeakMap();
export function authoredSlots(plan, generation, mobs) {
  if (!isDeeplyFrozen(plan) || mobs.length !== plan.placements.length) return null;
  let index = orderedSlots.get(plan);
  if (!index || index.generation !== generation) {
    const slots = new Map();
    for (let i = 0; i < plan.placements.length; i++) {
      slots.set(`mob:${plan.mapId}:${generation}:${plan.placements[i].placementId}`, i);
    }
    if (slots.size !== plan.placements.length) return null;
    index = Object.freeze({generation, get:id => slots.get(id)});
    orderedSlots.set(plan, index);
  }
  for (let i = 0; i < mobs.length; i++) {
    const m = mobs[i];
    if (m?.placementId !== plan.placements[i].placementId || index.get(m.instanceId) !== i ||
        m.summon || m.summonPlacement) return null;
  }
  return index;
}

export function combatTargetSlots({plan, instanceGeneration, mobs}) {
  const ordered = authoredSlots(plan, instanceGeneration, mobs);
  if (ordered) return ordered;
  const slots = new Map();
  for (let i = 0; i < mobs.length; i++) slots.set(mobs[i].instanceId, i);
  return slots;
}
