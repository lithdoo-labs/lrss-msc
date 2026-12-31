import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import test from 'node:test';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {basicPage} from '../../projects/shared/game-settings/basic/page.mjs';
import {avatarPage} from '../../projects/shared/game-settings/avatar-page.mjs';
import {bossPage} from '../../projects/boss-battle/systems/game-settings/boss-page.mjs';
import travel from '../../projects/world-travel/systems/game-settings/subsystem.mjs';
import battle from '../../projects/boss-battle/systems/game-settings/subsystem.mjs';
import {createSettings as travelSettings, settings as wt} from '../../projects/world-travel/systems/game-settings/settings.mjs';
import {createSettings as battleSettings, settings as bb} from '../../projects/boss-battle/systems/game-settings/settings.mjs';

const market = '910000000';
const navigation = {key: 'map-router', mapId: market};
const mapNamespace = 'struct.AdventureWorldMapPlan';
const plan = {version: 1, regions: {}, mapImage: {}};
import {bossDefaults, bossDetails} from '../../projects/boss-battle/test/settings-fixture.mjs';
const zakum = [
  ...Array.from({length: 8}, () => ({part: 'arm', maxHP: 501})),
  ...[1000, 1500, 2000].map(maxHP => ({part: 'body', maxHP})),
];
const travelPanel = travelSettings({speed: 130}).panel(market);
const battlePanel = battleSettings({zakum, ...bossDetails, zakumHpDivisor: 500, balrogCount: 2},
  {loadout: 'brawler', zakumHpDivisor: 40, balrogCount: 12}).panel(market);
const keyed = ({market, values, active}) => ({key: 'avatar-setting', market, values, active});
const avatarValues = ({loadout, speed, jump}) => ({loadout, speed, jump});
const complete = value => ({type: 'completed', value});

function harness(factory, {preview, worldMap, failAt} = {}) {
  const reads = [], listeners = [], domains = [], events = [];
  const session = new AbortController();
  const app = factory({
    signal: session.signal,
    content: {
      async record(database, namespace, key, {signal}) {
        reads.push({database, namespace, key, signal});
        if (namespace === mapNamespace && key === 'default') return worldMap ? worldMap(signal) : {value: plan};
        if (key === 'preview') return preview ? preview(signal) : {value: {namespace}};
        throw new Error('Unexpected content record ' + namespace + '/' + key);
      },
    },
    presentationEvents: {
      createListener({frame, channels}) {
        if (failAt === 'consumer' && channels.includes('controls.event')) throw new Error('controls unavailable');
        const entry = {frame, handlers: new Map(), closes: 0,
          on(channel, handler) { entry.handlers.set(channel, handler); },
          close() { entry.closes++; },
        };
        listeners.push(entry);
        return entry;
      },
    },
    createRenderDomain({roots}) {
      if (failAt === 'domain') throw new Error('cannot mount');
      assert.equal(roots.length, 1);
      const domain = {root: roots[0], closes: 0,
        emit(event) { events.push(event); },
        close() { domain.closes++; },
      };
      domains.push(domain);
      return domain;
    },
  });
  function call(params) {
    const controller = new AbortController();
    const frame = {params, signal: controller.signal};
    const result = app.frame(frame);
    return {frame, result, abort: () => controller.abort()};
  }
  function handler(channel) {
    return listeners.findLast(l => l.handlers.has(channel)).handlers.get(channel);
  }
  function send(channel, name, data, source = {}) {
    handler(channel)({channel, name, data, source: {
      subsystemKey: 'game-settings', targetKey: domains.at(-1).root.key, ...source,
    }});
  }
  function clean(frame) {
    for (const entry of [...domains, ...listeners]) assert.equal(entry.closes, 1);
    assert.ok(reads.every(r => r.signal.aborted));
    assert.equal(getEventListeners(frame.signal, 'abort').length, 0);
    assert.equal(getEventListeners(session.signal, 'abort').length, 0);
  }
  return {app, session, reads, domains, events, listeners, call, handler, send, clean};
}

