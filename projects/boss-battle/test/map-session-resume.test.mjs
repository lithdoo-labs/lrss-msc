import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {readFile} from 'node:fs/promises';
import {setImmediate as nextTurn, setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {createMapSession} from '../../shared/game-flow/map-session.mjs';
import {nextCall} from '../../shared/game-flow/protocol.mjs';
import {spawnDrops} from '../../../src/simulation/drops/field-drops.mjs';
import {Handler} from '../../../src/simulation/orchestration/handler.mjs';
import {COVER_MS} from '../../../src/presentation/components/ms-viewport/src/scene-presentation-contract.mjs';
import {sha256} from '../scripts/content.mjs';
import {routes} from '../systems/base/routes.mjs';
import {createBossWorld} from '../systems/boss-map/game-session.mjs';
import {requestedAction} from '../systems/boss-map/boss/core-action.mjs';
import bossMap from '../systems/boss-map/subsystem.mjs';
import {CHANNEL, MARKET} from '../systems/game-settings/settings.mjs';

const records = new Map(), resources = new Map();
const bundle = new URL('../dist/installation-bundle.json', import.meta.url);
for (const entry of JSON.parse(await readFile(bundle)).content) {
  const key = entry.namespace + '/' + entry.key;
  const body = Buffer.from(entry.body, 'base64');
  if (entry.kind === 'record') records.set(key, JSON.parse(body));
  else resources.set(key, {contentVersion: 'sha256:' + sha256(body)});
}
const source = {subsystemKey: 'boss-map', targetKey: 'settings-launcher'};
const initial = {key: 'initial'}, resume = {key: 'resume'};

// Drive real player, travel, encounter and renderer protocols using the installed
// content. Advance simulation time explicitly, including a long gap between Frames.
function harness(t, x = 520, adapt = value=>value) {
  const listeners = new Set(), domains = [], timers = new Set(), events = [], reads = [];
  const music = [];
  const owner = new AbortController();
  const arrivals = t.mock.method(Handler.prototype, 'prepareArrival');
  const dispose = t.mock.method(Handler.prototype, 'close');
  let now = 0, world, scene, receive, viewport, binding, status, replacements = 0;
  let failNext = null, pending, rejectReplace=false, rejectIcon=false;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', callback => { timers.add(callback); return callback; });
  t.mock.method(globalThis, 'clearInterval', id => timers.delete(id));
  function advance(ms) {
    now += ms;
    for (const timer of timers) timer();
  }
  function send(channel, name, data) {
    for (const handlers of listeners) handlers.get(channel)?.({channel, name, data, source});
  }
  const scope = {
    signal: owner.signal,
    content: {
      async record(db, namespace, key, {signal}) {
        signal.throwIfAborted();
        reads.push({key, signal});
        if (failNext === key) { failNext = null; throw new Error('simulated read failure'); }
        if (pending?.key === key) {
          pending.started.resolve(signal);
          await pending.release.promise;
        }
        const value = records.get(namespace + '/' + key);
        if (key !== 'bootstrap') return {value:adapt(value,key)};
        return {value: {...value, player: {...value.player, worldX: x}}};
      },
      async resource(db, namespace, key) { return resources.get(namespace + '/' + key); },
    },
    viewport: {current: {width: 1000, height: 700}, subscribe(fn) {
      assert.ok(!viewport, 'duplicate viewport subscription');
      viewport = fn;
      return () => { viewport = null; };
    }},
    events: {subscribe(channels, fn) {
      assert.ok(!receive, 'duplicate scene subscription');
      receive = fn;
      return {close() { receive = null; }};
    }},
    presentationEvents: {createListener() {
      const handlers = new Map();
      listeners.add(handlers);
      return {on: (name, fn) => handlers.set(name, fn), close: () => listeners.delete(handlers)};
    }},
    createRenderDomain({roots}) {
      const domain = {
        closes: 0, close() { domain.closes++; },
        update({nodes}) {
          const track = nodes.find(n=>n.key.startsWith('audio:bgm:'))?.data?.set?.track;
          if (track) music.push({key:track.key,time:world.state.boss.time,phase:world.state.boss.phase});
          const next = nodes.find(n => n.key === 'viewport:frame')?.data?.set?.presentation;
          if (next) binding = next;
        },
        patch() {},
        emit(event) {
          if (rejectIcon && event.name==='settings.pickpocket') {
            rejectIcon=false;
            throw Error('icon failure');
          }
          events.push(event);
        },
        replace(state) {
          if (rejectReplace) {rejectReplace=false;throw Error('scene rejected');}
          scene = state.roots;
          replacements++;
        },
      };
      if (roots[0].key === source.targetKey) queueMicrotask(() => send(CHANNEL, 'settings.loaded', {values: {}}));
      else scene = roots;
      domains.push(domain);
      return domain;
    },
  };
  const app = createMapSession(scope, async session => {
    world = await createBossWorld(scope, session);
    return world;
  }, {invalidState: 'BOSS_BATTLE_MAP_INVALID_STATE', failureCode: 'BOSS_BATTLE_MAP_FAILED'});
  t.after(() => app.shutdown());
  function publish(type, data) {
    receive({channel: 'adventure.scene', source: {subsystemKey: 'boss-map'}, type,
      payload: {targetKey: 'viewport:frame', domainId: 'scene', data}});
  }
  function ready() {
    const initial = scene.find(r => r.tag === 'ms-viewport-frame').data.presentation;
    publish('scene.presentation.request', {...initial, requestId: 'test'});
    assert.equal(binding.sceneEpoch, initial.sceneEpoch);
    status = {...binding, connection: 1, attempt: 0, sequence: 1, state: 'loading'};
    publish('scene.presentation', status);
    publish('scene.presentation', {...status, sequence: 2, state: 'ready'});
  }
  function press(button) {
    send('controls.state', 'input.state', {down: [button]});
    send('controls.event', 'input.event', {action: 'down', button, repeat: false});
    send('controls.state', 'input.state', {down: []});
  }
  function call(params) {
    const controller = new AbortController();
    const frame = {params, signal: controller.signal};
    return {frame, outcome: app.frame(frame), abort: () => controller.abort()};
  }
  async function enter(params = initial) {
    const run = call(params);
    await nextTurn();
    if (!timers.size) {
      const early = await Promise.race([run.outcome, nextTurn('missing map timer')]);
      assert.fail(JSON.stringify(early));
    }
    assert.equal(timers.size, 1);
    assert.equal(listeners.size, 2);
    if (params.key === 'initial') ready();
    return run;
  }
  async function pause(run, mapId, {shortcut = false, key = 'avatar-setting'} = {}) {
    if (shortcut) send(CHANNEL, 'settings.open', {});
    else press('start');
    advance(4);
    const result = await run.outcome;
    assert.equal(result.type, 'completed', JSON.stringify(result.error));
    assert.equal(result.value.context.mapId, mapId);
    assert.equal(result.value.context.entry, shortcut ? 'launcher' : undefined);
    const call = nextCall(routes, {subsystem: routes.map, params: run.frame.params}, result.value);
    assert.deepEqual(call.params, {key: 'basic'});
    const page = nextCall(routes, call, {key});
    assert.equal(page.params.key, key);
    assert.equal(Object.hasOwn(page.params, 'zakum'), key === 'boss-setting');
    assert.equal(listeners.size, 0);
    assert.equal(timers.size, 0);
    assert.equal(getEventListeners(run.frame.signal, 'abort').length, 0);
    run.abort();
    assert.ok(reads.every(read => !read.signal.aborted));
    advance(60000);
    return page.params;
  }
  async function travel(expected = 1) {
    press('up');
    advance(4);
    advance(COVER_MS);
    await delay(COVER_MS + 40);
    assert.equal(replacements, expected, JSON.stringify(world.state.movement));
    if (expected) ready();
  }
  async function shutdown() {
    await app.shutdown();
    await app.failed();
    assert.equal(timers.size, 0);
    assert.equal(listeners.size, 0);
    assert.equal(viewport, null);
    assert.equal(receive, null);
    assert.equal(dispose.mock.callCount(), 1);
    assert.equal(domains.length, 2);
    assert.ok(domains.every(d => d.closes === 1));
    assert.ok(reads.every(read => read.signal.aborted));
    assert.equal(getEventListeners(owner.signal, 'abort').length, 0);
  }
  return {enter, pause, press, advance, travel, shutdown, events, reads, call, owner, music,
    counts: () => ({
      consumers: [...listeners].filter(l => l.has('controls.event')).length,
      listeners: listeners.size, subscriptions: Number(!!receive), viewport: Number(!!viewport),
      domains: domains.filter(d => !d.closes).length, timers: timers.size,
    }),
    redraw() {viewport();},
    rejectReplace() {rejectReplace=true;},
    rejectIcon() {rejectIcon=true;},
    targetError() {
      const initial = scene.find(r => r.tag === 'ms-viewport-frame').data.presentation;
      publish('scene.presentation.request',{...initial,requestId:'new-target'});
      status={...binding,connection:1,attempt:0,sequence:1,state:'loading'};
      publish('scene.presentation',status);
      publish('scene.presentation',{...status,sequence:2,state:'error'});
    },
    retryTarget() {
      publish('scene.presentation',{...status,attempt:1,sequence:3,state:'loading'});
      publish('scene.presentation',{...status,attempt:1,sequence:4,state:'ready'});
    },
    delayRead(key) {
      pending = {key, started: Promise.withResolvers(), release: Promise.withResolvers()};
      return pending;
    },
    acknowledge(targetKey, token, ready = true) {
      receive({channel: 'boss.action', source: {subsystemKey: 'boss-map'}, type: 'action.prepared',
        payload: {targetKey, domainId: 'scene', data: {ready, token}}});
    },
    get state() { return world.state; }, get scene() { return scene; },
    get timing() { return arrivals.mock.calls.at(-1).this.timing; },
    get arrivals() { return arrivals.mock.callCount(); }, failRead(key) { failNext = key; }};
}

// Pre-change Free Market trace. Track action time separately from movement
// because the jump resets the animation clock.
for (const params of [initial, {...initial, simulation: {fixedStepMs: 20}}]) {
  test('Boss Battle 20 ms baseline with ' + (params.simulation ? 'explicit' : 'default') + ' timing', async t => {
    const h = harness(t);
    const first = await h.enter(params);
    const clock = h.timing;
    assert.ok(Object.isFrozen(clock));
    assert.deepEqual(clock, {fixedStepMs:20, fixedStepSeconds:0.02});
    // Mutating the launch input after startup cannot change this session.
    if (params.simulation) params.simulation.fixedStepMs = 30;
    const trace = [60, 19, 1, 40, 245, 15].map(ms => {
      if (ms === 40) h.press('south');
      h.advance(ms);
      const m = h.state.movement;
      return [m.tickIndex, m.simulationTimeMs, h.state.elapsedMs, m.worldX, m.worldY, m.velocityY];
    });
    assert.deepEqual(trace, [
      [3,60,60,520,4,0], [3,60,60,520,4,0], [4,80,80,520,4,0],
      [6,120,40,520,-16.6,-475], [14,280,200,520,-67,-155], [15,300,220,520,-69.7,-115],
    ]);
    await h.pause(first, MARKET);
    for (const fixedStepMs of [20, 30]) {
      const rejected = await h.call({...resume, simulation: {fixedStepMs}}).outcome;
      assert.equal(rejected.error.code, 'BOSS_BATTLE_MAP_INVALID_STATE');
    }
    await h.enter(resume);
    assert.equal(h.timing, clock);
    h.advance(20);
    assert.equal(h.state.movement.simulationTimeMs, 320);
  });
}

test('Boss Battle rejects unsupported simulation timing before reading map content', async t => {
  const h = harness(t);
  const result = await h.call({...initial, simulation: {fixedStepMs: 30}}).outcome;
  assert.match(result.error.message, /fixedStepMs/);
  assert.equal(h.reads.length, 0);
});

for (const [x, mapId] of [[520, '200090010'], [673, '280030000'], [827, '220080001']]) {
  test('market → ' + mapId + ' keeps the live encounter across Start and launcher calls', {timeout: 15000}, async t => {
    const h = harness(t, x);
    const first = await h.enter();
    const clock = h.timing;
    for (let i = 0; i < 30; i++) h.advance(20);
    const market = h.state;
    await h.pause(first, MARKET);
    const second = await h.enter(resume);
    assert.equal(h.state, market);
    assert.equal(h.arrivals, 1);
    await h.travel();
    assert.equal(h.timing, clock);
    for (let i = 0; i < 340; i++) h.advance(20);
    const {boss, movement} = h.state, scene = h.scene;
    assert.ok(boss.mobs.length && boss.mobs.some(m => m.hp > 0));
    if (mapId === '280030000') {
      assert.equal(boss.phase, 'arms');
      assert.ok(scene.some(r => r.tag === 'bb-altar-status'));
      assert.ok(scene.some(r => r.tag === 'bb-core-preload'));
    }
    const hp = boss.mobs.map(m => m.hp);
    const panel = await h.pause(second, mapId, {shortcut: true, key: 'boss-setting'});
    const third = await h.enter({...resume, settings: {values: panel.values}});
    assert.equal(h.state.movement, movement);
    assert.equal(h.state.boss, boss);
    assert.equal(h.scene, scene);
    assert.equal(h.arrivals, 2);
    assert.equal(h.events.filter(e => e.name === 'settings.persist').length, 0);
    h.advance(20);
    assert.equal(h.state.boss.time, boss.time + 20);
    assert.equal(h.state.boss.phase, boss.phase);
    if (mapId==='220080001') {
      assert.deepEqual(h.music,[{key:'Bgm09/TimeAttack',time:3700,phase:'active'}]);
      assert.equal(boss.stage,1);
      assert.equal(boss.mobs.filter(m=>m.hp>0).length,1);
    }
    assert.deepEqual(h.state.boss.mobs.map(m => m.hp), hp);
    await h.pause(third, mapId);
    await h.shutdown();
  });
}

test('market outfit failure keeps the old actor and retries the same save without a second write', async t => {
  const h = harness(t);
  const start = await h.enter();
  const original = h.state;
  const panel = await h.pause(start, MARKET);
  const values = {...panel.values, loadout: 'brawler', speed: 130};
  h.failRead('brawler');
  const warn = t.mock.method(console, 'warn', () => {});
  const change = {...resume, settings: {values}};
  const retry = await h.enter(change);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(h.state, original);
  assert.ok(h.events.some(e => e.name === 'settings.retry'));
  const pending = await h.pause(retry, MARKET);
  assert.deepEqual(pending.values, values);
  assert.deepEqual(pending.active, panel.active);
  const applied = await h.enter(change);
  assert.deepEqual((await h.pause(applied, MARKET)).active, values);
  assert.equal(h.events.filter(e => e.name === 'settings.persist').length, 1);
  await h.shutdown();
});

test('invalid entry, duplicate resume and malformed saves cannot create a second world', async t => {
  const app = bossMap({});
  for (const params of [null, resume, {key: 'game-setting'},
    {key: 'initial', travel: {regionId: 'WorldMap020', spotId: '0'}}]) {
    const result = await app.frame({params, signal: new AbortController().signal});
    assert.equal(result.error.code, 'BOSS_BATTLE_MAP_INVALID_STATE');
  }
  const h = harness(t);
  const run = await h.enter();
  for (const params of [initial, resume]) {
    assert.equal((await h.call(params).outcome).error.code, 'BOSS_BATTLE_MAP_INVALID_STATE');
  }
  await h.pause(run, MARKET);
  const result = await h.call({...resume, settings: {values: {speed: 120}}}).outcome;
  assert.equal(result.error.code, 'BOSS_BATTLE_MAP_FAILED');
  assert.equal(h.events.length, 0);
  await h.shutdown();
});

test('a failed trip after resume uncovers the market and a new Up press retries the same portal', async t => {
  const h = harness(t);
  const first = await h.enter();
  for (let i = 0; i < 30; i++) h.advance(20);
  await h.pause(first, MARKET);
  const run = await h.enter(resume);
  const original = h.scene;
  const warn = t.mock.method(console, 'warn', () => {});
  h.failRead('map200090010');
  await h.travel(0);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(h.scene, original);
  assert.equal(h.arrivals, 1);
  await h.travel();
  assert.equal(h.arrivals, 2);
  assert.equal(h.reads.filter(r => r.key === 'map200090010').length, 2);
  await h.pause(run, '200090010');
  h.owner.abort();
  await h.shutdown();
});

test('aborting the active resume releases the player and its subscriptions exactly once', async t => {
  const h = harness(t);
  await h.pause(await h.enter(), MARKET);
  const run = await h.enter(resume);
  run.abort();
  assert.deepEqual(await run.outcome, {type: 'cancelled'});
  await h.shutdown();
});

test('a Zakum core prefetch acknowledged while paused authorizes the pending cast on resume', async t => {
  const h = harness(t, 673);
  const run = await h.enter();
  for (let i = 0; i < 30; i++) h.advance(20);
  await h.travel();
  for (let i = 0; i < 340; i++) h.advance(20);
  // Seed a wounded first core at its wind-up boundary, as in the combat fixtures.
  const boss = h.state.boss;
  Object.assign(boss, {stage: 1, phase: 'core'});
  for (const arm of boss.mobs.slice(0, 8)) Object.assign(arm, {hp: 0, retired: true});
  const core = boss.mobs[8];
  Object.assign(core, {locked: false, hp: 1000, mp: 30000, readyAt: 0, planned: 'attack2'});
  const plan = records.get('struct.BossBattleField/map280030000').boss;
  const {token} = requestedAction(plan, boss);
  const target = h.scene.find(r => r.tag === 'bb-core-preload');
  await h.pause(run, '280030000');
  h.acknowledge(target.key, token, 'false');
  h.acknowledge(target.key, token);
  h.acknowledge(target.key, token, false);
  assert.equal(h.state.boss, boss);
  await h.enter(resume);
  h.advance(20);
  assert.equal(h.state.boss.time, boss.time + 20);
  assert.equal(h.state.boss.stage, 1);
  assert.equal(h.state.boss.mobs[8].hp, 1000);
  assert.equal(h.state.boss.mobs[8].action, 'attack2');
  assert.equal(h.state.boss.mobs[8].castSerial, core.castSerial + 1);
  await h.shutdown();
});

test('session shutdown cancels a post-resume portal read and ignores a late result', {timeout: 5000}, async t => {
  const h = harness(t);
  const first = await h.enter();
  for (let i = 0; i < 30; i++) h.advance(20);
  await h.pause(first, MARKET);
  const run = await h.enter(resume);
  const original = h.scene;
  const pending = h.delayRead('map200090010');
  h.press('up');
  h.advance(4);
  h.advance(COVER_MS);
  const signal = await pending.started.promise;
  assert.equal(signal.aborted, false);
  h.owner.abort();
  assert.deepEqual(await run.outcome, {type: 'cancelled'});
  assert.equal(signal.aborted, true);
  pending.release.resolve();
  await nextTurn();
  assert.equal(h.scene, original);
  assert.equal(h.arrivals, 1);
  await h.shutdown();
});

test('100 Battle resumes keep one map input and a fixed set of subscriptions and domains', async t => {
  const h = harness(t);
  let run = await h.enter();
  const first = h.counts();
  assert.equal(first.consumers, 1);
  for (let i = 0; i < 100; i++) {
    h.advance(20);
    const before = h.state;
    const {values} = await h.pause(run, MARKET, {
      shortcut: i % 2 === 1, key: i % 4 < 2 ? 'avatar-setting' : 'boss-setting',
    });
    run = await h.enter({...resume, settings: {values}});
    assert.equal(h.state, before);
    assert.deepEqual(h.counts(), first);
  }
  t.diagnostic(JSON.stringify({first, last: h.counts()}));
  await h.pause(run, MARKET);
  await h.shutdown();
  assert.ok(Object.values(h.counts()).every(n => n === 0));
});

test('Zakum final load failure leaves contact active and the next stage can still cast', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  t.mock.method(Math, 'random', () => 42 / 2**32);
  // Two consecutive contact misses keep the player over the core until Roar.
  t.mock.method(globalThis.crypto, 'getRandomValues', words => words.fill(26415));
  const h = harness(t, 673);
  await h.enter();
  const ticks = count => { for (let n = 0; n < count; n++) h.advance(20); };
  ticks(30);
  await h.travel();
  ticks(200);
  const {boss, movement} = h.state;
  const plan = records.get('struct.BossBattleField/map280030000').boss;
  // Start the pending attack on top of the player to make contact observable.
  Object.assign(boss, {stage:1, phase:'core'});
  for (const arm of boss.mobs.slice(0,8)) Object.assign(arm, {hp:0, retired:true});
  Object.assign(boss.mobs[8], {locked:false, hp:1, mp:30000, readyAt:0, planned:'attack1',
    worldX:movement.worldX, worldY:movement.worldY});
  const target = h.scene.find(r => r.tag === 'bb-core-preload');
  const request = requestedAction(plan, boss);
  h.acknowledge(target.key, request.token, false);
  h.acknowledge(target.key, request.token, true);
  assert.equal(warn.mock.callCount(), 1);
  ticks(1);
  assert.equal(h.state.incoming.numbers[0].outcome.sourceKind, 'contact');
  ticks(124);
  assert.equal(h.state.boss.mobs[8].castSerial, 0);
  assert.equal(h.state.boss.mobs[8].mp, 30000);
  assert.equal(h.state.boss.hits - boss.hits, 2);
  assert.equal(h.state.movement.grounded, true);
  h.press('north');
  ticks(54);
  assert.equal(h.state.boss.phase, 'core-dying');
  ticks(60);
  assert.equal(h.state.boss.stage, 2);
  const next = requestedAction(plan, h.state.boss);
  assert.notEqual(next.token, request.token);
  h.acknowledge(target.key, next.token);
  ticks(120);
  assert.equal(h.state.boss.mobs[9].action, 'attack1');
  assert.equal(h.state.boss.mobs[9].castSerial, 1);
  await h.shutdown();
});

