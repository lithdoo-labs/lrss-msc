import test from 'node:test';
import assert from 'node:assert/strict';
import {createSettings, MARKET, fields, validSettings} from '../systems/game-settings/settings.mjs';
import {createMapInput} from '../systems/boss-map/map-input.mjs';

test('a state-only Start and a normal state plus edge each open once', () => {
  const input = createMapInput();
  input.state(['start'], true);
  assert.equal(input.start, true);
  input.clear();
  input.state(['start'], true);
  assert.equal(input.start, false);
  input.state([], true);
  input.state(['start'], true);
  input.press({button: 'start'}, true);
  assert.equal(input.start, true);
  input.pause();
  input.state(['start', 'right'], true);
  assert.equal(input.start, false);
  assert.deepEqual(input.held, []);
  input.state([], true);
  input.pause();
  input.state(['start'], true);
  input.press({button: 'start'}, true);
  assert.equal(input.start, true);
});

test('pending actions survive release until a tick, but cannot leak across transitions or pauses', () => {
  const input = createMapInput();
  const up = {button: 'up', action: 'down', repeat: false};
  const attack = {button: 'rightBumper'};
  for (const active of [false, true]) {
    input.state(['south', 'up', 'rightBumper', 'start'], active);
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

const ship = '200090010', altar = '280030000';
const defaults = {zakum: [], zakumHpDivisor: 500, balrogCount: 2};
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
  const next = {...values, zakumHpDivisor: 40, balrogCount: 8};
  settings.save(ship, next);
  assert.deepEqual(settings.panel(ship), {market: false, active: values, values: next, zakum: []});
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
