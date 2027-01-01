import test from 'node:test';
import assert from 'node:assert/strict';
import {MOB_ORDINARY_POLICY, inProactiveRange, withProactivePolicy}
  from '../combat/mob/mob-ordinary-attack-policy.mjs';

const activated = withProactivePolicy(MOB_ORDINARY_POLICY);
const origin = {worldX:-517.375, worldY:40.25};
const reaches = (dx,dy) => inProactiveRange(activated.proactiveRange, origin,
  {worldX:origin.worldX + dx, worldY:origin.worldY + dy});

test('firstAttack truncates each absolute offset independently before testing proximity', () => {
  for (const sx of [-1,1]) for (const sy of [-1,1]) {
    for (const [x,y,expected] of [[409,0,true],[410,0,false],[0,122,true],[0,123,false],
      [209,62,true],[210,62,false],[209,63,false],[409.875,2.75,true],[370,12,false]]) {
      assert.equal(reaches(x*sx,y*sy),expected,`offset ${x*sx},${y*sy}`);
    }
  }
});

test('the proactive policy only attaches to derived maps and preserves disengagement rules', () => {
  assert.equal(MOB_ORDINARY_POLICY.firstAttackEnabled,false);
  assert.equal(MOB_ORDINARY_POLICY.proactiveRange,undefined);
  assert.equal(activated.firstAttackEnabled,true);
  assert.deepEqual(withProactivePolicy(activated),activated);
  for (const key of ['aggroLeaseMs','blockedTimeoutMs','disengageDistancePx','returnPolicy']) {
    assert.equal(activated[key], MOB_ORDINARY_POLICY[key]);
  }
});
