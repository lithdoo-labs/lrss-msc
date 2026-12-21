import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createHost, Handler} from 'lrss-msc/simulation';
import {avatarActionFor} from '../../src/simulation/avatar/avatar-equipment.mjs';
import {projectAvatarFromPlan} from '../../src/presentation/components/ms-avatar/src/plan-projection.mjs';
import {createAvatarEquipmentLoader, projectAvatarBody} from '../../src/presentation/appearance/avatar-equipment.mjs';
import {buildCanonicalAdventureAvatarContent} from '../../projects/world-travel/scripts/pwa/read-adventure-fsdb.mjs';

const {plan, feedbackPlans, entries} = await buildCanonicalAdventureAvatarContent();
const ref = {id: 'traveller', revision: 'v1'};
const record = {...ref, avatar: projectAvatarFromPlan(plan, {expressionPlans: feedbackPlans}),
  locomotionActions: plan.locomotionActions};
const resources = new Map(entries.filter(e => e.kind === 'resource').map(e =>
  [e.namespace + '/' + e.key, {contentVersion: 'sha256:' + createHash('sha256').update(e.bytes).digest('hex')}]));
const read = r => resources.get(r.namespace + '/' + r.key);
function setup(t, overrides = {}) {
  const loadEquipment = createAvatarEquipmentLoader({resolve: () => record, readResource: read, ...overrides});
  const handler = new Handler({avatarId: 'player', loadEquipment});
  const host = createHost({definition: {version: 1}, adapter: {version: 1, create: () => handler}});
  t.after(() => host.close());
  return {handler, host};
}

test('verified equipment prepares action, contact and visual frames together before publication', async t => {
  const source = structuredClone(record);
  Object.assign(source.avatar.attrs, {action: 'walk1', 'frame-index': '1', 'elapsed-ms': '250', opacity: '0'});
  let reads = 0;
  const {handler, host} = setup(t, {resolve: () => source, readResource(r) { reads++; return read(r); }});
  const change = await host.prepareAvatarConfiguration({equipment: ref, attributes: {speed: 120}});
  assert.equal(host.avatar.configuration.equipment, null);
  assert.equal(handler.equipment, null);
  assert.equal(host.avatar.equipment, undefined);
  const next = handler.equipmentFor(change), {body} = next;
  assert.equal(body.node.attrs.action, 'stand1');
  assert.equal(body.node.attrs['frame-index'], '0');
  assert.equal(body.node.attrs['elapsed-ms'], '0');
  assert.equal(body.node.attrs.opacity, undefined);
  assert.equal(reads, Object.keys(source.avatar.data.sprites.pages).length);
  assert.ok(Object.isFrozen(body.node.data.sprites.pages));
  source.avatar.children.length = 0;
  assert.equal(avatarActionFor({locomotion: 'stand'}, body.locomotion), 'stand1');
  assert.equal(avatarActionFor({locomotion: 'walk'}, body.locomotion), 'walk1');
  assert.equal(avatarActionFor({mode: 'climb', ropeContact: {l: 1}}, body.locomotion), 'ladder');
  for (const [name, clip] of Object.entries(body.actions)) {
    assert.equal(body.geometry[name].length, clip.frames.length);
    assert.equal(body.visual.expressions.default[name].length, clip.frames.length);
  }
  assert.equal(body.geometry.prone[0].mainRect.top, -31);
  assert.equal(body.geometry.stand1[0].mainRect.top, -65);
  const projected = projectAvatarBody(body, 'new-body', {action: 'walk1', facing: 'left'}, 2);
  assert.equal(projected.attrs.action, 'walk1');
  assert.equal(projected.children.length, record.avatar.children.length);
  assert.ok(projected.children.every(c => c.key.startsWith('new-body:')));
  assert.throws(() => change.publish(() => { throw Error('scene rejected'); }), /scene rejected/);
  assert.equal(handler.equipment, null);
  assert.equal(host.avatar.configuration.attributes.speed, 100);
  change.commit();
  assert.equal(handler.equipment, next);
  assert.deepEqual(host.avatar.configuration.equipment, ref);
  assert.equal(host.avatar.configuration.attributes.speed, 120);
  assert.throws(() => handler.equipmentFor(change), {code: 'STALE_AVATAR_CONFIGURATION'});
  const count = reads;
  (await host.prepareAvatarConfiguration({equipment: {...ref}, attributes: {jump: 115}})).commit();
  assert.equal(reads, count);
  assert.equal(handler.equipment, next);
  (await host.prepareAvatarConfiguration({equipment: null})).commit();
  assert.equal(handler.equipment, null);
  assert.equal(host.avatar.configuration.equipment, null);
});

