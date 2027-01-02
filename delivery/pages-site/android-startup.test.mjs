import assert from 'node:assert/strict';
import test from 'node:test';
import {immersiveButton, inspectUpgrade, waitForStartup} from './android-startup.mjs';

const ready = {product: 'ready', scene: 'ready', readyNpcs: 6, avatarReady: true};
function clock() {
  let time = 0;
  return {now: () => time, pause: async ms => {time += ms;}, log() {}};
}

for (const version of [2, 3]) {
  test('V' + version + ' upgrade waits for a slow first V3 install, then requires local reuse', async () => {
    const product = {id: 'world-travel', basePath: '/pwa/v3/world-travel/'};
    const previous = '/pwa/v' + version + '/world-travel/';
    const timer = clock(), events = [];
    let dismissed = false;
    async function inspect(current, phase, mode) {
      assert.equal(current, product);
      events.push([phase, mode]);
      const state = await waitForStartup({
        label: product.id + ' ' + phase, mode,
        async dismiss() { dismissed = true; return true; },
        async read() {
          if (!dismissed || timer.now() < 300_000) return {product: 'starting', packs: 60};
          if (timer.now() < 305_000) return {...ready, offline: 'online'};
          if (timer.now() < 306_000) return {...ready, offline: 'confirmed', readyNpcs: 5};
          if (timer.now() < 307_000) return {...ready, offline: 'confirmed', avatarReady: false};
          return {...ready, offline: mode, installationId: 'market'};
        },
      }, timer);
      return state;
    }
    await inspectUpgrade(product, previous, inspect, () => events.push('upgrade'));
    assert.deepEqual(events, version === 2
      ? ['upgrade', ['after-upgrade', 'confirmed'], ['reopen', 'local']]
      : [['before-upgrade', 'confirmed'], 'upgrade', ['after-upgrade', 'local']]);
    assert.equal(timer.now(), 307_000);
  });
}

test('a changed installation ID fails the upgrade check', async () => {
  const product = {basePath: '/pwa/v3/world-travel/'};
  const newId = async (_, phase) => ({installationId: phase});
  await assert.rejects(inspectUpgrade(product, product.basePath, newId, () => {}), assert.AssertionError);
});

test('local reopen tolerates an empty document and reconnects after navigation', async () => {
  const timer = clock();
  let connections = 0;
  const state = await waitForStartup({
    label: 'boss-battle reopen', mode: 'local',
    async reconnect(deadline) { assert.equal(deadline, 240_000); connections++; },
    async read() {
      if (!timer.now()) return null;
      if (timer.now() === 1000) throw new Error('Execution context was destroyed');
      if (timer.now() === 2000) throw new Error('CDP timeout: Runtime.evaluate');
      if (timer.now() === 3000) throw new Error('CDP socket closed');
      return {...ready, offline: 'local'};
    },
  }, timer);
  assert.equal(state.offline, 'local');
  assert.equal(connections, 3);
  assert.equal(timer.now(), 4000);
});

test('an online-only session never passes and the deadline includes slow probes', async () => {
  for (const [mode, limit] of [['confirmed', 600_000], ['local', 240_000]]) {
    const timer = clock();
    await assert.rejects(waitForStartup({
      label: 'world-travel after-upgrade', mode,
      async dismiss() { return false; },
      async read(deadline) {
        assert.equal(deadline, limit);
        await timer.pause(4000);
        return {...ready, offline: 'online', packs: 57};
      },
    }, timer), /world-travel after-upgrade timed out.*"offline":"online".*"packs":57/);
    assert.equal(timer.now(), limit);
  }
});

test('startup failures and unexpected CDP errors fail immediately', async () => {
  for (const state of [{product: 'failed'}, {scene: 'error'}, new Error('permission denied')]) {
    const timer = clock();
    await assert.rejects(waitForStartup({
      label: 'world-travel', mode: 'confirmed',
      async read() { if (state instanceof Error) throw state; return state; },
    }, timer), /world-travel failed|permission denied/);
    assert.equal(timer.now(), 0);
  }
});

test('only the Android fullscreen prompt authorizes a tap', () => {
  for (const id of ['android', 'com.android.systemui']) {
    const title = '<node resource-id="' + id + ':id/immersive_cling_title"/>';
    const button = '<node resource-id="' + id + ':id/ok" bounds="[10,20][50,80]"/>';
    assert.deepEqual(immersiveButton(title + button), [30, 50]);
    assert.equal(immersiveButton(button), undefined);
    assert.equal(immersiveButton(title + button.replace(id, 'example.app')), undefined);
  }
});
