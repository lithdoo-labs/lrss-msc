import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';

// A V2 APK opens a migration notice. Only an older V3 APK can install
// the live game before the package is upgraded.
export async function inspectUpgrade(product, previousScope, inspect, upgrade) {
  const initial = previousScope === product.basePath ? await inspect(product, 'before-upgrade', 'confirmed') : null;
  await upgrade();
  const upgraded = await inspect(product, 'after-upgrade', initial ? 'local' : 'confirmed');
  const reopened = initial ? null : await inspect(product, 'reopen', 'local');
  assert.ok(upgraded.installationId);
  assert.equal(upgraded.installationId, (initial ?? reopened).installationId);
  return {initial, upgraded, reopened};
}

export async function waitForStartup({label, mode, read, reconnect, dismiss},
  {now = () => performance.now(), pause = sleep, log = console.log} = {}) {
  const installing = mode === 'confirmed';
  const start = now();
  const limit = installing ? 600_000 : 240_000;
  const deadline = start + limit;
  let state, nextLog = start, nextPrompt = start + 7000;
  let checkedPrompt = false;
  while (now() < deadline) {
    // Android's first fullscreen hint can take focus before the first scene.
    const blocked = state?.focus === false || (state?.product === 'ready' && !state.scene);
    if (installing && now() >= nextPrompt && (!checkedPrompt || blocked)) {
      const dismissed = await dismiss();
      checkedPrompt = true;
      nextPrompt = dismissed ? Infinity : now() + 30_000;
      if (now() >= deadline) break;
    }
    let sample;
    try {
      sample = await read(deadline);
    } catch (error) {
      if (!/CDP timeout|context was destroyed|cannot find context|CDP socket closed/i.test(error.message)) throw error;
      log(label, 'Reconnecting after navigation', error.message);
      if (now() >= deadline) break;
      await reconnect(deadline);
    }
    if (sample) {
      state = sample;
      if (now() >= nextLog) {
        log(label, Math.round((now() - start) / 1000) + 's', JSON.stringify(state));
        nextLog = now() + 15_000;
      }
      if (state.product === 'failed' || state.scene === 'error') throw new Error(label + ' failed ' + JSON.stringify(state));
      if (now() >= deadline) break;
      if (state.product === 'ready' && state.offline === mode && state.scene === 'ready' &&
          state.readyNpcs === 6 && state.avatarReady) return state;
    }
    const remaining = deadline - now();
    if (remaining > 0) await pause(Math.min(1000, remaining));
  }
  throw new Error(label + ' timed out waiting for ' + mode + ' after ' + limit / 1000 +
    's. Last state ' + (state ? JSON.stringify(state) : 'no Chrome document'));
}

export function immersiveButton(ui) {
  if (!/resource-id="(?:android|com\.android\.systemui):id\/immersive_cling_title"/.test(ui)) return;
  const ok = ui.match(/resource-id="(?:android|com\.android\.systemui):id\/ok"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!ok) return;
  const [left, top, right, bottom] = ok.slice(1).map(Number);
  return [Math.round((left + right) / 2), Math.round((top + bottom) / 2)];
}
