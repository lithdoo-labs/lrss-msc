import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import test from 'node:test';
import {runGameFlow} from '../../projects/shared/game-flow/base.mjs';
import {initialCall, nextCall, pageCall} from '../../projects/shared/game-flow/protocol.mjs';
import {routes as wt} from '../../projects/world-travel/systems/base/routes.mjs';
import {routes as bb} from '../../projects/boss-battle/systems/base/routes.mjs';
import {createSettings as travelSettings} from '../../projects/world-travel/systems/game-settings/settings.mjs';
import {createSettings as battleSettings} from '../../projects/boss-battle/systems/game-settings/settings.mjs';
import {bossDetails} from '../../projects/boss-battle/test/settings-fixture.mjs';

const launch = {settings: true, mapStateCache: {maxInactiveMaps: 3, inactiveTtlMs: 300000}};
const initial = ['adventure-map', {...launch, key: 'initial'}];
const basic = ['game-settings', {key: 'basic'}];
const resume = ['adventure-map', {key: 'resume'}];
const completed = value => ({type: 'completed', value});
const failed = code => ({type: 'failed', error: {code}});
const cancelled = {type: 'cancelled'};
const cancel = completed({key: 'cancel'});
const configure = completed({key: 'avatar-setting'});
const navigate = completed({key: 'map-router'});
const start = context => completed({key: 'start', context});
const save = values => completed({key: 'save', values});

const travel = travelSettings({});
travel.remember({...travel.saved, speed: 120});
const town = {mapId: '220000000', settings: travel.panel('220000000')};
const market = {mapId: '910000000', settings: travel.panel('910000000')};
const changed = {...town.settings.values, jump: 115};
const battle = battleSettings({
  ...bossDetails,
  zakum: [{part: 'arm', maxHP: 100000, hpRecovery: 50}], zakumHpDivisor: 500, balrogCount: 2,
}, {});
const arena = {mapId: '280030000', settings: battle.panel('280030000')};

function harness(params, respond) {
  const controller = new AbortController();
  const trace = {created: 0, closed: 0, active: 0, peak: 0, calls: [], warnings: []};
  const scope = {
    createRenderDomain(state) {
      assert.deepEqual(state, {zIndex: 0, roots: [{
        key: 'game-controls-input', tag: 'game-controls-input',
        attrs: {'initial-gamepad-press': 'emit'}, data: {}, children: [],
      }]});
      trace.created++;
      return {close() { trace.closed++; }};
    },
  };
  const frame = {
    params, signal: controller.signal,
    async call(subsystem, input) {
      if (trace.closed) throw new Error('Producer already closed');
      const index = trace.calls.length;
      trace.calls.push([subsystem, structuredClone(input)]);
      trace.active++;
      trace.peak = Math.max(trace.active, trace.peak);
      try {
        return await respond(index);
      } finally {
        trace.active--;
      }
    },
  };
  return {trace, controller, run: routes => runGameFlow(scope, frame, routes,
    (page, error) => trace.warnings.push([page, error]))};
}

async function check(routes, inputs, replies, expected = cancelled, params = routes === wt ? launch : null) {
  assert.equal(inputs.length, replies.length);
  const {trace, run, controller} = harness(params, i => replies[i]);
  const outcome = await run(routes);
  assert.deepEqual(trace.calls, inputs);
  assert.deepEqual(outcome, expected);
  assert.deepEqual([trace.created, trace.closed, trace.active, trace.peak], [1, 1, 0, 1]);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  return trace;
}

test('WT: Start → basic → user cancel → clean resume, preserving initial options', async () => {
  const trace = await check(wt, [initial, basic, resume], [start(town), cancel, cancelled]);
  assert.deepEqual(trace.warnings, []);
  assert.deepEqual(launch, {settings: true, mapStateCache: {maxInactiveMaps: 3, inactiveTtlMs: 300000}});
});

test('WT: save goes to the next resume only, navigation uses the next map snapshot', async () => {
  assert.notDeepEqual(town.settings.values, town.settings.active);
  await check(wt, [
    initial, basic, ['game-settings', {key: 'avatar-setting', ...town.settings}],
    ['adventure-map', {key: 'resume', settings: {values: changed}}],
    basic, ['game-settings', {key: 'map-router', mapId: market.mapId}], resume,
  ], [start(town), configure, save(changed), start(market), navigate, cancel, cancelled]);
});

test('WT: launcher goes straight to settings, cancelling does not change the next Start route', async () => {
  await check(wt, [
    initial, ['game-settings', {key: 'avatar-setting', ...market.settings}], resume, basic, resume,
  ], [start({...market, entry: 'launcher'}), cancel, start(town), cancel, cancelled]);
});

