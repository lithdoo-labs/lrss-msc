import assert from 'node:assert/strict';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {worldRanks} from '../systems/boss-map/runtime.mjs';

export function addSkills(field, compiled) {
  const {set, effects} = structuredClone(compiled);
  field.equipment = compiled.equipment;
  field.skillSet = set;
  field.root.children.push(...effects);
  const ranks = worldRanks(field, {...field.player, platform: field.player.zM});
  for (const node of field.root.children) node.attrs['stack-rank'] = ranks[node.key];
  const checked = validateFieldTree(field.root);
  assert.ok(checked.ok, field.mapId + ': ' + checked.detail);
  return field;
}
