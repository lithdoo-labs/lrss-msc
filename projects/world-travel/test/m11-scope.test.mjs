import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import batches from '../scripts/m11/maps.json' with {type:'json'};
import {excluded, fieldIds, validateBatches, verifyFieldKeys} from '../scripts/m11/scope.mjs';
import {assertInstallationBudget} from '../scripts/pwa/assert-installation-budget.mjs';
import {assertPublishableBundleContent} from '../scripts/pwa/build-staging.mjs';
import {installedBundleDigest} from '../../../tools/pwa/offline-release.mjs';

test('all reviewed maps are in a single release, including newly added regions', async () => {
  const doc = await readFile(new URL('../design/roadmap/M11-DESIGN-AND-DELIVERY.md',import.meta.url),'utf8');
  const expected = {};
  for (const line of doc.split('## 附录')[1].split('\n').filter(l => l.startsWith('| M11.'))) {
    const [, batch,, count, text] = line.split('|').map(v => v.trim());
    const ids = text.slice(1,-1).split(' ').flatMap(range => {
      const [a,b=a] = range.split('…').map(Number);
      assert.ok(b>=a && b-a<100);
      return Array.from({length:b-a+1}, (_,i) => String(a+i));
    });
    assert.equal(ids.length, Number(count));
    (expected[batch.at(-1)] ??= []).push(...ids);
  }
  for (const [region, ids] of Object.entries(expected)) {
    const current = new Set(batches[region]);
    for (const id of ids) assert.ok(current.has(id), 'Missing reviewed map ' + id);
  }
  const maps = fieldIds.length;
  const keys = ['bootstrap', ...fieldIds.map(id => 'map'+id)];
  assert.deepEqual(verifyFieldKeys(keys.toReversed()), {maps, pairs: maps * (maps + 1) / 2});
  assert.throws(() => verifyFieldKeys(keys.slice(1)));
  assert.throws(() => verifyFieldKeys([...keys, keys[1]]), /Duplicate/);
  assert.throws(() => verifyFieldKeys(keys.with(-1, 'map'+excluded[0])));
  for (const ids of Object.values(batches)) {
    assert.throws(() => verifyFieldKeys(keys.filter(key => !ids.includes(key.slice(3)))), /FieldPlan scope/);
  }
  const next = {...batches, [Object.keys(batches).length + 1]: ['100999998', '100999999']};
  assert.deepEqual(validateBatches(next), [...fieldIds, '100999998', '100999999']);
  for (const id of [...excluded, batches[2][0], 'invalid', fieldIds[0]]) {
    const sample = structuredClone(batches);
    sample[1][0] = id;
    assert.throws(() => validateBatches(sample));
  }
});

test('publication and installed digest preserve separate entry and byte limits', () => {
  const small = {formatVersion:1,gameEntryText:'{}',launchManifestText:'{}',content:[],executables:[{source:'字'}]};
  const bytes = Buffer.from(JSON.stringify(small)+'\n');
  assert.deepEqual(installedBundleDigest(small), {fileBytes: bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  small.content = Array.from({length:16384}, (_,i) => ({key:'key/'+i,body:'e30='}));
  assert.equal(assertInstallationBudget(small).contentCount, 16384);
  small.content.push({body:''});
  assert.equal(assertInstallationBudget(small).contentCount, 16385);
  const large = {...small,content:[{body:'x'.repeat(1100000)}],executables:[{source:'folder/.raw/file'}]};
  assert.throws(() => assertPublishableBundleContent(large), /\.raw/);
});
