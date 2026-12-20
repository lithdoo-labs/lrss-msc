import test from 'node:test';
import assert from 'node:assert/strict';
import {createSettings, MARKET, fields, validSettings} from '../systems/game-settings/settings.mjs';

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
