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