test('T06 accepted exit freezes before black and a failed read resumes without catch-up', async t => {
  const h = harness(t,520,(value,key)=>key === 'map200090010'
    ? {...value,boss:{...value.boss,event:{kind:'sequence',spawnMs:100000,sequence:['8150000']}}} : value);
  await h.enter();
  for (let i=0;i<30;i++) h.advance(20);
  await h.travel();
  for (let i=0;i<25;i++) h.advance(20);
  const before = h.state;
  t.mock.method(console,'warn',()=>{});
  h.failRead('bootstrap');
  h.press('up');
  h.advance(20);
  h.advance(40);
  assert.equal(h.state,before);
  h.advance(COVER_MS);
  await delay(COVER_MS+40);
  assert.equal(h.state,before);
  h.advance(20);
  assert.equal(h.state.boss.time,before.boss.time+20);
  await h.travel(2);
  assert.equal(h.state.boss,null);
});

function sequenceShip(value,key) {
  if (key!=='map200090010') return value;
  const slots=value.boss.slots.map((s,i)=>({...s,depthAnchor:{layer:5,platform:0},
    capabilities:{initial:i===0,goal:i===0,motion:'fixed',damage:true,contact:false,cast:false,control:false}}));
  return {...value,boss:{...value.boss,slots,event:{kind:'sequence',spawnMs:20,sequence:[slots[0].templateId]}}};
}

