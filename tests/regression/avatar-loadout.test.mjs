import assert from 'node:assert/strict';
import test from 'node:test';
import {createHost, Handler, PlayerSkillRegistry} from 'lrss-msc/simulation';

const ref = id => ({id, revision: 'v1'});
const preset = id => ({equipment: ref(id), skills: ref(id)});
const target = {...preset('axe'), attributes: {speed: 140, jump: 123}};
const movement = {worldX: 30, worldY: 44, velocityX: 15, velocityY: -40, facing: 'left'};
const casting = {action: 'swing', activeCast: 'sword', effects: ['trail'], repeat: 'east', form: 'powered'};

async function setup(t) {
  const registry = new PlayerSkillRegistry();
  for (const id of ['sword', 'axe']) registry.register({
    ...ref(id), version: 1, action: id + '-strike', nodes: [{operation: 'hit', atMs: 50}],
  });
  let revision = 0;
  const calls = [];
  const adapter = {
    loadEquipment(reference) {
      calls.push('equipment');
      const weapon = reference.id === 'alt-sword' ? 'sword' : reference.id;
      return Object.freeze({...reference, action: weapon + '-strike'});
    },
    loadSkills(reference, {equipment}) {
      calls.push('skills');
      return registry.bindSet({...reference, version: 1, attacks: [{...reference, form: 'normal'}],
        forms: {normal: {bindings: {east: reference.id}}}},
      {buttons: ['east'], actionsByForm: {normal: [equipment?.action]}});
    },
    resetSkillState(body) {
      calls.push('reset');
      return {...body, action: 'idle', form: 'normal', activeCast: null, effects: [], repeat: null};
    },
    async prepareLoadout({equipment, skills, body, movement, assertCurrent}) {
      calls.push('loadout');
      const action = body?.action ?? 'idle';
      const presentation = Object.freeze({weapon: equipment?.id, facing: movement.facing, action});
      const combat = Object.freeze({binding: skills?.command('normal', 'east')});
      await adapter.wait?.();
      assertCurrent();
      return {body: {...body, action}, presentation, combat, ...adapter.override};
    },
    loadoutRevision: () => revision,
  };
  const handler = new Handler({avatarId: 'hero', ...adapter});
  handler.movement = {...movement};
  const host = createHost({definition: {version: 1}, adapter: {version: 1, create: () => handler}});
  t.after(() => host.close());
  const prepare = (patch = target, options) => host.prepareAvatarConfiguration(patch, options);
  (await prepare(preset('sword'))).commit();
  handler.actor.install(structuredClone(casting));
  calls.length = 0;
  const {equipment, skills, loadout} = handler;
  const {configuration} = host.avatar;
  function unchanged() {
    assert.equal(handler.equipment, equipment);
    assert.equal(handler.skills, skills);
    assert.equal(handler.loadout, loadout);
    assert.equal(host.avatar.configuration, configuration);
    assert.deepEqual(host.avatar.body, casting);
  }
  return {handler, host, prepare, unchanged, adapter, calls, advance: () => revision++};
}

test('one publication installs the prepared body, combat, presentation, bindings and movement attributes', async t => {
  const {handler, host, prepare, unchanged, calls} = await setup(t);
  const originalMovement = handler.movement;
  const oldRevision = handler.actor.revision;
  const change = await prepare();
  assert.deepEqual(calls, ['equipment', 'skills', 'reset', 'loadout']);
  const plan = handler.loadoutFor(change);
  assert.equal(plan.combat.binding.definition, handler.skillsFor(change).command('normal', 'east').definition);
  assert.deepEqual(plan.presentation, {weapon: 'axe', facing: 'left', action: 'idle'});
  assert.equal(host.avatar.loadout, undefined);
  assert.ok(Object.isFrozen(plan));
  assert.throws(() => change.publish(() => { unchanged(); throw Error('renderer rejected'); }), /renderer rejected/);
  assert.throws(() => change.publish(async () => {}), /ASYNC_PUBLICATION/);
  unchanged();
  assert.equal(handler.actor.revision, oldRevision);
  assert.equal(change.publish(unchanged), host.avatar.configuration);
  assert.equal(handler.actor.revision, oldRevision + 1);
  assert.equal(handler.loadout, plan);
  assert.deepEqual(host.avatar.configuration, target);
  assert.deepEqual(host.avatar.body, {action: 'idle', activeCast: null, effects: [], repeat: null, form: 'normal'});
  assert.equal(handler.movement, originalMovement);
  assert.throws(() => handler.loadoutFor(change), /STALE/);
  const empty = await prepare({equipment: null, skills: null});
  empty.commit();
  assert.equal(handler.skills, null);
  assert.equal(handler.equipment, null);
  assert.equal(handler.loadout.combat.binding, undefined);
});