for (const [factory, model, panel] of [[travel, wt, travelPanel], [battle, bb, battlePanel]]) {
  test(model.tag + ' reads its own avatar preview and accepts exactly one matching save', async () => {
    const h = harness(factory);
    const run = h.call(keyed(panel));
    await nextTurn();
    assert.equal(h.domains.length, 1);
    assert.equal(h.listeners.length, 2);
    assert.ok(h.listeners.every(l => l.frame === run.frame));
    const {root} = h.domains[0];
    assert.equal(root.tag, model.tag);
    assert.equal(root.data.title, '角色配置');
    assert.equal(root.data.fields[0].label, '职业');
    assert.equal(root.data.fields.length, 3);
    assert.equal(h.reads.length, 1);
    assert.equal(h.reads[0].database, 'adventure');
    assert.equal(h.reads[0].key, 'preview');
    assert.equal(h.reads[0].namespace, model.namespace);
    assert.deepEqual(root.data.loadouts, {namespace: model.namespace});
    assert.deepEqual(root.data.values, avatarValues(panel.values));
    const values = {...panel.values, jump: 123};
    h.send(model.channel, 'settings.save', {values: root.data.values}, {subsystemKey: 'base'});
    h.send(model.channel, 'settings.cancel', {}, {targetKey: 'other'});
    h.send(model.channel, 'settings.save', {values: {...root.data.values, speed: 999}});
    h.send(model.channel, 'settings.save', {values: battlePanel.values});
    h.send(model.channel, 'settings.save', {values: avatarValues(values)});
    h.send(model.channel, 'settings.cancel');
    h.send('controls.event', 'input.event', {button: 'right', action: 'down', repeat: false});
    assert.deepEqual(await run.result, complete({key: 'save', values}));
    assert.deepEqual(h.events, []);
    h.clean(run.frame);
  });

  test(model.tag + ' rejects unknown, unregistered and malformed calls before reading a preview', async () => {
    const h = harness(factory);
    const unsupported = model === bb ? 'map-router' : 'boss-setting';
    for (const key of [unsupported, 'game-setting', 'toString', '__proto__', 1, null, 'game-settings']) {
      const result = await h.call({...panel, key}).result;
      assert.equal(result.type, 'failed');
      assert.equal(result.error.code, 'UNKNOWN_SETTINGS_PAGE');
    }
    const invalid = await h.call({...keyed(panel), active: null}).result;
    assert.equal(invalid.type, 'failed');
    assert.equal(h.reads.length + h.listeners.length + h.domains.length, 0);
  });
}

const save = (page, values) => page.onEvent({name: 'settings.save', data: {values}});
const preview = {async record() { return {value: {}}; }};

for (const [model, panel] of [[wt, travelPanel], [bb, battlePanel]]) {
  test(model.tag + ' avatar page exposes three choices and reads only its own preview', async () => {
    const {market, values, active} = panel;
    const signal = new AbortController().signal;
    const reads = [];
    const page = await avatarPage(model)({
      params: {market, values, active}, signal,
      content: {async record(...args) { reads.push(args); return {value: {brawler: {}}}; }},
    });
    assert.deepEqual(reads, [['adventure', model.namespace, 'preview', {signal}]]);
    assert.equal(page.tag, model.tag);
    assert.equal(page.data.title, '角色配置');
    assert.deepEqual(page.data.loadouts, {brawler: {}});
    assert.deepEqual(page.data.fields.map(f => [f.key, f.label]),
      [['loadout', '职业'], ['speed', '移动速度'], ['jump', '跳跃力']]);
    assert.deepEqual(page.data.fields.map(f => f.options), model.avatarFields.map(f => f.options));
    assert.equal(model.fields[0].label, '职业');
    assert.deepEqual(page.data.values, avatarValues(values));
    assert.deepEqual(page.data.active, avatarValues(active));
    assert.deepEqual(save(page, {...page.data.values, jump: 123}), {key: 'save', values: {...values, jump: 123}});
  });
}