async function finalRetirement(h,tower=false) {
  for (let i=0;i<30;i++) h.advance(20);
  await h.travel();
  for (let i=0;i<25;i++) h.advance(20);
  if (tower) {
    for (let i=0;i<200 && !h.state.boss.mobs.length;i++) h.advance(20);
    if (tower==='pair') {
      const b=h.state.boss;
      for (const goal of b.mobs.slice(0,2)) Object.assign(goal,{hp:0,action:'die1',elapsedMs:0,frameIndex:0,body:null});
      b.phase='dying';
      for (let ms=0;ms<1240;ms+=20) h.advance(20);
      assert.equal(h.state.boss.phase,'dying');
      return h.state.boss.time;
    }
    // Place only the lethal events. Use the installed death clips, actual succession
    // controller and st00 for the ownership race, independent of the timed runs.
    for (const ms of [1200,1140]) {
      const b=h.state.boss;
      Object.assign(b.mobs[b.stage-1],{hp:0,action:'die1',elapsedMs:0,frameIndex:0,body:null});
      b.phase='dying';
      for (let i=0;i<ms;i+=20) h.advance(20);
    }
    assert.equal(h.state.boss.stage,3);
  }
  const {boss,root}=h.state;
  const first=boss.mobs[boss.stage-1];
  const body=root.children.find(n=>n.key===first.slotKey).children[0];
  const duration=body.data.actions.die1.frames.reduce((ms,f)=>ms+f.durationMs,0);
  Object.assign(first,{action:'die1',hp:0,elapsedMs:Math.ceil(duration/20)*20-20,frameIndex:0});
  boss.phase='dying';
  return boss.time;
}

