import assert from 'node:assert/strict';
import test from 'node:test';
import {freezeDeep, isDeeplyFrozen, MobContractError, record} from '../combat/mob/mob-contract.mjs';

test('record accepts own required fields and only checks enumerable string names for extras', () => {
  const row = Object.create(null);
  Object.defineProperties(row, {
    optional: {enumerable:true, get() { throw new Error('unexpected property read'); }},
    second: {enumerable:true, value:2},
    first: {value:1},
    hidden: {value:3},
    [Symbol('private')]: {enumerable:true, value:4},
  });
  assert.equal(record(row, ['first', 'second'], ['optional']), row);
  row.extra = true;
  assert.throws(() => record(row, ['first', 'second'], ['optional']), /unknown field/);
});

test('record rejects foreign prototypes and reports missing own fields before unknown fields', () => {
  for (const value of [null, 0, [], Object.create({required:true})]) {
    assert.throws(() => record(value, []), error =>
      error instanceof MobContractError && error.message === 'expected plain record');
  }
  const row = {extra:true};
  assert.throws(() => record(row, ['toString', 'required']), /missing field: toString,required/);
  assert.throws(() => record(row, []), /unknown field/);
  assert.equal(record(row, ['extra']), row);
});

test('freezeDeep walks shallow frozen records and visits shared children only once', () => {
  let reads = 0;
  const point = Object.assign(Object.create(null), {x:3, y:9});
  const shared = Object.freeze({get position() { reads++; return point; }});
  const list = Object.freeze([shared, shared]);
  const graph = Object.freeze({list, shared});
  for (const value of [graph, list, shared]) assert.equal(isDeeplyFrozen(value), false);
  assert.equal(freezeDeep(graph), graph);
  for (const value of [graph, list, shared, point]) {
    assert.equal(isDeeplyFrozen(value), true);
    assert.equal(Object.isFrozen(value), true);
    assert.equal(freezeDeep(value), value);
  }
  assert.equal(reads, 1);
  assert.equal(Object.getPrototypeOf(point), null);
  assert.throws(() => { point.x = 7; }, TypeError);
});

test('freezeDeep leaves no visible keys and copies never inherit the freeze proof', () => {
  const record = {motion:{x:1}, states:[{time:20}]};
  const json = JSON.stringify(record);
  freezeDeep(record);
  assert.equal(JSON.stringify(record), json);
  assert.deepEqual(Reflect.ownKeys(record), ['motion', 'states']);
  assert.deepEqual(Reflect.ownKeys(record.states), ['0', 'length']);
  const copy = structuredClone(record);
  const next = {...record};
  for (const value of [null, undefined, 0, false, '', Object.freeze({}), Object.create(record),
    next, copy, copy.motion, copy.states, copy.states[0]]) {
    assert.equal(isDeeplyFrozen(value), false);
  }
  assert.equal(isDeeplyFrozen(next.motion), true);
  copy.motion.x = 5;
  freezeDeep(copy);
  assert.equal(record.motion.x, 1);
  assert.equal(isDeeplyFrozen(copy.motion), true);
});

test('freezeDeep retries a failed traversal through an already frozen parent', () => {
  let ready = false;
  const point = {x:1};
  const child = {get position() {
    if (!ready) throw new Error('unavailable');
    return point;
  }};
  const parent = Object.freeze({child});
  assert.throws(() => freezeDeep(parent), /unavailable/);
  assert.equal(isDeeplyFrozen(parent), false);
  assert.equal(isDeeplyFrozen(child), false);
  ready = true;
  assert.equal(freezeDeep(parent), parent);
  for (const value of [parent, child, point]) assert.equal(isDeeplyFrozen(value), true);
  assert.ok(Object.isFrozen(point));
});

test('freezeDeep accepts a getter completing the same record during traversal', () => {
  let reads = 0;
  const point = {x:1};
  const record = {get position() {
    if (++reads === 1) {
      assert.equal(isDeeplyFrozen(record), false);
      assert.equal(freezeDeep(record), record);
      assert.equal(isDeeplyFrozen(record), true);
      assert.ok(Object.isFrozen(point));
    }
    return point;
  }};
  assert.equal(freezeDeep(record), record);
  assert.equal(freezeDeep(record), record);
  assert.equal(reads, 2);
});
