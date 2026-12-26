import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import test from 'node:test';
import {setImmediate as nextTurn} from 'node:timers/promises';
import travel from '../../projects/world-travel/systems/game-settings/subsystem.mjs';
import battle from '../../projects/boss-battle/systems/game-settings/subsystem.mjs';
import {createSettings as travelSettings, settings as wt} from '../../projects/world-travel/systems/game-settings/settings.mjs';
import {createSettings as battleSettings, settings as bb} from '../../projects/boss-battle/systems/game-settings/settings.mjs';

const market = '910000000';
const zakum = [
  ...Array.from({length: 8}, () => ({part: 'arm', maxHP: 501})),
  ...[1000, 1500, 2000].map(maxHP => ({part: 'body', maxHP})),
];
const travelPanel = travelSettings({speed: 130}).panel(market);
const battlePanel = battleSettings({zakum, zakumHpDivisor: 500, balrogCount: 2},
  {loadout: 'brawler', zakumHpDivisor: 40, balrogCount: 12}).panel(market);
const keyed = panel => ({key: 'game-setting', ...panel});
const complete = value => ({type: 'completed', value});

function harness(factory, {preview, failAt} = {}) {
  const reads = [], listeners = [], domains = [], events = [];
  const session = new AbortController();
  const app = factory({
    signal: session.signal,
    content: {
      async record(database, namespace, key, {signal}) {
        reads.push({database, namespace, key, signal});
        return preview ? preview(signal) : {value: {namespace}};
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

for (const [factory, model, panel, count] of [[travel, wt, travelPanel, 3], [battle, bb, battlePanel, 5]]) {
  test(model.tag + ' owns one form, reads its own preview and accepts exactly one matching save', async () => {
    const h = harness(factory);
    const run = h.call(keyed(panel));
    await nextTurn();
    assert.equal(h.domains.length, 1);
    assert.equal(h.listeners.length, 2);
    assert.ok(h.listeners.every(l => l.frame === run.frame));
    const {root} = h.domains[0];
    assert.equal(root.tag, model.tag);
    assert.equal(root.data.fields.length, count);
    assert.equal(h.reads.length, 1);
    assert.equal(h.reads[0].database, 'adventure');
    assert.equal(h.reads[0].key, 'preview');
    assert.equal(h.reads[0].namespace, model.namespace);
    assert.deepEqual(root.data.loadouts, {namespace: model.namespace});
    if (model === bb) {
      assert.deepEqual(root.data.fields[3].options[0].stats.map(s => s.value), [16, 2, 3, 4]);
      assert.deepEqual(root.data.fields[4].options.map(o => o.value), [1, 2, 4, 8, 12]);
      assert.deepEqual(root.data.values, {loadout: 'brawler', speed: 100, jump: 100, zakumHpDivisor: 40, balrogCount: 12});
    } else {
      assert.deepEqual(root.data.values, {loadout: 'brawler', speed: 130, jump: 100});
    }
    const values = {...panel.values, jump: 123};
    h.send(model.channel, 'settings.save', {values: panel.values}, {subsystemKey: 'base'});
    h.send(model.channel, 'settings.cancel', {}, {targetKey: 'other'});
    h.send(model.channel, 'settings.save', {values: {...values, speed: 999}});
    h.send(model.channel, 'settings.save', {values: model === bb ? travelPanel.values : battlePanel.values});
    h.send(model.channel, 'settings.save', {values});
    h.send(model.channel, 'settings.cancel');
    h.send('controls.event', 'input.event', {button: 'right', action: 'down', repeat: false});
    assert.deepEqual(await run.result, complete({key: 'save', values}));
    assert.deepEqual(h.events, []);
    h.clean(run.frame);
  });

  test(model.tag + ' rejects unknown, unregistered and malformed calls before reading a preview', async () => {
    const h = harness(factory);
    const unsupported = model === bb ? ['basic', 'map-router'] : [];
    for (const key of [...unsupported, 'toString', '__proto__', 1, null, 'game-settings']) {
      const result = await h.call({...panel, key}).result;
      assert.equal(result.type, 'failed');
      assert.equal(result.error.code, 'UNKNOWN_SETTINGS_PAGE');
    }
    const invalid = await h.call({...keyed(panel), active: null}).result;
    assert.equal(invalid.type, 'failed');
    assert.equal(h.reads.length + h.listeners.length + h.domains.length, 0);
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

test('only the configuration page reads previews, even across consecutive WT calls', async () => {
  const h = harness(travel);
  const basic = h.call({key: 'basic'});
  await nextTurn();
  assert.equal(h.domains[0].root.tag, 'wt-basic-menu');
  h.send(wt.channel, 'basic.choose', {key: 'save'});
  h.send(wt.channel, 'basic.choose', {key: 'map-router'});
  assert.deepEqual(await basic.result, complete({key: 'map-router'}));
  const map = h.call({key: 'map-router', mapId: market});
  await nextTurn();
  assert.equal(h.domains[1].root.tag, 'wt-map-router');
  const press = (button, repeat = false) => h.send('controls.event', 'input.event', {button, action: 'down', repeat});
  for (const key of ['start', 'south', 'right', 'left']) press(key);
  press('rightBumper', true);
  h.send(wt.channel, 'map.select', {id: 'unknown'});
  assert.equal(h.events.length, 0);
  for (const key of ['leftBumper', 'rightBumper', 'rightBumper']) press(key);
  assert.deepEqual(h.events.map(e => e.data.selected), ['WorldMap040', 'WorldMap020', 'WorldMap030']);
  assert.equal(h.domains.length, 2);
  assert.equal(h.reads.length, 0);
  press('east');
  assert.deepEqual(await map.result, complete({key: 'cancel'}));
  const next = h.call(keyed(travelPanel));
  await nextTurn();
  assert.equal(h.reads.length, 1);
  assert.equal(h.domains[2].root.tag, wt.tag);
  assert.equal(new Set(h.domains.map(d => d.root.key)).size, 3);
  h.send(wt.channel, 'settings.cancel');
  assert.deepEqual(await next.result, complete({key: 'cancel'}));
  h.clean(next.frame);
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

for (const reason of ['abort', 'shutdown', 'failed']) {
  test(reason + ' during a pending preview prevents a late mount and rejects concurrent calls', async () => {
    const pending = Promise.withResolvers();
    const h = harness(travel, {preview: () => pending.promise});
    const run = h.call(keyed(travelPanel));
    const duplicate = await h.call(keyed(travelPanel)).result;
    assert.equal(duplicate.error.code, 'SETTINGS_BUSY');
    assert.equal(h.reads.length, 1);
    if (reason === 'abort') run.abort();
    else await h.app[reason]();
    assert.deepEqual(await run.result, {type: 'cancelled'});
    pending.resolve({value: {}});
    await nextTurn();
    assert.equal(h.listeners.length + h.domains.length, 0);
    h.clean(run.frame);
  });
}

for (const [factory, model, panel] of [[battle, bb, battlePanel], [travel, wt, travelPanel]]) {
  test(model.tag + ' releases page listeners, domains and preview leases across 100 pauses and shutdown', async t => {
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
      const key = model === bb ? 'game-setting' : ['game-setting', 'map-router', 'cancel'][i % 3];
      if (model === wt) {
        await page({key: 'basic'}, key === 'cancel' ? 'settings.cancel' : 'basic.choose', {key}, {key});
      }
      if (key === 'game-setting') {
        await page(keyed(panel), 'settings.save', {values: panel.values}, {key: 'save', values: panel.values});
      } else if (key === 'map-router') {
        await page({key, mapId: market}, 'settings.cancel', {}, {key: 'cancel'});
      }
    }
    t.diagnostic(JSON.stringify({pages: h.domains.length, listenersClosed: h.listeners.length, reads: h.reads.length}));
    const pending = h.call(keyed(panel));
    await nextTurn();
    h.session.abort();
    assert.deepEqual(await pending.result, {type: 'cancelled'});
    h.clean(pending.frame);
  });
}
