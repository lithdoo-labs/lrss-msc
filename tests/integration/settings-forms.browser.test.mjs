import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';
import {launchChromium} from '../../src/presentation/components/cms-actor/test/harness.mjs';
import {avatarPage} from '../../projects/shared/game-settings/avatar-page.mjs';
import {bossPage} from '../../projects/boss-battle/systems/game-settings/boss-page.mjs';
import {createSettings, settings} from '../../projects/boss-battle/systems/game-settings/settings.mjs';
import {bossDefaults, bossDetails} from '../../projects/boss-battle/test/settings-fixture.mjs';
import {mountTravelSettings} from '../../projects/world-travel/systems/game-settings/host.mjs';
import {createDomainHarness, createPresentationEventsHarness} from '../../projects/world-travel/test/map-frame-harness.mjs';

test('Travel cleanse hint tracks committed changes, stays below controls and passes pointer input through', async t => {
  const render = createDomainHarness();
  const signal = new AbortController().signal;
  const menu = mountTravelSettings({
    createRenderDomain: render.createRenderDomain, presentationEvents: createPresentationEventsHarness().client,
  }, {signal}, null, {signal});
  t.after(() => menu.close());
  const [domain] = render.domains;
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('http://localhost/**', route => {
    const {pathname} = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({contentType: 'text/html', body: '<!doctype html><body>'});
    if (!/^\/(projects|src|msc)\/[\w./-]+\.mjs$/.test(pathname)) return route.abort();
    return route.fulfill({contentType: 'text/javascript', path: fileURLToPath(new URL('../..' + pathname, import.meta.url))});
  });
  await page.goto('http://localhost/');
  await page.evaluate(async ({tag, data}) => {
    await import('/projects/world-travel/systems/game-settings/game-settings.browser.mjs');
    const el = document.createElement(tag);
    el.receiveRenderData(data);
    document.body.append(el);
  }, domain.state.roots[0]);
  const launcher = page.locator('wt-settings-launcher');
  const hint = launcher.locator('.cleanse');
  assert.equal(await hint.textContent(), '按 C 键解除异常');
  assert.ok(await hint.isHidden());
  menu.cleanse(false);
  menu.cleanse(true);
  menu.cleanse(true);
  assert.equal(domain.updates.length, 1);
  await launcher.evaluate((el, data) => el.receiveRenderData(data), domain.state.roots[0].data);
  for (const [width, height] of [[320, 568], [800, 360], [1280, 720]]) {
    await page.setViewportSize({width, height});
    const box = await hint.boundingBox();
    const button = await launcher.locator('button').boundingBox();
    assert.ok(box && box.y >= button.y + button.height && box.y + box.height <= height);
    assert.ok(box.width < width && Math.abs(box.x + box.width / 2 - width / 2) < 1);
    assert.ok(await hint.evaluate(el => getComputedStyle(el).pointerEvents === 'none'));
  }
  menu.cleanse(false);
  assert.equal(domain.updates.length, 2);
  await launcher.evaluate((el, data) => el.receiveRenderData(data), domain.state.roots[0].data);
  assert.ok(await hint.isHidden());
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
