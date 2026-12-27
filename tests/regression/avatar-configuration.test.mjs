import test from 'node:test';
import assert from 'node:assert/strict';
import {createHost, Handler} from 'lrss-msc/simulation';

import {ailmentPolicy, applyAilment, stepAilments} from '../../src/simulation/actor/ailments.mjs';

const equipment = {id: 'equipment', revision: 'r1'};
const skills = {id: 'skills', revision: 'r2'};
const defaults = {equipment: null, skills: null, attributes: {speed: 100, jump: 100}};
const movement = {worldX: 2, worldY: 3, velocityX: 4, velocityY: 5};
const createHandler = configuration => new Handler({avatarId: 'player', configuration});
const map = () => ({installAvatarAccess(access) { this.avatar = access; }});

test('movement derives from each map and the committed snapshot without stacking, resetting or leaking', () => {
  const base = Object.freeze({walkSpeed: 125, jumpSpeed: 555, gravityAcc: 2000, swimSpeed: 140, walkForce: 140000});
  const other = Object.freeze({...base, walkSpeed: 100, jumpSpeed: 400});
  const player = createHandler(), peer = createHandler();
  player.prepareArrival(map(), {...movement}).install();
  assert.equal(player.movementConfiguration(base), base);
  const change = player.prepareAvatarConfiguration({attributes: {speed: 140, jump: 123}});
  assert.equal(player.movementConfiguration(base), base);
  change.publish();
  const current = player.movementConfiguration(base);
  assert.deepEqual(current, {...base, walkSpeed: 175, jumpSpeed: 682.65});
  assert.equal(player.movementConfiguration(base), current);
  assert.ok(Object.isFrozen(current));
  assert.equal(peer.movementConfiguration(base), base);
  player.prepareArrival(map(), {...movement}).install();
  assert.deepEqual(player.movementConfiguration(other), {...other, walkSpeed: 140, jumpSpeed: 492});
  player.prepareAvatarConfiguration({attributes: {speed: 140}}).commit();
  assert.deepEqual(player.movementConfiguration(base), current);
  player.prepareAvatarConfiguration({attributes: {speed: 100, jump: 100}}).commit();
  assert.equal(player.movementConfiguration(base), base);
  player.close();
  assert.throws(() => player.movementConfiguration(base), /closed/);
});

test('temporary slow applies on top of the walking cap, without changing the next jump or the map', () => {
  const player = createHandler({attributes: {speed: 120, jump: 110}});
  const base = {walkSpeed: 125, jumpSpeed: 555, gravityAcc: 2000, fallSpeed: 670};
  const ground = {segments: [{layer: 0, platform: 0, id: 1, x1: -500, y1: 0, x2: 500, y2: 0}]};
  const start = player.createMovement({worldX: 0, worldY: 0, segments: ground.segments});
  let state = start;
  for (const activeMotionScale of [0.5, 1]) {
    for (let i = 0; i < 10; i++) {
      state = player.stepMovement(state, {right: true}, ground, null, base, null, {activeMotionScale});
    }
    assert.equal(state.velocityX, 150 * activeMotionScale);
  }
  assert.equal(player.stepMovement(start, {}, ground, null, base, null, {jumpPressed: true}).velocityY, -570.5);
  assert.equal(base.jumpSpeed, 555);
  base.jumpSpeed = 500;
  assert.equal(player.movementConfiguration(base).jumpSpeed, 550);
});

test('one snapshot replaces all sets and attributes, without editing the live body or motion', () => {
  const handler = createHandler();
  handler.movement = {...movement};
  handler.actor.install({action: 'idle'});
  const previous = handler.avatar.configuration;
  assert.deepEqual(previous, defaults);
  const patch = {equipment: {...equipment}, skills: {...skills}, attributes: {speed: 137, jump: 111}};
  const candidate = handler.prepareAvatarConfiguration(patch);
  patch.skills.id = 'changed';
  patch.attributes.speed = 1;
  assert.deepEqual(candidate.result, {equipment, skills, attributes: {speed: 137, jump: 111}});
  assert.throws(() => { candidate.result.attributes.jump = 11; }, TypeError);
  assert.equal(handler.avatar.configuration, previous);
  const next = candidate.publish(() => assert.equal(handler.avatar.configuration, previous));
  assert.equal(next, handler.avatar.configuration);
  assert.equal(next, candidate.result);
  assert.deepEqual(handler.avatar.movement, movement);
  assert.deepEqual(handler.avatar.body, {action: 'idle'});
  assert.deepEqual(previous, defaults);
  assert.throws(() => candidate.publish(), {code: 'STALE_AVATAR_CONFIGURATION'});
});

