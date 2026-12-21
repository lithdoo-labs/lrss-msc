import {readInstallation} from './offline-release.mjs';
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

const root = fileURLToPath(new URL('../../', import.meta.url));
const travel = resolve(root, 'projects/world-travel');

// Git tree IDs cover deletions, LFS pointers and the framework gitlink.
// Battle, delivery tests and documentation can change without rebuilding Travel.
export function cacheKeys(cwd = root) {
  const shared = ['.gitattributes', '.github/workflows/pwa-ci.yml', 'source-assets/cms079',
    'projects/world-travel/scripts/source-build', 'projects/world-travel/scripts/wz_fsdb',
    'projects/world-travel/scripts/test-hub', 'projects/world-travel/scripts/m10/maps.json',
    'projects/world-travel/content', 'projects/world-travel/design'];
  function key(paths) {
    const tree = execFileSync('git', ['ls-tree', '-z', 'HEAD', '--', ...paths], {cwd});
    assert.ok(tree.length, 'No Git inputs for build cache');
    return createHash('sha256').update(tree).digest('hex');
  }
  return {
    resources: key(shared),
    payload: key([...shared, 'projects/shared/avatar-presets', 'projects/world-travel', 'frameworks/loom-realm', 'msc', 'src',
      'tools', 'package.json', 'package-lock.json', '.github/actions']),
  };
}

async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function checkTravelInput(dir, report, pin) {
  const {product, repository} = report.steps;
  assert.equal(report.route, 'wz-source');
  assert.equal(repository.frameworkSha, pin);
  assert.equal(report.steps['source-view-from-wz'].identical, true);
  assert.deepEqual(report.admission.differences, []);
  assert.deepEqual(report.admission.outsideScope, []);
  assert.equal(product.deterministic, true);
  assert.equal(product.costs.maps, 271);
  assert.equal(product.payloadPath, 'dist/adventure-island-installation-bundle.json');
  assert.equal(product.freeMarket.path, 'dist/free-market-input.json');
  assert.equal(await digest(resolve(dir, product.payloadPath)), product.payloadSha256);
  assert.equal(await digest(resolve(dir, product.freeMarket.path)), product.freeMarket.sha256);
}

export async function restage({stagingDir, release, checkout = process.env.WZ_PYTHON_CHECKOUT} = {}) {
  const report = JSON.parse(await readFile(resolve(travel, '.work/source-build/out/source-build.json')));
  const pin = execFileSync('git', ['rev-parse', 'HEAD:frameworks/loom-realm'], {cwd: root, encoding: 'utf8'}).trim();
  await checkTravelInput(travel, report, pin);
  // Battle still imports WZ on every run. Prepare its pinned parser even when
  // Travel's source generator (which normally creates this view) is skipped.
  const {parser} = await loadReviewedPins(travel);
  await ensureParserView({checkout, parent: resolve(travel, '.work/source-build'), pins: parser});
  const staged = await buildAdventureIslandPwaStaging({
    stagingDir, release, runPayloadBuilder: async ({outputFile}) => ({outputFile}),
  });
  assert.equal(staged.bundleId, report.steps.product.bundleId);
  assert.equal(createHash('sha256').update(await readInstallation(staged.stagingDir)).digest('hex'), report.steps.product.installation.sha256);
  return staged;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] === 'keys') {
    for (const [name, value] of Object.entries(cacheKeys())) console.log(name + '=' + value);
  } else if (process.argv[2] === 'restage') {
    console.log(await restage());
  } else throw new Error('Expected keys or restage');
}