test('BOSS page uses the pause snapshot for HP, with no avatar record or fields', async () => {
  let reads = 0;
  const page = await bossPage({params: battlePanel, content: {record() { reads++; }}});
  assert.equal(reads, 0);
  assert.equal(page.tag, bb.tag);
  assert.equal(page.data.title, 'BOSS 配置');
  assert.equal(Object.hasOwn(page.data, 'loadouts'), false);
  assert.deepEqual(page.data.values, {zakumHpDivisor: 40, balrogCount: 12, ...bossDefaults});
  assert.deepEqual(page.data.active, {zakumHpDivisor: 500, balrogCount: 2, ...bossDefaults});
  assert.deepEqual(page.data.fields.map(f => f.key), ['zakumHpDivisor', 'balrogCount', ...Object.keys(bossDefaults)]);
  const [hp, count] = page.data.fields;
  assert.deepEqual(hp.options[0].stats.map(s => s.value), [16, 2, 3, 4]);
  assert.deepEqual(hp.options.at(-1).stats.map(s => s.value), [4008, 1000, 1500, 2000]);
  assert.deepEqual(count.options.map(o => o.value), [1, 2, 4, 8, 12]);
  assert.deepEqual(page.onEvent({name: 'settings.cancel'}), {key: 'cancel'});
});

test('split forms reject malformed snapshots and missing, unknown, invalid or cross-page edits', async () => {
  for (const [prepare, bad] of [[avatarPage(bb), {speed: 105}], [bossPage, {balrogCount: '8'}]]) {
    for (const params of [{...battlePanel, market: 1}, {...battlePanel, values: travelPanel.values},
      {...battlePanel, active: {...battlePanel.active, zakumHpDivisor: 0}}]) {
      await assert.rejects(prepare({params, content: preview}), /Invalid settings snapshot/);
    }
    const page = await prepare({params: battlePanel, content: preview});
    const values = page.data.values;
    const missing = {...values};
    delete missing[Object.keys(missing)[0]];
    for (const invalid of [null, [], missing, {...values, ...bad}, {...values, other: 1}, battlePanel.values]) {
      assert.equal(save(page, invalid), undefined);
    }
    assert.deepEqual(save(page, values), {key: 'save', values: battlePanel.values});
  }
});

for (const first of ['avatar', 'boss']) {
  test('BB saves ' + first + ' first and preserves both pending edits until market arrival', async () => {
    const ship = '200090010';
    const legacy = {loadout: 'brawler', zakumHpDivisor: 40, balrogCount: 4};
    const state = battleSettings({zakum, ...bossDetails, zakumHpDivisor: 500, balrogCount: 2}, legacy);
    const initial = {...legacy, speed: 100, jump: 100, ...bossDefaults};
    assert.deepEqual(state.saved, initial);
    state.arrived(market);
    const edits = {
      avatar: [avatarPage(bb), {loadout: 'hero', speed: 140, jump: 123}],
      boss: [bossPage, {zakumHpDivisor: 250, balrogCount: 12, clockHpPreset: 4, pianusHpDivisor: 3, pianusMode: 'left'}],
    };
    let expected = initial;
    for (const key of first === 'avatar' ? ['avatar', 'boss'] : ['boss', 'avatar']) {
      const [prepare, change] = edits[key];
      const params = state.panel(ship);
      const page = await prepare({params, content: preview});
      assert.equal(page.data.market, false);
      const result = save(page, change);
      assert.deepEqual(params.values, expected);
      expected = {...expected, ...change};
      assert.deepEqual(result, {key: 'save', values: expected});
      state.save(ship, result.values);
      assert.deepEqual(state.saved, expected);
      assert.deepEqual(state.active, initial);
    }
    state.arrived(market);
    assert.deepEqual(state.active, expected);
  });
}

test('neither product accepts legacy calls without a page key', async () => {
  for (const [factory, panel] of [[battle, battlePanel], [travel, travelPanel]]) {
    const h = harness(factory);
    const result = await h.call(panel).result;
    assert.equal(result.error.code, 'UNKNOWN_SETTINGS_PAGE');
    assert.equal(h.reads.length, 0);
  }
});

