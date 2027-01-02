import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {launchChromium} from '../../src/presentation/components/cms-actor/test/harness.mjs';
import {avatarPage} from '../../projects/shared/game-settings/avatar-page.mjs';
import {bossPage} from '../../projects/boss-battle/systems/game-settings/boss-page.mjs';
import {createSettings, settings} from '../../projects/boss-battle/systems/game-settings/settings.mjs';
import {bossDefaults, bossDetails} from '../../projects/boss-battle/test/settings-fixture.mjs';

test('a menu blocked by Controls retries a lost cancellation until the Frame removes it', async t => {
  const {outputFiles} = await build({
    entryPoints: [fileURLToPath(new URL('../../projects/boss-battle/presentation/game-settings.browser.mjs', import.meta.url))],
    bundle: true, write: false, platform: 'browser',
  });
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.clock.install({time: new Date('2025-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2025-01-01T00:00:10Z'));
  await page.addScriptTag({content: outputFiles[0].text});
  await page.evaluate(() => {
    const controls = document.createElement('dialog');
    controls.setAttribute('data-game-controls-fullscreen-overlay', '');
    document.body.append(controls);
    controls.showModal();
    const menu = document.createElement('bb-basic-menu');
    window.events = [];
    menu.receiveRenderContext({emitCustomEvent(...args) {
      events.push(args);
      // The first event precedes input ownership. Only the second reaches the Frame.
      if (events.length === 2) menu.remove();
    }});
    menu.receiveRenderData({selected: 'avatar-setting'});
    document.body.append(menu);
    controls.close();
  });
  const cancel = ['settings.cancel', {}, {broadcast: 'top-frame', channel: settings.channel}];
  assert.deepEqual(await page.evaluate(() => events), [cancel]);
  await page.clock.runFor(1000);
  assert.deepEqual(await page.evaluate(() => events), [cancel, cancel]);
  assert.equal(await page.locator('bb-basic-menu').count(), 0);
});

// Mount both pages directly to verify the renderer independently of Base.
test('one MSC dialog tag renders both page titles, notices and page-local saves', async t => {
  const {outputFiles} = await build({
    bundle: true, write: false, platform: 'browser',
    stdin: {resolveDir: fileURLToPath(new URL('../../', import.meta.url)), contents: `
      import {registerGameSettings} from './src/presentation/settings/game-settings.browser.mjs';
      import {settings} from './projects/boss-battle/systems/game-settings/settings.mjs';
      registerGameSettings(settings, {launcherLabel: '配置菜单', launcherTitle: '打开配置菜单'});
    `},
  });
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 360, height: 640}, reducedMotion: 'reduce'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addScriptTag({content: outputFiles[0].text});
  await page.evaluate(tag => {
    window.events = [];
    window.mount = (name, data) => {
      const el = document.createElement(name);
      el.receiveRenderContext({emitCustomEvent: (...args) => events.push(args)});
      if (data) el.receiveRenderData(data);
      document.body.append(el);
    };
    mount(tag + '-launcher');
  }, settings.tag);
  const launcher = page.getByRole('button', {name: '配置菜单', exact: true});
  assert.equal(await launcher.getAttribute('title'), '打开配置菜单');
  await launcher.click();
  const routing = {broadcast: 'top-frame', channel: settings.channel};
  assert.deepEqual(await page.evaluate(() => events.at(-1)), ['settings.open', {}, routing]);

  const ship = '200090010';
  const zakum = Array.from({length: 8}, () => ({part: 'arm', maxHP: 501}));
  const state = createSettings({zakum, ...bossDetails, zakumHpDivisor: 500, balrogCount: 2}, {balrogCount: 4});
  const panel = page.locator(settings.tag);
  async function open(form, title, labels) {
    await page.evaluate(({tag, data}) => mount(tag, data), {tag: form.tag, data: form.data});
    const dialog = page.getByRole('dialog', {name: title, exact: true});
    assert.deepEqual(await dialog.locator('.title span').allTextContents(), labels);
    return dialog;
  }
  async function close(form, values) {
    await page.keyboard.press('Escape');
    const event = await page.evaluate(() => events.at(-1));
    assert.deepEqual(event, ['settings.save', {values}, routing]);
    const result = form.onEvent({name: event[0], data: event[1]});
    state.save(ship, result.values);
    await panel.evaluate(el => el.remove());
  }

  const avatar = await avatarPage(settings)({params: state.panel(ship), content: {record: () => ({value: {}})}});
  const role = await open(avatar, '角色配置', ['职业', '移动速度', '跳跃力']);
  assert.equal(await role.locator('.notice').textContent(), '返回自由市场后生效');
  await role.getByRole('button', {name: '移动速度下一项'}).click();
  assert.match(await role.locator('.notice').textContent(), /已调整/);
  await close(avatar, {loadout: 'dragon-knight', speed: 110, jump: 100});

  const boss = await bossPage({params: state.panel(ship)});
  const arena = await open(boss, 'BOSS 配置', ['扎昆血量', '蝙蝠魔数量', '闹钟血量', '鱼王血量', '鱼王出场方式']);
  assert.equal(await arena.locator('ms-avatar').count(), 0);
  assert.equal(await arena.locator('dd').first().textContent(), '16');
  assert.match(await arena.locator('.notice').textContent(), /已调整/);
  await arena.getByRole('button', {name: '蝙蝠魔数量下一项'}).click();
  await close(boss, {zakumHpDivisor: 500, balrogCount: 8, ...bossDefaults});
  assert.deepEqual(state.saved, {...state.active, speed: 110, balrogCount: 8});
  assert.deepEqual(errors, []);
});