test('retained skills are checked against new equipment, while attributes alone preserve the live cast', async t => {
  const {handler, prepare, unchanged, calls} = await setup(t);
  await assert.rejects(prepare({equipment: ref('axe')}), {code: 'MISSING_SKILL_ACTION'});
  unchanged();
  calls.length = 0;
  (await prepare({equipment: ref('alt-sword')})).commit();
  assert.deepEqual(calls, ['equipment', 'skills', 'loadout']);
  assert.deepEqual(handler.avatar.body, casting);
  const {loadout, skills} = handler;
  const revision = handler.actor.revision;
  calls.length = 0;
  const attributes = await prepare({skills: ref('sword'), attributes: {jump: 115}});
  assert.equal(handler.loadoutFor(attributes), loadout);
  attributes.commit();
  assert.equal(handler.skills, skills);
  assert.equal(handler.actor.revision, revision);
  assert.deepEqual(calls, []);
  assert.equal(handler.avatar.configuration.attributes.jump, 115);
});

test('resource rejection, invalid body or incomplete presentation/combat cannot commit a partial loadout', async t => {
  assert.throws(() => new Handler({avatarId: 'a', prepareLoadout() {}}), /INVALID_LOADOUT_ADAPTER/);
  const {prepare, unchanged, adapter} = await setup(t);
  adapter.wait = () => { throw new Error('missing effect'); };
  await assert.rejects(prepare(), /missing effect/);
  unchanged();
  adapter.wait = undefined;
  for (adapter.override of [{presentation: {}}, {combat: null}, {combat: Promise.resolve()}, {body: {time: NaN}}]) {
    await assert.rejects(prepare(), TypeError);
    unchanged();
  }
});

test('an intervening movement, combat driver, adapter revision or map change invalidates the whole candidate', async t => {
  const {prepare, handler, unchanged, advance} = await setup(t);
  const other = await setup(t);
  for (const invalidate of [
    () => { handler.movement = {...movement, worldX: 85}; },
    () => { handler.combat = {close() {}}; },
    advance,
    () => handler.prepareArrival({installAvatarAccess() {}}, {...movement}).install(),
  ]) {
    const change = await prepare();
    assert.throws(() => other.handler.loadoutFor(change), /UNKNOWN_LOADOUT_CANDIDATE/);
    invalidate();
    assert.throws(() => change.publish(() => assert.fail('stale publish')), /STALE_AVATAR/);
    unchanged();
  }
  const change = await prepare();
  assert.throws(() => change.publish(advance), /STALE_AVATAR_LOADOUT/);
  unchanged();
});

test('late scene preparation loses to abort, an actor write, a competing commit or host shutdown', async t => {
  for (const event of ['abort', 'body', 'commit', 'close']) {
    const {prepare, handler, host, adapter} = await setup(t);
    const controller = new AbortController();
    let ready, resume;
    const start = new Promise(resolve => { ready = resolve; });
    adapter.wait = () => new Promise(resolve => { resume = resolve; ready(); });
    const pending = prepare(target, {signal: controller.signal});
    await start;
    if (event === 'abort') controller.abort();
    if (event === 'body') handler.actor.install({activeCast: 'new'});
    if (event === 'commit') (await prepare({attributes: {speed: 110}})).commit();
    if (event === 'close') host.close();
    resume();
    await assert.rejects(pending, /CANCELLED|STALE|CLOSED/);
    if (event === 'close') continue;
    assert.equal(handler.loadout.combat.binding.skillId, 'sword');
    assert.equal(host.avatar.body.activeCast, event === 'body' ? 'new' : 'sword');
    assert.equal(host.avatar.configuration.attributes.speed, event === 'commit' ? 110 : 100);
  }
});
