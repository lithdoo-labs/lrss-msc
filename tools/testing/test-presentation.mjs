import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {gameTests} from '../../projects/world-travel/scripts/test-suites.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const game = resolve(root, 'projects/world-travel');
const components = 'src/presentation/components';
export const releaseChromium = resolve(root, components, 'ms-field/test/release-chromium.test.mjs');

// Both test lists use literal paths or a single directory of *.test.mjs.
export function expandTests(patterns, base = game) {
  return patterns.flatMap(pattern => {
    if (!pattern.endsWith('/*.test.mjs')) return [resolve(base, pattern)];
    const directory = resolve(base, dirname(pattern));
    const files = readdirSync(directory).filter(name => name.endsWith('.test.mjs')).sort();
    if (!files.length) throw new Error('No tests matched ' + pattern);
    return files.map(name => resolve(directory, name));
  });
}

export function presentationTests() {
  const dirs = readdirSync(resolve(root, components), {withFileTypes: true});
  return expandTests([
    'projects/shared/avatar-presets/resource-audit.test.mjs',
    'msc/components/ms-map-adapter/test/*.test.mjs',
    ...dirs.filter(entry => entry.isDirectory()).map(entry => `${components}/${entry.name}/test/*.test.mjs`),
  ], root);
}

export function deliveryPresentationTests() {
  // Full WZ regression owns the shared game files. Measure Chromium in isolation.
  const separate = new Set([...expandTests(gameTests), releaseChromium]);
  return presentationTests().filter(file => !separate.has(file));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const files = args.includes('--delivery') ? deliveryPresentationTests() : presentationTests();
  const result = spawnSync(process.execPath, [
    '--test', '--test-concurrency=2', ...args.filter(arg => arg !== '--delivery'), ...files,
  ], {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
