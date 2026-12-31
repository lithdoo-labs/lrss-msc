import test from 'node:test';
import assert from 'node:assert/strict';
import {assertInstallationBudget} from '../scripts/pwa/assert-installation-budget.mjs';
import {assertProductStatistics, CONTENT_WARNING, MAX_OBJECT_BYTES} from '../../../tools/pwa/product-budget.mjs';

test('Content count is advisory and module and object budgets stay independent', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const input = {gameEntryText:'{}',launchManifestText:'{}',content:Array(CONTENT_WARNING).fill({body:''}),executables:[]};
  assert.equal(assertInstallationBudget(input).contentCount, CONTENT_WARNING);
  assert.equal(warn.mock.callCount(), 0);
  input.content.push({body:''});
  assert.equal(assertInstallationBudget(input).contentCount, CONTENT_WARNING + 1);
  assert.equal(warn.mock.callCount(), 1);
  input.executables = Array(1025).fill({source:'x'});
  assert.throws(() => assertInstallationBudget(input), /executable entry/);
});

test('logical and physical release budgets are selected by appId', () => {
  for (const [id, mib] of [['adventure-island',768],['boss-battle',512]]) {
    const limit = mib * 1024 ** 2;
    const stats = {logicalBytes:limit, packBytes:limit, largestObjectBytes:MAX_OBJECT_BYTES,
      contentCount:18485, executableCount:1024};
    assert.doesNotThrow(() => assertProductStatistics(stats, id));
    for (const key of ['logicalBytes','packBytes','largestObjectBytes']) {
      assert.throws(() => assertProductStatistics({...stats,[key]:stats[key]+1}, id), /exceeds/);
    }
    assert.throws(() => assertProductStatistics(stats, 'unknown'), /Unknown product/);
  }
});