test('shared menu uses the supplied two choices and keeps selection local to one page', () => {
  const menu = {tag: 'test-menu', choices: [{key: 'first'}, {key: 'second'}]};
  const page = basicPage(menu);
  const events = [];
  const press = (button, repeat = false) => page.onInput({button, action: 'down', repeat},
    (name, data) => events.push([name, data]));
  assert.equal(page.tag, menu.tag);
  assert.equal(page.data.selected, 'first');
  press('right', true);
  assert.deepEqual(press('south'), {key: 'first'});
  press('right');
  press('right');
  assert.deepEqual(events, [['basic.selected', {selected: 'second'}]]);
  assert.equal(basicPage(menu).data.selected, 'first');
  assert.deepEqual(press('south'), {key: 'second'});
  assert.equal(page.onEvent({name: 'basic.choose', data: {key: 'map-router'}}), undefined);
  assert.deepEqual(page.onEvent({name: 'basic.choose', data: {key: 'first'}}), {key: 'first'});
  assert.deepEqual(press('east'), {key: 'cancel'});
});

test('each WT page reads only its own record and tab switches reuse the current plan', async () => {
  const h = harness(travel);
  const basic = h.call({key: 'basic'});
  await nextTurn();
  assert.equal(h.domains[0].root.tag, 'wt-basic-menu');
  h.send(wt.channel, 'basic.choose', {key: 'save'});
  h.send(wt.channel, 'basic.choose', {key: 'map-router'});
  assert.deepEqual(await basic.result, complete({key: 'map-router'}));
  assert.equal(h.reads.length, 0);
  const map = h.call(navigation);
  await nextTurn();
  assert.equal(h.domains[1].root.tag, 'wt-map-router');
  const {data} = h.domains[1].root;
  assert.equal(data.mapId, market);
  assert.equal(data.selected, 'WorldMap020');
  assert.equal(data.plan, plan);
  assert.equal(h.reads[0].signal.aborted, false);
  const press = (button, repeat = false) => h.send('controls.event', 'input.event', {button, action: 'down', repeat});
  for (const key of ['start', 'south', 'right', 'left']) press(key);
  press('rightBumper', true);
  h.send(wt.channel, 'map.select', {id: 'unknown'});
  assert.equal(h.events.length, 0);
  for (const key of ['leftBumper', 'rightBumper', 'rightBumper']) press(key);
  assert.deepEqual(h.events.map(e => e.data.selected), ['WorldMap040', 'WorldMap020', 'WorldMap030']);
  assert.equal(h.domains.length, 2);
  assert.deepEqual(h.reads.map(r => [r.database, r.namespace, r.key]), [['adventure', mapNamespace, 'default']]);
  press('east');
  assert.deepEqual(await map.result, complete({key: 'cancel'}));
  h.clean(map.frame);
  const next = h.call(keyed(travelPanel));
  await nextTurn();
  assert.deepEqual(h.reads.map(r => r.key), ['default', 'preview']);
  assert.equal(h.domains[2].root.tag, wt.tag);
  assert.equal(new Set(h.domains.map(d => d.root.key)).size, 3);
  h.send(wt.channel, 'settings.cancel');
  assert.deepEqual(await next.result, complete({key: 'cancel'}));
  h.clean(next.frame);
});

test('navigation accepts V2, retains legacy browsing and rejects unknown versions', async () => {
  for (const version of [1, 2, 3]) {
    const value = {...plan, version};
    const h = harness(travel, {worldMap: () => ({value})});
    const run = h.call(navigation);
    await nextTurn();
    const {data} = h.domains[0].root;
    assert.equal(data.plan, version === 3 ? null : value);
    assert.equal(data.selected, 'WorldMap020');
    assert.equal(data.cursor, null);
    h.send(wt.channel, 'settings.cancel');
    assert.deepEqual(await run.result, complete({key: 'cancel'}));
    h.clean(run.frame);
  }
});

