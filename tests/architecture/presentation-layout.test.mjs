import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { collectSharedSources } from '../../projects/world-travel/scripts/source-build/shared-sources.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('settings bundles share the model and form while keeping each product isolated', async () => {
  for (const [product, browser] of [['world-travel', 'systems/game-settings'], ['boss-battle', 'presentation']]) {
    const {metafile: {inputs}} = await build({
      absWorkingDir: root, bundle: true, platform: 'browser', write: false, outdir: 'out', metafile: true,
      entryPoints: [`projects/${product}/systems/game-settings/subsystem.mjs`, `projects/${product}/${browser}/game-settings.browser.mjs`],
    });
    const shared = 'projects/shared/game-settings/';
    for (const file of ['avatar-settings.mjs', 'form-page.mjs', 'avatar-page.mjs']) {
      assert.ok(inputs[shared + file], product + ' missing ' + file);
    }
    assert.equal(Object.hasOwn(inputs, 'projects/boss-battle/systems/game-settings/boss-page.mjs'), product === 'boss-battle');
    for (const file of ['basic/page.mjs', 'basic/basic-menu.browser.mjs', 'menu-dialog.browser.mjs']) {
      assert.ok(inputs[shared + file], product + ' missing ' + file);
    }
    for (const [file, {imports}] of Object.entries(inputs)) {
      if (file.startsWith('projects/')) {
        assert.ok(file.startsWith('projects/shared/') || file.startsWith(`projects/${product}/`), file);
      }
      for (const {path} of imports) {
        if (!path.startsWith('projects/')) continue;
        assert.ok(!file.startsWith('src/presentation/settings/'), file + ' imports ' + path);
        if (file.startsWith(shared)) assert.ok(path.startsWith('projects/shared/'), file + ' imports ' + path);
      }
    }
  }
});

async function temporaryRoot(t) {
  const dir = await mkdtemp(join(tmpdir(), 'lrss-msc-view-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('isolated product view preserves classic bytes and a single ESM implementation', async t => {
  const files = new Map();
  await collectSharedSources(join(root, 'projects/world-travel'), files);
  const scripts = new Set();
  // These entries are read or bundled from Boss Battle's own presentation directory.
  const battleEntries = new Map([
    ['boss-hud/boss-hud.browser.js', 'boss-hud.browser.js'],
    ['core-preload/core-preload.browser.js', 'core-preload.browser.mjs'],
    ['game-settings/game-settings.browser.js', 'game-settings.browser.mjs'],
  ]);
  const localScripts = new Set();
  for (const product of ['world-travel', 'boss-battle']) {
    const manifest = JSON.parse(await readFile(join(root, 'projects', product, 'presentation.json')));
    for (const {key} of manifest.scripts) {
      if (key.startsWith('controls/')) continue;
      const [name, script] = key.split('/');
      const path = `components/${name}/browser/${script}`;
      const canonical = files.get('../../src/presentation/' + path);
      if (battleEntries.has(key)) {
        assert.equal(product, 'boss-battle', key);
        assert.equal(canonical, undefined, key);
        assert.equal(files.has('../../msc/' + path), false, key);
        const source = join(root, 'projects', product, 'presentation', battleEntries.get(key));
        assert.ok((await readFile(source)).length, key);
        localScripts.add(key);
        continue;
      }
      assert.ok(canonical?.length, product + ': ' + key);
      assert.equal(files.has('../../msc/' + path), false);
      const checkedIn = await readFile(join(root, 'src/presentation', path), 'utf8');
      assert.deepEqual(canonical, Buffer.from(checkedIn.replaceAll('\r\n', '\n')));
      scripts.add(key);
    }
  }
  assert.deepEqual(localScripts, new Set(battleEntries.keys()));
  assert.equal(scripts.size, 8);
  assert.ok(files.has('../../src/simulation/index.mjs'));
  assert.ok(files.has('../../src/content/index.mjs'));
  const view = await temporaryRoot(t);
  const game = join(view, 'projects/world-travel');
  for (const [name, bytes] of files) {
    assert.doesNotMatch(name, /\/(test|tests|node_modules|lrss)\//);
    if (!name.endsWith('.mjs')) continue;
    const path = resolve(game, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const load = path => import(pathToFileURL(join(view, path)).href);
  const [model, node, adapter] = await Promise.all([
    load('src/content/index.mjs'),
    load('src/content/node.mjs'),
    load('msc/components/ms-map-adapter/src/index.mjs'),
  ]);
  assert.equal(adapter.validateContentClosure, model.validateContentClosure);
  assert.equal(adapter.readMapFacts, node.readMapFacts);
  assert.equal(adapter.projectionHash, node.projectionHash);
  assert.equal(adapter.orderDrawables, model.orderDrawables);
  for (const [component, group, module] of [
    ['ms-field', 'resources', 'render-resource-service'],
    ['ms-avatar', 'resources', 'decoded-resource-owner'],
    ['ms-field', 'rendering', 'render-preparation'],
    ['ms-avatar', 'rendering', 'paint-coordinator'],
  ]) {
    const [legacy, current] = await Promise.all([
      load(`src/presentation/components/${component}/src/${module}.mjs`),
      load(`src/presentation/${group}/${module}.mjs`),
    ]);
    assert.ok(Object.keys(current).length, module);
    for (const key of Object.keys(current)) assert.equal(legacy[key], current[key], key);
  }
  const [pool, sharedPool, validator] = await Promise.all([
    load('src/presentation/components/ms-field/src/resource-read-pool.mjs'),
    load('src/presentation/resources/resource-read-pool.mjs'),
    load('src/presentation/components/ms-field/src/validate.mjs'),
  ]);
  assert.equal(typeof pool.readSharedResource, 'function');
  assert.equal(pool.readSharedResource, sharedPool.readSharedResource);
  assert.equal(typeof validator.validateFieldTree, 'function');
  assert.equal(files.has('../../msc/components/ms-field/src/validate.mjs'), false);
  for (const name of ['back-layout', 'obj-flow-geometry', 'obj-flow', 'project', 'viewport-envelope', 'batch-planner', 'resolve']) {
    const [legacy, canonical] = await Promise.all([
      load(`msc/components/ms-map-adapter/src/${name}.mjs`),
      load(`src/presentation/projection/map-adapter/${name}.mjs`),
    ]);
    assert.ok(Object.keys(canonical).length);
    assert.deepEqual(Object.keys(legacy), Object.keys(canonical));
    for (const key of Object.keys(canonical)) assert.equal(legacy[key], canonical[key]);
  }
});

test('a Git text alias is never staged as a file or followed outside the source tree', async t => {
  const dir = await temporaryRoot(t);
  for (const name of ['msc/components', 'src/simulation', 'src/presentation', 'src/content']) {
    await mkdir(join(dir, name), { recursive: true });
  }
  const alias = join(dir, 'msc/components/ms-field');
  const game = join(dir, 'projects/world-travel');
  for (const target of ['../../src/presentation/components/ms-field', '../../other']) {
    await writeFile(alias, target);
    const files = new Map();
    await assert.rejects(collectSharedSources(game, files), /unexpected legacy source/);
    assert.equal(files.has('../../msc/components/ms-field'), false);
  }
});
