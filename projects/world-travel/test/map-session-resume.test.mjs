import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {setImmediate as nextTurn, setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {Handler} from '../../../src/simulation/index.mjs';
import {nextCall} from '../../shared/game-flow/protocol.mjs';
import {routes} from '../systems/base/routes.mjs';
import {createGameSession} from '../systems/adventure-map/game-session.mjs';
import mapSubsystem, {mapFrameSnapshot} from '../systems/adventure-map/subsystem.mjs';
import {FIELD_PLAN_KEY, fieldPlanContentKey} from '../systems/adventure-map/map/field-plan-keys.mjs';
import {buildCanonicalAdventureFieldPlanContent} from '../scripts/pwa/read-adventure-field-plan.mjs';
import {buildCanonicalAdventureMapSimulationPlanContent} from '../scripts/pwa/read-adventure-map-simulation-plan.mjs';
import {attackContentRecord, contactContent} from './contact-content-harness.mjs';
import {
  controlledBusinessClock, createDomainHarness, createViewportHarness, createPresentationEventsHarness,
  createFrame, pressDirection, waitFor,
} from './map-frame-harness.mjs';
import {createSessionEventHarness, openContactGate} from './scene-presentation-harness.mjs';

async function field(mapId) {
  const {plan: mobPlan} = await buildCanonicalAdventureMapSimulationPlanContent({mapId});
  return (await buildCanonicalAdventureFieldPlanContent({mapId, mobPlan})).plan;
}

// Spawn at the real under00 → top00 pair. Keep both portal indices and monster plans intact.
const source = structuredClone(await field('222010001'));
const target = await field('222010000');
const portal = source.portalLogicalIndex.entries.find(p => p.name === 'under00');
Object.assign(source.fieldState.player, {worldX: portal.x, worldY: portal.y});
source.audio = true;
const audio = {
  formatVersion: 1, resources: {song: {key: 'track'}}, skills: {}, mobs: {},
  maps: {[source.mapId]: 'song', [target.mapId]: 'song'},
};
const launcher = {subsystemKey: 'adventure-map', targetKey: 'settings-launcher'};
const initial = {key: 'initial', settings: true};
const resume = {key: 'resume'};

function harness(t, {failOnAttr, failDomain = false, waitForRestore = false, readTarget, readMap} = {}) {
  const clock = controlledBusinessClock(t);
  const arrivals = t.mock.method(Handler.prototype, 'prepareArrival');
  const closes = t.mock.method(Handler.prototype, 'close');
  const scope = new AbortController();
  const render = createDomainHarness({failOnAttr});
  const viewport = createViewportHarness();
  const eventsHarness = createPresentationEventsHarness();
  const sessionHarness = createSessionEventHarness();
  const reads = [];
  const domain = () => render.domains.find(d => d.initialState.roots.some(r => r.tag === 'ms-viewport-frame'));
  const instance = mapSubsystem({
    signal: scope.signal, viewport: viewport.viewport,
    presentationEvents: eventsHarness.client, events: sessionHarness.client,
    content: {
      ...contactContent,
      async record(database, namespace, key, {signal}) {
        reads.push({key, signal});
        signal.throwIfAborted();
        if (namespace === 'struct.AdventureWorldMapPlan' && readMap) return readMap(signal);
        if (key === FIELD_PLAN_KEY) return {value: source};
        if (key === fieldPlanContentKey(target.mapId)) return readTarget ? readTarget(signal) : {value: target};
        if (namespace === 'struct.AdventureAudioPlan') return {value: audio};
        const attack = attackContentRecord(namespace, key);
        if (attack) return attack;
        throw new Error('Unexpected record ' + namespace + '/' + key);
      },
    },
    createRenderDomain(state) {
      if (!waitForRestore && state.roots[0].key === launcher.targetKey) {
        queueMicrotask(() => eventsHarness.dispatch('travel.settings', 'settings.loaded', {values: {speed: 120}}, launcher));
      } else if (failDomain && state.roots.some(r => r.tag === 'ms-viewport-frame')) throw new Error('scene creation failed');
      return render.createRenderDomain(state);
    },
  });
  t.after(() => instance.shutdown());
  let serial = 0;
  function call(params) {
    const frame = createFrame({params, id: 'frame-' + ++serial});
    return {frame, outcome: instance.frame(frame)};
  }
  async function enter(params = initial) {
    const run = call(params);
    await Promise.race([
      waitFor(() => clock.timers === 1, 'map timer'),
      run.outcome.then(result => { throw new Error(JSON.stringify(result)); }),
    ]);
    assert.ok(mapFrameSnapshot(run.frame));
    return run;
  }
  function press(button) {
    pressDirection({eventsHarness}, button);
    eventsHarness.dispatch('controls.state', 'input.state', {down: []});
  }
  async function pause(run, shortcut = false) {
    const before = mapFrameSnapshot(run.frame);
    if (shortcut) eventsHarness.dispatch('travel.settings', 'settings.open', {}, launcher);
    else press('start');
    const result = await run.outcome;
    assert.equal(result.type, 'completed');
    const next = nextCall(routes, {subsystem: routes.map, params: run.frame.params}, result.value);
    assert.equal(next.params.key, shortcut ? 'avatar-setting' : 'basic');
    assert.equal(result.value.context.mapId, before.mapId);
    if (render.domains.some(d => d.initialState.roots[0].key === launcher.targetKey)) {
      assert.equal(result.value.context.settings.values.speed, 120);
      assert.equal(result.value.context.settings.active.speed, 100);
    }
    assert.equal(getEventListeners(run.frame.signal, 'abort').length, 0);
    run.frame.abort();
    assert.equal(mapFrameSnapshot(run.frame), null);
    assert.ok(eventsHarness.listeners.every(l => l.closed));
    assert.equal(clock.timers, 0);
    assert.equal(viewport.listenerCount, 1);
    assert.equal(closes.mock.callCount(), 0);
    assert.ok(render.domains.every(d => !d.closed));
    assert.equal(reads[0].signal.aborted, false);
    return before;
  }
  function checkResources() {
    assert.equal(closes.mock.callCount(), 1);
    assert.ok(render.domains.every(d => d.closeCount === 1));
    assert.ok(eventsHarness.listeners.every(l => l.closed));
    assert.ok(sessionHarness.listeners.every(l => l.closed));
    assert.equal(getEventListeners(scope.signal, 'abort').length, 0);
    assert.equal(reads[0].signal.aborted, true);
    assert.equal(viewport.listenerCount, 0);
    assert.equal(clock.timers, 0);
  }
  async function assertDisposed() {
    checkResources();
    await instance.shutdown();
    await instance.failed();
    checkResources();
  }
  return {call, enter, press, pause, domain, clock, arrivals, reads, scope, instance, assertDisposed,
    viewport, eventsHarness, sessionHarness, domains: render.domains, owner: () => arrivals.mock.calls.at(-1).this};
}

// Recorded before the timing parameter was introduced. The 245 ms callback
// consumes eight steps, discards four and carries 5 ms into the last callback.
for (const params of [initial, {...initial, simulation: {fixedStepMs: 20}}]) {
  test('Travel 20 ms baseline with ' + (params.simulation ? 'explicit' : 'default') + ' timing', async t => {
    const h = harness(t);
    const first = await h.enter(params);
    const clock = h.owner().timing;
    assert.ok(Object.isFrozen(clock));
    assert.deepEqual(clock, {fixedStepMs:20, fixedStepSeconds:0.02});
    // A launcher may reuse its input object. The active session must never reread it.
    if (params.simulation) params.simulation.fixedStepMs = 30;
    openContactGate(h);
    const trace = [60, 19, 1, 40, 245, 15].map(ms => {
      if (ms === 40) h.press('south');
      h.clock.advance(ms, ms);
      const m = mapFrameSnapshot(first.frame).movement;
      return [m.tickIndex, m.simulationTimeMs, h.owner().map.simulationTimeMs, m.worldX, m.worldY, m.velocityY];
    });
    assert.deepEqual(trace, [
      [3,60,60,105,303,0], [3,60,60,105,303,0], [4,80,80,105,303,0],
      [6,120,120,105,282.4,-475], [14,280,280,105,232,-155], [15,300,300,105,229.3,-115],
    ]);
    await h.pause(first);
    for (const fixedStepMs of [20, 30]) {
      const rejected = await h.call({...resume, simulation: {fixedStepMs}}).outcome;
      assert.equal(rejected.error.code, 'ADVENTURE_MAP_INVALID_STATE');
    }
    await h.enter(resume);
    assert.equal(h.owner().timing, clock);
    h.clock.advance(20);
    assert.equal(h.owner().map.simulationTimeMs, 320);
  });
}

test('Travel rejects unsupported simulation timing before reading map content', async t => {
  const h = harness(t);
  const result = await h.call({...initial, simulation: {fixedStepMs: 30}}).outcome;
  assert.match(result.error.message, /fixedStepMs/);
  assert.equal(h.reads.length, 0);
  assert.equal(h.clock.timers, 0);
});

test('airborne start preserves the world for three seconds across an aborted Frame', async t => {
  const h = harness(t);
  const first = await h.enter();
  openContactGate(h);
  h.clock.advance(60);
  h.press('south');
  h.clock.advance(40);
  const owner = h.owner();
  const scene = h.domain();
  const roots = scene.state.roots;
  const avatar = owner.avatar;
  const map = owner.map;
  const time = map.simulationTimeMs;
  const mobs = structuredClone(map.mobs);
  const publications = scene.publications.length;
  const reads = h.reads.length;
  const domains = h.domains.slice();
  assert.equal(h.reads.filter(r => r.key === FIELD_PLAN_KEY).length, 1);
  const before = await h.pause(first);
  assert.equal(before.movement.mode, 'jump');
  assert.ok(before.movement.velocityY < 0);
  assert.ok(mobs.length > 0);
  assert.equal(before.mapId, source.mapId);
  assert.equal(roots[0].children[0].key, 'audio:bgm');
  const start = process.hrtime.bigint();
  await delay(3010);
  assert.ok(process.hrtime.bigint() - start >= 3000000000n);
  h.clock.advance(3010);
  const second = await h.enter(resume);
  assert.notEqual(first.frame.id, second.frame.id);
  assert.equal(h.owner(), owner);
  assert.equal(h.owner().map, map);
  assert.equal(h.owner().avatar, avatar);
  assert.equal(h.arrivals.mock.callCount(), 1);
  assert.equal(h.reads.length, reads);
  assert.equal(h.domains.length, domains.length);
  domains.forEach((d, index) => assert.equal(h.domains[index], d));
  assert.equal(h.domain().state.roots, roots);
  assert.equal(scene.publications.length, publications);
  assert.deepEqual(mapFrameSnapshot(second.frame), before);
  assert.deepEqual(map.mobs, mobs);
  assert.equal(map.simulationTimeMs, time);
  h.clock.advance(20);
  assert.equal(map.simulationTimeMs, time + 20);
  assert.ok(mapFrameSnapshot(second.frame).player.worldY < before.player.worldY);
  second.frame.abort();
  assert.equal((await second.outcome).type, 'cancelled');
  await h.assertDisposed();
});

test('active cooldowns and effects survive launcher pause', async t => {
  const h = harness(t);
  const first = await h.enter();
  openContactGate(h);
  h.clock.advance(60);
  h.press('west');
  h.press('east');
  h.clock.advance(20);
  const before = await h.pause(first, true);
  assert.ok(before.effects.some(fx => fx.elapsedMs > 0 && fx.durationMs > fx.elapsedMs));
  assert.ok(Object.values(before.reuse).some(deadline => deadline > before.elapsedMs));
  h.clock.advance(3000);
  const second = await h.enter(resume);
  assert.deepEqual(mapFrameSnapshot(second.frame), before);
  h.clock.advance(20);
  const after = mapFrameSnapshot(second.frame);
  assert.equal(after.elapsedMs, before.elapsedMs + 20);
  assert.deepEqual(after.reuse, before.reuse);
  assert.equal(after.effects[0].elapsedMs, before.effects[0].elapsedMs + 20);
  await h.instance.shutdown();
  assert.equal((await second.outcome).type, 'cancelled');
  await h.assertDisposed();
});

test('real portals work in both directions after resume and ignore Start during travel', async t => {
  const h = harness(t);
  const first = await h.enter();
  const oldGate = openContactGate(h);
  h.clock.advance(60);
  await h.pause(first);
  const second = await h.enter(resume);
  const publications = h.domain().publications.length;
  h.viewport.notify({width: 1280, height: 480});
  assert.ok(h.domain().publications.length > publications);
  for (const [index, plan] of [target, source].entries()) {
    h.press('up');
    h.press('start');
    h.clock.cover();
    await Promise.resolve();
    assert.equal(h.clock.timers, 1, 'Start must be ignored during transfer');
    await waitFor(() => h.domain().replacements.length === index + 1, 'portal to ' + plan.mapId);
    openContactGate(h);
    oldGate();
    const before = mapFrameSnapshot(second.frame);
    assert.equal(before.mapId, plan.mapId);
    assert.equal(before.sceneEpoch, index + 1);
    h.clock.advance(60);
    assert.ok(mapFrameSnapshot(second.frame).elapsedMs > before.elapsedMs);
  }
  const returned = await h.pause(second);
  const third = await h.enter(resume);
  assert.deepEqual(mapFrameSnapshot(third.frame), returned);
  await h.pause(third, true);
  h.scope.abort();
  await h.assertDisposed();
});

test('invalid calls leave the existing world and current binding untouched', async t => {
  const h = harness(t);
  async function reject(params) {
    const result = await h.call(params).outcome;
    assert.equal(result.type, 'failed');
    assert.equal(result.error.code, 'ADVENTURE_MAP_INVALID_STATE');
  }
  await reject(resume);
  await reject({key: 'unknown'});
  const point = {regionId: 'WorldMap031', spotId: '0'};
  await reject({...initial, travel: point});
  assert.equal(h.reads.length, 0);
  const first = await h.enter({key: 'initial'});
  openContactGate(h);
  await reject(initial);
  await reject(resume);
  const before = await h.pause(first);
  await reject(initial);
  await reject({...resume, travel: point, settings: {values: {}}});
  await reject({...resume, travel: {...point, x: 99}});
  await reject({...resume, travel: {...point, spotId: 1}});
  await reject({...resume, travel: null});
  const second = await h.enter(resume);
  await reject(resume);
  assert.deepEqual(mapFrameSnapshot(second.frame), before);
  assert.equal(h.clock.timers, 1);
  assert.equal(h.arrivals.mock.callCount(), 1);
  assert.equal(h.reads.filter(r => r.key === FIELD_PLAN_KEY).length, 1);
  await h.instance.failed();
  assert.equal((await second.outcome).type, 'cancelled');
  await reject(resume);
  await h.assertDisposed();
});

test('resume masks inherited states and repeats but accepts a genuine first down', async t => {
  const h = harness(t);
  const first = await h.enter();
  openContactGate(h);
  h.clock.advance(60);
  const before = await h.pause(first);
  const second = await h.enter(resume);
  const down = ['right', 'south', 'east', 'leftBumper', 'rightBumper', 'start'];
  h.eventsHarness.dispatch('controls.state', 'input.state', {down});
  for (const button of down) {
    h.eventsHarness.dispatch('controls.event', 'input.event', {action: 'down', button, repeat: true});
  }
  h.clock.advance(100);
  const still = mapFrameSnapshot(second.frame);
  assert.equal(still.elapsedMs, before.elapsedMs + 100);
  assert.equal(still.movement.worldX, before.movement.worldX);
  assert.equal(still.movement.worldY, before.movement.worldY);
  assert.deepEqual(still.effects, before.effects);
  assert.deepEqual(still.reuse, before.reuse);
  h.eventsHarness.dispatch('controls.state', 'input.state', {down: []});
  await h.pause(second);
  const third = await h.enter(resume);
  h.press('south');
  h.clock.advance(20);
  assert.ok(mapFrameSnapshot(third.frame).movement.velocityY < 0);
  third.frame.abort();
  assert.equal((await third.outcome).type, 'cancelled');
  await h.assertDisposed();
});

test('a malformed resume cannot publish or persist saved settings', async t => {
  const h = harness(t);
  const first = await h.enter();
  openContactGate(h);
  await h.pause(first);
  const launcherDomain = h.domains.find(d => d.initialState.roots[0].key === launcher.targetKey);
  const emit = t.mock.method(launcherDomain, 'emit');
  const second = h.call({...resume, settings: {values: {loadout: 'brawler', speed: 999, jump: 100}}});
  assert.equal((await second.outcome).type, 'failed');
  assert.equal(emit.mock.callCount(), 0);
  assert.equal(mapFrameSnapshot(second.frame), null);
  await h.assertDisposed();
});

test('late controls and launcher callbacks cannot pause a later Frame or overwrite saved values', async t => {
  const h = harness(t);
  const first = await h.enter();
  openContactGate(h);
  const handler = channel => h.eventsHarness.listeners.find(l => l.handlers.has(channel)).handlers.get(channel);
  const staleStart = handler('controls.event');
  const staleLauncher = handler('travel.settings');
  const before = await h.pause(first);
  const second = await h.enter(resume);
  staleStart({channel: 'controls.event', name: 'input.event', data: {action: 'down', button: 'start', repeat: false}, source: {}});
  staleLauncher({name: 'settings.loaded', data: {values: {speed: 140}}, source: launcher});
  staleLauncher({name: 'settings.open', source: launcher});
  h.clock.advance(20);
  assert.equal(mapFrameSnapshot(second.frame).elapsedMs, before.elapsedMs + 20);
  await h.pause(second, true);
  await h.instance.shutdown();
  assert.equal(h.viewport.unsubscribeCount, 1);
  await h.assertDisposed();
});

test('partial initialization releases the launcher, skill domain, subscriptions and Handler once', async t => {
  const h = harness(t, {failDomain: true});
  const result = await h.call(initial).outcome;
  assert.equal(result.type, 'failed');
  assert.equal(result.error.code, 'ADVENTURE_MAP_INIT_FAILED');
  assert.equal(h.domains.length, 2);
  await h.assertDisposed();
});

test('aborting during the first settings restore cancels initialization without publishing a scene', async t => {
  const h = harness(t, {waitForRestore: true});
  const first = h.call(initial);
  await waitFor(() => h.domains.length === 1, 'settings restore');
  first.frame.abort();
  assert.equal((await first.outcome).type, 'cancelled');
  assert.equal(h.arrivals.mock.callCount(), 0);
  assert.equal(h.domain(), undefined);
  await h.assertDisposed();
});

test('a pending portal read after resume follows session cancellation', async t => {
  const pending = Promise.withResolvers();
  let transfer;
  const h = harness(t, {readTarget(signal) {
    transfer = signal;
    return pending.promise;
  }});
  const first = await h.enter();
  openContactGate(h);
  await h.pause(first);
  const second = await h.enter(resume);
  h.press('up');
  h.clock.cover();
  await waitFor(() => transfer, 'target map read');
  assert.equal(transfer.aborted, false);
  h.press('start');
  await Promise.resolve();
  assert.equal(h.clock.timers, 1);
  h.scope.abort();
  assert.equal((await second.outcome).type, 'cancelled');
  assert.equal(transfer.aborted, true);
  pending.resolve({value: target});
  await delay(0);
  assert.equal(h.domain().replacements.length, 0);
  await h.assertDisposed();
});

test('a fatal viewport error while paused is reported before attaching a new Frame', async t => {
  const h = harness(t, {failOnAttr: 'camera-y'});
  const first = await h.enter();
  openContactGate(h);
  await h.pause(first);
  h.viewport.notify({width: 1280, height: 480});
  const second = h.call(resume);
  const result = await second.outcome;
  assert.equal(result.type, 'failed');
  assert.equal(result.error.code, 'ADVENTURE_VIEWPORT_PROJECTION_FAILED');
  assert.equal(mapFrameSnapshot(second.frame), null);
  assert.equal(h.viewport.unsubscribeCount, 1);
  await h.assertDisposed();
});

test('100 Travel resumes keep one map input and a fixed set of subscriptions and domains', async t => {
  const h = harness(t);
  let run = await h.enter();
  openContactGate(h);
  const counts = () => ({
    consumers: h.eventsHarness.listeners.filter(l => !l.closed && l.channels.includes('controls.event')).length,
    listeners: h.eventsHarness.listeners.filter(l => !l.closed).length,
    subscriptions: h.sessionHarness.listeners.filter(l => !l.closed).length,
    viewport: h.viewport.listenerCount,
    domains: h.domains.filter(d => !d.closed).length,
    timers: h.clock.timers,
  });
  const first = counts();
  assert.equal(first.consumers, 1);
  assert.equal(first.timers, 1);
  for (let i = 0; i < 100; i++) {
    h.clock.advance(20);
    const before = await h.pause(run);
    run = await h.enter(resume);
    assert.deepEqual(mapFrameSnapshot(run.frame), before);
    assert.deepEqual(counts(), first);
  }
  t.diagnostic(JSON.stringify({first, last: counts()}));
  await h.pause(run);
  h.scope.abort();
  await h.assertDisposed();
  assert.ok(Object.values(counts()).every(n => n === 0));
});

test('prepared travel is consumed only once, after binding and before ordinary input', async () => {
  for (const abort of [false, true]) {
    const attached = Promise.withResolvers(), pending = Promise.withResolvers();
    const calls = [];
    let session;
    const game = createGameSession({}, async active => {
      session = active;
      return {
        attach(frame) {
          if (!frame.params.travel) return;
          assert.equal(session.running, false);
          attached.resolve();
          return pending.promise;
        },
        detach() {}, close() {},
      };
    });
    const frame = (params, signal = new AbortController().signal) => game.frame({params, signal});
    const first = frame({key: 'initial'});
    await nextTurn();
    session.pause({});
    await first;
    const controller = new AbortController();
    const travel = {regionId: 'WorldMap020', spotId: '0'};
    const run = frame({key: 'resume', travel}, controller.signal);
    await attached.promise;
    if (abort) controller.abort();
    pending.resolve(() => {
      assert.ok(session.running);
      calls.push(travel);
      session.pause({});
    });
    assert.equal((await run).type, abort ? 'cancelled' : 'completed');
    if (!abort) {
      const next = frame({key: 'resume'});
      await nextTurn();
      session.pause({});
      await next;
    }
    assert.deepEqual(calls, abort ? [] : [travel]);
    await game.shutdown();
  }
});

const travelRequest = {key: 'resume', travel: {regionId: 'WorldMap030', spotId: '4'}};
function destinationPlan() {
  const spawn = target.portalLogicalIndex.entries.find(p => p.type === 0 && p.name === 'sp');
  assert.ok(spawn);
  const action = {kind: 'field', targetMapId: target.mapId, spawnSourceOrder: spawn.sourceOrder};
  return {value: {version: 2, regions: {WorldMap030: {spots: [{id: '4', mapIds: [target.mapId], action}]}}}};
}

for (const error of ['read', 'landing', 'unpack', 'publication']) {
  test('navigation recovers once from ' + error + ' and a fresh request succeeds', {timeout: 9000}, async t => {
    let failing = true;
    const h = harness(t, {
      readMap() {
        if (failing && error === 'read') throw new Error('injected world map read failure');
        const result = destinationPlan();
        if (failing && error === 'landing') result.value.regions.WorldMap030.spots[0].action.spawnSourceOrder = 999;
        return result;
      },
      readTarget: () => ({value: failing && error === 'unpack' ? {format: 'invalid'} : target}),
    });
    const run = await h.enter();
    openContactGate(h);
    const notices = [];
    h.domains.find(d => d.initialState.roots[0].key === launcher.targetKey).emit = e => notices.push(e.name);
    const oldReplace = h.domain().replace;
    if (error === 'publication') h.domain().replace = () => { throw new Error('reject'); };
    await h.pause(run);
    const failed = await h.enter(travelRequest);
    await nextTurn();
    if (error !== 'read') h.clock.cover();
    await waitFor(() => notices.length, 'travel rejection');
    assert.deepEqual(notices, ['settings.travel-failed']);
    assert.equal(mapFrameSnapshot(failed.frame).mapId, source.mapId);
    assert.equal(h.domain().replacements.length, 0);
    h.domain().replace = oldReplace;
    failing = false;
    await h.pause(failed);
    const retry = await h.enter(travelRequest);
    await nextTurn();
    h.clock.cover();
    await waitFor(() => h.domain().replacements.length === 1, 'navigation publication');
    const reload = openContactGate(h);
    if (error === 'publication') {
      // After a successful swap, presentation retries belong to that same
      // scene. They must never submit the navigation request again.
      const reads = h.reads.length;
      reload();
      reload.error();
      await nextTurn();
      reload();
      reload.ready();
      await nextTurn();
      assert.equal(h.domain().replacements.length, 1);
      assert.equal(h.reads.length, reads);
    }
    assert.equal(mapFrameSnapshot(retry.frame).mapId, target.mapId);
    assert.equal(notices.length, 1);
    await h.pause(retry);
    h.scope.abort();
    await h.assertDisposed();
  });
}

test('stopping while binding a navigation request discards a delayed plan', async t => {
  const pending = Promise.withResolvers();
  let signal, targets = 0;
  const h = harness(t, {
    readMap(token) { signal = token; return pending.promise; },
    readTarget() { targets++; return {value: target}; },
  });
  const first = await h.enter();
  openContactGate(h);
  await h.pause(first);
  const second = h.call(travelRequest);
  await waitFor(() => signal, 'navigation plan read');
  h.scope.abort();
  assert.equal(signal.aborted, true);
  pending.resolve(destinationPlan());
  assert.equal((await second.outcome).type, 'cancelled');
  await nextTurn();
  assert.equal(targets, 0);
  assert.equal(h.domain().replacements.length, 0);
  await h.assertDisposed();
});

test('stopping during a pending navigation target read aborts preparation and ignores late data', async t => {
  const pending = Promise.withResolvers();
  let transfer;
  const h = harness(t, {readMap: destinationPlan, readTarget(signal) {
    transfer = signal;
    return pending.promise;
  }});
  const first = await h.enter();
  openContactGate(h);
  await h.pause(first);
  const second = await h.enter(travelRequest);
  await nextTurn();
  h.clock.cover();
  await waitFor(() => transfer, 'navigation target');
  h.scope.abort();
  assert.equal((await second.outcome).type, 'cancelled');
  assert.equal(transfer.aborted, true);
  pending.resolve({value: target});
  await nextTurn();
  assert.equal(h.domain().replacements.length, 0);
  await h.assertDisposed();
});