test('navigation locates the paused field once and accepts only its current visibility report', async () => {
  const mapId = '220080000';
  const field = (id, x, targetMapId) => ({id, position: [x, 0], mapIds: [targetMapId],
    action: {kind: 'field', targetMapId}});
  const value = {version: 2, regions: {
    WorldMap030: {spots: [{...field('32', 0, mapId), action: {kind: 'region', targetRegionId: 'WorldMap031'}}]},
    WorldMap031: {spots: [field('0', 0, '220050300'), field('11', 10, mapId)]},
  }};
  const h = harness(travel, {worldMap: () => ({value})});
  const press = button => h.send('controls.event', 'input.event', {button, action: 'down', repeat: false});
  const visible = (id, revision, request) => h.send(wt.channel, 'map.visibility', {id, revision, request, ready: true});
  const state = (...down) => h.send('controls.state', 'input.state', {down});
  async function open(count) {
    const events = h.events.length;
    const run = h.call({...navigation, mapId});
    await nextTurn();
    const {data} = h.domains.at(-1).root;
    assert.deepEqual([data.mapId, data.selected, data.revision, data.cursor.spotId, data.cursor.here],
      [mapId, 'WorldMap031', 0, '11', true]);
    assert.equal(h.reads.length, count);
    assert.equal(h.events.length, events);
    return run;
  }
  const first = await open(1);
  visible('WorldMap020', 0, 1);
  press('left');
  assert.deepEqual(h.events, []);
  visible('WorldMap031', 0, 2);
  assert.deepEqual([h.events[0].name, h.events[0].data], ['map.ready', {request: 2}]);
  press('left');
  assert.equal(h.events.at(-1).data.spotId, '0');
  press('leftBumper');
  const entrance = h.events.at(-1).data;
  assert.deepEqual([entrance.selected, entrance.revision, entrance.cursor.spotId, entrance.cursor.here],
    ['WorldMap030', 1, '32', false]);
  press('rightBumper');
  assert.equal(h.events.at(-1).data.cursor.spotId, '0');
  visible('WorldMap031', 0, 3);
  visible('WorldMap030', 2, 4);
  state('south');
  press('south');
  press('right');
  assert.deepEqual(h.events.map(e => e.name), ['map.ready', 'map.cursor', 'map.selected', 'map.selected']);
  visible('WorldMap031', 2, 5);
  press('south');
  state();
  assert.deepEqual(h.events.slice(4).map(e => [e.name, e.data.request]), [['map.ready', 5]]);
  h.send(wt.channel, 'map.select', {id: 'WorldMap040'});
  press('rightBumper');
  press('leftBumper');
  assert.deepEqual(h.events.slice(5).map(e => [e.data.selected, e.data.revision]),
    [['WorldMap040', 3], ['WorldMap020', 4], ['WorldMap040', 5]]);
  assert.equal(h.reads.length, 1);
  press('east');
  assert.deepEqual(await first.result, complete({key: 'cancel'}));
  const second = await open(2);
  press('east');
  assert.deepEqual(await second.result, complete({key: 'cancel'}));
  h.clean(second.frame);
});

test('a failed map read leaves tabs and cancel usable, and the next open retries from 020', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  let attempts = 0;
  const h = harness(travel, {worldMap() {
    if (++attempts === 1) throw new Error('missing plan');
    return {value: plan};
  }});
  for (const expected of [null, plan]) {
    const run = h.call(navigation);
    await nextTurn();
    const {data} = h.domains.at(-1).root;
    assert.equal(data.plan, expected);
    assert.equal(data.selected, 'WorldMap020');
    h.send(wt.channel, 'map.select', {id: 'WorldMap031'});
    assert.equal(h.events.at(-1).data.selected, 'WorldMap031');
    h.send(wt.channel, 'settings.cancel');
    assert.deepEqual(await run.result, complete({key: 'cancel'}));
    h.clean(run.frame);
  }
  assert.equal(attempts, 2);
  assert.equal(warn.mock.callCount(), 1);
});

test('preview failure leaves the form usable and framework abort releases the mounted window', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const h = harness(travel, {preview() { throw new Error('missing preview'); }});
  const run = h.call(keyed(travelPanel));
  await nextTurn();
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(h.domains[0].root.data.loadouts, null);
  h.send('controls.event', 'input.event', {button: 'down', action: 'down', repeat: false});
  assert.equal(h.events.length, 1);
  run.abort();
  assert.deepEqual(await run.result, {type: 'cancelled'});
  h.clean(run.frame);
});

