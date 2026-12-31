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
  let charging = false, eastReleased = false, eastCancelled = false;
  let active = false;
  let session = createSessionInput(false, updateHeld);
  function updateHeld(next,expired) {
    if (active && movementIntentFromHeldForState(next).jump && !movementIntentFromHeldForState(held).jump) jump = true;
    // A state change and its edges use separate channels. Only the snapshot
    // that dropped North can supply its up edge, even across several drains.
    const lostNorth = session.awaitingUp('north');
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
    if (expired?.has('east')) eastCancelled = true;
    held = next;
  }
  function clear() {
    presses.length = 0;
    queuedGrenade = false;
    northReleased = false;
    releases.length = 0;
    charging = eastReleased = false;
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
    get eastReleased() { return eastReleased; },
    get eastPending() { return active && session.awaitingUp('east'); },
    get eastCancelled() { return eastCancelled; },
    get jump() { return jump; },
    get start() { return start; },
    get launcher() { return launcher; },
    get portal() { return portal; },
    clear,
    // Resetting the wall clock clears buffered buttons, but only a successful
    // simulation step can retire an invalidation of the old host's charge.
    consume(skills) {
      clear();
      northCancelled = false;
      eastCancelled = false;
      charging = skills?.activeCast?.chargeMs !== undefined;
    },
    pause() {
      clear();
      held = [];
      northPending = false;
      eastCancelled = false;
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
        return;
      }
      if (button === 'east' && event.action === 'up' && enabled) {
        // An older controller can release its button while another source
        // still holds East. Only the final combined release owns the cast.
        if (held.includes('east')) return;
        // An inherited up edge must not fire the next down within this drain.
        // Only the last committed charge or an earlier tap owns the release.
        eastReleased ||= charging || presses.includes(button);
        if (skill && !releases.includes(button)) releases.push(button);
        return;
      }
      if (!active) return;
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
