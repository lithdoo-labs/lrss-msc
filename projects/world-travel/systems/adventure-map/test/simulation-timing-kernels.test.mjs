import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {Handler} from '../../../../../src/simulation/orchestration/handler.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';
import {stepMovementForMap} from '../../../../../src/simulation/movement/movement-step.mjs';
import {movementIntentFromHeld as intent} from '../../../../../src/simulation/movement/movement-intent.mjs';
import {applyExternalImpulse} from '../../../../../src/simulation/movement/movement-sim.mjs';
import {createWaterMovementState, stepWaterMovement} from '../../../../../src/simulation/movement/movement-water.mjs';
import {traceMobJump} from '../../../../../src/simulation/movement/mob-jump.mjs';
import {resetContactContext, setContactAdmission, stepContactTick, synchronizeContactSequence}
  from '../../../../../src/simulation/contact/contact-state.mjs';
import {stateWith, inputFor} from './contact-state-fixture.mjs';

const physics = {walkSpeed:125, gravityAcc:2000, fallSpeed:670, jumpSpeed:555,
  swimForce:120000, swimSpeed:140, swimSpeedDec:0.9, floatDrag1:100000};
const floor = {segments:[{id:1, layer:1, platform:2, x1:-400, x2:400, y1:300, y2:300}]};
const start = createWaterMovementState({worldX:10, worldY:200, facing:'right'});
const climb = { ...start, mode:'climb', ropeContact:{x:10, y1:80, y2:240, l:1, uf:1} };

// Captured before P0-2. Check every result, including transient state between checkpoints.
const sha = text => createHash('sha256').update(text).digest('hex');
function compareReplay(replay, baseline) {
  const original = replay();
  const explicit = replay(resolveSimulationTiming({fixedStepMs:20}));
  assert.equal(explicit.length, original.length);
  original.forEach((result, i) => assert.deepEqual(explicit[i], result, 'sample ' + i));
  assert.equal(sha(original.map(result => sha(JSON.stringify(result))).join('')), baseline);
}

test('20 ms movement matches the pre-migration swim, rope exit, landing and impulse trace', () => {
  compareReplay(timing => {
    const results = [];
    let m = start;
    for (let i = 0; i < 40; i++) {
      m = stepWaterMovement(m, intent(i < 20 ? ['right','jump'] : ['up']), physics,
        {jumpPressed:i === 0, jumpHeld:i < 20}, timing);
      results.push(m);
    }
    for (const swim of [0, 1]) {
      m = {...climb, medium:swim ? 'water' : 'land'};
      for (let i = 0; i < 45; i++) {
        m = stepMovementForMap(m, intent(i < 5 ? ['up'] : ['right']), floor, {segments:[]},
          physics, {swim}, {jumpPressed:i === 5}, timing);
        assert.equal(m.simulationTimeMs, (i + 1) * 20);
        results.push(m);
      }
      results.push(applyExternalImpulse(m, -270, -270, physics, timing));
    }
    return results;
  }, 'd862c3223ee1ecdd3a6b454572045fe83dc8595d8cb2c1b4c98e939f0221bcea');
});

test('20 ms contact matches the pre-migration trace through travel, MISS and alert expiry', () => {
  compareReplay(timing => {
    const results = [];
    let state = stateWith([200, 0, 1], {timing});
    for (let i = 0; i <= 250; i++) {
      if (i === 10) state = resetContactContext(state, {kind:'body'});
      if (i === 15) state = resetContactContext(state, {kind:'teleport'});
      if (i === 30) state = setContactAdmission(resetContactContext(state, {kind:'scene', sceneEpoch:1}), 'ready');
      if (i === 31) state = synchronizeContactSequence(state, 6);
      const result = stepContactTick(state, inputFor(state, i > 75 ? {candidates:[]} : {}));
      results.push(result);
      state = result.state;
    }
    assert.deepEqual(results.flatMap(r => r.outcome ? [r.outcome.contactAtMs] : []), [0, 1500]);
    assert.equal(state.alertRemainingMs, 0);
    return results;
  }, '83cae4f52f1eb1ac87a771734950d0350221a709263878229d591fa776be7724');
});

test('handler and direct movement and contact calls cannot override the 20 ms clock', () => {
  const timing = {fixedStepMs:16};
  assert.throws(() => new Handler({avatarId:'test', timing}), /fixedStepMs/);
  for (const [state, swim] of [[start, 0], [start, 1], [climb, 1]]) {
    assert.throws(() => stepMovementForMap(state, intent([]), floor, null, physics, {swim}, {}, timing), /fixedStepMs/);
  }
  assert.throws(() => stepWaterMovement(start, intent([]), physics, {}, timing), /fixedStepMs/);
  assert.throws(() => applyExternalImpulse(start, 0, -270, physics, timing), /fixedStepMs/);
  assert.throws(() => traceMobJump({stepMs:16}), /fixedStepMs/);
  assert.throws(() => stateWith([1], {timing}), /fixedStepMs/);
});
