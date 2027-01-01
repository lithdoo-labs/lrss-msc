import {freezeDeep, list, requireMob} from './mob-contract.mjs';
import {targetFooting} from '../../../../../../src/simulation/contact/target-footing.mjs';
export {targetFooting};

// CMS079 attack1/info, type=0 and jumpAttack=1. Columns are artwork ID,
// attackAfter, lt.x, lt.y, rb.x, rb.y. Include the two reviewed death branches.
export const groundAttackSources = freezeDeep({
  '4130103':['4130103',1125,-250,-150,250,0],
  '5130104':['5130104',900,-161,-58,50,0],
  '5140000':['5140000',900,-161,-58,50,0],
  '6130101':['6130101',1050,-250,-150,250,0],
  '6300000':['6300000',690,-190,-97,50,0],
  '6300001':['6300000',690,-190,-97,50,0],
  '6300002':['6300000',690,-190,-97,50,0],
  '6300005':['6300005',1050,-250,-150,250,0],
  '6300100':['6300100',420,-250,-134,74,0],
  '6400100':['6400100',420,-250,-134,74,0],
  '7130102':['7130102',690,-330,-97,50,0],
});

export function groundAttackIds(templates) {
  return templates.map(t => t.templateId).filter(id => Object.hasOwn(groundAttackSources,id)).sort();
}

export function withGroundAttacks(plan, field) {
  if (field.mobGroundAttacks === undefined) return plan;
  const ids = groundAttackIds(plan.templates);
  const supplied = list(field.mobGroundAttacks, ids.length);
  requireMob(ids.length && supplied.length === ids.length && ids.every((id,i) => id === supplied[i]),
    'unreviewed ground attack selection');
  for (const id of ids) {
    const t = plan.templates.find(t => t.templateId === id);
    const a = t.ordinaryAttacks.find(a => a.action === 'attack1');
    const [art,delay,x1,y1,x2,y2] = groundAttackSources[id];
    requireMob(t.artworkId === art && a?.sourceType === 0 && a.attackAfterMs === delay &&
      a.geometry.kind === 'rectangle' && a.geometry.lt[0] === x1 && a.geometry.lt[1] === y1 &&
      a.geometry.rb[0] === x2 && a.geometry.rb[1] === y2, 'ground attack differs from source');
  }
  return {...plan,mobGroundAttacks:ids};
}

export function evadesGroundAttack(plan, templateId, attack, movement, point) {
  return attack.sourceType === 0 && attack.action === 'attack1' &&
    plan.mobGroundAttacks?.includes(templateId) === true && targetFooting(movement,point) === false;
}
