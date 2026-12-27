export const HOLD_MS = 600;

// A snapshot can cancel an existing press but never initiate one. Keep the
// identity of a particular down edge even after changing tabs or losing focus.
export function createMapHold({signal, now = () => performance.now(), clock = globalThis}) {
  let held = false, consumed = false, pending;
  function cancel() {
    const press = pending;
    pending = undefined;
    if (!press) return;
    clock.clearTimeout(press.timer);
    if (!signal.aborted) press.progress(0);
  }
  signal.addEventListener('abort', cancel, {once: true});
  function state(down) {
    held = down;
    if (!held) {
      consumed = false;
      cancel();
    }
  }
  function start(progress, confirm) {
    if (!held || consumed || signal.aborted) return;
    consumed = true;
    if (!confirm) return;
    const press = pending = {progress, until: now() + HOLD_MS};
    function finish() {
      if (pending !== press || signal.aborted || !held) return;
      const left = press.until - now();
      if (left > 0) {
        press.timer = clock.setTimeout(finish, left);
        return;
      }
      pending = undefined;
      progress(0);
      confirm();
    }
    press.timer = clock.setTimeout(finish, HOLD_MS);
    progress(HOLD_MS);
  }
  return {state, start, cancel};
}