test('BB: Start and launcher open the same menu, only the BOSS page gets encounter data', async () => {
  const values = {...arena.settings.values, balrogCount: 8};
  const {zakum, clock, pianus, ...settings} = arena.settings;
  const pending = {...arena, settings: {...arena.settings, values}};
  const moved = {...values, speed: 140};
  await check(bb, [
    ['boss-map', {key: 'initial'}], basic, ['game-settings', {key: 'boss-setting', ...settings, zakum, clock, pianus}],
    ['boss-map', {key: 'resume', settings: {values}}],
    basic, ['game-settings', {key: 'avatar-setting', ...settings, values}],
    ['boss-map', {key: 'resume', settings: {values: moved}}],
    basic, ['boss-map', {key: 'resume'}],
  ], [start(arena), completed({key: 'boss-setting'}), save(values),
    start({...pending, entry: 'launcher'}), configure, save(moved), start(pending), cancel, cancelled]);
});

test('Base rejects recursive, retired and foreign choices and edits outside the selected form', () => {
  for (const [routes, context, foreign] of [[wt, town, 'boss-setting'], [bb, arena, 'map-router']]) {
    const menu = pageCall(routes, 'basic', context);
    for (const key of ['basic', 'game-setting', foreign, '__proto__']) {
      assert.throws(() => nextCall(routes, menu, {key}), TypeError);
    }
  }
  for (const [key, changed] of [['avatar-setting', {balrogCount: 8}], ['boss-setting', {speed: 140}]]) {
    const call = pageCall(bb, key, structuredClone(arena));
    const values = {...call.params.values, ...changed};
    assert.equal(bb.validSettings(values), true);
    Object.assign(call.params.values, changed);
    assert.throws(() => nextCall(bb, call, {key: 'save', values}), TypeError);
    assert.throws(() => nextCall(bb, call, {key: 'save', values: changed}), TypeError);
  }
});

test('Unsupported product pages and fabricated child sources are rejected', () => {
  for (const page of ['game-setting', 'map-router']) assert.throws(() => pageCall(bb, page, arena), TypeError);
  assert.throws(() => pageCall(wt, 'inventory', town), TypeError);
  assert.throws(() => nextCall(wt, {subsystem: 'boss-map', params: {key: 'initial'}}, cancel.value), TypeError);
  assert.throws(() => nextCall(bb, {subsystem: 'game-settings', params: {key: 'basic'}}, configure.value), TypeError);
  assert.throws(() => nextCall(wt, {subsystem: wt.map, params: {key: 'basic'}}, start(town).value), TypeError);
  assert.throws(() => nextCall(bb, {subsystem: bb.map, params: {key: 'resume'}},
    start({...arena, settings: {...arena.settings, zakum: null}}).value), TypeError);
});

test('Invalid launch fields, snapshots, page results and save data terminate before another call', async t => {
  for (const [label, replies, params = launch] of [
    ['root key override', [], {key: 'resume'}],
    ['resume values as launch flags', [], {settings: {values: changed}}],
    ['wrong map result', [cancel]],
    ['missing context', [completed({key: 'start'})]],
    ['missing snapshot', [start({...town, settings: null})]],
    ['unknown entry', [start({...town, entry: 'other'})]],
    ['invalid map ID', [start({...town, mapId: 42})]],
    ['snapshot key override', [start({...town, settings: {...town.settings, key: 'basic'}})]],
    ['unknown page', [start(town), completed({key: 'game-settings'})]],
    ['basic cannot save', [start(town), save(changed)]],
    ['navigation cannot save', [start(town), navigate, save(changed)]],
    ['settings cannot navigate', [start(town), configure, navigate]],
    ['wrong product settings', [start(town), configure, save(arena.settings.values)]],
    ['missing values', [start(town), configure, completed({key: 'save'})]],
    ['invalid option', [start(town), configure, save({...changed, speed: 999})]],
    ['cancel with stale values', [start(town), completed({key: 'cancel', values: changed})]],
    ['missing outcome', [undefined]],
    ['invalid outcome', [start(town), {type: 'failed'}]],
    ['ambiguous outcome', [start(town), {...navigate, error: {code: 'ERROR'}}]],
  ]) {
    await t.test(label, async () => {
      const {trace, run} = harness(params, i => replies[i]);
      const outcome = await run(wt);
      assert.equal(outcome.type, 'failed');
      assert.equal(outcome.error.code, 'GAME_FLOW_PROTOCOL');
      assert.equal(trace.calls.length, replies.length);
      assert.deepEqual([trace.created, trace.closed, trace.warnings.length], [1, 1, 0]);
    });
  }
});

