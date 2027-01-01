import {requireMob} from './mob-contract.mjs';
import {deepCatalogStamp} from './deep-map-stamps.mjs';

// Mob.wz/4230201.img/attack1/info has desease=125, level=1. M10 publishes
// the same level's affected clip for an active skill. The passive effect uses
// neither that caster, its range nor its cooldown. Old packages lack this gate.
export async function withOrdinaryPoison(plan, field, content, signal, verifiedRecord) {
  if (field.mobPoison === undefined) return plan;
  requireMob(field.mobPoison === '125/1', 'unsupported ordinary poison');
  const source = plan.templates.find(t => t.templateId === '4230201');
  const attack = source?.ordinaryAttacks.find(a => a.action === 'attack1');
  requireMob(attack?.sourceType === 0 && attack.releaseAgeMs === 600, 'missing reviewed poison attack');
  const {value} = await content.record('adventure', 'struct.AdventureMobSkillPlan', 'm10.deep-combat', {signal});
  const catalog = await verifiedRecord(value, deepCatalogStamp);
  requireMob(catalog.baseSkillStamp === plan.skillContentStamp && catalog.ordinaryContentStamp === plan.ordinaryContentStamp,
    'foreign ordinary poison catalog');
  const skill = catalog.templates.find(t => t.templateId === '8170000')?.bindings
    .find(b => b.skillId === 125 && b.level === 1 && b.family === 'poison');
  requireMob(skill?.clips.affected, 'missing poison effect');
  const {skillId, level, family, durationMs, probabilityPercent, clips: {affected}} = skill;
  const ordinaryPoison = {skillId, level, family, durationMs, probabilityPercent, clips: {affected}};
  const images = new Map(plan.preparedImages.map(frame => [frame.namespace + '/' + frame.key, frame]));
  for (const {resource, width, height} of affected.frames) {
    const key = resource.namespace + '/' + resource.key;
    const prior = images.get(key);
    requireMob(!prior || (prior.width === width && prior.height === height && prior.contentVersion === resource.contentVersion),
      'conflicting poison resource');
    images.set(key, {...resource, width, height});
  }
  return {...plan, ordinaryPoison, preparedImages: [...images.values()]};
}

// The incoming arbiter has already authenticated the winning hit. A contact,
// MISS, protected tick or unselected candidate must consume no status draw.
export function ordinaryPoisonRelease(runtime, outcome) {
  if (outcome?.sourceKind !== 'ordinary' || outcome.kind !== 'damage' || !(outcome.amount > 0) ||
      outcome.action !== 'attack1') return;
  const binding = runtime.plan.ordinaryPoison;
  if (!binding) return;
  const mob = runtime.mobs.find(m => m.instanceId === outcome.sourceInstanceId);
  if (mob?.templateId !== '4230201' || mob.placementId !== outcome.sourcePlacementId ||
      mob.ordinaryAttack?.serial !== outcome.castSerial || !mob.ordinaryAttack?.releaseResolved) return;
  return {binding, templateId: mob.templateId, instanceId: mob.instanceId, serial: outcome.castSerial};
}