for (const tower of [false,true,'pair']) for (const mode of ['read','reject','target','victory']) {
  test((tower==='pair'?'G7 double KO':tower?'Time Tower':'T27')+' final retirement freezes before cover and preserves scene ownership on '+mode,async t=>{
    const h=tower==='pair' ? harness(t,1025) : tower ? harness(t,827) : harness(t,520,sequenceShip);
    const warn=t.mock.method(console,'warn',()=>{});
    await h.enter();
    const time=await finalRetirement(h,tower);
    if (tower==='pair') assert.equal(time,2000+1240);
    else if (tower) assert.equal(time,3700+1200+1140);
    if (mode==='victory') h.advance(20);
    const old=h.state;
    if (mode==='read' || mode==='victory') h.failRead('bootstrap');
    if (mode==='reject') h.rejectReplace();
    h.press('up');
    h.advance(160);
    h.advance(40);
    assert.equal(h.state,old);
    h.redraw();
    assert.deepEqual(h.state.boss,old.boss);
    assert.equal(h.state.boss.phase,mode==='victory'?'victory':'dying');
    h.advance(COVER_MS);
    await delay(COVER_MS+80);
    if (mode==='target') {
      assert.equal(h.state.boss,null);
      const market=h.state;
      h.targetError();
      h.advance(160);
      assert.equal(h.state,market);
      h.retryTarget();
      h.advance(20);
      assert.equal(h.state.boss,null);
      assert.equal(h.state.movement.simulationTimeMs,market.movement.simulationTimeMs+20);
      assert.equal(old.boss.phase,'dying');
      assert.equal(warn.mock.callCount(),0);
    } else {
      assert.equal(warn.mock.callCount(),1);
      assert.deepEqual(h.state.boss,old.boss);
      h.advance(20);
      assert.equal(h.state.boss.phase,'victory');
      assert.equal(h.state.boss.victoryAt,time+20);
      h.advance(160);
      assert.equal(h.state.boss.time,time+20);
      await h.travel(2);
      assert.equal(h.state.boss,null);
    }
    await h.shutdown();
  });
}

