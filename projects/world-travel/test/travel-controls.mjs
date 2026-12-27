import {directionTable} from '../systems/game-settings/map-router/world-map-navigation.mjs';
import {observeFrameStacks} from '../../../tests/helpers/frame-stacks.mjs';

// Common Controls uses standard gamepad indices. Exercise the actual device
// producer, including the separate state and edge publications.
export async function travelControls(page) {
  await observeFrameStacks(page);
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

// Compute a route from the displayed graph, then drive each edge through
// the real keyboard producer. No browser test writes the selected point.
export async function chooseSpot(page, id) {
  const view = page.locator('wt-world-map[data-render-state=ready]');
  await view.locator('.cursor:visible').waitFor({timeout: 6000});
  const {spots, start} = await view.evaluate(v => ({spots: v.data.region.spots, start: v.cursor.dataset.spotId}));
  const table = directionTable(spots);
  const paths = new Map([[start, []]]);
  for (const [point, path] of paths) {
    if (point === id) break;
    for (const [dir, next] of Object.entries(table.get(point))) {
      if (!paths.has(next)) paths.set(next, [...path, [dir, next]]);
    }
  }
  if (!paths.has(id)) throw new Error('Cannot select point ' + id);
  for (const [dir, next] of paths.get(id)) {
    await page.keyboard.press('Arrow' + dir[0].toUpperCase() + dir.slice(1));
    await view.locator('.cursor[data-spot-id="' + next + '"]').waitFor({timeout: 3000});
  }
}
