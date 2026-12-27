// The producer publishes the held state before each edge. On resume the first
// state can include buttons held throughout the previous page. A new down edge
// must unmask its own button even when it immediately follows that first state.
export function createSessionInput(resume, updateHeld) {
  let masked = resume ? null : new Set();
  let down = [];
  const publish = () => updateHeld(down.filter(button => !masked.has(button)));
  return {
    state(buttons) {
      down = buttons;
      masked ??= new Set(down);
      for (const button of masked) if (!down.includes(button)) masked.delete(button);
      publish();
    },
    accept({button, action, repeat}) {
      if (!masked?.has(button)) return true;
      if (action !== 'down' || repeat) return false;
      masked.delete(button);
      publish();
      return true;
    },
  };
}