test('T27 icon notification failure is after market takeover and never repeats a combat tick',async t=>{
  const h=harness(t,520,sequenceShip);
  const warn=t.mock.method(console,'warn',()=>{});
  const first=await h.enter();
  const panel=await h.pause(first,MARKET);
  await h.enter({...resume,settings:{values:{...panel.values,loadout:'chief-bandit'}}});
  const time=await finalRetirement(h);
  const previous=h.state;
  previous.skills.pickpocketMs=5000;
  h.rejectIcon();
  await h.travel(2);
  assert.equal(h.state.boss,null);
  assert.equal(previous.boss.time,time);
  assert.equal(previous.boss.phase,'dying');
  assert.equal(warn.mock.callCount(),1);
  assert.match(warn.mock.calls[0].arguments[0],/notification/);
  assert.ok(!h.events.some(e=>e.name==='settings.retry'));
  h.advance(20);
  assert.equal(h.state.skills.pickpocketMs,4980);
  assert.equal(h.events.filter(e=>e.name==='settings.pickpocket').length,1);
  assert.equal(h.state.drops.items.length,0);
  await h.shutdown();
});

function preparedShip(value,key) {
  if (key!=='map200090010') return value;
  const field=sequenceShip(value,key);
  const plan=field.boss;
  const first=plan.slots[0], id=first.templateId;
  const body=field.root.children.find(n=>n.key===first.key).children[0].data.actions.attack1;
  Object.assign(first.capabilities,{cast:true,aim:true,first:'attack1'});
  plan.event.attackIntervalMs=20;
  plan.templates={...plan.templates,[id]:{...plan.templates[id],attacks:{
    attack1:{type:0,range:{lt:[-1500,-1500],rb:[1500,1500]},attackAfter:400,conMP:5}}}};
  plan.onDemand={[id]:{attack1:{body}}};
  return field;
}

