import assert from 'node:assert/strict';
import test from 'node:test';
import {createMapHold} from '../systems/game-settings/map-router/world-map-hold.mjs';

function harness(t) {
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  const controller = new AbortController();
  const hold = createMapHold({signal: controller.signal, now: Date.now});
  const events = [];
  const press = () => hold.start(ms => events.push(ms), () => events.push('confirm'));
  return {hold, events, press, tick: n => t.mock.timers.tick(n), abort: () => controller.abort()};
}

for (const duration of [0, 599, 600, 601, 2000]) test('single confirmation after ' + duration + ' ms', t => {
  const {hold, events, press, tick} = harness(t);
  hold.state(true);
  tick(800);
  assert.deepEqual(events, []);
  press();
  tick(duration);
  press();
  hold.state(false);
  tick(2000);
  assert.deepEqual(events, duration < 600 ? [600, 0] : [600, 0, 'confirm']);
});

test('changing selection consumes this press and a new press starts from zero', t => {
  const {hold, events, press, tick} = harness(t);
  hold.state(true);
  press();
  tick(599);
  hold.cancel();
  press();
  tick(600);
  assert.deepEqual(events, [600, 0]);
  hold.state(false);
  hold.state(true);
  press();
  tick(599);
  assert.equal(events.at(-1), 600);
  tick(1);
  assert.deepEqual(events, [600, 0, 600, 0, 'confirm']);
});

test('aborted timers and stale callbacks cannot complete the next selection', t => {
  const {hold, events, press, tick, abort} = harness(t);
  hold.state(true);
  press();
  abort();
  tick(1000);
  hold.state(false);
  hold.state(true);
  press();
  tick(1000);
  assert.deepEqual(events, [600]);
});
