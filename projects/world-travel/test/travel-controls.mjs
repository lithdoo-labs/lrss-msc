// Common Controls uses standard gamepad indices. Exercise the actual device
// producer, including the separate state and edge publications.
export async function travelControls(page) {
  // Observe the pinned renderer's actual authority snapshots without changing
  // the session, installation or worker executables.
  await page.addInitScript(() => {
    window.frameStacks = [];
    const start = MessagePort.prototype.start;
    MessagePort.prototype.start = function() {
      this.addEventListener('message', ({data}) => {
        if (typeof data !== 'string' || !data.includes('"dataAuthorities"')) return;
        const message = JSON.parse(data);
        const snapshot = (message.params ?? message.result)?.snapshot;
        if (snapshot?.stack) window.frameStacks.push(snapshot.stack);
      });
      return start.call(this);
    };
  });
  const ready = (id,timeout = 120000) => page.waitForFunction(id => {
    const frame = document.querySelector('ms-viewport-frame')?.diagnostics();
    return frame?.presentation?.state === 'ready' && frame.transition?.phase === 'idle' &&
      document.querySelector('ms-scene-view')?._data.mapId === id;
  }, id, {timeout});
  const button = i => page.evaluate(async i => {
    const b = navigator.getGamepads()[0].buttons[i];
    for (const pressed of [true, false]) {
      Object.assign(b, {pressed, touched: pressed, value: Number(pressed)});
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    }
  }, i);
  const hold = (indices, pressed) => page.evaluate(async ({indices, pressed}) => {
    const buttons = navigator.getGamepads()[0].buttons;
    for (const i of indices) Object.assign(buttons[i], {pressed, touched: pressed, value: Number(pressed)});
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, {indices, pressed});
  const attachPad = () => page.evaluate(() => {
    const pad = {connected: true, mapping: 'standard', index: 0, id: 'Travel', axes: [0,0,0,0],
      buttons: Array.from({length: 17}, () => ({pressed: false, touched: false, value: 0}))};
    Object.defineProperty(navigator, 'getGamepads', {value: () => [pad]});
  });
  return {ready, button, hold, attachPad};
}
