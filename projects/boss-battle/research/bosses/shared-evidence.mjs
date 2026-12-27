// Run from the development checkout after both complete builds. Never reads an external bundle.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readProductInput} from '../../scripts/product-input.mjs';
import {sourceRoot, projectRoot, sha256} from '../../scripts/content.mjs';
import {inspectStage} from '../../../../tools/pwa/offline-release.mjs';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const git = (...args) => execFileSync('git', args, {cwd:root,encoding:'utf8'}).trim();
const loom = 'frameworks/loom-realm';
const pin = git('rev-parse', 'HEAD:' + loom);
assert.equal(git('-C', loom, 'rev-parse', 'HEAD'), pin);
const sourceReport = resolve(sourceRoot, '.work/source-build/out/source-build.json');
const {source, payload:travel} = await readProductInput({sourceRoot, sourceReport});
assert.equal(source.steps.repository.frameworkSha, pin);
const product = source.steps.product;
assert.equal(product.payloadPath, 'dist/adventure-island-installation-bundle.json');
await inspectStage(resolve(sourceRoot, 'dist/staging/adventure-island'), {payload:travel});
const dist = resolve(projectRoot, 'dist');
const reportBytes = await readFile(resolve(dist, 'build-report.json'));
const report = JSON.parse(reportBytes);
assert.equal(report.source.viewStamp, source.steps['source-view'].stamp);
assert.equal(report.source.payloadSha256, product.payloadSha256);
assert.deepEqual(report.source.freeMarket, product.freeMarket);
const bundle = await readFile(resolve(dist, 'installation-bundle.json'));
const payload = JSON.parse(bundle);
await inspectStage(resolve(dist, 'staging/boss-battle'), {payload});
const host = payload.executables.find(e => e.logicalModule === 'subsystems/boss-map.mjs');
assert.equal(host.contentVersion, 'sha256:' + sha256(host.source));
const inputs = report.runtimeInputs;
assert.ok(!inputs.some(name => name.startsWith('projects/world-travel/') || name.includes('/test/')));
const hashes = await Promise.all(inputs.map(async name => [name, sha256(await readFile(resolve(root,name)))]));
const require = createRequire(resolve(root,loom,'apps/pwa/package.json'));
const parser = JSON.parse(await readFile(resolve(sourceRoot,'.work/source-build/parser/.parser-view.json')));
assert.equal(parser.revision, source.steps.parser.revision);
assert.equal(parser.files, source.steps.parser.files);
console.log(JSON.stringify({
  head:git('rev-parse','HEAD'), pin, node:process.version, playwright:require('playwright/package.json').version,
  rootLock:sha256(await readFile(resolve(root,'package-lock.json'))),
  loomLock:sha256(await readFile(resolve(root,loom,'package-lock.json'))), parser,
  sourceReport:sha256(await readFile(sourceReport)), sourceView:report.source.viewStamp,
  travel:{file:product.payloadPath, sha256:product.payloadSha256, freeMarket:product.freeMarket},
  battle:{sha256:sha256(bundle), bytes:bundle.length, report:sha256(reportBytes), content:payload.content.length,
    worker:host.logicalModule, version:host.contentVersion, runtimeFiles:hashes.length,
    runtimeDigest:sha256(JSON.stringify(hashes)), maps:report.maps.map(m=>[m.mapId,m.bosses.length]),
    cache:report.skillCache, installation:report.installationSize}
}, null, 2));
