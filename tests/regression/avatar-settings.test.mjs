import assert from 'node:assert/strict';
import test from 'node:test';
import {settings as battle} from '../../projects/boss-battle/systems/game-settings/settings.mjs';
import {createSettings, settings as travel} from '../../projects/world-travel/systems/game-settings/settings.mjs';
import {Handler} from '../../src/simulation/index.mjs';
import {mountTravelSettings} from '../../projects/world-travel/systems/game-settings/host.mjs';
import travelSubsystem from '../../projects/world-travel/systems/game-settings/subsystem.mjs';

const choice = {loadout: 'brawler', speed: 140, jump: 123};

test('Travel shares only avatar choices, with independent defaults, persistence and market activation', () => {
  assert.deepEqual(travel.fields.map(f => f.key), ['loadout', 'speed', 'jump']);
  assert.deepEqual(travel.fields.slice(1), battle.fields.slice(1, 3));
  assert.deepEqual(travel.fields[0].options.map(item => item.value), ['dragon-knight', 'brawler', 'ice-lightning', 'fire-poison', 'blaze-wizard', 'chief-bandit']);
  assert.equal(travel.validSettings({...choice, loadout: 'dragon-knight'}), true);
  assert.equal(createSettings({loadout: 'dragon-knight'}).saved.loadout, 'dragon-knight');
  for (const key of ['storageKey', 'namespace', 'channel', 'tag']) assert.notEqual(travel[key], battle[key]);
  const state = createSettings({speed: 150, jump: 120, balrogCount: 8});
  assert.deepEqual(state.active, {loadout: 'brawler', speed: 100, jump: 100});
  assert.deepEqual(state.saved, {...state.active, jump: 120});
  assert.equal(travel.validSettings({...choice, zakumHpDivisor: 1}), false);
  assert.equal(battle.validSettings(choice), false);
  state.save('200010000', choice);
  assert.equal(state.panel('200010000').market, false);
  assert.equal(state.active.speed, 100);
  assert.deepEqual(state.saved, choice);
  state.arrived('910000000');
  assert.deepEqual(state.active, choice);
});

test('Travel forwards only fresh navigation events and accepts saves from its own settings panel', async () => {
  const handlers = new Map(), sent = [];
  let root, closed = false;
  const scope = {
    presentationEvents: {
      createListener: ({channels}) => ({
        on: (channel, handler) => handlers.set(channel, handler),
        close: () => channels.forEach(channel => handlers.delete(channel)),
      }),
    },
    content: {async record(database, namespace, key) { return {value: [database, namespace, key]}; }},
    createRenderDomain({roots}) {
      [root] = roots;
      return {emit: event => sent.push(event), close: () => { closed = true; }};
    },
  };
  const params = createSettings().panel('910000000');
  const result = travelSubsystem(scope).frame({params, signal: new AbortController().signal});
  await Promise.resolve();
  assert.equal(root.tag, 'wt-settings');
  assert.deepEqual(root.data.fields[0], travel.fields[0]);
  assert.deepEqual(root.data.fields.slice(1), travel.fields.slice(1));
  assert.deepEqual(root.data.loadouts, ['adventure', 'struct.AdventureLoadouts', 'preview']);
  for (const [button, action, repeat] of [['down', 'down', true], ['left', 'up', false],
    ['south', 'down', false], ['right', 'down', false], ['start', 'down', false]]) {
    handlers.get('controls.event')({name: 'input.event', data: {button, action, repeat}});
  }
  assert.deepEqual(sent, ['right', 'start'].map(button => ({targetKey: root.key, name: 'navigate', data: {button}})));
  const save = (targetKey, values) => handlers.get('travel.settings')({
    source: {subsystemKey: 'game-settings', targetKey}, name: 'settings.save', data: {values},
  });
  save('other', params.values);
  save(root.key, {...choice, balrogCount: 4});
  save(root.key, choice);
  assert.deepEqual(await result, {type: 'completed', value: choice});
  assert.ok(closed);
  assert.equal(handlers.size, 0);
});

test('Travel publishes saved movement through the Avatar only after market arrival and ignores late dialogs', async () => {
  const handler = new Handler({avatarId: 'player'});
  const controller = new AbortController();
  const source = {subsystemKey: 'adventure-map', targetKey: 'settings-launcher'};
  const sent = [], calls = [];
  let receive, resets = 0, closed = 0, playable = false, map = '910000000';
  const scope = {
    presentationEvents: {createListener: () => ({on(channel, listener) {
      assert.equal(channel, travel.channel);
      receive = listener;
    }, close() { closed++; }})},
    createRenderDomain({roots}) {
      assert.equal(roots[0].tag, 'wt-settings-launcher');
      return {emit: event => sent.push(event), close() { closed++; }};
    },
  };
  const frame = {signal: controller.signal, call(key, params) {
    assert.equal(key, 'game-settings');
    const call = Promise.withResolvers();
    calls.push({...call, params});
    return call.promise;
  }};
  const installed = [];
  const menu = mountTravelSettings(scope, frame, handler, {
    loadoutFor: id => ({equipment:{id,revision:'eq'},skills:{id,revision:'skills'}}),
    install: role => installed.push(role.equipment.id),
    mapId: () => map, canOpen: () => playable, resetInput: () => resets++,
  });
  const restored = menu.restore();
  receive({name: 'settings.loaded', source, data: {values: {loadout: 'dragon-knight', speed: 110, jump: 124}}});
  await restored;
  menu.arrived();
  assert.deepEqual(handler.avatar.configuration.attributes, {speed: 110, jump: 100});
  await menu.open();
  assert.equal(calls.length, 0);
  map = '200000000';
  playable = true;
  const editing = menu.open();
  assert.ok(menu.paused);
  await menu.open();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params.market, false);
  calls[0].resolve({type: 'completed', value: choice});
  await editing;
  assert.equal(menu.paused, false);
  assert.equal(resets, 2);
  assert.deepEqual(sent, [{targetKey: 'settings-launcher', name: 'settings.persist', data: {values: choice}}]);
  menu.arrived();
  assert.equal(handler.movementConfiguration({walkSpeed: 125, jumpSpeed: 555}).walkSpeed, 137.5);
  map = '910000000';
  menu.arrived();
  assert.deepEqual(handler.movementConfiguration({walkSpeed: 125, jumpSpeed: 555}), {walkSpeed: 175, jumpSpeed: 682.65});
  assert.deepEqual(installed, ['dragon-knight', 'brawler']);
  assert.equal(handler.avatar.configuration.skills.id, 'brawler');
  const before = handler.avatar.configuration;
  const cancelled = menu.open();
  calls[1].resolve({type: 'cancelled'});
  await cancelled;
  assert.equal(handler.avatar.configuration, before);
  const late = menu.open();
  controller.abort();
  menu.close();
  calls[2].resolve({type: 'completed', value: {...choice, speed: 100}});
  await late;
  assert.equal(sent.length, 1);
  assert.equal(closed, 2);
  assert.equal(handler.avatar.configuration, before);
  handler.close(0);
});
