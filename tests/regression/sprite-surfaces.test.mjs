import assert from 'node:assert/strict';
import test from 'node:test';
import {mobSurfaces, planSurfaces, MAX_REUSABLE_PIXELS} from '../../src/presentation/rendering/sprite-surfaces.mjs';

const frames = sizes => sizes.map(([width, height]) => Object.freeze({width, height}));

test('deck poses share capacity without changing the frame or its origin', () => {
  const fly = frames([[312,304],[157,152]]);
  const attack1 = frames([[184,311],[174,164],[261,178],[312,233]]);
  const attack2 = frames([[243,199],[243,199],[243,199],[503,201],[503,201]]);
  const plan = mobSurfaces({fly:{frames:fly},attack1:{frames:attack1},attack2:{frames:attack2}});
  for (const f of [...fly,...attack1]) assert.deepEqual(plan.get(f), {width:312,height:311});
  for (const f of attack2) assert.deepEqual(plan.get(f), {width:503,height:201});
  assert.equal(attack2[0].width,243);
});

test('attack burst uses two contiguous sizes and never pads an oversized sprite', () => {
  const input = frames([[22,17],[22,18],[32,28],[33,27],[45,46],[46,43],[299,307],[301,290],[273,271],[218,231]]);
  const plan = planSurfaces(input);
  assert.equal(new Set(plan).size,2);
  for (const [i,size] of plan.entries()) {
    assert.deepEqual(size, i<6 ? {width:46,height:46} : {width:301,height:307});
    assert.ok(size.width*size.height<=MAX_REUSABLE_PIXELS);
  }
  const large=frames([[800,600],[24,22],[24,23]]);
  assert.deepEqual(planSurfaces(large)[0],large[0]);
  assert.equal(planSurfaces(large)[1].height,23);
});
