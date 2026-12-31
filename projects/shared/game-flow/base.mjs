import {checkOutcome, initialCall, nextCall, resumeCall, SETTINGS} from './protocol.mjs';

const cancelled = Object.freeze({type: 'cancelled'});
const failed = (code, message) => ({type: 'failed', error: {code, message}});

// A closing Frame may never settle a pending child call. Release the producer
// on abort as well, without dispatching a late child outcome.
async function callChild(frame, {subsystem, params}) {
  const {signal} = frame;
  const stop = Promise.withResolvers();
  const abort = () => stop.resolve(cancelled);
  signal.addEventListener('abort', abort, {once: true});
  try {
    return await Promise.race([frame.call(subsystem, params), stop.promise]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

export function mountControls(scope) {
  return scope.createRenderDomain({zIndex: 0, roots: [
    {key: 'game-controls-input', tag: 'game-controls-input', attrs: {
      'initial-gamepad-press': 'emit', 'settings-select-hold-ms': '800',
      'preferences-key': 'loomrealm:game-controls:button-swaps:v1',
    },
      data: {}, children: []},
  ]});
}

export async function runGameFlow(scope, frame, routes, reportPageFailure = console.warn) {
  if (frame.signal.aborted) return cancelled;
  const controls = mountControls(scope);
  try {
    let current = initialCall(routes, frame.params);
    while (!frame.signal.aborted) {
      let outcome;
      try {
        outcome = await callChild(frame, current);
      } catch {
        if (frame.signal.aborted) return cancelled;
        return failed('GAME_FLOW_CALL_FAILED', 'Failed to call ' + current.subsystem);
      }
      if (frame.signal.aborted) return cancelled;
      checkOutcome(outcome);
      if (outcome.type === 'cancelled') return cancelled;
      if (outcome.type === 'completed') {
        current = nextCall(routes, current, outcome.value);
        continue;
      }
      // A reported page failure allows one clean resume. A failed runtime,
      // an unhandled exception or a failed map cannot be recovered here.
      if (current.subsystem !== SETTINGS || outcome.error.code === 'SUBSYSTEM_RUNTIME_FAILED' ||
          outcome.error.code === 'UNHANDLED_BUSINESS_EXCEPTION') return outcome;
      reportPageFailure(current.params.key, outcome.error);
      current = resumeCall(routes);
    }
    return cancelled;
  } catch (error) {
    return failed('GAME_FLOW_PROTOCOL', error.message);
  } finally {
    controls.close();
  }
}