for (const failAt of ['domain', 'consumer']) {
  test('partial mount failure at ' + failAt + ' releases every acquired resource', async () => {
    const h = harness(travel, {failAt});
    const run = h.call(keyed(travelPanel));
    const result = await run.result;
    assert.equal(result.type, 'failed');
    assert.equal(result.error.code, 'SETTINGS_PAGE_FAILED');
    assert.equal(h.domains.length, failAt === 'domain' ? 0 : 1);
    h.clean(run.frame);
  });
}

for (const [record, params] of [['preview', keyed(travelPanel)], ['worldMap', navigation]]) {
  for (const reason of ['abort', 'shutdown', 'failed', 'session']) {
    test(reason + ' during a pending ' + record + ' prevents a late mount and rejects concurrent calls', async () => {
      const pending = Promise.withResolvers();
      const h = harness(travel, {[record]: () => pending.promise});
      const run = h.call(params);
      const duplicate = await h.call(keyed(travelPanel)).result;
      assert.equal(duplicate.error.code, 'SETTINGS_BUSY');
      assert.equal(h.reads.length, 1);
      if (reason === 'abort') run.abort();
      else if (reason === 'session') h.session.abort();
      else await h.app[reason]();
      assert.deepEqual(await run.result, {type: 'cancelled'});
      assert.equal(h.reads[0].signal.aborted, true);
      if (reason === 'session') pending.reject(new Error('late read failure'));
      else pending.resolve({value: record === 'worldMap' ? plan : {}});
      await nextTurn();
      assert.equal(h.listeners.length + h.domains.length, 0);
      h.clean(run.frame);
    });
  }
}

test('session exit closes a mounted router and rejects queued tab and input events', async () => {
  const h = harness(travel);
  const run = h.call(navigation);
  await nextTurn();
  assert.equal(h.domains[0].root.tag, 'wt-map-router');
  assert.equal(h.listeners.length, 2);
  h.session.abort();
  assert.deepEqual(await run.result, {type: 'cancelled'});
  h.send(wt.channel, 'map.select', {id: 'WorldMap040'});
  h.send('controls.event', 'input.event', {button: 'rightBumper', action: 'down', repeat: false});
  assert.deepEqual(h.events, []);
  h.clean(run.frame);
});

for (const [factory, model, panel] of [[battle, bb, battlePanel], [travel, wt, travelPanel]]) {
  test(model.tag + ' releases page listeners, domains and content reads across 100 pauses and shutdown', async t => {
    const h = harness(factory);
    async function page(params, event, data, expected) {
      const run = h.call(params);
      await nextTurn();
      assert.equal(h.listeners.filter(l => !l.closes).length, 2);
      assert.equal(h.domains.filter(d => !d.closes).length, 1);
      h.send(model.channel, event, data);
      assert.deepEqual(await run.result, complete(expected));
      h.clean(run.frame);
    }
    for (let i = 0; i < 100; i++) {
      const key = ['avatar-setting', model === bb ? 'boss-setting' : 'map-router', 'cancel'][i % 3];
      await page({key: 'basic'}, key === 'cancel' ? 'settings.cancel' : 'basic.choose', {key}, {key});
      if (key === 'avatar-setting') {
        await page(keyed(panel), 'settings.save', {values: avatarValues(panel.values)}, {key: 'save', values: panel.values});
      } else if (key === 'boss-setting') {
        const values = {zakumHpDivisor: 250, balrogCount: 8, ...bossDefaults};
        await page({key, ...panel}, 'settings.save', {values}, {key: 'save', values: {...panel.values, ...values}});
      } else if (key === 'map-router') {
        await page({key, mapId: market}, 'settings.cancel', {}, {key: 'cancel'});
      }
    }
    assert.equal(h.domains.length, 167);
    assert.equal(h.reads.filter(r => r.key === 'preview').length, 34);
    assert.equal(h.reads.filter(r => r.namespace === mapNamespace).length, model === wt ? 33 : 0);
    t.diagnostic(JSON.stringify({pages: h.domains.length, listenersClosed: h.listeners.length, reads: h.reads.length}));
    const pending = h.call(keyed(panel));
    await nextTurn();
    h.session.abort();
    assert.deepEqual(await pending.result, {type: 'cancelled'});
    h.clean(pending.frame);
  });
}

