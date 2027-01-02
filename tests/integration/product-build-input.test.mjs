import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {sha256Hex} from '../../src/content/identity/hash.mjs';
import {collectRenderResources} from '../../src/presentation/rendering/render-preparation.mjs';
import {sourceViewStamp} from '../../projects/world-travel/scripts/source-build/source-view.mjs';
import {collectSharedSources} from '../../projects/world-travel/scripts/source-build/shared-sources.mjs';
import {exportProductInput} from '../../projects/world-travel/scripts/source-build/product-input.mjs';
import {readProductInput} from '../../projects/boss-battle/scripts/product-input.mjs';
import {readProductInput as readTravelInput} from '../../projects/shared/avatar-presets/product-input.mjs';
import {writePayload} from '../../tools/pwa/payload-records.mjs';
import {adoptField, projectRoot, sourceRoot as gameRoot} from '../../projects/boss-battle/scripts/content.mjs';
import {readSimulationConfig, withSimulationConfig} from '../../projects/shared/game-flow/simulation-config.node.mjs';

test('simulation settings preserve both default game entries and existing launch options', async t => {
  for (const root of [gameRoot, projectRoot]) {
    const entry = await readFile(join(root, 'game.json'), 'utf8');
    assert.equal((await readSimulationConfig(root)).fixedStepMs, 20);
    assert.equal(await withSimulationConfig(root, entry), entry);
  }
  const root = await mkdtemp(join(tmpdir(), 'simulation-input-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const entry = JSON.stringify({initial: {subsystem: 'base', input: {settings: true}}});
  assert.equal(await withSimulationConfig(root, entry), entry);
  await writeFile(join(root, 'simulation.json'), '{"fixedStepMs":20}');
  assert.equal(await withSimulationConfig(root, entry), entry);
  const override = JSON.stringify({initial: {input: {simulation: {fixedStepMs: 30}}}});
  await assert.rejects(withSimulationConfig(root, override), /fixedStepMs/);
  for (const text of ['{broken', 'null', '{}', '{"fixedStepMs":"20"}', '{"fixedStepMs":30}']) {
    await writeFile(join(root, 'simulation.json'), text);
    await assert.rejects(withSimulationConfig(root, entry), /simulation\.json/);
  }
});

test('Boss Battle build code uses no private World Travel systems or inferred staging paths', async () => {
  const scripts = await Promise.all(['build', 'content', 'product-input'].map(name =>
    readFile(join(projectRoot, 'scripts', name + '.mjs'), 'utf8')));
  for (const script of scripts) {
    assert.doesNotMatch(script, /world-travel\/systems\/|\.stagingDir\b|SOURCE_VIEW_ROOT/);
  }
});

// Use the reviewed field and a small stand-in for the payload. No staging tree or WZ build is needed.
async function fixture(t, reader = readTravelInput) {
  const sourceRoot = await mkdtemp(join(tmpdir(), 'product-input-'));
  t.after(() => rm(sourceRoot, {recursive: true, force: true}));
  const out = join(sourceRoot, 'reports'), sourceReport = join(out, 'source-build.json');
  const files = join(sourceRoot, 'packages'), payloadPath = join(files, 'renamed.json'), payload = '{"content":[]}';
  await Promise.all([mkdir(out), mkdir(files)]);
  await writeFile(payloadPath, payload);
  const viewStamp = sha256Hex('source-view');
  const options = {productRoot: sourceRoot, gameRoot, payloadPath, payloadSha256: sha256Hex(payload), viewStamp};
  const product = {...await exportProductInput(options), deterministic: true};
  const report = {formatVersion: 1, route: 'wz-source', admission: {differences: [], outsideScope: []},
    steps: {'source-view': {stamp: viewStamp}, 'source-view-from-wz': {identical: true}, product}};
  async function read(value = report) {
    await writeFile(sourceReport, JSON.stringify(value));
    return reader({sourceRoot, sourceReport});
  }
  return {options, report, read, sourceReport, sidecar: join(sourceRoot, product.freeMarket.path)};
}

test('declared Travel inputs reproduce the reviewed shared field without staging or source-view paths', async t => {
  const {options, report, read} = await fixture(t);
  const {product} = report.steps;
  assert.equal(product.payloadPath, 'packages/renamed.json');
  assert.equal(product.freeMarket.path, 'packages/free-market-input.json');
  assert.deepEqual({...await exportProductInput(options), deterministic: true}, product);
  const {payload, fieldInput} = await read();
  assert.deepEqual(payload, {content: []});
  const field = await adoptField(fieldInput);
  assert.equal(field.mapId, '910000000');
  assert.equal(field.npcOrderKeys.length, 6);
  // SHA-256 of JSON.stringify(await adoptField()) with the five Free Market portraits removed.
  assert.equal(sha256Hex(JSON.stringify(field)), 'c9d878d4114a7cb3b06d117abad3fd6961558935b580d362c16173906c4f592b');
});

test('World Travel exports the original hub keys and shared avatar inputs without other maps or physical packs', async t => {
  const {options, report, read, sidecar, sourceReport} = await fixture(t, readProductInput);
  const {fieldJson, npc} = JSON.parse(await readFile(sidecar));
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64');
  const content = collectRenderResources([JSON.parse(fieldJson).root, npc.nodes])
    .map(({resource: {namespace, key}}) => ({namespace, key, kind: 'resource', body: 'e30='}));
  function add(namespace, key, data = {}) {
    content.push({namespace, key, kind: namespace.startsWith('group.') ? 'group' : 'record', body: encode(data)});
  }
  add('struct.AdventureAvatarPlan', 'bootstrap');
  add('struct.AdventureAvatarPlan', 'feedback.hit');
  add('struct.AdventureInitialAvatar', 'default');
  add('struct.AdventureFieldPlan', 'bootstrap');
  add('struct.AdventureFieldPlan', 'map120000000');
  add('struct.AdventurePlayerAttackPlan', 'm86.player-attack');
  add('struct.AdventurePlayerSkillPlan', 'travel.v1', {config: {levels: {}}});
  add('struct.AdventureAudioPlan', 'default', {skills: {}});
  add('group.skill.Level', 'skill.5121003');
  add('group.skill.MorphFrame', 'morph.1001');
  add('group.skill.VisualFrame', 'skill.5121004');
  add('group.skill.VisualFrame', 'skill.5121005');
  add('group.effect.Frame', 'basic.Transform');
  add('group.effect.Frame', 'basic.TransformOnLadder');
  const physical = {content: [{namespace: 'struct.AdventureFieldPlan', key: 'map120000000', encoding: 'base64', body: 'e30='}]};
  const {sha256: payloadSha256} = await writePayload(options.payloadPath, physical);
  const product = await exportProductInput({...options, payloadSha256, logicalPayload: {content}});
  report.steps.product = {...product, deterministic: true};
  const {payload} = await read();
  assert.deepEqual((await readTravelInput({sourceRoot: options.productRoot, sourceReport})).payload, physical);
  assert.deepEqual(payload.content.filter(e => e.namespace === 'resource.Map'), content.filter(e => e.namespace === 'resource.Map'));
  assert.ok(!payload.content.some(e => e.key === 'map120000000'));
  const file = join(options.productRoot, product.bossSource.path);
  const changed = JSON.stringify({...payload, payloadSha256: sha256Hex('unrelated')});
  await writeFile(file, changed);
  await assert.rejects(read(), /Boss source input changed/);
  product.bossSource.sha256 = sha256Hex(changed);
  await assert.rejects(read(), /Boss source payload mismatch/);
  delete report.steps.product.bossSource;
  await assert.rejects(read(), /missing or unsupported Boss source input/);
});

test('rejects unadmitted, incomplete or ambiguously located inputs', async t => {
  const {report, read} = await fixture(t);
  for (const mutate of [
    r => r.route = 'snapshot',
    r => r.admission.differences.push('changed'),
    r => r.admission.outsideScope.push('unreviewed'),
    r => r.steps['source-view-from-wz'].identical = false,
    r => delete r.steps.product,
    r => r.steps.product.deterministic = false,
    r => r.steps.product.pathBase = 'staging',
    r => delete r.steps.product.payloadPath,
    r => delete r.steps.product.payloadSha256,
    r => delete r.steps.product.freeMarket.sha256,
    r => r.steps.product.payloadPath = '../renamed.json',
    r => r.steps.product.payloadPath = 'C:\\outside.json',
    r => r.steps.product.freeMarket.path = '/absolute.json',
    r => r.steps.product.freeMarket.formatVersion++,
    r => r.steps.product.freeMarket.fieldSha256 = sha256Hex('stale'),
    r => r.steps['source-view'].stamp = sha256Hex('stale'),
  ]) {
    const changed = structuredClone(report);
    mutate(changed);
    await assert.rejects(read(changed), {code: 'ERR_ASSERTION'}, String(mutate));
  }
});

test('rejects missing or changed files before decoding, even when the old staging layout exists', async t => {
  const {report, options, sidecar, read} = await fixture(t);
  report.steps.product.stagingDir = join(options.productRoot, 'staging', 'legacy');
  await writeFile(join(options.productRoot, 'adventure-island-installation-bundle.json'), '{"content":[]}');
  await writeFile(options.payloadPath, 'corrupt');
  await assert.rejects(read(), /source payload changed after admission/);
  await rm(options.payloadPath);
  await assert.rejects(read(), {code: 'ENOENT'});
  await writeFile(options.payloadPath, '{"content":[]}');
  await writeFile(sidecar, 'corrupt');
  await assert.rejects(read(), /Free Market input changed after admission/);
  await rm(sidecar);
  await assert.rejects(read(), {code: 'ENOENT'});
});

test('rechecks the NPC display, field and payload binding even for a rehashed input', async t => {
  const {report, sidecar, read} = await fixture(t);
  const input = await readFile(sidecar, 'utf8');
  for (const [mutate, message] of [
    [v => v.payloadSha256 = sha256Hex('different'), /payload mismatch/],
    [v => v.fieldJson += '\n', /reviewed Free Market source changed/],
    [v => v.npc.nodes.pop(), /NPC count mismatch/],
    [v => v.npc.orderKeys.reverse(), /NPC host mismatch/],
    [v => v.npc.planStamp = 'stale', /NPC plan mismatch/],
    [v => v.npc.nodes[0].tag = 'invalid', /invalid NPC display/],
  ]) {
    const changed = JSON.parse(input);
    mutate(changed);
    const body = JSON.stringify(changed);
    report.steps.product.freeMarket.sha256 = sha256Hex(body);
    await writeFile(sidecar, body);
    await assert.rejects(read(), message);
  }
});

test('a declared relative directory cannot redirect the payload outside the product', async t => {
  const {report, options, read} = await fixture(t);
  const outside = await mkdtemp(join(tmpdir(), 'external-input-'));
  t.after(() => rm(outside, {recursive: true, force: true}));
  await writeFile(join(outside, 'payload.json'), '{"content":[]}');
  await symlink(outside, join(options.productRoot, 'alias'), 'junction');
  report.steps.product.payloadPath = 'alias/payload.json';
  await assert.rejects(read(), /outside World Travel/);
});

test('WT isolated source stamp covers shared flow and settings, including nested menu files', async t => {
  const root = await mkdtemp(join(tmpdir(), 'flow-input-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const game = join(root, 'projects/world-travel');
  const shared = 'projects/shared';
  for (const name of ['msc', 'src/simulation', 'src/presentation', 'src/content', 'projects/shared/game-flow',
    'projects/shared/game-settings/basic']) {
    await mkdir(join(root, name), {recursive: true});
  }
  const modules = ['game-flow/base.mjs', 'game-flow/protocol.mjs', 'game-flow/session-input.mjs',
    'game-settings/avatar-page.mjs', 'game-settings/avatar-settings.mjs', 'game-settings/basic/page.mjs',
    'game-settings/form-page.mjs'];
  for (const name of modules) await writeFile(join(root, shared, name), 'export const revision = 1;\r\n');
  async function stamp() {
    const files = new Map();
    await collectSharedSources(game, files);
    assert.deepEqual([...files.keys()], modules.map(name => '../../' + shared + '/' + name));
    return sourceViewStamp(files, new Map());
  }
  let before = await stamp();
  for (const name of modules) {
    await writeFile(join(root, shared, name), 'export const revision = 2;\n');
    const after = await stamp();
    assert.notEqual(after, before, name);
    before = after;
  }
});
