import {createSessionInput} from '../../../shared/game-flow/session-input.mjs';
import {movementIntentFromHeldForState} from '../../../../src/simulation/movement/movement-intent.mjs';

// A visible scene can temporarily lose readiness while an effect loads. Keep a
// single pending press per button, independent of how many render frames pass.
export function createMapInput() {
  let held = [], jump = false, start = false, launcher = false, portal = null;
  const presses = [];
  let northReleased = false, northPending = false;
  let active = false;
  let session = createSessionInput(false, updateHeld);
  function updateHeld(next) {
    if (active && movementIntentFromHeldForState(next).jump && !movementIntentFromHeldForState(held).jump) jump = true;
    // A state change and its edges use separate channels. Only the snapshot
    // that dropped North can supply its up edge, even across several drains.
    northPending = active && held.includes('north') && !next.includes('north');
    held = next;
  }
  function clear() {
    presses.length = 0;
    northReleased = false;
    jump = start = launcher = false;
    portal = null;
  }
  return {
    get held() { return held; },
    get presses() { return presses; },
    get northReleased() { return northReleased; },
    get northPending() { return northPending; },
    get jump() { return jump; },
    get start() { return start; },
    get launcher() { return launcher; },
    get portal() { return portal; },
    clear,
    pause() {
      clear();
      held = [];
      northPending = false;
      session = createSessionInput(true, updateHeld);
    },
    state(down, enabled) {
      active = enabled;
      session.state(down);
    },
    press(event, enabled, skill) {
      const {button} = event;
      active = enabled;
      // State alone can go empty on a focus change. Only a real up edge
      // releases a grenade, including a tap wholly between business ticks.
      if (active && skill && northPending && event.action === 'up' && button === 'north' && session.accept(event)) {
        northReleased = true;
        northPending = false;
      }
      if (event.action !== 'down' || event.repeat || !session.accept(event)) return;
      if (!active) return;
      if (button === 'start') start = true;
      else if (button === 'up') portal = event;
      else if (skill && !presses.includes(button)) presses.push(button);
    },
    open() { start = launcher = true; },
  };
}
