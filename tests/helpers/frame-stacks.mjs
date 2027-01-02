export async function observeFrameStacks(page) {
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
}

// Start still enters the settings Frame under Controls. Keep the overlay open
// until that request has been cancelled and the map owns input again.
export async function startBehindControls(page, button, map) {
  const from = await page.evaluate(() => window.frameStacks.length);
  await button(9);
  await page.waitForFunction(({from, map}) => {
    const frames = window.frameStacks;
    return frames.at(-1)?.at(-1)?.subsystemKey === map &&
      frames.slice(from).some(stack => stack.at(-1)?.subsystemKey === 'game-settings');
  }, {from, map}, {timeout: 8000});
}
