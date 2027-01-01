import {requireMob} from './mob-contract.mjs';

// Matches the source fields and three non-body clips of M11.3 / 3000002.
export const areaBuffStamp = 'sha256:aba192eb6d7e25f27bb02c27ce732516e22b0a7a8401b70aea433b1e419037fc';
export const areaBuffMaps = Object.freeze(['200030000','200070000']);

export async function withAreaBuff(plan, field, digest) {
  if (field.mobAreaBuff === undefined) return plan;
  const row = structuredClone(field.mobAreaBuff);
  requireMob(areaBuffMaps.includes(plan.mapId) && await digest(row) === areaBuffStamp,
    'unreviewed butterfly buff');
  const template = plan.templates.find(t => t.templateId === '3000002');
  const seal = template?.skillBindings[0];
  requireMob(template?.skillBindings.length === 1 && Number(seal.sourceIndex) === 1 &&
    seal.skillId === 120 && seal.level === 1 && seal.family === 'seal' && seal.action === 'skill1' &&
    seal.bodyDurationMs === 900, 'missing reviewed butterfly body');
  const {sourceFields,clips} = row;
  const binding = {skillId:111,level:1,family:'areaBuff',sourceIndex:0,action:seal.action,
    sourceEffectAfter:0,releaseAgeMs:plan.ordinaryPolicy.tickMs,bodyExitAgeMs:seal.bodyExitAgeMs,bodyDurationMs:seal.bodyDurationMs,
    cooldownMs:sourceFields.interval*1000,durationMs:sourceFields.time*1000,sourceFields,
    probabilityPercent:100,clips:{body:seal.clips.body,...clips}};
  const images = new Map(plan.preparedImages.map(f => [f.namespace+'/'+f.key,f]));
  const skills = new Map(template.skillResources.map(f => [f.namespace+'/'+f.key,f]));
  for (const clip of Object.values(clips)) for (const {resource,width,height} of clip.frames) {
    const key = resource.namespace+'/'+resource.key, old = images.get(key);
    requireMob(!old || (old.contentVersion === resource.contentVersion && old.width === width && old.height === height),
      'conflicting butterfly buff frame');
    const descriptor = {...resource,width,height};
    images.set(key,descriptor);
    skills.set(key,descriptor);
  }
  const upgraded = {...template,skillBindings:[binding,seal],skillResources:[...skills.values()]};
  return {...plan,templates:plan.templates.map(t => t===template ? upgraded : t),preparedImages:[...images.values()]};
}
