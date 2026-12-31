import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import batches from '../scripts/m11/maps.json' with {type:'json'};
import {excluded, fieldIds, validateBatches, verifyFieldKeys} from '../scripts/m11/scope.mjs';
import {assertInstallationBudget} from '../scripts/pwa/assert-installation-budget.mjs';
import {assertPublishableBundleContent} from '../scripts/pwa/build-staging.mjs';
import {installedBundleDigest} from '../../../tools/pwa/offline-release.mjs';

test('M11 manifest is exactly the six reviewed batches, independent of the installed product', async () => {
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
  assert.deepEqual(batches, expected);
  for (const [stage, maps] of [271,282,319,412,443,485,505].entries()) {
    const keys = ['bootstrap', ...fieldIds(stage).map(id => 'map'+id)];
    assert.deepEqual(verifyFieldKeys(keys, stage), {stage, maps, pairs:[36856,39903,51040,85078,98346,117855,127765][stage]});
    assert.throws(() => verifyFieldKeys(keys.slice(1),stage));
    assert.throws(() => verifyFieldKeys([...keys, keys[1]],stage), /Duplicate/);
    assert.throws(() => verifyFieldKeys([...keys.slice(1),'map'+excluded[0]],stage));
  }
  assert.throws(() => fieldIds(7));
  for (const id of [...excluded, batches[2][0], 'invalid', fieldIds(0)[0]]) {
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
  assert.throws(() => assertInstallationBudget(small), /Content entry limit/);
  const large = {...small,content:[{body:'x'.repeat(1100000)}],executables:[{source:'folder/.raw/file'}]};
  assert.throws(() => assertPublishableBundleContent(large), /\.raw/);
});
