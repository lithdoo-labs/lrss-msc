import {list,record,requireMob} from './mob-contract.mjs';

// Mob.wz/info/removeAfter, in seconds. These are all authored placements;
// summoned and successor generations do not inherit a map-entry deadline.
const seconds = new Map([
  ['4090000',360], ['9300101',1200], ['9410051',1200],
  ['5090000',1800], ['6090001',1800], ['6090003',1800],
  ['9500200',1800], ['9500201',1800], ['9500202',1800], ['9500203',1800], ['9500204',1800],
]);

export function removalRows(ids) {
  return [...ids].filter(id=>seconds.has(id)).sort()
    .map(templateId=>({templateId,removeAfter:seconds.get(templateId)}));
}

export function withMobRemoval(plan,field) {
  if (field.mobRemoval === undefined) return plan;
  const rows = removalRows(plan.templates.map(t=>t.templateId));
  requireMob(rows.length && list(field.mobRemoval,seconds.size).length===rows.length,'invalid timed mob list');
  rows.forEach(({templateId,removeAfter},i)=>{
    const row = record(field.mobRemoval[i],['templateId','removeAfter']);
    requireMob(row.templateId===templateId && row.removeAfter===removeAfter,'unreviewed mob removal time');
  });
  return {...plan,templates:plan.templates.map(t=>{
    const time = seconds.get(t.templateId);
    if (!time) return t;
    requireMob(t.diagnostics.includes('remove-after-disabled') && !plan.successors?.[t.templateId] &&
      plan.placements.some(p=>p.templateId===t.templateId),'invalid timed mob source');
    return {...t,removeAfterMs:time*1000,diagnostics:t.diagnostics.filter(d=>d!=='remove-after-disabled')};
  })};
}