for (const gate of ['menu','return']) {
  test('T27 '+gate+' freezes a prepared action, pickup and money explosion before impact',async t=>{
    const h=harness(t,520,preparedShip);
    const warn=t.mock.method(console,'warn',()=>{});
    const panel=await h.pause(await h.enter(),MARKET);
    const active=await h.enter({...resume,settings:{values:{...panel.values,loadout:'chief-bandit'}}});
    const steps=n=>{for (let i=0;i<n;i++) h.advance(20);};
    steps(30);
    await h.travel();
    steps(25);
    const {worldX,worldY,layer,platform,facing}=h.state.movement;
    const source={x:worldX+(facing==='left'?-5:5),y:worldY};
    const item={art:'09000000',mode:2,ground:{...source,layer,platform}};
    h.state.drops=spawnDrops(h.state.drops,[],{source,items:[item,item]});
    h.state.skills.pickpocketMs=5000;
    h.press('west');
    h.press('north');
    steps(1);
    assert.deepEqual(h.state.drops.items.map(d=>d.state),['collecting','reserved']);
    steps(gate==='menu'?29:31);
    const before=h.state;
    const mob=before.boss.mobs[0];
    const {token}=mob.preparing;
    const {key}=h.scene.find(r=>r.tag==='bb-core-preload');
    assert.equal(mob.castSerial,0);
    if (gate==='menu') await h.pause(active,'200090010');
    else {
      h.failRead('bootstrap');
      h.press('up');
      h.advance(160);
    }
    h.acknowledge(key,token,true);
    h.acknowledge(key,token,false);
    h.redraw();
    h.advance(40);
    if (gate==='menu') await h.enter(resume);
    else {
      h.advance(COVER_MS);
      await delay(COVER_MS+80);
    }
    assert.equal(warn.mock.callCount(),Number(gate==='return'));
    assert.deepEqual(h.state.boss,before.boss);
    assert.deepEqual(h.state.drops,before.drops);
    assert.equal(h.state.skills.pickpocketMs,before.skills.pickpocketMs);
    steps(1);
    assert.equal(h.state.boss.time,before.boss.time+20);
    assert.equal(h.state.boss.mobs[0].castSerial,1);
    assert.equal(h.state.boss.mobs[0].mp,mob.mp-5);
    if (gate==='menu') {
      assert.equal(h.state.drops.items[1].state,'reserved');
      steps(2);
    }
    assert.deepEqual(h.state.drops.items.map(d=>d.state),['collecting','exploding']);
    assert.equal(h.state.drops.blastSeed,before.drops.blastSeed);
    steps(3);
    assert.deepEqual(h.state.drops.items.map(d=>d.state),['exploding']);
    assert.equal(h.state.boss.mobs[0].castSerial,1);
    await h.travel(2);
    h.acknowledge(key,token);
    assert.equal(h.state.boss,null);
    assert.equal(h.state.drops.items.length,0);
    await h.shutdown();
  });
}