test('constructor snapshots input and patches preserve omitted values and unrelated avatars', () => {
  const initial = {equipment: {...equipment}, skills, attributes: {jump: 123}};
  const handler = createHandler(initial);
  initial.equipment.revision = 'later';
  assert.deepEqual(handler.avatar.configuration, {equipment, skills, attributes: {speed: 100, jump: 123}});
  const next = handler.prepareAvatarConfiguration({attributes: {speed: 140}}).commit();
  assert.deepEqual(next, {equipment, skills, attributes: {speed: 140, jump: 123}});
  assert.throws(() => { next.equipment.id = 'x'; }, TypeError);
  handler.prepareAvatarConfiguration({skills: null}).commit();
  assert.deepEqual(handler.avatar.configuration, {...next, skills: null});
  handler.prepareAvatarConfiguration({equipment: null, attributes: {jump: 105}}).commit();
  assert.deepEqual(handler.avatar.configuration, {...defaults, attributes: {speed: 140, jump: 105}});
  assert.deepEqual(createHandler().avatar.configuration, defaults);
});

test('invalid initial data and patches cannot partially change the committed snapshot', () => {
  const handler = createHandler();
  const before = handler.avatar.configuration;
  const invalid = [null, [], 'x', {unknown: 1}, {equipment: undefined}, {equipment: {id: 'x'}},
    {skills: {...skills, revision: ''}}, {skills: {...skills, level: 1}}, {attributes: {walk: 10}},
    {attributes: null}, {attributes: []}, {equipment, skills, attributes: {jump: -1}},
    ...[NaN, Infinity, 0, undefined, '120', false].map(speed => ({attributes: {speed}}))];
  for (const patch of invalid) {
    assert.throws(() => createHandler(patch), TypeError);
    assert.throws(() => handler.prepareAvatarConfiguration(patch), TypeError);
    assert.equal(handler.avatar.configuration, before);
  }
});

test('cancel and abort invalidate only their own candidates, including pre-aborted signals', () => {
  const handler = createHandler();
  const abort = new AbortController();
  const cancelled = handler.prepareAvatarConfiguration({equipment});
  const pending = handler.prepareAvatarConfiguration({skills}, {signal: abort.signal});
  const winner = handler.prepareAvatarConfiguration({attributes: {jump: 112}});
  cancelled.cancel();
  abort.abort();
  const error = {code: 'AVATAR_CONFIGURATION_CANCELLED'};
  assert.throws(() => cancelled.commit(), error);
  assert.throws(() => pending.assertCurrent(), error);
  assert.throws(() => pending.publish(), error);
  assert.throws(() => handler.prepareAvatarConfiguration({}, {signal: abort.signal}), error);
  assert.deepEqual(handler.avatar.configuration, defaults);
  assert.equal(winner.commit().attributes.jump, 112);
});

test('publication failure keeps the old snapshot, nested publication and stale writes are rejected', () => {
  const handler = createHandler();
  const first = handler.prepareAvatarConfiguration({skills});
  const second = handler.prepareAvatarConfiguration({equipment});
  const stale = {code: 'STALE_AVATAR_CONFIGURATION'};
  assert.throws(() => first.publish(() => { throw Error('rejected'); }), /rejected/);
  assert.throws(() => first.publish(() => second.commit()), stale);
  assert.throws(() => first.publish(async () => {}), {code: 'ASYNC_PUBLICATION'});
  assert.deepEqual(handler.avatar.configuration, defaults);
  first.commit();
  handler.prepareAvatarConfiguration({skills: null}).commit();
  assert.deepEqual(handler.avatar.configuration, defaults);
  assert.throws(() => second.publish(), stale);
});

test('arrival preserves committed configuration and revokes pending changes even on return to the same map', () => {
  const handler = createHandler({skills});
  const a = map(), b = map();
  handler.prepareArrival(a, {...movement}).install();
  const before = handler.avatar.configuration;
  const pending = handler.prepareAvatarConfiguration({equipment});
  const arrival = handler.prepareArrival(b, {...movement});
  pending.assertCurrent();
  arrival.install();
  handler.prepareArrival(a, {...movement}).install();
  assert.throws(() => pending.publish(), {code: 'STALE_AVATAR_CONFIGURATION'});
  assert.equal(handler.avatar.configuration, before);
  const crossing = handler.prepareAvatarConfiguration({equipment});
  assert.throws(() => crossing.publish(() => handler.prepareArrival(b, {...movement}).install()),
    {code: 'STALE_AVATAR_CONFIGURATION'});
  assert.equal(handler.avatar.configuration, before);
  handler.prepareAvatarConfiguration({equipment}).commit();
  assert.deepEqual(handler.avatar.configuration, {...defaults, equipment, skills});
});

