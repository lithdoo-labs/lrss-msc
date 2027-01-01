/**
 * Wall-clock scheduler: one fixed quantum per session with a catch-up cap.
 * PRODUCT-DECISION: at most MAX_CATCH_UP_TICKS per drain; excess ticks discarded.
 */
import { DEFAULT_SIMULATION_TIMING, MAX_CATCH_UP_TICKS, resolveSimulationTiming } from "../timing/simulation-timing.mjs";

export { MAX_CATCH_UP_TICKS };
export const SCHEDULER_PURGE_DIAGNOSTIC = "SIMULATION_BACKLOG_DISCARDED";

/**
 * @param {number} elapsedMs wall time since last drain
 * @param {number} accumulatorMs leftover partial quantum
 * @param {typeof DEFAULT_SIMULATION_TIMING} timing resolved at session startup
 */
export function planSchedulerDrain(elapsedMs, accumulatorMs = 0, timing = DEFAULT_SIMULATION_TIMING) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) throw new TypeError("elapsedMs must be a non-negative finite number");
  if (!Number.isFinite(accumulatorMs) || accumulatorMs < 0) throw new TypeError("accumulatorMs must be non-negative");
  const { fixedStepMs } = resolveSimulationTiming(timing);
  const total = accumulatorMs + elapsedMs;
  const quanta = Math.floor(total / fixedStepMs);
  const nextAccumulator = total - quanta * fixedStepMs;
  const ticksToRun = Math.min(quanta, MAX_CATCH_UP_TICKS);
  const discardedTicks = quanta - ticksToRun;
  return Object.freeze({
    ticksToRun,
    discardedTicks,
    nextAccumulatorMs: nextAccumulator,
    diagnostic: discardedTicks > 0
      ? Object.freeze({ code: SCHEDULER_PURGE_DIAGNOSTIC, discardedTicks })
      : null,
  });
}
