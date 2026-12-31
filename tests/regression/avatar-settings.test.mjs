import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {settings as battle} from '../../projects/boss-battle/systems/game-settings/settings.mjs';
import {bossDefaults} from '../../projects/boss-battle/test/settings-fixture.mjs';
import {createSettings, settings as travel} from '../../projects/world-travel/systems/game-settings/settings.mjs';
import {Handler} from '../../src/simulation/index.mjs';
import {mountTravelSettings} from '../../projects/world-travel/systems/game-settings/host.mjs';
import travelSubsystem from '../../projects/world-travel/systems/game-settings/subsystem.mjs';

const choice = {loadout: 'brawler', speed: 140, jump: 123};

test('Travel shares only avatar choices, with independent defaults, persistence and market activation', () => {
  assert.deepEqual(travel.fields.map(f => f.key), ['loadout', 'speed', 'jump']);
  assert.deepEqual(travel.fields.slice(1), battle.fields.slice(1, 3));
  assert.deepEqual(travel.fields[0].options.map(({value,label}) => [value,label]), [
    ['dragon-knight','龙骑士'], ['brawler','拳手'], ['ice-lightning','冰雷巫师'], ['fire-poison','火毒巫师'],
    ['blaze-wizard','炎术士'], ['bishop','主教'], ['archer','神射手'], ['marksman','箭神'],
    ['night-lord','隐士'], ['chief-bandit','侠盗'], ['captain','船长'],
    ['dawn-warrior','魂骑士'], ['paladin','圣骑士'], ['hero','英雄'], ['striker','奇袭者'],
  ]);
  assert.equal(createSettings({...choice,loadout:'captain'}).saved.loadout,'captain');
  assert.deepEqual(travel.fields[0].options,battle.fields[0].options);
  const dagger = travel.fields[0].options.find(item=>item.value==='chief-bandit');
  assert.match(dagger.description,/暗杀/);
  for (const {value:loadout,description} of travel.fields[0].options) {
    assert.doesNotMatch(description,/\b[QVXYZB]\b/,loadout);
    const restored = {...choice, loadout};
    const defaults = {zakumHpDivisor:500, balrogCount:1, ...bossDefaults};
    const sessions = [createSettings(restored), battle.createSettings(defaults, restored)];
    for (const session of sessions) {
      assert.equal(session.saved.loadout, loadout);
      session.arrived('910000000');
      assert.equal(session.active.loadout, loadout);
    }
  }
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
  const params = {key: 'avatar-setting', ...createSettings().panel('910000000')};
  const result = travelSubsystem(scope).frame({params, signal: new AbortController().signal});
  await nextTurn();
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
  assert.deepEqual(await result, {type: 'completed', value: {key: 'save', values: choice}});
  assert.ok(closed);
  assert.equal(handlers.size, 0);
});

test('Travel publishes saved movement through the Avatar only after market arrival and ignores late dialogs', async () => {
  const handler = new Handler({avatarId: 'player'});
  const controller = new AbortController();
  const source = {subsystemKey: 'adventure-map', targetKey: 'settings-launcher'};
  const sent = [], calls = [];
  let receive, closed = 0, map = '910000000';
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
  const frame = () => ({signal: new AbortController().signal});
  const resume = values => menu.resume({...frame(), params: {key: 'resume',
    ...(values ? {settings: {values}} : {})}});
  const installed = [];
  const menu = mountTravelSettings(scope, frame(), handler, {
    loadoutFor: id => ({equipment:{id,revision:'eq'},skills:{id,revision:'skills'}}),
    install: role => installed.push(role.equipment.id),
    mapId: () => map, signal: controller.signal, requestMenu: entry => calls.push(entry),
  });
  const restored = menu.restore();
  receive({name: 'settings.loaded', source, data: {values: {loadout: 'dragon-knight', speed: 110, jump: 124}}});
  await restored;
  menu.arrived();
  assert.deepEqual(handler.avatar.configuration.attributes, {speed: 110, jump: 100});
  map = '200000000';
  const old = receive;
  receive({name: 'settings.open', source});
  assert.deepEqual(calls, ['launcher']);
  assert.equal(menu.snapshot().market, false);
  menu.unbind();
  resume(choice);
  old({name: 'settings.open', source});
  old({name: 'settings.loaded', source, data: {values: {speed: 100}}});
  assert.deepEqual(calls, ['launcher']);
  assert.deepEqual(menu.snapshot().values, choice);
  assert.equal(menu.snapshot().active.speed, 110);
  assert.deepEqual(sent, [{targetKey: 'settings-launcher', name: 'settings.persist', data: {values: choice}}]);
  menu.arrived();
  assert.equal(handler.movementConfiguration({walkSpeed: 125, jumpSpeed: 555}).walkSpeed, 137.5);
  map = '910000000';
  menu.arrived();
  assert.deepEqual(handler.movementConfiguration({walkSpeed: 125, jumpSpeed: 555}), {walkSpeed: 175, jumpSpeed: 682.65});
  assert.deepEqual(installed, ['dragon-knight', 'brawler']);
  assert.equal(handler.avatar.configuration.skills.id, 'brawler');
  const before = handler.avatar.configuration;
  menu.unbind();
  resume();
  assert.equal(sent.length, 1, 'cancel must not persist');
  assert.equal(handler.avatar.configuration, before);
  menu.unbind();
  resume(choice);
  assert.equal(sent.length, 1, 'unchanged save must not persist');
  assert.equal(handler.avatar.configuration, before);
  menu.unbind();
  resume({...choice, speed: 100});
  assert.equal(handler.avatar.configuration.attributes.speed, 100);
  assert.equal(sent.length, 2);
  menu.close();
  receive({name: 'settings.open', source});
  assert.deepEqual(calls, ['launcher']);
  assert.equal(closed, 6);
  handler.close(0);
});

test('WT form distinguishes user cancel from framework abort and ignores late saves', async () => {
  const handlers = new Map();
  let targetKey;
  const scope = {
    presentationEvents: {createListener: () => ({
      on: (key, listener) => handlers.set(key, listener),
      close() {},
    })},
    content: {async record() { return {value: {}}; }},
    createRenderDomain({roots}) {
      targetKey = roots[0].key;
      return {close() {}};
    },
  };
  const form = travelSubsystem(scope);
  const params = {key: 'avatar-setting', ...createSettings().panel('910000000')};
  const call = signal => form.frame({params, signal});
  const cancel = call(new AbortController().signal);
  await nextTurn();
  const source = {subsystemKey: 'game-settings', targetKey};
  const previous = handlers.get(travel.channel);
  previous({name: 'settings.cancel', source});
  assert.deepEqual(await cancel, {type: 'completed', value: {key: 'cancel'}});
  const save = call(new AbortController().signal);
  await nextTurn();
  assert.notEqual(targetKey, source.targetKey);
  previous({name: 'settings.save', source, data: {values: params.values}});
  handlers.get(travel.channel)({name: 'settings.save', source, data: {values: params.values}});
  handlers.get(travel.channel)({name: 'settings.save', source: {...source, targetKey}, data: {values: choice}});
  assert.deepEqual(await save, {type: 'completed', value: {key: 'save', values: choice}});
  const controller = new AbortController();
  const aborted = call(controller.signal);
  controller.abort();
  assert.deepEqual(await aborted, {type: 'cancelled'});
});