test('100 pauses per product use one producer and at most one outstanding call', async () => {
  for (const [routes, context, map] of [[wt, town, 'adventure-map'], [bb, arena, 'boss-map']]) {
    const calls = [[map, {key: 'initial', ...(routes === wt ? launch : {})}]];
    const replies = [];
    for (let i = 0; i < 100; i++) {
      replies.push(start(context));
      const boss = routes === bb && i % 4 >= 2;
      const {market, values, active} = context.settings;
      calls.push(basic);
      replies.push(boss ? completed({key: 'boss-setting'}) : configure);
      calls.push(['game-settings', boss ? {key: 'boss-setting', ...context.settings} :
        {key: 'avatar-setting', market, values, active}]);
      replies.push(i % 2 ? cancel : save(context.settings.values));
      calls.push([map, i % 2 ? {key: 'resume'} : {key: 'resume', settings: {values: context.settings.values}}]);
    }
    replies.push(cancelled);
    await check(routes, calls, replies);
  }
});

test('Reported page failure logs the cause and attempts exactly one clean resume', async () => {
  const pageError = failed('PANEL_UNAVAILABLE');
  const mapError = failed('RESUME_FAILED');
  const trace = await check(wt, [initial, basic, ['game-settings', {key: 'map-router', mapId: town.mapId}], resume],
    [start(town), navigate, pageError, mapError], mapError);
  assert.deepEqual(trace.warnings, [['map-router', pageError.error]]);
});

test('A failure in a later settings page cannot reuse an earlier save', async () => {
  const panel = ['game-settings', {key: 'avatar-setting', ...town.settings}];
  const shortcut = start({...town, entry: 'launcher'});
  const trace = await check(wt, [
    initial, panel, ['adventure-map', {key: 'resume', settings: {values: changed}}], panel, resume,
  ], [shortcut, save(changed), shortcut, failed('PREVIEW_FAILED'), cancelled]);
  assert.deepEqual(trace.warnings, [['avatar-setting', {code: 'PREVIEW_FAILED'}]]);
});

test('Infrastructure failure, framework cancellation and map failure stop the loop', async () => {
  for (const outcome of [failed('SUBSYSTEM_RUNTIME_FAILED'), failed('UNHANDLED_BUSINESS_EXCEPTION'), cancelled]) {
    await check(wt, [initial, basic], [start(town), outcome], outcome);
  }
  await check(wt, [initial], [failed('BOOT_FAILED')], failed('BOOT_FAILED'));
});

test('A rejected resume call never retries an uncertain save', async () => {
  const replies = [start(town), configure, save(changed)];
  const {run, trace} = harness(launch, i => {
    if (i === 3) throw new Error('channel unavailable');
    return replies[i];
  });
  assert.equal((await run(wt)).error.code, 'GAME_FLOW_CALL_FAILED');
  assert.equal(trace.calls.length, 4);
  assert.deepEqual(trace.calls.at(-1), ['adventure-map', {key: 'resume', settings: {values: changed}}]);
  assert.equal(trace.closed, 1);
});

test('Abort before launch or during a pending page discards late saves', {timeout: 2000}, async () => {
  const early = harness(null, () => cancelled);
  early.controller.abort();
  assert.deepEqual(await early.run(bb), cancelled);
  assert.deepEqual([early.trace.created, early.trace.calls.length], [0, 0]);

  const ready = Promise.withResolvers(), pending = Promise.withResolvers();
  const {run, controller, trace} = harness(launch, i => {
    if (i === 0) return start({...town, entry: 'launcher'});
    ready.resolve();
    return pending.promise;
  });
  const result = run(wt);
  await ready.promise;
  controller.abort();
  assert.deepEqual(await result, cancelled);
  assert.equal(trace.closed, 1);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  pending.resolve(save(changed));
  await new Promise(done => setImmediate(done));
  assert.equal(trace.calls.length, 2);
  assert.equal(trace.closed, 1);
});

test('only WT navigation can resume with an exact, single-use point request', async () => {
  const point = {regionId: 'WorldMap031', spotId: '0'};
  const result = {key: 'travel', ...point};
  const map = ['game-settings', {key: 'map-router', mapId: market.mapId}];
  await check(wt, [initial, basic, map, ['adventure-map', {key: 'resume', travel: point}], basic, resume],
    [start(market), navigate, completed(result), start(town), cancel, cancelled]);
  for (const product of [wt, bb]) {
    assert.throws(() => initialCall(product, {travel: point}), TypeError);
    for (const key of ['basic', 'avatar-setting', 'boss-setting', ...(product === bb ? ['map-router'] : [])]) {
      assert.throws(() => nextCall(product, {subsystem: 'game-settings', params: {key}}, result), TypeError);
    }
  }
  for (const extra of [{regionId: 'WorldMap021'}, {spotId: 0}, {spotId: '01'}, {spotId: '-1'},
    {spotId: '1.0'}, {regionId: null}, {x: 0}, {mapId: town.mapId}, {settings: {}}, {key: 'resume'}]) {
    assert.throws(() => nextCall(wt, pageCall(wt, 'map-router', market), {...result, ...extra}), TypeError);
  }
});
