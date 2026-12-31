import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import {posix, resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  gameTestArgs, gameTests, milestoneTests, packagingTests, productTests, runtimeTests, snapshotTests,
} from '../../projects/world-travel/scripts/test-suites.mjs';
import {
  deliveryPresentationTests, expandTests, presentationTests, releaseChromium,
} from '../../tools/testing/test-presentation.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const json = async path => JSON.parse(await readFile(resolve(root, path), 'utf8'));

test('both product dependencies resolve to the shared, locked LoomRealm checkout', async () => {
  const [{packages}, {workspaces}, modules] = await Promise.all([
    json('package-lock.json'), json('package.json'), readFile(resolve(root, '.gitmodules'), 'utf8'),
  ]);
  assert.deepEqual(packages[''].workspaces, workspaces);
  const framework = 'frameworks/loom-realm';
  assert.match(modules, /^\s*path\s*=\s*frameworks\/loom-realm\s*$/m);
  for (const scope of ['packages', 'game-libs']) assert.ok(workspaces.includes(framework + '/' + scope + '/*'));
  for (const product of ['projects/world-travel', 'projects/boss-battle']) {
    const {dependencies} = await json(product + '/package.json');
    assert.deepEqual(dependencies, packages[product].dependencies);
    const target = dependencies['@loomrealm/subsystem'];
    assert.ok(target.startsWith('file:'));
    assert.equal(posix.join(product, target.slice(5)), framework + '/packages/subsystem');
    for (const name of ['@loomrealm/subsystem', '@loomrealm-game/common-controls']) {
      const link = packages['node_modules/' + name];
      assert.equal(link.link, true);
      assert.ok(link.resolved.startsWith(framework + '/'));
      assert.ok(packages[link.resolved]);
    }
  }
});

test('aggregate and delivery suites each cover the standalone files once per input', async () => {
  const game = expandTests(gameTests), presentation = presentationTests();
  const expected = new Set([...game, ...presentation]);
  const milestones = expandTests(milestoneTests);
  for (const file of [...expected, ...milestones]) assert.ok((await stat(file)).isFile(), file);
  const {scripts} = await json('package.json');
  const migration = scripts['test:migration'].split(' ').filter(s => s.endsWith('.test.mjs')).map(s => resolve(root, s));
  function unique(files) {
    assert.ok(files.length);
    const seen = new Set();
    for (const file of files) {
      assert.ok(!seen.has(file), 'duplicate suite entry: ' + file);
      seen.add(file);
    }
    return seen;
  }
  unique([...game, ...milestones]);
  unique([...migration, ...presentation, ...expandTests(productTests)]);
  assert.deepEqual(new Set([...presentation, ...expandTests(productTests)]), expected);
  assert.deepEqual(unique([...deliveryPresentationTests(), releaseChromium, ...game]), expected);
  assert.deepEqual(unique(expandTests([...gameTestArgs(['--no-packaging']), ...packagingTests])), new Set(game));
});

test('the frozen rerun includes every runtime file that consumes snapshot records', async () => {
  const consumers = new Set();
  for (const file of expandTests(runtimeTests)) {
    const source = await readFile(file, 'utf8');
    if (/\b(?:M86_COMPLETE_CANDIDATE|M87_DR02_CANDIDATE|M87_NPC_PLANS)\b/.test(source)) {
      assert.match(source, /\brecordTest\(/, file);
      consumers.add(file);
    }
  }
  assert.deepEqual(new Set(expandTests(snapshotTests)), consumers);
});

test('root and product commands no longer dispatch to retired aliases', async () => {
  const retired = /^(?:(?:build|check|test):msc|test:lrss(?::.*)?|lrss:(?:host|client)(?::.*)?)$/;
  for (const pkg of ['package.json', 'projects/world-travel/package.json', 'projects/boss-battle/package.json']) {
    const {scripts} = await json(pkg);
    for (const [name, command] of Object.entries(scripts ?? {})) {
      assert.doesNotMatch(name, retired, pkg);
      for (const [, script] of command.matchAll(/\bnpm(?:\.cmd)? run ([\w:-]+)/g)) {
        assert.doesNotMatch(script, retired, pkg + ' ' + name);
      }
    }
  }
});