test('public host delegates to the same Handler, forwards signals and revokes access on close', async () => {
  const handler = createHandler();
  const host = createHost({definition: {version: 1}, adapter: {version: 1, create: () => handler}});
  const avatar = host.avatar;
  const change = await host.prepareAvatarConfiguration({skills});
  assert.equal(change.publish(), avatar.configuration);
  assert.equal(handler.avatar.configuration, avatar.configuration);
  assert.throws(() => host.prepareAvatarConfiguration({}, {signal: AbortSignal.abort()}),
    {code: 'AVATAR_CONFIGURATION_CANCELLED'});
  const pending = await host.prepareAvatarConfiguration({equipment});
  host.close();
  assert.throws(() => pending.commit(), {code: 'AVATAR_CONFIGURATION_CLOSED'});
  assert.throws(() => avatar.configuration, {code: 'HOST_CLOSED'});
  assert.throws(() => host.prepareAvatarConfiguration({}), {code: 'HOST_CLOSED'});
});

test('legacy adapters opt in explicitly, even if they already use a Handler internally', () => {
  const handler = createHandler();
  const host = createHost({definition: {version: 1}, adapter: {version: 1, create: () => ({
    avatar: handler.avatar, close: () => handler.close(),
  })}});
  assert.equal(host.avatar.configuration, undefined);
  assert.throws(() => host.prepareAvatarConfiguration({skills}), {code: 'UNSUPPORTED_CAPABILITY'});
  host.close();
});

test('slow expires and refreshes on the simulation clock without postponing cleanse', () => {
  for (const scale of [0, -1, 1.01, undefined, '0.8', Infinity, NaN]) {
    assert.throws(() => applyAilment([], 'slow', 0, 10000, 1000, scale), RangeError);
  }
  const first = Object.freeze(applyAilment([], 'slow', 0, 10000, 1000, 0.8).map(Object.freeze));
  assert.deepEqual(stepAilments(first, 980, true), first);
  assert.deepEqual(stepAilments(first, 1000, true), []);
  const again = applyAilment(first, 'slow', 5000, 10000, 1000, 0.8);
  assert.equal(first[0].until, 10000);
  assert.equal(ailmentPolicy(again, 5000).canCleanse, true);
  assert.deepEqual(stepAilments(again, 5000, true), []);
  const mixed = applyAilment(applyAilment(again, 'stun', 5000, 100, 0), 'seal', 5000, 200, 0);
  assert.equal(ailmentPolicy(mixed, 5080).stunned, true);
  assert.equal(ailmentPolicy(mixed, 5100).stunned, false);
  assert.equal(ailmentPolicy(mixed, 5100).canCast, false);
  assert.equal(ailmentPolicy(mixed, 5200).canCast, true);
  assert.equal(ailmentPolicy(mixed, 14980).activeMotionScale, 0.8);
  assert.equal(ailmentPolicy(mixed, 15000).activeMotionScale, 1);

  const player = createHandler({attributes: {speed: 140, jump: 100}});
  const base = Object.freeze({walkSpeed: 125, jumpSpeed: 555, gravityAcc: 2000, fallSpeed: 670});
  const ground = {segments: [{layer: 0, platform: 0, id: 1, x1: -500, y1: 0, x2: 500, y2: 0}]};
  const start = player.createMovement({worldX: 0, worldY: 0, segments: ground.segments});
  let state = start;
  for (let i = 0; i < 10; i++) {
    state = player.stepMovement(state, {right: true}, ground, null, base, null, ailmentPolicy(mixed, 14800 + i * 20));
  }
  assert.equal(state.velocityX, 140);
  const jump = now => player.stepMovement(start, {}, ground, null, base, null,
    {...ailmentPolicy(mixed, now), jumpPressed: true});
  assert.equal(jump(14980).velocityY, jump(15000).velocityY);
  assert.equal(player.movementConfiguration(base).walkSpeed, 175);
});
