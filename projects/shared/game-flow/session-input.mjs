// The producer publishes the held state before each edge. On resume the first
// state can include buttons held throughout the previous page. A new down edge
// must unmask its own button even when it immediately follows that first state.
export function createSessionInput(resume, updateHeld) {
  let masked = resume ? null : new Set();
  let down = [];
  // State and button edges travel on different channels. A removed button
  // awaits its Up until the next snapshot, regardless of intervening ticks.
  // A new snapshot supersedes unpaired removals (e.g. focus reset).
  let pending = new Set();
  const publish = expired => updateHeld(down.filter(button => !masked.has(button)),expired);
  return {
    awaitingUp(button) { return pending.has(button); },
    state(buttons) {
      const expired = pending;
      pending = new Set(down.filter(button=>!masked?.has(button) && !buttons.includes(button)));
      down = buttons;
      masked ??= new Set(down);
      for (const button of masked) if (!down.includes(button)) masked.delete(button);
      publish(expired);
    },
    accept({button, action, repeat}) {
      if (action === 'up' && !repeat) pending.delete(button);
      if (!masked?.has(button)) return true;
      if (action !== 'down' || repeat) return false;
      masked.delete(button);
      publish();
      return true;
    },
  };
}
