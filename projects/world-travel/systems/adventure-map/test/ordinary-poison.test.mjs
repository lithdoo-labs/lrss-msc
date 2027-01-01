import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceControls} from '../combat/map-combat-phases.mjs';
import {canCleanse,cleanseAtTick} from '../combat/player-cleanse.mjs';
import {withOrdinaryPoison} from '../combat/mob/ordinary-poison.mjs';
import {createSkillRandom} from '../combat/mob/mob-skill-random.mjs';
import {deepCatalogStamp} from '../combat/mob/deep-map-stamps.mjs';

const affected = {frames: [{resource: {namespace: 'resource.MobSkill', key: '125/1/affected/0', contentVersion: 'version'},
  width: 26, height: 37, durationMs: 70, origin: [13, 28]}], pos: 1, repeat: 1};
const binding = {skillId: 125, level: 1, family: 'poison', probabilityPercent: 50, durationMs: 60000, clips: {affected}};
const hit = {kind: 'damage', amount: 1, sourceKind: 'ordinary', sourcePlacementId: 'p', sourceInstanceId: 'mob1',
  action: 'attack1', castSerial: 7};
const prior = {playerEffects: [], applicationSequence: 0};
const runtime = (seed = 1) => ({
  plan: {mapId: '230010100', ordinaryPoison: binding}, skillRandom: createSkillRandom(seed),
  instanceGeneration: 1, mobs: [{templateId: '4230201', instanceId: 'mob1', placementId: 'p',
    ordinaryAttack: {serial: 7, releaseResolved: true}}],
});

test('ordinary poison adds only the reviewed affected clip and never adds an active skill', async () => {
  const plan = {templates: [{templateId: '4230201', ordinaryAttacks: [{action: 'attack1', sourceType: 0, releaseAgeMs: 600}]}],
    skillContentStamp: 'base', ordinaryContentStamp: 'ordinary', preparedImages: []};
  const catalog = {templates: [{templateId: '8170000', bindings: [{...binding, cooldownMs: 10000, action: 'skill1'}]}],
    baseSkillStamp: 'base', ordinaryContentStamp: 'ordinary'};
  const field = {mobPoison: '125/1'};
  const signal = new AbortController().signal;
  const prepare = input => withOrdinaryPoison(input, field, {
    async record(...args) {
      assert.deepEqual(args, ['adventure', 'struct.AdventureMobSkillPlan', 'm10.deep-combat', {signal}]);
      return {value: catalog};
    },
  }, signal, (value, stamp) => {
    assert.equal(stamp, deepCatalogStamp);
    assert.equal(value, catalog);
    return value;
  });
  assert.equal(await withOrdinaryPoison(plan, {}), plan);
  const derived = await prepare(plan);
  assert.deepEqual(derived.ordinaryPoison, binding);
  assert.equal(derived.templates, plan.templates);
  assert.equal(plan.preparedImages.length, 0);
  assert.equal(derived.preparedImages.length, 1);
  assert.equal((await prepare(derived)).preparedImages.length, 1);
  await assert.rejects(prepare({...plan, templates: []}), /missing reviewed/);
  await assert.rejects(prepare({...plan, skillContentStamp: 'foreign'}), /foreign ordinary/);
  await assert.rejects(prepare({...plan, preparedImages: [{...derived.preparedImages[0], width: 28}]}), /conflicting/);
  await assert.rejects(withOrdinaryPoison(plan, {mobPoison: '125/2'}), /unsupported/);
});

test('only the accepted attack1 hit can roll poison, and a live slot ignores both passive and active repeats', () => {
  const draft = runtime();
  const success = advanceControls(prior, [], draft, hit);
  assert.equal(draft.skillRandom.cursor, 1);
  assert.deepEqual(success.playerEffects, [{family: 'poison', applicationSequence: 1, affected, elapsedMs: 0, remainingMs: 60000}]);
  const later = advanceControls(success, [{binding, templateId: '8170000', instanceId: 'other', serial: 1}], draft, hit);
  assert.equal(later.playerEffects[0].remainingMs, 59980);
  assert.equal(later.applicationSequence, 1);
  assert.equal(draft.skillRandom.cursor, 1);
  const failed = runtime(0);
  assert.deepEqual(advanceControls(prior, [], failed, hit).playerEffects, []);
  assert.equal(failed.skillRandom.cursor, 1);
  const fresh = runtime();
  const repeat = advanceControls(prior, [], fresh, hit);
  assert.deepEqual(repeat, success);
  assert.deepEqual(fresh.skillRandom, draft.skillRandom);
});

test('West clears an old poison before a new ordinary hit on the same tick', () => {
  const draft = runtime();
  let active = advanceControls(prior, [], draft, hit);
  for (let tick=0;tick<49;tick++) active=advanceControls(active,[],draft,null);
  assert.equal(canCleanse(active),false);
  assert.equal(canCleanse(active,20),true);
  const cleared = cleanseAtTick(active,20);
  assert.equal(cleared.playerEffects.length,0);
  assert.equal(active.playerEffects[0].elapsedMs,980);
  assert.equal(draft.skillRandom.cursor,1);
  const next = runtime();
  next.mobs[0].ordinaryAttack.serial++;
  const refreshed = advanceControls(cleared,[],next,{...hit,castSerial:8});
  assert.deepEqual(refreshed.playerEffects,[{family:'poison',applicationSequence:2,affected,elapsedMs:0,remainingMs:60000}]);
  assert.equal(canCleanse(refreshed),false);
  assert.equal(next.skillRandom.cursor,1);
});

test('blocked, missed, contact, stale and unrelated hits leave the skill random stream untouched', () => {
  const draft = runtime();
  const unchanged = draft.skillRandom;
  for (const outcome of [null, {...hit, kind: 'miss'}, {...hit, amount: 0}, {...hit, amount: -1},
    {...hit, amount: undefined}, {...hit, sourceKind: 'contact'}, {...hit, action: 'attack2'},
    {...hit, sourcePlacementId: 'other'}, {...hit, sourceInstanceId: 'other'}, {...hit, castSerial: 6}]) {
    assert.deepEqual(advanceControls(prior, [], draft, outcome).playerEffects, []);
  }
  draft.mobs[0].ordinaryAttack.releaseResolved = false;
  assert.deepEqual(advanceControls(prior, [], draft, hit).playerEffects, []);
  draft.mobs[0].ordinaryAttack.releaseResolved = true;
  draft.mobs[0].templateId = '8170000';
  assert.deepEqual(advanceControls(prior, [], draft, hit).playerEffects, []);
  draft.mobs[0].templateId = '4230201';
  delete draft.plan.ordinaryPoison;
  assert.deepEqual(advanceControls(prior, [], draft, hit).playerEffects, []);
  assert.equal(draft.skillRandom, unchanged);
});
