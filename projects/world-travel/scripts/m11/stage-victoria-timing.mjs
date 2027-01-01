import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstat, mkdir, readFile, realpath} from 'node:fs/promises';
import {isAbsolute, join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {assertExecutableGraph, EXECUTABLE_SOURCE_BINDINGS} from '../pwa/build-installation-bundle.mjs';
import {buildAdventureIslandPwaStaging, STAGING_APP_ID} from '../pwa/build-staging.mjs';

const [input, label] = process.argv.slice(2);
assert.ok(process.argv.length === 4 && input && /^[a-z0-9][a-z0-9_-]*$/i.test(label),
  'Usage: node scripts/m11/stage-victoria-timing.mjs <installed-v3-dir> <new-label>');
const game = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
const sourceDir = await realpath(input);
const dist = join(game, 'dist'), stages = join(dist, 'm11'), target = join(stages, label);
const pathFromSource = relative(sourceDir, target);
assert.ok(isAbsolute(pathFromSource) || pathFromSource.startsWith('..' + sep),
  'Diagnostic output must be separate from the source release');
assert.equal(JSON.parse(await readFile(join(sourceDir, 'generation.json'), 'utf8')).appId, STAGING_APP_ID);
const {bundleId, ...payload} = await readInstalledBundle(sourceDir);
const moduleName = 'subsystems/adventure-map.mjs';
const maps = payload.executables.filter(e => e.logicalModule === moduleName);
assert.equal(maps.length, 1, 'Expected one adventure-map executable');

const {outputFiles} = await build({
  absWorkingDir:game, entryPoints:[join(game, EXECUTABLE_SOURCE_BINDINGS[moduleName])],
  bundle:true, format:'esm', platform:'browser', target:'chrome140', minify:true,
  keepNames:false, charset:'utf8', sourcemap:false, write:false, define:{'import.meta.wtFrameTiming':'true'},
});
assert.equal(outputFiles.length, 1);
const source = outputFiles[0].text;
assert.ok(source.includes('__wtFrameTiming'), 'Missing Worker timing probe');
maps[0].source = source;
maps[0].contentVersion = 'sha256:' + createHash('sha256').update(source).digest('hex');
assertExecutableGraph(maps);

// Reserve an unused label atomically. The normal staging builder can replace
// an existing directory, which would invalidate a previous timing sample.
for (const dir of [dist, stages]) {
  await mkdir(dir, {recursive:true});
  assert.ok((await lstat(dir)).isDirectory(), 'Refusing a linked staging path: ' + dir);
}
await mkdir(target);
const result = await buildAdventureIslandPwaStaging({
  fromPayload:true, stagingDir:join(target, STAGING_APP_ID), runPayloadBuilder:async () => ({payload}),
});
console.log(JSON.stringify({sourceBundleId:bundleId, ...result}));
