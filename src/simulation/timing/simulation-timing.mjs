// Shared by the scheduler and the reducers that consume one drain.
export const MAX_CATCH_UP_TICKS = 8;

// Product clocks still assume the original quantum.
const fixedStepMs = 20;
export const DEFAULT_SIMULATION_TIMING = Object.freeze({
  fixedStepMs,
  fixedStepSeconds: fixedStepMs / 1000,
});

/** Resolve launch data once. Never retain a caller-owned settings object. */
export function resolveSimulationTiming(config) {
  if (config === undefined || config === DEFAULT_SIMULATION_TIMING) return DEFAULT_SIMULATION_TIMING;
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      !Object.hasOwn(config, 'fixedStepMs') || Object.keys(config).length !== 1) {
    throw new TypeError('simulation must contain only fixedStepMs');
  }
  if (config.fixedStepMs !== fixedStepMs) {
    throw new RangeError('simulation.fixedStepMs currently supports only 20 ms');
  }
  return DEFAULT_SIMULATION_TIMING;
}
