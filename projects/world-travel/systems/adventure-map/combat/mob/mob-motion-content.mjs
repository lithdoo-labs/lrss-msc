import {mobMotionStamps, mobFirstAttackIds} from './mob-motion-stamps.mjs';
import {withProactivePolicy} from './mob-ordinary-attack-policy.mjs';
import {list, requireMob, uniqueBy} from './mob-contract.mjs';
import {validateMobAppearance} from '../../../../../../src/presentation/components/ms-mob/src/validate.mjs';
import {ordinaryBodyAppearance} from './mob-ordinary-attack-plan.mjs';
import {renderActions} from '../../presentation/mob-images.mjs';

// 079 info/firstAttack is local to the template, even for linked artwork.
export async function withMobMotion(plan, field, digest) {
  if (field.mobMotion === undefined && field.mobFirstAttack === undefined) return plan;
  const expected = mobFirstAttackIds.filter(id => plan.templates.some(t => t.templateId === id));
  const firstAttack = field.mobFirstAttack === undefined ? [] : [...list(field.mobFirstAttack, mobFirstAttackIds.length)];
  requireMob(expected.length === firstAttack.length && expected.every((id, i) => firstAttack[i] === id),
    'unreviewed firstAttack templates');
  const rows = field.mobMotion === undefined ? [] : structuredClone(list(field.mobMotion, plan.templates.length));
  const byId = uniqueBy(rows, 'templateId');
  const required = Object.keys(mobMotionStamps).filter(k => plan.templates.some(t => k.startsWith(t.templateId + '/')));
  requireMob(required.length === rows.length && (rows.length || firstAttack.length), 'incomplete Mob motion content');
  const images = new Map(plan.preparedImages.map(f => [f.namespace + '/' + f.key, f]));
  for (const row of rows) {
    const stamp = mobMotionStamps[row.templateId + '/' + row.action];
    requireMob(stamp && await digest(row) === stamp && plan.templates.some(t => t.templateId === row.templateId),
      'unreviewed Mob motion content');
    for (const {resource, width, height} of row.clip.frames) {
      const key = resource.namespace + '/' + resource.key;
      const prior = images.get(key);
      requireMob(!prior || (prior.contentVersion === resource.contentVersion && prior.width === width && prior.height === height),
        'conflicting Mob motion resource');
      images.set(key, {...resource, width, height});
    }
  }
  const templates = plan.templates.map(template => {
    const row = byId.get(template.templateId);
    const adopted = firstAttack.includes(template.templateId) ? {...template, firstAttack: true} : template;
    if (!row) return adopted;
    const {action, clip, contact, alpha} = row;
    const actions = {...template.actions, [action]: clip};
    // M11 skill permissions are issued for the shared render references.
    // Keep the authored keys in the simulation for frame and contact checks.
    const visible = renderActions({...template, actions});
    validateMobAppearance({mirroring: template.mirroring,
      actions: Object.fromEntries(Object.entries(visible).map(([k, a]) => [k, ordinaryBodyAppearance(a)]))},
    {ordinary: true, skillTemplate: template.templateId});
    return {...adopted, actions,
      contact: {...template.contact, actions: {...template.contact.actions, [action]: contact}},
      attack: {...template.attack, alpha: {...template.attack.alpha, [action]: alpha}}};
  });
  const next = {...plan, templates, preparedImages: [...images.values()]};
  if (firstAttack.length) next.ordinaryPolicy = withProactivePolicy(plan.ordinaryPolicy);
  if (rows.some(row => row.action === 'jump')) {
    // The source version alone does not authenticate the physics values.
    const physics = {jumpSpeed:555, gravityAcc:2000, fallSpeed:670, walkSpeed:125};
    requireMob(Object.keys(physics).every(k => field.movementConfig[k] === physics[k]),
      'unreviewed Mob jump physics');
    next.mobJump = {...physics, patrolPeriodTicks:100, patrolDrawCount:5, policyVersion:2};
  }
  return next;
}