test('navigation accepts only visible current revisions and remembers each tab independently', async () => {
  const point = (id, x) => ({id, position: [x, 0], mapIds: ['200000000'], name: '目标 ' + id,
    action: {kind: 'field', targetMapId: '200000000', spawnSourceOrder: 0}});
  const region = {spots: [point('0', 0), point('17', 20)]};
  const value = {version: 2, regions: {WorldMap020: region, WorldMap030: region}};
  const h = harness(travel, {worldMap: () => ({value})});
  const run = h.call(navigation);
  await nextTurn();
  const ready = (revision, id = 'WorldMap020') => h.send(wt.channel, 'map.visibility', {id, revision, ready: true});
  const press = (button, repeat = false) => h.send('controls.event', 'input.event', {button, action: 'down', repeat});
  assert.equal(h.domains[0].root.data.cursor.spotId, '0');
  press('right');
  ready(0);
  press('right', true);
  assert.equal(h.events.length, 0);
  press('right');
  assert.equal(h.events.at(-1).data.spotId, '17');
  press('rightBumper');
  assert.equal(h.events.at(-1).data.cursor.spotId, '0');
  ready(1, 'WorldMap030');
  press('leftBumper');
  assert.equal(h.events.at(-1).data.cursor.spotId, '17');
  ready(0);
  press('left');
  assert.equal(h.events.length, 3);
  ready(2);
  press('left');
  assert.equal(h.events.at(-1).data.spotId, '0');
  press('east');
  assert.deepEqual(await run.result, complete({key: 'cancel'}));
  h.clean(run.frame);
});

for (const mode of ['complete', 'here', 'lost', 'changed', 'tab', 'hidden', 'cancel', 'abort', 'shutdown', 'region']) {
  test('navigation hold has one owner and handles ' + mode, async t => {
    t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 1000});
    t.mock.method(performance, 'now', () => Date.now());
    const id = 'WorldMap020', target = '200000000';
    const action = mode === 'region' ? {kind: 'region', targetRegionId: 'WorldMap031'} :
      {kind: 'field', targetMapId: target, spawnSourceOrder: 0};
    const spot = {id: '0', position: [0, 0], name: 'Test', action, mapIds: [target]};
    const value = {version: 2, regions: {[id]: {spots: [spot, {...spot, id: '2', position: [1, 0]}]}}};
    const h = harness(travel, {worldMap: () => ({value})});
    const run = h.call(mode === 'here' ? {...navigation, mapId: target} : navigation);
    await nextTurn();
    const state = (...down) => h.send('controls.state', 'input.state', {down});
    const press = (button, repeat = false) => h.send('controls.event', 'input.event', {button, action: 'down', repeat});
    const visible = ready => h.send(wt.channel, 'map.visibility', {id, ready, revision: 0});
    visible(true);
    state('south');
    press('south', true);
    t.mock.timers.tick(750);
    assert.equal(h.events.length, 0);
    state();
    state('south');
    press('south');
    t.mock.timers.tick(599);
    assert.equal(h.events.length, mode === 'here' ? 0 : 1);
    if (mode === 'hidden') visible(false);
    if (mode === 'changed') press('right');
    if (mode === 'tab') press('leftBumper');
    if (mode === 'lost') state();
    if (mode === 'cancel') press('east');
    if (mode === 'abort') run.abort();
    if (mode === 'shutdown') h.app.shutdown();
    t.mock.timers.tick(1500);
    if (mode === 'region') {
      assert.equal(h.events.at(-1).data.selected, 'WorldMap031');
      assert.equal(h.events.filter(e => e.name === 'map.selected').length, 1);
    }
    if (mode === 'complete') {
      press('east');
      assert.deepEqual(await run.result, complete({key: 'travel', regionId: id, spotId: '0'}));
    } else if (['abort', 'shutdown'].includes(mode)) {
      assert.deepEqual(await run.result, {type: 'cancelled'});
    } else {
      assert.equal(h.domains[0].closes, 0);
      press('east');
      assert.deepEqual(await run.result, complete({key: 'cancel'}));
    }
    h.clean(run.frame);
  });
}
