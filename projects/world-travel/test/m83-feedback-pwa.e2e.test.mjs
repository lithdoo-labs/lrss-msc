import assert from 'node:assert/strict';
import test from 'node:test';
import { runM83PwaScene } from './m83-pwa-scene.mjs';

test('M8.3 DR-05 published feedback catalogs preserve C/X/V and cached map return', { timeout: 120000 }, async t => {
  await runM83PwaScene(t, {
    scope: 'DR-05 published feedback catalogs and C/X/V/Portal regression; contact business not enabled',
    reportFile: 'feedback-pwa.json',
    async checkAvatar(page) {
      const expressions = await page.evaluate(() => Object.keys(document.querySelector('ms-avatar')._parentData.expressions).sort());
      assert.deepEqual(expressions, ['default','hit']);
    },
  });
});