test('refuse wrong revisions, incomplete clips, missing resources and stale atlas pages before changing the player', async t => {
  let replacement = record, fetch = read;
  const {handler, host} = setup(t, {resolve: () => replacement, readResource: r => fetch(r)});
  (await host.prepareAvatarConfiguration({equipment: ref})).commit();
  const first = handler.equipment, original = host.avatar.configuration;
  const request = () => host.prepareAvatarConfiguration({equipment: {...ref, revision: 'v2'}, attributes: {jump: 123}});
  await assert.rejects(request(), {code: 'UNKNOWN_AVATAR_EQUIPMENT'});
  const fresh = () => ({...structuredClone(record), revision: 'v2'});
  replacement = fresh();
  replacement.locomotionActions.walk = 'missing';
  await assert.rejects(request(), {code: 'MISSING_LOCOMOTION_ACTION'});
  replacement = fresh();
  delete replacement.avatar.data.expressions.hit;
  await assert.rejects(request(), {code: 'MISSING_CONTACT_FEEDBACK'});
  replacement = fresh();
  replacement.avatar.children.push(replacement.avatar.children[0]);
  await assert.rejects(request(), {code: 'INVALID_EQUIPMENT_ACTION'});
  replacement = fresh();
  replacement.avatar.children[0].data.clip.frames[0].layers[0].sprite = 'missing';
  await assert.rejects(request(), /missing/);
  replacement = fresh();
  for (const missing of [undefined, {contentVersion: 'stale'}]) {
    fetch = () => missing;
    await assert.rejects(request(), /Changed scene resource/);
  }
  assert.equal(handler.equipment, first);
  assert.equal(host.avatar.configuration, original);
  fetch = read;
  (await request()).commit();
  assert.equal(handler.equipment.revision, 'v2');
});

test('a custom adapter cannot bypass initial preparation or substitute a different equipment revision', async t => {
  const loadEquipment = async () => Object.freeze({...ref, revision: 'other'});
  assert.throws(() => new Handler({avatarId: 'player', loadEquipment, configuration: {equipment: ref}}),
    {code: 'UNPREPARED_AVATAR_EQUIPMENT'});
  const handler = new Handler({avatarId: 'player', loadEquipment});
  t.after(() => handler.close());
  await assert.rejects(handler.prepareAvatarConfiguration({equipment: ref}), {code: 'INVALID_AVATAR_EQUIPMENT'});
  assert.equal(handler.avatar.configuration.equipment, null);
  assert.equal(handler.equipment, null);
});

test('an equipment candidate cannot outlive an actor write, competing change, map transfer, cancellation or close', async t => {
  const {handler, host} = setup(t);
  const body = {action: 'idle'};
  handler.actor.install(body);
  const request = () => host.prepareAvatarConfiguration({equipment: ref});
  const first = await request();
  const other = setup(t);
  assert.throws(() => other.handler.equipmentFor(first), {code: 'UNKNOWN_EQUIPMENT_CANDIDATE'});
  body.action = 'walk';
  assert.throws(() => first.commit(), {code: 'STALE_BODY'});
  const late = await request();
  handler.actor.install({...body});
  assert.throws(() => late.commit(), {code: 'STALE_BODY'});
  const competitor = await request();
  (await host.prepareAvatarConfiguration({attributes: {jump: 110}})).commit();
  assert.throws(() => competitor.commit(), {code: 'STALE_AVATAR_CONFIGURATION'});
  const arrival = await request();
  handler.prepareArrival({installAvatarAccess() {}}, {worldX: 0, worldY: 0, velocityX: 0, velocityY: 0}).install();
  assert.throws(() => arrival.commit(), {code: 'STALE_AVATAR_CONFIGURATION'});
  const cancelled = await request();
  cancelled.cancel();
  assert.throws(() => cancelled.commit(), {code: 'AVATAR_CONFIGURATION_CANCELLED'});
  assert.equal(handler.equipment, null);
  const closed = await request();
  host.close();
  assert.throws(() => closed.commit(), {code: 'AVATAR_CONFIGURATION_CLOSED'});
});

test('resource admission stops after the current batch on abort and skips reads after stale resolution', async t => {
  const controller = new AbortController();
  let reads = 0;
  const {host} = setup(t, {readResource(r, {signal}) {
    assert.equal(signal, controller.signal);
    reads++;
    controller.abort();
    return read(r);
  }});
  await assert.rejects(host.prepareAvatarConfiguration({equipment: ref}, {signal: controller.signal}), {name: 'AbortError'});
  assert.ok(reads > 0 && reads <= 8);
  const other = setup(t, {resolve: async () => record, readResource: () => assert.fail('late resource read')});
  const change = other.host.prepareAvatarConfiguration({equipment: ref});
  other.handler.actor.install({action: 'walk'});
  await assert.rejects(change, {code: 'STALE_BODY'});
  assert.equal(other.handler.equipment, null);
});
