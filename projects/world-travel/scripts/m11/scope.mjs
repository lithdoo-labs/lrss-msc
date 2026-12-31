import assert from 'node:assert/strict';
import {m10FieldIds} from '../m10/scope.mjs';
import batches from './maps.json' with { type: 'json' };

export const manifestSha256 = '65335bb2a5dacc431c5a218456963162ce0db099b1c35b50bfcffdfa56e7cd4d';

// Entry in WorldMap alone is insufficient. Script-only, missing and waiting
// rooms are excluded even if a later extraction starts referencing them.
export const excluded = Object.freeze([
  '100000201', '101000003', '101000301', '104000004',
  '105040401', '105040402', '105050500', '193000000',
]);
const sizes = [11, 37, 93, 31, 42, 20];
export function validateBatches(input) {
  assert.deepEqual(Object.keys(input), sizes.map((_, i) => String(i + 1)));
  const seen = new Set(m10FieldIds);
  assert.equal(seen.size, 271);
  for (const [i, count] of sizes.entries()) {
    const batch = input[i + 1];
    assert.ok(Array.isArray(batch) && batch.length === count, 'Wrong size for M11.' + (i + 1));
    for (const id of batch) {
      assert.match(id, /^(?:(?:10[0-7]|110|120)\d{6}|910320000)$/u);
      assert.ok(!excluded.includes(id) && !seen.has(id), 'Excluded or duplicate map ' + id);
      seen.add(id);
    }
  }
  assert.equal(seen.size, 505);
}
validateBatches(batches);

export function installedBatch(keys) {
  const stage = sizes.findIndex((_,i)=>fieldIds(i+1).length+1===keys.length)+1;
  if (stage) verifyFieldKeys(keys,stage);
  else assert.ok(keys.length<=m10FieldIds.length+1, 'Incomplete Victoria batch');
  return stage;
}

export function victoriaMaps(stage) {
  return fieldIds(stage).slice(m10FieldIds.length);
}
export function fieldIds(stage = 0) {
  assert.ok(Number.isInteger(stage) && stage >= 0 && stage <= sizes.length, 'Unknown M11 batch');
  return [...m10FieldIds, ...Object.values(batches).slice(0, stage).flat()];
}

export function verifyFieldKeys(keys, stage = 0) {
  const ids = fieldIds(stage);
  const expected = new Set(['bootstrap', ...ids.map(id => 'map' + id)]);
  assert.equal(keys.length, new Set(keys).size, 'Duplicate FieldPlan');
  assert.deepEqual(new Set(keys), expected, 'FieldPlan scope differs from M11.' + stage);
  return {stage, maps: ids.length, pairs: ids.length * (ids.length + 1) / 2};
}
