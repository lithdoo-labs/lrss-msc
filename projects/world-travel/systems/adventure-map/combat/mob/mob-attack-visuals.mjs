import {canonicalJson} from '../../../../../../src/content/identity/canonical-json.mjs';
import {mobScatterTiming} from '../../../../../../src/presentation/projection/mob-scatter.mjs';
import {freezeDeep, list, requireMob} from './mob-contract.mjs';

// CMS079 Mob.wz attack1/info auxiliary metadata omitted by the original
// regional compiler. All original frame resources are already in its catalog.
export const attackVisualSources = freezeDeep([
  {templateId:'4230119', action:'attack1', rotatePeriod:200},
  {templateId:'4240000', action:'attack1', scatter:{effectType:2, delay:1000, start:150, duration:500,
    interval:90, count:25, x:105, y:130, fall:400, lt:[-250,-160], rb:[250,0], variants:[4,4,4]}},
]);

export function withAttackVisuals(plan, field) {
  if (field.mobAttackVisuals === undefined) return plan;
  const reviewed = attackVisualSources.filter(r => plan.templates.some(t => t.templateId === r.templateId));
  const rows = list(field.mobAttackVisuals, reviewed.length);
  requireMob(reviewed.length && canonicalJson(reviewed) === canonicalJson(rows), 'unreviewed mob attack visual');
  const mobAttackVisuals = {};
  for (const r of reviewed) {
    const template = plan.templates.find(t => t.templateId === r.templateId);
    const attack = template.ordinaryAttacks.find(a => a.action === r.action);
    requireMob(template.artworkId === r.templateId && attack, 'mob attack visual lacks source');
    if (r.scatter) {
      const frames = attack.clips.effect?.frames;
      requireMob(attack.sourceType === 0 && attack.effectStartAgeMs === 0 && attack.attackAfterMs === 600 &&
        attack.bodyExitAgeMs === 1200 && frames?.length === 12 &&
        frames.every((f,i) => f.durationMs === 100 && f.resource.key === 'mob/4240000/attack1/effect/' + i),
        'mob scatter source mismatch');
      mobAttackVisuals[r.templateId] = {...r, ...mobScatterTiming(r.scatter, frames)};
    } else {
      const frames = attack.clips.ball?.frames;
      requireMob(attack.sourceType === 2 && attack.attackAfterMs === 500 && frames?.length === 1 &&
        frames[0].width === 31 && frames[0].height === 30 && frames[0].origin[0] === 15 &&
        frames[0].origin[1] === 15 && frames[0].resource.key === 'mob/4230119/attack1/ball/0',
        'mob rotation source mismatch');
      mobAttackVisuals[r.templateId] = r;
    }
  }
  return {...plan, mobAttackVisuals};
}
