import test from 'node:test';
import assert from 'node:assert/strict';
import {createSettings, MARKET, fields, panelFields, validSettings} from '../systems/game-settings/settings.mjs';
import {createMapInput} from '../systems/boss-map/map-input.mjs';
import {bossDefaults, bossDetails} from './settings-fixture.mjs';

test('Start requires a down event, including the first press after closing the menu', () => {
  const input = createMapInput();
  input.state(['start'], true);
  assert.equal(input.start, false);
  input.state([], true);
  input.state(['start'], true);
  input.press({button: 'start', action: 'down'}, true);
  assert.equal(input.start, true);
  input.pause();
  input.state(['start', 'right'], true);
  assert.equal(input.start, false);
  assert.deepEqual(input.held, []);
  input.state([], true);
  input.pause();
  input.state(['start'], true);
  input.press({button: 'start', action: 'down'}, true);
  assert.equal(input.start, true);
});

test('pending actions survive release until a tick, but cannot leak across transitions or pauses', () => {
  const input = createMapInput();
  const up = {button: 'up', action: 'down', repeat: false};
  const attack = {button: 'rightBumper', action: 'down'};
  for (const active of [false, true]) {
    input.state(['south', 'up', 'rightBumper', 'start'], active);
    input.press({button: 'start', action: 'down'}, active);
    input.press(up, active);
    input.press(attack, active, true);
    input.press(attack, active, true);
    input.state([], active);
    assert.deepEqual(input.held, []);
    assert.equal(input.portal, active ? up : null);
    assert.equal(input.jump, active);
    assert.equal(input.start, active);
    assert.deepEqual(input.presses, active ? ['rightBumper'] : []);
  }
  input.pause();
  assert.deepEqual(input.presses, []);
  assert.equal(input.jump, false);
  assert.equal(input.portal, null);
  assert.equal(input.start, false);
});

test('Magnet distinguishes a quick release from lost focus, repeats and pause', () => {
  const input = createMapInput();
  const send = (action, repeat=false) => input.press({button:'east',action,repeat},true,true);
  input.state(['east'],true);
  send('down');
  send('down',true);
  input.state([],true);
  assert.deepEqual(input.presses,['east']);
  assert.deepEqual(input.releases,[]);
  send('up');
  assert.deepEqual(input.releases,['east']);
  input.pause();
  assert.deepEqual(input.releases,[]);
  input.state(['east'],true);
  assert.deepEqual(input.held,[]);
  input.press({button:'east',action:'up'},false,true);
  assert.deepEqual(input.releases,[]);
});

test('Paladin East release survives an unmatched North snapshot until the next committed tick', () => {
  const input = createMapInput();
  input.state(['north','east'],true);
  input.press({button:'north',action:'down'},true,'1211004');
  input.press({button:'east',action:'down'},true,'1221001');
  input.state([],true);
  input.press({button:'east',action:'up'},true,'1221001');
  input.state([],true);
  assert.deepEqual(input.presses,['north','east']);
  assert.deepEqual(input.releases,['east']);
  assert.equal(input.northReleased,false);
  input.consume();
  assert.deepEqual(input.releases,[]);
  assert.equal(input.northCancelled,false);
});

test('resume filters inherited movement, portal, skill and Start until a fresh edge', () => {
  const input = createMapInput();
  input.open();
  assert.ok(input.launcher && input.start);
  input.pause();
  const down = ['right', 'up', 'south', 'rightBumper', 'start'];
  input.state(down, true);
  for (const button of down) input.press({button, action: 'down', repeat: true}, true, true);
  assert.deepEqual(input.held, []);
  assert.equal(input.jump || input.start || input.launcher || !!input.portal, false);
  assert.deepEqual(input.presses, []);
  input.press({button: 'south', action: 'down'}, true);
  assert.deepEqual(input.held, ['south']);
  assert.equal(input.jump, true);
  input.state([], true);
  input.state(['up'], true);
  input.press({button: 'up', action: 'down'}, true);
  assert.equal(input.portal.button, 'up');
});

test('East holds ignore inherited releases after a pause, rejected cast or map transition', () => {
  const input = createMapInput();
  const down = () => {
    input.state(['east'],true);
    input.press({button:'east',action:'down'},true,true);
  };
  const up = () => {
    input.state([],true);
    input.press({button:'east',action:'up'},true,true);
  };
  const skills = {activeCast:{chargeMs:20}};
  down();
  input.consume(skills);
  input.press({button:'east',action:'up'},true,true);
  assert.equal(input.eastReleased,false);
  assert.deepEqual(input.releases,[]);
  up();
  assert.ok(input.eastReleased);
  input.consume({activeCast:null});
  for (const interrupt of [()=>input.pause(), ()=>input.clear(), ()=>input.consume({activeCast:{}})]) {
    down();
    input.consume(skills);
    interrupt();
    up();
    down();
    assert.equal(input.eastReleased,false);
    up();
    assert.ok(input.eastReleased);
    input.consume({activeCast:null});
  }
});

test('a lost North release cannot discard a summon or disarm a committed East charge', () => {
  for (const summon of ['2121005','2321003','3221005']) {
    const input = createMapInput();
    input.state(['north','east'],true);
    input.press({button:'north',action:'down'},true,summon);
    input.state(['east'],true);
    input.state(['east'],true);
    assert.equal(input.northCancelled,true);
    assert.deepEqual(input.presses,['north']);
    input.consume(summon==='3221005' ? {activeCast:{chargeMs:180}} : {});
    input.state([],true);
    input.press({button:'east',action:'up'},true,true);
    assert.equal(input.eastReleased,summon==='3221005');
    assert.equal(input.northCancelled,false);
    assert.equal(input.northReleased,false);
  }
});

