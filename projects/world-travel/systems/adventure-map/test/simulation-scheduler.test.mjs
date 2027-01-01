import assert from "node:assert/strict";
import test from "node:test";
import { BUSINESS_TICK_MS, BUSINESS_TICK_S } from "../../../../../src/simulation/movement/movement-sim.mjs";
import { resolveSimulationTiming } from "../../../../../src/simulation/timing/simulation-timing.mjs";
import { MAX_CATCH_UP_TICKS, planSchedulerDrain, SCHEDULER_PURGE_DIAGNOSTIC } from "../../../../../src/simulation/movement/simulation-scheduler.mjs";

test("planSchedulerDrain runs at most eight ticks and discards surplus", () => {
  const first = planSchedulerDrain(BUSINESS_TICK_MS * 20, 0);
  assert.equal(first.ticksToRun, MAX_CATCH_UP_TICKS);
  assert.equal(first.discardedTicks, 12);
  assert.equal(first.diagnostic.code, SCHEDULER_PURGE_DIAGNOSTIC);
  assert.equal(first.diagnostic.discardedTicks, 12);
});

test("partial quantum is retained across drains", () => {
  const plan = planSchedulerDrain(25, 10);
  assert.equal(plan.ticksToRun, 1);
  assert.equal(plan.discardedTicks, 0);
  assert.ok(plan.nextAccumulatorMs > 0 && plan.nextAccumulatorMs < BUSINESS_TICK_MS);
});

test("the frozen 20 ms clock preserves partial steps and catch-up at the original boundaries", () => {
  const input = {fixedStepMs: 20};
  const timing = resolveSimulationTiming(input);
  input.fixedStepMs = 30;
  assert.ok(Object.isFrozen(timing));
  assert.deepEqual(timing, {fixedStepMs: 20, fixedStepSeconds: 0.02});
  assert.deepEqual(resolveSimulationTiming(), timing);
  assert.equal(BUSINESS_TICK_MS, timing.fixedStepMs);
  assert.equal(BUSINESS_TICK_S, timing.fixedStepSeconds);
  for (const config of [undefined, timing]) {
    let carry = 0;
    const trace = [19, 1, 105, 55, 245, 15].map(ms => {
      const drain = planSchedulerDrain(ms, carry, config);
      carry = drain.nextAccumulatorMs;
      return [drain.ticksToRun, carry, drain.discardedTicks];
    });
    assert.deepEqual(trace, [[0,19,0], [1,0,0], [5,5,0], [3,0,0], [8,5,4], [1,0,0]]);
  }
});

test("invalid settings cannot bypass the 20 ms restriction through the scheduler", () => {
  for (const config of [null, 20, [], {}, {fixedStepMs: 20, interpolation: true},
    ...[0, -1, 10, 16.667, 30, '20', null, NaN, Infinity].map(fixedStepMs => ({fixedStepMs}))]) {
    assert.throws(() => resolveSimulationTiming(config), /fixedStepMs/);
    assert.throws(() => planSchedulerDrain(20, 0, config), /fixedStepMs/);
  }
});
