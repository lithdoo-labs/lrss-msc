import test from 'node:test';
import { runM83PwaScene } from './m83-pwa-scene.mjs';

test('M8.3 content and v2 plans preserve prepared C/X/V and cached map return', { timeout: 120000 }, async t => {
  await runM83PwaScene(t, {
    scope: 'DR-01/02 content smoke, not hit/number renderer acceptance',
    reportFile: 'content-pwa.json',
  });
});
