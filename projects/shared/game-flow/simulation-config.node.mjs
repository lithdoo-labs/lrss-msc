import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DEFAULT_SIMULATION_TIMING, resolveSimulationTiming} from '../../../src/simulation/timing/simulation-timing.mjs';

export const SIMULATION_FILE = 'simulation.json';

// A missing file selects the original clock. Invalid data must fail the build
// even when a later overlay supplies its own launch options.
export function parseSimulationConfig(text, path) {
  try {
    return resolveSimulationTiming(JSON.parse(text));
  } catch (cause) {
    throw new TypeError(`${path}: ${cause.message}`, {cause});
  }
}

export async function readSimulationConfig(root) {
  const path = join(root, SIMULATION_FILE);
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return DEFAULT_SIMULATION_TIMING;
    throw error;
  }
  return parseSimulationConfig(text, path);
}

export async function withSimulationConfig(root, gameEntryText, game = JSON.parse(gameEntryText)) {
  const timing = await readSimulationConfig(root);
  const input = game.initial.input;
  if (input && Object.hasOwn(input, 'simulation')) {
    const existing = resolveSimulationTiming(input.simulation);
    if (existing.fixedStepMs !== timing.fixedStepMs) throw new TypeError('Conflicting simulation.fixedStepMs');
  }
  // The canonical 20 ms entry is byte-for-byte identical to legacy packages,
  // including null initial input. Only overrides need space in the launch data.
  if (timing.fixedStepMs === DEFAULT_SIMULATION_TIMING.fixedStepMs) return gameEntryText;
  const options = {...input, simulation: {fixedStepMs: timing.fixedStepMs}};
  return JSON.stringify({...game, initial: {...game.initial, input: options}});
}
