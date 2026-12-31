
// Only unsealed World Travel inputs cross runs. Always build the current shell,
// offline release and source provenance, even for a test-only commit.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {buildAdventureIslandPwaStaging} from '../../projects/world-travel/scripts/pwa/build-staging.mjs';
import {ensureParserView} from '../../projects/world-travel/scripts/source-build/parser-view.mjs';
import {loadReviewedPins} from '../../projects/world-travel/scripts/source-build/source-view.mjs';
import {fieldIds, verifyFieldKeys} from '../../projects/world-travel/scripts/m11/scope.mjs';
import {readPayload} from './payload-records.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const travel = resolve(root, 'projects/world-travel');
const sourceOutput = '.work/source-build/out';

// Git tree IDs cover deletions, LFS pointers and the framework gitlink.
// Battle, delivery tests and documentation can change without rebuilding Travel.
export function cacheKeys(cwd = root, m11 = 0) {
  fieldIds(m11); // Reject invalid batches before computing the cache identity.
  const shared = ['.gitattributes', '.github/workflows/pwa-ci.yml', 'source-assets/cms079',
    'projects/world-travel/scripts/source-build', 'projects/world-travel/scripts/wz_fsdb',
    'projects/world-travel/scripts/test-hub', 'projects/world-travel/scripts/m10/maps.json',
    'projects/world-travel/content', 'projects/world-travel/design'];
  if (m11) shared.push('projects/world-travel/scripts/m11');
  const scope = m11 ? 'm11-' + m11 + '-' : '';
  function key(paths) {
    const tree = execFileSync('git', ['ls-tree', '-z', 'HEAD', '--', ...paths], {cwd});
    assert.ok(tree.length, 'No Git inputs for build cache');
    return createHash('sha256').update(tree).digest('hex');
  }
  return {
    resources: scope + key(shared),
    payload: scope + 'v3-' + key([...shared, 'projects/shared', 'projects/world-travel', 'frameworks/loom-realm', 'msc', 'src',
      'tools', 'package.json', 'package-lock.json', '.github/actions']),
  };
}

async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function checkTravelInput(dir, report, pin, m11 = 0) {
  const {product, repository} = report.steps;
  assert.equal(report.route, 'wz-source');
  assert.equal(repository.frameworkSha, pin);
  assert.equal(report.steps['source-view-from-wz'].identical, true);
  assert.deepEqual(report.admission.differences, []);
  assert.deepEqual(report.admission.outsideScope, []);
  assert.equal(product.deterministic, true);
  assert.match(product.bundleId, /^loomrealm-pwa-v3-[a-f0-9]{64}$/, 'Expected a V3 source report');
  assert.equal(report.m11?.batch ?? 0, m11, 'Cached World Travel batch mismatch');
  assert.equal(product.costs.maps, fieldIds(m11).length);
  const output = m11 ? sourceOutput : 'dist';
  assert.equal(product.payloadPath, output + (m11 ? '/m11-payload.json' : '/adventure-island-installation-bundle.json'));
  assert.equal(product.freeMarket.path, output + '/free-market-input.json');
  const file = resolve(dir, product.payloadPath);
  assert.equal(await digest(resolve(dir, product.freeMarket.path)), product.freeMarket.sha256);
  if (m11) {
    assert.equal(product.bossSource?.path, output + '/boss-source-input.json');
    assert.equal(await digest(resolve(dir, product.bossSource.path)), product.bossSource.sha256);
    const manifest = await readFile(file);
    assert.equal(createHash('sha256').update(manifest).digest('hex'), product.payloadSha256);
    const payload = await readPayload(file, manifest);
    verifyFieldKeys(payload.content.filter(e => e.namespace === 'struct.AdventureFieldPlan').map(e => e.key), m11);
    return payload;
  }
  assert.equal(await digest(file), product.payloadSha256);
}

export async function restage({stagingDir, release, checkout = process.env.WZ_PYTHON_CHECKOUT, m11 = 0} = {}) {
  const report = JSON.parse(await readFile(resolve(travel, sourceOutput, 'source-build.json')));
  const pin = execFileSync('git', ['rev-parse', ':frameworks/loom-realm'], {cwd: root, encoding: 'utf8'}).trim();
  const payload = await checkTravelInput(travel, report, pin, m11);
  // Battle still imports WZ on every run. Prepare its pinned parser even when
  // Travel's source generator (which normally creates this view) is skipped.
  const {parser} = await loadReviewedPins(travel);
  await ensureParserView({checkout, parent: resolve(travel, '.work/source-build'), pins: parser});
  const staged = await buildAdventureIslandPwaStaging({
    stagingDir: stagingDir ?? (m11 ? resolve(travel, 'dist/m11/native-' + m11 + '/adventure-island') : undefined),
    release, fromPayload: Boolean(m11),
    runPayloadBuilder: async ({outputFile}) => m11 ? {payload} : {outputFile},
  });
  assert.equal(staged.bundleId, report.steps.product.bundleId);
  assert.deepEqual(staged.distribution, Object.fromEntries(Object.keys(staged.distribution).map(k => [k, report.steps.product.installation[k]])));
  return staged;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(3);
  assert.ok(!args.length || (args.length === 2 && args[0] === '--m11' && /^[1-6]$/.test(args[1])), 'Expected [--m11 N]');
  const m11 = Number(args[1] ?? 0);
  if (process.argv[2] === 'keys') {
    for (const [name, value] of Object.entries(cacheKeys(root, m11))) console.log(name + '=' + value);
  } else if (process.argv[2] === 'restage') {
    console.log(await restage({m11}));
  } else throw new Error('Expected keys or restage');
}
