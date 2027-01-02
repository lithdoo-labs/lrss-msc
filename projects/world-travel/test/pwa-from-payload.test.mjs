import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join, relative} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {loadRelease, readReleaseIndex} from '../../../tools/pwa/offline-release.mjs';
import {buildAdventureIslandPwaStaging} from '../scripts/pwa/build-staging.mjs';

test('M11 object input matches the file-backed V3 product and preserves existing staging on failure', async t => {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  await mkdir(dist, {recursive: true});
  const dir = await mkdtemp(join(dist, 'm11-staging-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const payload = {
    formatVersion: 1,
    gameEntryText: JSON.stringify({formatVersion: 1, initial: {subsystem: 'demo', input: {}}, subsystems: [{key: 'demo'}]}),
    launchManifestText: JSON.stringify({formatVersion: 1, subsystems: [{key: 'demo', module: 'demo.mjs'}]}),
    presentation: {formatVersion: 1, scripts: [], styles: []},
    executables: [{logicalModule: 'demo.mjs', mime: 'text/javascript', source: 'export default 1;'}],
    // Small bodies with enough identities to cross the V3 metadata page boundary.
    content: Array.from({length: 1000}, (_, i) => ({kind: 'record', databasePath: 'Demo', namespace: 'struct.Map', key: 'map' + i,
      mime: 'application/json', encoding: 'base64', body: Buffer.from('{"map":"金银岛"}').toString('base64')})),
  };
  const options = {stagingDir: join(dir, 'adventure-island'), release: 123};
  const fileBuild = await buildAdventureIslandPwaStaging({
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
  const partial = {...payload.content[0], namespace: 'struct.AdventureFieldPlan', key: 'map910000000'};
  await assert.rejects(build({...payload, content: [partial]}), /FieldPlan scope/);
  const result = await build(payload);
  assert.equal(result.payloadOutputFile, undefined);
  assert.equal(result.generation, fileBuild.generation);
  assert.equal(result.bundleId, fileBuild.bundleId);
  assert.deepEqual(result.distribution, fileBuild.distribution);
  const entries = await readdir(result.previousStagingDir, {recursive: true, withFileTypes: true});
  for (const file of entries.filter(entry => entry.isFile())) {
    const original = join(file.parentPath, file.name);
    const emitted = join(result.stagingDir, relative(result.previousStagingDir, original));
    assert.deepEqual(await readFile(emitted), await readFile(original), file.name);
  }
  const launch = join(result.stagingDir, 'installation-launch.json');
  const before = await readFile(launch);
  const read = name => readFile(join(result.stagingDir, name));
  const root = JSON.parse(await read('installation-index.json'));
  assert.equal(root.version, 3);
  assert.ok(root.content.length > 1);
  const input = {appId: result.appId, basePath: result.basePath, expected: options.release};
  const {index, required, statistics, bundle} = await loadRelease({...input, read, materialize: true});
  assert.deepEqual(index, await readReleaseIndex(read));
  assert.ok(required.some(row => row.path === 'bootstrap.js'));
  assert.deepEqual(statistics, result.statistics);
  assert.deepEqual(bundle.content, payload.content);
  assert.equal(statistics.contentCount, payload.content.length);
  for (const target of [root.content.at(-1).path, JSON.parse(before).offlineRelease.shell[0].path,
    'bootstrap.js', 'service-worker.js', 'packs/' + index.packs[0].hash + '.bin']) {
    await assert.rejects(loadRelease({...input, read: async name => {
      const bytes = await read(name);
      if (name === target) bytes[0] ^= 1;
      return bytes;
    }}), error => error.message.includes(target));
  }
  await assert.rejects(build({...payload, content: [...payload.content, ...payload.content]}),
    /Duplicate PWA Content identity/);
  assert.deepEqual(await readFile(launch), before);
});
