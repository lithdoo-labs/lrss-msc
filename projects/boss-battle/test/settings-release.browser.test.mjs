import test from 'node:test';
import assert from 'node:assert/strict';
import {bossDefaults} from './settings-fixture.mjs';
import {createRequire} from 'node:module';
import {createGameServer, prefix} from '../scripts/serve.mjs';
import {SETTINGS_KEY, MARKET} from '../systems/game-settings/settings.mjs';
import {closeTestServer, reloadOffline} from '../../../tests/helpers/reload-offline.mjs';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');
const pauseMs = process.env.BB_RELEASE === '1' ? 60000 : 1000;

test('pending settings survive offline restart, invalid values and storage failure', {timeout: 150000 + 2 * pauseMs}, async t => {
  const server = createGameServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => closeTestServer(server));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 960, height: 640}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const ready = (id = MARKET) => page.waitForFunction(({id, installation}) =>
    document.documentElement.dataset.loomrealmOffline === installation &&
    document.querySelector('ms-scene-view')?._data?.mapId === id &&
    document.querySelector('ms-viewport-frame')?.diagnostics().transition.phase === 'idle' &&
    document.querySelector('ms-avatar')?.dataset.renderState === 'ready',
    {id, installation: offline ? 'local' : 'confirmed'}, {timeout: 45000});
  let offline = false;
  const panel = page.locator('bb-settings');
  const press = key => page.keyboard.press(key);
  const checkJump = async minimum => {
    const avatar = page.locator('ms-world-item > ms-avatar');
    const floor = await avatar.evaluate(el => Number(el.parentElement.getAttribute('world-y')));
    await press('KeyZ');
    await page.waitForFunction(y => Number(document.querySelector('ms-world-item > ms-avatar')
      .parentElement.getAttribute('world-y')) < y, floor - minimum, {timeout: 3000});
    await page.waitForFunction(y => Number(document.querySelector('ms-world-item > ms-avatar')
      .parentElement.getAttribute('world-y')) === y, floor, {timeout: 3000});
  };
  const open = async (key = 'avatar-setting') => {
    await press('Enter');
    await page.locator('bb-basic-menu [data-key=' + key + ']').click({timeout: 5000});
    await panel.locator('dialog[open]').waitFor({timeout: 5000});
    return panel.evaluate(el => ({active: el.data.active, values: el.data.values}));
  };
  // Read both slices from the actual dialogs, leaving the requested page open.
  const both = async (last = 'avatar-setting') => {
    const first = await open(last === 'avatar-setting' ? 'boss-setting' : 'avatar-setting');
    await close();
    const second = await open(last);
    return {active: {...first.active, ...second.active}, values: {...first.values, ...second.values}};
  };
  const close = async () => {
    const frozen = await page.locator('ms-world-item > ms-avatar').getAttribute('elapsed-ms');
    await press('Enter');
    await panel.waitFor({state: 'detached', timeout: 5000});
    // The dialog is detached before the map frame resumes accepting controls.
    await page.waitForFunction(before => {
      const elapsed = document.querySelector('ms-world-item > ms-avatar')?.getAttribute('elapsed-ms');
      return elapsed != null && elapsed !== before;
    }, frozen, {timeout: 5000});
  };
  const snapshot = () => page.evaluate(() => [...document.querySelectorAll('ms-mob,ms-avatar')].map(el =>
    [el.parentElement.getAttribute('world-x'), el.parentElement.getAttribute('world-y'),
      el.getAttribute('action'), el.getAttribute('frame-index'), el.getAttribute('elapsed-ms')]));
  const memory = () => page.locator('bb-settings-launcher').evaluate(el => {
    const pool = window[Symbol.for('adventure-island.render-resources.v1')].clients.get(el.context.resources);
    const {refs, bytes} = pool.diagnostics();
    return {refs, bytes};
  });
  const read = () => page.evaluate(key => localStorage.getItem(key), SETTINGS_KEY);
  const seed = raw => page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [SETTINGS_KEY, raw]);
  const defaults = {loadout: 'dragon-knight', speed: 100, jump: 100, zakumHpDivisor: 500, balrogCount: 2, ...bossDefaults};
  const legacy = {loadout: 'brawler', zakumHpDivisor: 250, balrogCount: 4};
  const saved = {...legacy, speed: 110, jump: 105, clockHpPreset: 2, pianusHpDivisor: 36, pianusMode: 'left'};
  await page.goto('http://127.0.0.1:' + server.address().port + prefix);
  await ready();
  await page.keyboard.down('ArrowRight');
  try {
    await page.waitForFunction(() => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) >= 661);
  } finally { await page.keyboard.up('ArrowRight'); }
  await page.waitForTimeout(400);
  const market = await memory();
  assert.deepEqual((await both()).active, defaults);
  const portal = await snapshot();
  await press('ArrowRight');
  await panel.locator('ms-avatar[data-render-state=ready][data-action=stand1]').waitFor({state: 'attached'});
  await page.waitForTimeout(pauseMs);
  assert.deepEqual(await snapshot(), portal);
  const preview = await memory();
  await press('ArrowLeft');
  await close();
  assert.equal(await read(), null);
  const closed = await memory();
  assert.equal(closed.refs, market.refs);
  t.diagnostic(JSON.stringify({market, preview, closed}));
  await press('ArrowUp');
  await ready('280030000');
  await page.locator('ms-mob[action^=attack],ms-mob[action^=skill]').first().waitFor({state: 'attached', timeout: 20000});
  await open();
  const casting = await snapshot();
  const encounter = await page.evaluateHandle(() => {
    const elements = ['ms-scene-view', 'bb-altar-status', 'bb-core-preload', 'ms-audio[group=bgm]']
      .map(selector => document.querySelector(selector));
    const [, hud, preload, audio] = elements;
    return {elements, hud, preload, audio, music: audio.music, task: preload.task,
      phase: hud.dataset.phase, stage: hud.dataset.stage, status: hud.shadowRoot.querySelector('output').textContent};
  });
  const sameEncounter = () => encounter.evaluate(e => e.elements.every(el => el.isConnected) &&
    e.audio.music === e.music && e.preload.task === e.task && e.hud.dataset.phase === e.phase &&
    e.hud.dataset.stage === e.stage && e.hud.shadowRoot.querySelector('output').textContent === e.status);
  assert.ok(await sameEncounter());
  await page.waitForTimeout(400);
  assert.deepEqual(await snapshot(), casting);
  await close();
  assert.ok(await sameEncounter());
  assert.equal(await read(), null);
  await open();
  const pausedAgain = await snapshot();
  assert.ok(casting.some(([, , action]) => /^(attack|skill)/.test(action)));
  await press('ArrowRight');
  for (let i = 0; i < 2; i++) {
    await press('ArrowDown');
    await press('ArrowRight');
  }
  await page.waitForTimeout(pauseMs);
  assert.deepEqual(await snapshot(), pausedAgain);
  await close();
  assert.deepEqual(JSON.parse(await read()), {...defaults, loadout: 'brawler', speed: 110, jump: 105});
  const boss = await open('boss-setting');
  assert.deepEqual(boss.values, {zakumHpDivisor: 500, balrogCount: 2, ...bossDefaults});
  assert.equal(await panel.locator('.notice').textContent(), '返回自由市场后生效');
  await press('ArrowRight');
  for (let i = 0; i < 4; i++) {
    await press('ArrowDown');
    await press('ArrowRight');
  }
  await close();
  assert.ok(await sameEncounter());
  await encounter.dispose();
  await page.waitForFunction(key => !!localStorage.getItem(key), SETTINGS_KEY);
  assert.deepEqual(JSON.parse(await read()), saved);
  const pending = await both();
  assert.deepEqual(pending.active, defaults);
  assert.deepEqual(pending.values, saved);
  await close();
  offline = true;
  await reloadOffline(page, server);
  await ready();
  assert.equal(await page.locator('ms-avatar').getAttribute('action'), 'stand1');
  t.diagnostic(JSON.stringify({offlineBrawler: await memory()}));
  assert.deepEqual((await both()).active, saved);
  await close();
  await checkJump(80); // Restored 105% clears the 77 px default.
  await seed(JSON.stringify(legacy));
  await page.reload();
  await ready();
  assert.deepEqual((await both()).active, {...defaults, ...legacy});
  await close();
  assert.equal(await read(), JSON.stringify(legacy));
  await open();
  await press('ArrowDown');
  await press('ArrowLeft');
  await close();
  const upgraded = {...legacy, speed: 140, jump: 100, ...bossDefaults};
  assert.deepEqual((await both()).active, upgraded);
  assert.deepEqual(JSON.parse(await read()), upgraded);
  await close();
  const actor = await page.locator('ms-world-item > ms-avatar').elementHandle();
  await open();
  await press('ArrowDown');
  await press('ArrowDown');
  await press('ArrowLeft');
  await close();
  await checkJump(110);
  assert.ok(await actor.evaluate(el => el.isConnected), 'a jump-only edit must retain the live scene');
  const mixed = JSON.stringify({...saved, loadout: 'unknown', speed: '140', balrogCount: '12', mapId: '280030000',
    clockHpPreset: 0, pianusHpDivisor: '36', pianusMode: 'random'});
  await seed(mixed);
  await page.reload();
  await ready();
  assert.deepEqual((await both()).active, {...defaults, jump: 105, zakumHpDivisor: 250});
  await close();
  assert.equal(await read(), mixed);
  await seed('{');
  await page.reload();
  await ready();
  assert.deepEqual((await both('boss-setting')).active, defaults);
  await page.evaluate(key => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException('full', 'QuotaExceededError');
      return set.call(this, name, value);
    };
  }, SETTINGS_KEY);
  await press('ArrowDown');
  await press('ArrowRight');
  await close();
  await page.locator('bb-settings-launcher output').filter({hasText: '仅在本次游戏中保留'}).waitFor();
  assert.equal((await open('boss-setting')).active.balrogCount, 4);
  assert.equal(await read(), '{');
  assert.deepEqual(errors, []);
});
