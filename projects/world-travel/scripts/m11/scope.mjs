import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {corridorFieldIds} from '../m10/scope.mjs';
import batches from './maps.json' with { type: 'json' };

export const manifestSha256 = '65335bb2a5dacc431c5a218456963162ce0db099b1c35b50bfcffdfa56e7cd4d';

// Entry in WorldMap alone is insufficient. Script-only, missing and waiting
// rooms are excluded even if a later extraction starts referencing them.
export const excluded = Object.freeze([
  '100000201', '101000003', '101000301', '104000004',
  '105040401', '105040402', '105050500', '193000000',
]);
// Regions organize the source import. They never select a product version.
export function validateBatches(input) {
  const seen = new Set(corridorFieldIds);
  assert.ok(Object.keys(input).length, 'Missing Victoria regions');
  for (const [index, [name, ids]] of Object.entries(input).entries()) {
    assert.equal(name, String(index + 1), 'Missing map region');
    assert.ok(Array.isArray(ids) && ids.length, 'Empty map region ' + name);
    for (const id of ids) {
      assert.match(id, /^\d{9}$/u);
      assert.ok(!excluded.includes(id) && !seen.has(id), 'Excluded or duplicate map ' + id);
      seen.add(id);
    }
  }
  return [...seen];
}

export const fieldIds = Object.freeze(validateBatches(batches));
export const victoriaMaps = Object.freeze(Object.values(batches).flat());
export const scopeSha256 = createHash('sha256').update(JSON.stringify(fieldIds)).digest('hex');
const expected = new Set(['bootstrap', ...fieldIds.map(id => 'map' + id)]);

export function verifyFieldKeys(keys) {
  assert.equal(keys.length, new Set(keys).size, 'Duplicate FieldPlan');
  assert.deepEqual(new Set(keys), expected, 'FieldPlan scope differs from the complete map manifest');
  const maps = fieldIds.length;
  return {maps, pairs: maps * (maps + 1) / 2};
}

export function verifyMapReport(report) {
  assert.equal(report.maps?.manifestSha256, manifestSha256, "Unexpected map source");
  assert.equal(report.maps?.scopeSha256, scopeSha256, "Stale map manifest");
  const {maps, pairs} = report.steps.product.costs;
  assert.equal(maps, fieldIds.length, "Incomplete map audit");
  assert.equal(pairs, maps * (maps + 1) / 2, "Incomplete map pair audit");
}
