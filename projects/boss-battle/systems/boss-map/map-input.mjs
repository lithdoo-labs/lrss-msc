import {createSessionInput} from '../../../shared/game-flow/session-input.mjs';
import {movementIntentFromHeldForState} from '../../../../src/simulation/movement/movement-intent.mjs';

// A visible scene can temporarily lose readiness while an effect loads. Keep a
// single pending press per button, independent of how many render frames pass.
export function createMapInput() {
  let held = [], jump = false, start = false, launcher = false, portal = null;
  const presses = [];
  let active = false;
  let session = createSessionInput(false, updateHeld);
  function updateHeld(next) {
    if (active && movementIntentFromHeldForState(next).jump && !movementIntentFromHeldForState(held).jump) jump = true;
    held = next;
  }
  function clear() {
    presses.length = 0;
    jump = start = launcher = false;
    portal = null;
  }
  return {
    get held() { return held; },
    get presses() { return presses; },
    get jump() { return jump; },
    get start() { return start; },
    get launcher() { return launcher; },
    get portal() { return portal; },
    clear,
    pause() {
      clear();
      held = [];
      session = createSessionInput(true, updateHeld);
    },
    state(down, enabled) {
      active = enabled;
      session.state(down);
    },
    press(event, enabled, skill) {
      const {button} = event;
      active = enabled;
      if (event.action !== 'down' || event.repeat || !session.accept(event)) return;
      if (!active) return;
      if (button === 'start') start = true;
      else if (button === 'up') portal = event;
      else if (skill && !presses.includes(button)) presses.push(button);
    },
    open() { start = launcher = true; },
  };
}