const ship = '200090010', altar = '280030000';
const defaults = {zakum: [], zakumHpDivisor: 500, balrogCount: 2, ...bossDetails};

test('five-field saves preserve both old encounters and restore new choices independently', () => {
  const old = {loadout: 'captain', speed: 120, jump: 105, zakumHpDivisor: 12, balrogCount: 8};
  assert.deepEqual(createSettings(defaults, old).saved, {...old, ...bossDefaults});
  assert.equal(validSettings(old), false);
  const saved = {...old, clockHpPreset: 5, pianusHpDivisor: 3, pianusMode: 'right'};
  for (const [key, invalid] of [
    ['clockHpPreset', ['1', 0, 6, 2.5]], ['pianusHpDivisor', ['125', 250, 5, 0]],
    ['pianusMode', ['Left', 'random', 1, null]],
  ]) for (const value of invalid) {
    const bad = {...saved, [key]: value};
    assert.equal(validSettings(bad), false);
    assert.deepEqual(createSettings(defaults, bad).saved, {...saved, [key]: bossDefaults[key]});
  }
});

test('a single-side validation package cannot offer the other side after restoring a shared save', () => {
  const {parts, heal} = bossDetails.pianus;
  const pianus = {parts: {'8520000': parts['8520000']}, heal};
  const state = createSettings({...defaults, pianus}, {pianusMode: 'both', pianusHpDivisor: 36});
  assert.equal(state.active.pianusMode, 'left');
  assert.equal(state.saved.pianusMode, 'left');
  assert.equal(state.saved.pianusHpDivisor, 36);
  const mode = panelFields(state.panel(MARKET)).find(field => field.key === 'pianusMode');
  assert.deepEqual(mode.options.map(o => o.value), ['left']);
});

test('movement fields use discrete percentages and the jump cap follows 120', () => {
  assert.deepEqual(fields.map(f => f.key), ['loadout', 'speed', 'jump', 'zakumHpDivisor', 'balrogCount',
    'clockHpPreset', 'pianusHpDivisor', 'pianusMode']);
  for (const [field, values] of [
    [fields[1], [100, 110, 120, 130, 140]],
    [fields[2], [100, 105, 110, 115, 120, 123]],
  ]) {
    assert.deepEqual(field.options.map(o => o.value), values);
    for (const option of field.options) {
      assert.equal(option.label, option.value + '%');
      assert.deepEqual(option.stats.map(s => s.value), ['100%', option.label, values.at(-1) + '%']);
    }
  }
});

test('legacy saves retain all choices and invalid movement values fall back independently', () => {
  const legacy = {loadout: 'brawler', zakumHpDivisor: 40, balrogCount: 12};
  const restored = createSettings(defaults, legacy);
  assert.deepEqual(restored.saved, {...legacy, speed: 100, jump: 100, ...bossDefaults});
  assert.equal(validSettings(legacy), false);
  const max = {...legacy, speed: 140, jump: 123, ...bossDefaults};
  assert.equal(fields[0].options.length,15);
  for (const {value:loadout} of fields[0].options) {
    const saved = {...max,loadout};
    assert.ok(validSettings(saved));
    assert.deepEqual(createSettings(defaults,saved).saved,saved);
  }
  for (const [key, invalid] of [['speed', [90, 105, 123, 150, '140']], ['jump', [95, 121, 122, 125, '123']]]) {
    for (const value of invalid) {
      const input = {...max, [key]: value};
      assert.equal(validSettings(input), false);
      assert.deepEqual(createSettings(defaults, input).saved, {...max, [key]: 100});
    }
  }
});

test('restore salvages known choices, while a live edit must be complete and exact', () => {
  const original = createSettings(defaults).active;
  for (const invalid of [null, 0, true, 'brawler', [original], {balrogCount: '4'}, {loadout: 'other', zakumHpDivisor: -1}]) {
    assert.equal(validSettings(invalid), false);
    assert.deepEqual(createSettings(defaults, invalid).saved, original);
  }
  const raw = {...original, balrogCount: 12, mapId: ship};
  assert.equal(validSettings(raw), false);
  const settings = createSettings(defaults, {...raw, zakumHpDivisor: 123});
  assert.deepEqual(settings.saved, {...original, balrogCount: 12});
  assert.deepEqual(settings.active, original);
});

test('settings are isolated per map host, validated and committed only in the market', () => {
  const settings = createSettings(defaults), original = settings.active;
  const {values} = settings.panel(MARKET);
  values.loadout = 'brawler';
  assert.equal(settings.active.loadout, 'dragon-knight');
  assert.throws(() => settings.save(MARKET, {...values, balrogCount: 3}));
  assert.throws(() => settings.save(ship, {loadout: 'brawler'}));
  assert.deepEqual(settings.panel(ship).values, original);
  settings.save(MARKET, values);
  assert.deepEqual(settings.active, values);
  settings.arrived(ship);
  const next = {...values, speed: 130, jump: 115, zakumHpDivisor: 40, balrogCount: 8};
  settings.save(ship, next);
  assert.deepEqual(settings.panel(ship), {market: false, active: values, values: next, zakum: [], ...bossDetails});
  settings.save(ship, values);
  assert.deepEqual(settings.panel(ship).values, values);
  settings.save(ship, {...next, balrogCount: 12});
  settings.arrived(altar);
  assert.deepEqual(settings.active, values);
  settings.arrived(MARKET);
  assert.deepEqual(settings.active, {...next, balrogCount: 12});
  assert.deepEqual(createSettings(defaults).active, original);
  for (const {key, options} of fields) {
    for (const {value} of options) {
      settings.save(MARKET, {...original, [key]: value});
      assert.equal(settings.active[key], value);
    }
  }
});
