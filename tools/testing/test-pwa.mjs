import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {createGameServer} from '../../projects/world-travel/scripts/test-hub/serve.mjs';
const server = createGameServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/pwa/v2/world-travel/`;
// Both suites use the installed Playwright Chromium, including on hosts with Edge.
const {chromium} = createRequire(new URL('../../frameworks/loom-realm/package.json', import.meta.url))('playwright');
try {
  const child = spawn(process.execPath, ['--test', '--test-reporter=tap', '--test-concurrency=1',
    'test/pwa-hub.e2e.test.mjs', 'test/pwa-release-soak.e2e.test.mjs'], {
    cwd: resolve('projects/world-travel'), env: {...process.env, LOOMREALM_PWA_URL: url,
      LOOMREALM_CHROMIUM_PATH: chromium.executablePath(), ADVENTURE_RELEASE_SOAK_CYCLES: '6'},
    stdio: ['ignore', 'pipe', 'pipe']});
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => {output += data; process.stdout.write(data);});
  const code = await new Promise((resolve, reject) => {child.once('error', reject); child.once('close', resolve);});
  await mkdir('.work/pages', {recursive: true}); await writeFile('.work/pages/hub-soak.tap', output);
  assert.equal(code, 0); assert.match(output, /^# skipped 0$/m);
} finally {server.closeAllConnections(); await new Promise(resolve => server.close(resolve));}
