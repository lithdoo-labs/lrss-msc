import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join, relative} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {buildAdventureIslandPwaStaging} from '../scripts/pwa/build-staging.mjs';

test('M11 object input matches the pinned CLI and preserves existing staging on failure', async t => {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  await mkdir(dist, {recursive: true});
  const dir = await mkdtemp(join(dist, 'm11-staging-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const payload = {
    formatVersion: 1, gameEntryText: '{}', launchManifestText: '{}',
    presentation: {formatVersion: 1, scripts: [], styles: []},
    executables: [{logicalModule: 'demo.mjs', mime: 'text/javascript', source: 'export default 1;'}],
    content: [{kind: 'record', databasePath: 'Demo', namespace: 'struct.Map', key: 'map1',
      mime: 'application/json', encoding: 'base64', body: Buffer.from('{"map":"金银岛"}').toString('base64')}],
  };
  const options = {stagingDir: join(dir, 'adventure-island'), release: 123};
  const cli = await buildAdventureIslandPwaStaging({
    ...options, payloadOutputFile: join(dir, 'small.json'),
    async runPayloadBuilder({outputFile}) {
      await writeFile(outputFile, JSON.stringify(payload));
      return {outputFile};
    },
  });
  Object.defineProperty(payload, 'toJSON', {value: () => assert.fail('whole payload serialization')});
  const build = data => buildAdventureIslandPwaStaging({
    ...options, fromPayload: true,
    async runPayloadBuilder({outputFile}) {
      assert.equal(outputFile, undefined);
      return {payload: data};
    },
  });
  const result = await build(payload);
  assert.equal(result.payloadOutputFile, undefined);
  assert.equal(result.generation, cli.generation);
  assert.equal(result.bundleId, cli.bundleId);
  assert.deepEqual(result.distribution, cli.distribution);
  const entries = await readdir(result.previousStagingDir, {recursive: true, withFileTypes: true});
  for (const file of entries.filter(entry => entry.isFile())) {
    const original = join(file.parentPath, file.name);
    const emitted = join(result.stagingDir, relative(result.previousStagingDir, original));
    assert.deepEqual(await readFile(emitted), await readFile(original), file.name);
  }
  const launch = join(result.stagingDir, 'installation-launch.json');
  const before = await readFile(launch);
  await assert.rejects(build({...payload, content: [...payload.content, ...payload.content]}),
    /Duplicate PWA Content identity/);
  assert.deepEqual(await readFile(launch), before);
});
