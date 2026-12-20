import {movementIntentFromHeldForState} from '../../../../src/simulation/movement/movement-intent.mjs';

// A visible scene can temporarily lose readiness while an effect loads. Keep a
// single pending press per button, independent of how many render frames pass.
export function createMapInput() {
  let held = [], masked = new Set(), jump = false, start = false, portal = null;
  const presses = [];
  function updateHeld(next, active) {
    if (active && movementIntentFromHeldForState(next).jump && !movementIntentFromHeldForState(held).jump) jump = true;
    held = next;
  }
  function clear() {
    presses.length = 0;
    jump = start = false;
    portal = null;
  }
  return {
    get held() { return held; },
    get presses() { return presses; },
    get jump() { return jump; },
    get start() { return start; },
    get portal() { return portal; },
    clear,
    pause() {
      clear();
      held = [];
      masked = null;
    },
    state(down, active) {
      // Ignore keys inherited from the dialog until released or pressed anew.
      masked ??= new Set(down);
      for (const key of masked) if (!down.includes(key)) masked.delete(key);
      const next = down.filter(key => !masked.has(key));
      // Android may expose a pad only after its first gesture. Common Controls
      // publishes this baseline as state only. A held Start must open just once.
      if (active && next.includes('start') && !held.includes('start')) start = true;
      updateHeld(next, active);
    },
    press(event, active, skill) {
      const {button} = event;
      // State precedes the edge. A genuine down can also be the first state
      // received after the menu closed, in which case it was masked above.
      const fresh = masked?.delete(button);
      if (fresh) updateHeld([...held, button], active);
      if (!active) return;
      if (button === 'start') {
        if (fresh || !held.includes(button)) start = true;
      } else if (button === 'up') {
        portal = event;
      } else if (skill && !presses.includes(button)) presses.push(button);
    },
    open() { start = true; },
  };
}