test('G7 both terminal replies survive pause and a stale reply cannot claim a different lane',async t=>{
  t.mock.method(Math,'random',()=>42/2**32);
  const h=harness(t,1025);
  const active=await h.enter();
  for(let i=0;i<30;i++) h.advance(20);
  await h.travel();
  for (let i=0;i<220;i++) h.advance(20);
  const before=h.state.boss;
  const lanes=h.scene.filter(n=>n.tag==='bb-core-preload');
  assert.equal(lanes.length,2);
  const [r,l]=before.mobs.map(m=>m.preparing?.token);
  assert.ok(r && l);
  await h.pause(active,'230040420');
  h.acknowledge(lanes[1].key,r,false);
  h.acknowledge(lanes[1].key,l,true);
  h.acknowledge(lanes[0].key,r,true);
  h.acknowledge(lanes[0].key,r,false);
  h.redraw();
  await h.enter(resume);
  assert.equal(h.state.boss.time,before.time);
  h.advance(20);
  assert.deepEqual(h.state.boss.mobs.slice(0,2).map(m=>m.castSerial),[1,1]);
  await h.travel(2);
  h.acknowledge(lanes[1].key,l,true);
  for (let i=0;i<30;i++) h.advance(20);
  await h.travel(3);
  assert.equal(h.state.boss.phase,'waiting');
  assert.equal(h.state.boss.time,0);
  await h.shutdown();
});
