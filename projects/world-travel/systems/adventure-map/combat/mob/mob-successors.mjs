import {requireMob} from './mob-contract.mjs';
import {assertAdoptedValue} from '../player/player-attack-policy.mjs';
import {withProactivePolicy} from './mob-ordinary-attack-policy.mjs';

const stamps = new Map([
  ['5100001', 'sha256:e0f0161f195ae18837314e44559802c22794d40d552d4063ad514da11cd203c8'],
  ['6130201', 'sha256:336bfa6af67f4dda858f85d6bf8ba30301045f5bf91e21053b18a6c6be8f5799'],
  ['7130102', 'sha256:2afa045ebf4ad25af62abf1805ed569fabf08734593a2595ba901b0383b65995'],
  ['8140555', 'sha256:ca10bfc5e5b78398097de5ab5c4dc252e9f5e0b5d90be76a4b6a3dafefb44456'],
]);

export async function withMobSuccessors(plan, field, contentStamp) {
  if (field.mobSuccessors === undefined) return plan;
  const templates = [...plan.templates], successors = {};
  const images = new Map(plan.preparedImages.map(image => [image.namespace + '/' + image.key, image]));
  const expected = new Set(plan.placements.map(p => p.templateId).filter(id => stamps.has(id)));
  requireMob(Array.isArray(field.mobSuccessors) && expected.size && field.mobSuccessors.length === expected.size,
    'invalid successor branches');
  for (const row of structuredClone(field.mobSuccessors)) {
    requireMob(expected.delete(row.parentId) && await contentStamp(row) === stamps.get(row.parentId),
      'unreviewed successor content');
    // The approved exit tick uses this exact die1 timeline. A map-specific
    // override must not silently move every successor's birth.
    const parent = plan.templates.find(t => t.templateId === row.parentId);
    const delays = parent?.actions.die1?.frames.map(f => f.durationMs);
    requireMob(delays?.length === row.deathDelaysMs.length && delays.every((v,i) => v === row.deathDelaysMs[i]),
      'successor death timeline mismatch');
    successors[row.parentId] = row.slots;
    for (const t of row.templates) {
      requireMob(!templates.some(other => other.templateId === t.templateId), 'duplicate successor template');
      templates.push(t);
    }
    for (const image of row.images) {
      const key = image.namespace + '/' + image.key, prior = images.get(key);
      requireMob(!prior || (prior.contentVersion === image.contentVersion && prior.width === image.width &&
        prior.height === image.height), 'conflicting successor resource');
      images.set(key, image);
    }
  }
  let records = plan.placements.length, alive = records;
  for (const placement of plan.placements) {
    const targets = successors[placement.templateId];
    if (!targets) continue;
    const water = targets.every(id => templates.find(t => t.templateId === id).motionKind === 'free');
    requireMob(placement.kind === (water ? 'stationary' : 'ground') && (!water || plan.mapEnvironment.swim === 1),
      'unreviewed successor placement');
    records += targets.length;
    alive += targets.length - 1;
  }
  requireMob(records <= 128 && alive <= 80 && templates.length <= 16, 'successor population exceeds capacity');
  return {...plan, successors, templates, preparedImages: [...images.values()],
    ...(successors['8140555'] ? {ordinaryPolicy:withProactivePolicy(plan.ordinaryPolicy)} : {})};
}

// Keep every reviewed slot, including equal template IDs. Placement order and
// free-motion RNG do not depend on which other parents died on the same tick.
function children(plan, parent, position) {
  const source = plan.placements.find(p => p.placementId === parent.placementId);
  const {worldX, worldY, supportId} = position;
  const ground = source?.kind === 'ground';
  const support = ground && plan.footholdCollisionPlan.segments.find(s => s.id === supportId);
  requireMob(source && (!ground || support), 'missing successor support');
  return plan.successors[parent.templateId].map((templateId, slot) => {
    const sourceOrder = 800000 + source.sourceOrder * 6 + slot;
    const placement = {
      placementId: parent.placementId + ':revive:' + slot, templateId, sourceOrder, worldX, worldY,
      ...(ground ? {
        kind: 'ground', routeId: parent.motion.routeId, supportId, facing: parent.motion.direction < 0 ? 'left' : 'right',
        depthAnchor: {source: 'authored', layer: support.layer, platform: support.platform, footholdId: supportId},
      } : {
        kind: 'free', facing: source.facing, depthAnchor: {...source.depthAnchor}, roamingBounds: {...plan.worldBounds},
        ...(plan.mobDisplay === 2 && {aerialPlane:true}),
        seed32: ((Number(plan.mapId) ^ Math.imul(sourceOrder, 0x9e3779b1)) >>> 0) || 1,
      }),
    };
    return {kind: 'successor', owner: parent.instanceId, slot, placement, bornMs: null};
  });
}

export function spawnSuccessors(runtime, retired, positionOf, createMob) {
  for (const parent of retired) {
    const entries = children(runtime.plan, parent, positionOf(runtime.plan, parent));
    for (const summon of entries) {
      const child = createMob(runtime.plan, runtime.instanceGeneration, summon.placement);
      child.summon = summon;
      runtime.mobs.push(child);
    }
  }
}

// Retired successors retain their identity in the local snapshot. A restored
// parent cannot silently lose a child, manufacture another slot or spawn twice.
export function validateSuccessors(plan, mobs, positionOf) {
  const expected = new Map();
  if (plan.successors) for (const parent of mobs) {
    if (!parent?.summon && parent?.combat?.life === 'retired' && Object.hasOwn(plan.successors, parent.templateId)) {
      for (const entry of children(plan, parent, positionOf(plan, parent))) expected.set(entry.placement.placementId, entry);
    }
  }
  for (const child of mobs) {
    if (child?.summon?.kind !== 'successor') continue;
    const entry = expected.get(child.placementId);
    requireMob(entry, 'unexpected successor slot');
    assertAdoptedValue(child.summon, entry);
    expected.delete(child.placementId);
  }
  requireMob(!expected.size, 'missing successor slot');
}

export function summonRoom(plan, mobs, living) {
  let records = mobs.length, alive = living;
  if (plan.successors) for (const mob of mobs) {
    if (mob.summon || mob.combat.life === 'retired') continue;
    const count = plan.successors[mob.templateId]?.length;
    if (!count) continue;
    records += count;
    alive += count - (mob.combat.life === 'alive' ? 1 : 0);
  }
  return Math.min(128 - records, 80 - alive);
}
