// The key is the operation available in the current state, including the
// final North press which returns to normal without casting another skill.
export const brawlerRows = Object.freeze({
  normal:    Object.freeze({leftBumper:'5001001',rightBumper:'5101003',north:'5111005',east:'5001002'}),
  transform: Object.freeze({leftBumper:'5111006',rightBumper:'5121007',north:'5121003',east:'5101004'}),
  super:     Object.freeze({leftBumper:'5121005',rightBumper:'5121004',north:'cancel',east:'5121001'}),
});
export function validBrawlerRow(name, bindings) {
  const row = brawlerRows[name];
  if (!row || !bindings || row.north !== bindings.north || row.east !== bindings.east) return false;
  return (row.leftBumper === bindings.leftBumper && row.rightBumper === bindings.rightBumper) ||
    (row.leftBumper === bindings.rightBumper && row.rightBumper === bindings.leftBumper);
}
export const strikerRows = Object.freeze({
  normal: Object.freeze({leftBumper:'5101002',rightBumper:'5101003',north:'15100004',east:'15101003'}),
  energy: Object.freeze({leftBumper:'15101005',rightBumper:'5121002',north:'cancel',east:'15111007'}),
});
export const strikerLimits = Object.freeze({
  '5101002':3,'5101003':1,'15101003':3,'15101005':3,'5121002':6,'15111007':6,
});
export const uppercutTimes = Object.freeze([420,780]);
export const dragonTimes = Object.freeze([840,960,1080]);

export function punchVariant(id, nodeIndex, targetIndex, serial) {
  if (id === '5101003' || id === '5121001') return nodeIndex;
  if (id === '5101004' || id === '15101003') return targetIndex * 2 + serial % 2;
}
