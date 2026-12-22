import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeCombatFrames } from '../../tools/testing/combat-frames.mjs';

test('combat intervals use nearest population, strict 40 ms threshold and duration weighting', () => {
  const samples = [{t:300, mobs:12, enemyEffects:9}, {t:400, mobs:8, enemyEffects:1}];
  const runs = [{frames:[0,300,310,350,400], samples}, {frames:[310,330], samples}];
  const overall = summarizeCombatFrames(runs);
  assert.equal(overall.ms, 110);
  assert.equal(overall.fps, 3000/110);
  assert.equal(overall.p95, 50);
  assert.equal(overall.slow, 1);
  assert.equal(overall.slowPerSecond, 1000/110);
  const dense = summarizeCombatFrames(runs, {minMobs:12, minEnemyEffects:8});
  assert.equal(dense.ms, 60);
  assert.equal(dense.slow, 0);
  assert.equal(summarizeCombatFrames(runs, {minMobs:13}), null);
  assert.throws(() => summarizeCombatFrames([{frames:[310,330], samples:[{errors:1}]}]), /invalid/);
});
