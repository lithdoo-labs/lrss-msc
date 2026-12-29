import {createSessionInput} from '../../../shared/game-flow/session-input.mjs';
import {GRENADE} from '../../../../src/simulation/skills/captain.mjs';
import {movementIntentFromHeldForState} from '../../../../src/simulation/movement/movement-intent.mjs';

// A visible scene can temporarily lose readiness while an effect loads. Keep a
// single pending press per button, independent of how many render frames pass.
export function createMapInput() {
  let held = [], jump = false, start = false, launcher = false, portal = null;
  const presses = [], releases = [];
  let northReleased = false, northPending = false;
  let northCancelled = false, queuedGrenade = false;
  let active = false;
  let session = createSessionInput(false, updateHeld);
  function updateHeld(next) {
    if (active && movementIntentFromHeldForState(next).jump && !movementIntentFromHeldForState(held).jump) jump = true;
    // A state change and its edges use separate channels. Only the snapshot
    // that dropped North can supply its up edge, even across several drains.
    const lostNorth = held.includes('north') && !next.includes('north');
    if (northPending || (!active && lostNorth)) {
      // The previous snapshot had no matching up. Discard its queued down
      // as well, without consuming a different job's North skill.
      northCancelled = true;
      if (queuedGrenade && !northReleased) {
        presses.splice(presses.indexOf('north'),1);
        queuedGrenade = false;
      }
    }
    northPending = active && lostNorth;
    held = next;
  }
  function clear() {
    presses.length = 0;
    queuedGrenade = false;
    northReleased = false;
    releases.length = 0;
    jump = start = launcher = false;
    portal = null;
  }
  return {
    get held() { return held; },
    get presses() { return presses; },
    get northReleased() { return northReleased; },
    get northPending() { return northPending; },
    get northCancelled() { return northCancelled; },
    get releases() { return releases; },
    get jump() { return jump; },
    get start() { return start; },
    get launcher() { return launcher; },
    get portal() { return portal; },
    clear,
    // Resetting the wall clock clears buffered buttons, but only a successful
    // simulation step can retire an invalidation of the old host's charge.
    consume() {
      clear();
      northCancelled = false;
    },
    pause() {
      clear();
      held = [];
      northPending = false;
      northCancelled = true;
      session = createSessionInput(true, updateHeld);
    },
    state(down, enabled) {
      active = enabled;
      session.state(down);
    },
    press(event, enabled, skill) {
      const {button} = event;
      active = enabled;
      if (event.repeat || !session.accept(event)) return;
      // Losing focus clears held state without releasing the grenade.
      if (active && skill && northPending && event.action === 'up' && button === 'north') {
        northReleased = true;
        northPending = false;
      }
      if (!active) return;
      // A lost-focus state also clears held. Only an explicit up releases Magnet.
      if (event.action === 'up' && skill && button === 'east' && !releases.includes(button)) releases.push(button);
      if (event.action !== 'down') return;
      if (button === 'start') start = true;
      else if (button === 'up') portal = event;
      else if (skill && !presses.includes(button)) {
        presses.push(button);
        if (button === 'north' && skill === GRENADE) queuedGrenade = true;
      }
    },
    open() { start = launcher = true; },
  };
}
