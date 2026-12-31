import {checkDawnButtons} from '../../shared/avatar-presets/dawn-browser.mjs';
import {chargeBar} from '../../shared/avatar-presets/charge-browser.mjs';
import {checkMarksmanButtons} from '../../shared/avatar-presets/marksman-browser.mjs';
import {checkArcherButtons} from '../../shared/avatar-presets/archer-browser.mjs';
import {checkBishopButtons} from '../../shared/avatar-presets/bishop-browser.mjs';
import {checkNightLordButtons} from '../../shared/avatar-presets/night-lord-browser.mjs';
import {checkBanditButtons} from '../../shared/avatar-presets/bandit-browser.mjs';
import {observeFrameStacks} from '../../../tests/helpers/frame-stacks.mjs';
import {checkMageButtons} from '../../shared/avatar-presets/mage-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {bossDefaults} from './settings-fixture.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {projectRoot} from '../scripts/content.mjs';
import {fields} from '../systems/game-settings/settings.mjs';
import {createGameServer, prefix} from '../scripts/serve.mjs';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');

test('touch edits survive rotation, closing and an offline reload at handheld dimensions', {timeout: 90000}, async t => {
  const server = createGameServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const landscape = {width: 548, height: 335};
  const page = await browser.newPage({viewport: landscape, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true});
  await page.addInitScript(() => {
    const key = 'adventure-island:boss-battle:settings:v1';
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify({loadout: 'dragon-knight', zakumHpDivisor: 250, balrogCount: 4}));
      localStorage.setItem('adventure-island:world-travel:settings:v1', 'untouched');
    }
  });
  const panel = page.locator('bb-settings');
  const open = async (installation, key = 'avatar-setting') => {
    await page.waitForFunction(status => document.documentElement.dataset.loomrealmOffline === status &&
      document.querySelector('ms-viewport-frame')?.diagnostics().transition.phase === 'idle' &&
      document.querySelector('ms-avatar')?.dataset.renderState === 'ready', installation, {timeout:installation === 'confirmed' ? 60000 : 30000});
    await page.locator('bb-settings-launcher button').tap();
    const menu = page.locator('bb-basic-menu');
    await menu.locator('dialog[open]').waitFor();
    assert.deepEqual(await menu.locator('button').allTextContents(), ['角色配置', 'BOSS 配置']);
    assert.equal(await menu.locator('[aria-pressed=true]').getAttribute('data-key'), 'avatar-setting');
    await menu.locator('[data-key=' + key + ']').tap();
    await panel.locator('dialog[open]').waitFor();
  };
  const close = async () => {
    const before = await page.locator('ms-world-item > ms-avatar').getAttribute('elapsed-ms');
    await panel.locator('header button').tap();
    await panel.waitFor({state: 'detached'});
    await page.waitForFunction(before => {
      const elapsed = document.querySelector('ms-world-item > ms-avatar')?.getAttribute('elapsed-ms');
      return elapsed != null && elapsed !== before;
    }, before);
  };
  await page.goto('http://127.0.0.1:' + server.address().port + prefix);
  await open('confirmed');
  assert.deepEqual(await panel.evaluate(el => el.data.active),
    {loadout: 'dragon-knight', speed: 100, jump: 100});
  await panel.getByRole('button', {name: '移动速度上一项'}).tap();
  assert.equal(await panel.locator('.selected .value').textContent(), '140%');
  await page.setViewportSize({width: 335, height: 548});
  await panel.getByRole('button', {name: '跳跃力上一项'}).tap();
  await page.setViewportSize(landscape);
  await page.waitForFunction(() => {
    const form = document.querySelector('bb-settings').shadowRoot.querySelector('form');
    const box = form.getBoundingClientRect(), row = form.querySelector('.selected .line').getBoundingClientRect();
    return row.top >= box.top - 1 && row.bottom <= box.bottom + 1 && form.scrollWidth === form.clientWidth;
  });
  assert.equal(await panel.locator('.selected .value').textContent(), '123%');
  await close();
  await open('confirmed', 'boss-setting');
  assert.deepEqual(await panel.evaluate(el => el.data.active), {zakumHpDivisor: 250, balrogCount: 4, ...bossDefaults});
  await panel.getByRole('button', {name: '蝙蝠魔数量下一项'}).tap();
  await close();
  await page.context().setOffline(true);
  await page.reload();
  await open('local');
  assert.deepEqual(await panel.evaluate(el => [el.data.active.speed, el.data.active.jump]), [140, 123]);
  await close();
  await open('local', 'boss-setting');
  assert.deepEqual(await panel.evaluate(el => el.data.active), {zakumHpDivisor: 250, balrogCount: 8, ...bossDefaults});
  assert.equal(await page.evaluate(() => localStorage.getItem('adventure-island:world-travel:settings:v1')), 'untouched');
});

test('Start pauses the map, shares controls with the mouse and applies saved choices on return', {timeout: 360000}, async t => {
  const server = createGameServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 960, height: 640}});
  await observeFrameStacks(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error' || /Settings failed|Cannot open settings|Boss Battle portal failed/.test(msg.text())) errors.push(msg.text()); });
  await page.addInitScript(() => {
    const pad = {connected: true, id: 'Settings controller', mapping: 'standard', index: 0, axes: [0, 0, 0, 0],
      buttons: Array.from({length: 17}, () => ({pressed: false, value: 0, touched: false}))};
    // Android does not expose the pad to the page until its first gesture.
    window.testPad = pad;
    Object.defineProperty(navigator, 'getGamepads', {value: () => pad.exposed ? [pad] : []});
  });
  const pad = i => page.evaluate(async i => {
    window.testPad.exposed = true;
    const button = window.testPad.buttons[i];
    for (const pressed of [true, false]) {
      Object.assign(button, {pressed, value: Number(pressed), touched: pressed});
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    }
  }, i);
  const panel = page.locator('bb-settings'), dialog = panel.locator('dialog[open]');
  const menu = page.locator('bb-basic-menu');
  const waitOpen = async (key = 'avatar-setting') => {
    await menu.locator('dialog[open]').waitFor({timeout: 5000});
    assert.equal(await menu.locator('[aria-pressed=true]').getAttribute('data-key'), 'avatar-setting');
    if (key === 'boss-setting') await pad(15);
    await menu.locator('[data-key=' + key + '][aria-pressed=true]').waitFor({timeout: 3000});
    await pad(0);
    await dialog.waitFor({timeout: 5000});
    assert.equal(await panel.locator('h2').textContent(), key === 'boss-setting' ? 'BOSS 配置' : '角色配置');
  };
  const waitClose = async () => {
    await panel.waitFor({state: 'detached', timeout: 5000});
    await page.waitForFunction(() => window.frameStacks.at(-1)?.at(-1)?.subsystemKey === 'boss-map',
      null, {timeout: 5000});
  };
  const pose = (action, tag = 'ms-avatar') => page.locator('ms-world-item > ' + tag +
    '[data-render-state=ready][action=' + action + ']').waitFor({state: 'attached', timeout: 8000});
  const ready = id => page.waitForFunction(id => {
    const frame = document.querySelector('ms-viewport-frame')?.diagnostics();
    return document.querySelector('ms-scene-view')?._data?.mapId === id &&
      frame?.presentation?.state === 'ready' && frame.transition.phase === 'idle';
  }, id, {timeout: 120000});
  const selected = async label => {
    await panel.locator('section.selected .value').filter({hasText: label}).waitFor({timeout: 3000});
    assert.equal(await panel.locator('section.selected .value').textContent(), label);
    assert.equal(await panel.locator('[aria-expanded=true]').count(), 1);
  };
  const visibleSelection = async label => {
    await selected(label);
    await panel.locator('.selected .line').evaluate(async line => {
      const form = line.closest('form');
      await Promise.all(form.getAnimations({subtree: true}).filter(a =>
        a instanceof CSSTransition).map(a => a.finished.catch(() => {})));
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const box = form.getBoundingClientRect(), rect = line.getBoundingClientRect();
      if (rect.top < box.top - 1 || rect.bottom > box.bottom + 1 || form.scrollWidth > form.clientWidth) {
        throw new Error('Selection out of view: ' + line.textContent);
      }
    });
  };
  const output = resolve(projectRoot, process.env.BB_SETTINGS_OUTPUT || '.work/settings');
  await mkdir(output, {recursive: true});
  const snapshot = () => page.locator('ms-world-item > ms-avatar').evaluate(el => [
    el.parentElement.getAttribute('world-x'), el.parentElement.getAttribute('world-y'),
    el.getAttribute('action'), el.getAttribute('frame-index'), el.getAttribute('elapsed-ms'),
  ]);
  // Emit real viewport status messages, lengthening the brief loading window
  // that occurs when combat effects enter a scene that is already playable.
  const presentation = async state => {
    await page.locator('ms-viewport-frame').evaluate((el, state) => el._session.setState(state), state);
    await page.waitForTimeout(120);
  };
  const preview = async (action, names, file, keys) => {
    const actor = panel.locator('ms-avatar[data-render-state=ready][data-action=' + action + ']');
    await actor.waitFor({state: 'attached', timeout: 5000});
    const frame = await actor.getAttribute('data-frame');
    await page.waitForFunction(frame => {
      const root = document.querySelector('bb-settings').shadowRoot;
      return root.querySelector('ms-avatar').dataset.frame !== frame &&
        [...root.querySelectorAll('.skill canvas')].every(canvas =>
          canvas.getContext('2d').getImageData(0, 0, 32, 32).data.some(value => value));
    }, frame, {timeout: 4000});
    assert.deepEqual(await panel.locator('.skill span').allTextContents(), names);
    const standard = ['dawn-mobile.png','paladin-mobile.png','hero-mobile.png'].includes(file)
      ? ['LB','RB','N','E','LB','RB','N','E'] : names.length === 3 ? ['LB', 'RB', 'E'] : ['LB', 'RB', 'N', 'E', 'LB', 'RB', 'LB', 'RB'].slice(0, names.length);
    assert.deepEqual(await panel.locator('.skill kbd').allTextContents(), keys ?? standard);
    await page.screenshot({path: resolve(output, file)});
  };
  const brawlerRefs = () => panel.evaluate(el => {
    const pool = window[Symbol.for('adventure-island.render-resources.v1')].clients.get(el.context.resources);
    return [...pool.records.values()].filter(entry => entry.resource.key.startsWith('brawler/'))
      .reduce((sum, entry) => sum + entry.refs, 0);
  });
  try {
    await page.goto('http://127.0.0.1:' + server.address().port + prefix);
    await ready('910000000');
    assert.equal(await page.evaluate(() => navigator.getGamepads().length), 0);
    await pad(9);
    await waitOpen();
    await selected('龙骑士');
    assert.deepEqual(await page.evaluate(() => ['wt-basic-menu', 'wt-map-router']
      .filter(tag => customElements.get(tag))), []);
    const before = await snapshot();
    await preview('stand2', ['无双枪', '枪连击', '龙咆哮', '突进'], 'dragon.png');
    const arrow = panel.locator('.selected .next');
    const position = await arrow.boundingBox();
    await pad(15);
    await selected('拳手');
    const brawler = ['半月踢', '百裂拳', '超级变身', '超人变形', '碎石乱击', '光速拳', '索命', '金手指'];
    await preview('stand1', brawler, 'brawler.png');
    assert.deepEqual(await arrow.boundingBox(), position);
    assert.ok(await brawlerRefs() > 0);
    const roles = fields.find(field => field.key === 'loadout').options;
    await arrow.evaluate((button, count) => {
      for (let i = 0; i < 2 * count; i++) button.click();
    }, roles.length);
    await selected('拳手');
    await page.setViewportSize({width: 360, height: 640});
    await preview('stand1', brawler, 'brawler-mobile.png');
    assert.ok(await panel.locator('form').evaluate(el => el.scrollWidth === el.clientWidth));
    for (const [label, attack, secondary, file] of [['冰雷巫师','落雷枪','冰咆哮','ice'],['火毒巫师','末日烈焰','火毒合击','poison'],['炎术士','火柱','火风暴','blaze']]) {
      await arrow.click();
      await selected(label);
      await preview('stand1', [attack, secondary, ...({ice:['冰破魔兽'], poison:['致命毒雾'], blaze:['火牢术屏障']}[file] ?? []), '快速移动'], file + '-mobile.png');
    }
    await arrow.click();
    await selected('主教');
    await preview('stand1', ['强化圣龙','快速移动','圣箭术','群体治愈','光芒飞箭','圣光'], 'bishop-mobile.png',
      ['N','E','LB','RB','LB','RB']);
    assert.ok(await panel.locator('form').evaluate(el => el.scrollWidth === el.clientWidth));
    await arrow.click();
    await selected('神射手');
    await preview('stand1', ['箭雨','箭扫射','飞龙冲击波','暴风箭雨'], 'archer-mobile.png');
    await arrow.click();
    await selected('箭神');
    await preview('stand2', ['升龙弩','寒冰箭','冰凤凰','穿透箭'], 'marksman-mobile.png');
    await arrow.click();
    await selected('隐士');
    await preview('stand1', ['三连环光击破', '多重飞镖', '影分身', '隐身术'], 'night-lord-mobile.png');
    assert.equal(await panel.locator('.skill').last().getAttribute('title'),'E · 隐身术 Lv.20');
    await arrow.click();
    await selected('侠盗');
    await preview('stand1', ['落叶斩', '回旋斩', '敛财术', '隐身术'], 'bandit-mobile.png');
    assert.equal(await panel.locator('.skill').last().getAttribute('title'),'E · 隐身术 Lv.20 → 暗杀 Lv.30');
    await arrow.click();
    await selected('船长');
    await preview('stand1', ['迷惑射击', '三连射杀', '投弹攻击', '武装', '急速射', '重量炮击'], 'captain-mobile.png');
    await arrow.click();
    await selected('魂骑士');
    await preview('stand2',['群体攻击','强力攻击','斗气集中','虎咆哮','灵魂之刃','轻舞飞扬','恐慌','灵魂突刺'],'dawn-mobile.png');
    await arrow.click();
    await selected('圣骑士');
    await preview('stand1',['群体攻击','强力攻击','烈焰钝器','磁石','属性攻击','连环环破','切换附魔','磁石'],'paladin-mobile.png');
    await arrow.click();
    await selected('英雄');
    await preview('stand2',['群体攻击','强力攻击','斗气集中','终极斧','气绝斧','狂乱之斧','解除斗气','稳如泰山'],'hero-mobile.png');
    await arrow.click();
    await preview('stand2', ['无双枪', '枪连击', '龙咆哮', '突进'], 'dragon-mobile.png');
    assert.equal(await brawlerRefs(), 0);
    await arrow.click();
    await selected('拳手');
    await page.setViewportSize({width: 960, height: 640});
    const stats = () => panel.locator('.selected dd').allTextContents();
    await pad(13);
    await selected('100%');
    assert.equal(await panel.locator('ms-avatar,.skill').count(), 0);
    assert.equal(await brawlerRefs(), 0);
    assert.match(await panel.locator('.selected .title').textContent(), /移动速度/);
    await pad(14);
    await selected('140%');
    assert.deepEqual(await stats(), ['100%', '140%', '140%']);
    await page.setViewportSize({width: 360, height: 240});
    await pad(13);
    await selected('100%');
    assert.match(await panel.locator('.selected .title').textContent(), /跳跃力/);
    await pad(14);
    await selected('123%');
    await pad(14);
    await selected('120%');
    assert.deepEqual(await stats(), ['100%', '120%', '123%']);
    await page.waitForTimeout(250);
    await panel.locator('.selected .next').click();
    await selected('123%');
    await pad(15);
    await selected('100%');
    await pad(14);
    await selected('123%');
    assert.deepEqual(await stats(), ['100%', '123%', '123%']);
    for (const label of ['拳手', '140%', '123%']) {
      await pad(13);
      await visibleSelection(label);
    }
    await page.setViewportSize({width: 960, height: 640});
    await page.waitForTimeout(250);
    await page.screenshot({path: resolve(output, 'jump.png')});
    assert.deepEqual(await snapshot(), before);
    await pad(9);
    await waitClose();
    await pose('stand1');
    await ready('910000000');
    await pad(9);
    await waitOpen('boss-setting');
    const beforeBoss = await snapshot();
    assert.equal(await panel.locator('ms-avatar,.skill').count(), 0);
    await selected('1/500');
    assert.deepEqual(await stats(), ['436,200', '132,000', '176,000', '220,000']);
    await panel.locator('.selected .next').click();
    await selected('1/250');
    assert.deepEqual(await stats(), ['872,400', '264,000', '352,000', '440,000']);
    await page.waitForTimeout(250);
    await page.screenshot({path: resolve(output, 'market.png')});
    await page.keyboard.down('Tab');
    await page.waitForTimeout(1000);
    await page.keyboard.up('Tab');
    assert.equal(await page.locator('dialog[data-game-controls-fullscreen-overlay][open]').count(), 0);
    assert.deepEqual(await snapshot(), beforeBoss);
    await page.keyboard.press('ArrowDown');
    await selected('2 只');
    await page.setViewportSize({width: 360, height: 240});
    await page.keyboard.press('ArrowLeft');
    await visibleSelection('1 只');
    await page.screenshot({path: resolve(output, 'short.png')});
    for (const label of ['1/50', '1/125', '双鱼', '1/250', '1 只']) {
      await pad(13);
      await visibleSelection(label);
    }
    await pad(12);
    await visibleSelection('1/250');
    await pad(13);
    await visibleSelection('1 只');
    assert.deepEqual(await snapshot(), beforeBoss);
    await page.keyboard.press('Enter');
    await waitClose();
    await page.setViewportSize({width: 960, height: 640});
    await pose('stand1');
    await ready('910000000');
    assert.deepEqual((await snapshot()).slice(0,2), before.slice(0,2));
    const stacks = await page.evaluate(() => window.frameStacks);
    const calls = stacks.filter((stack, i) => stack.length && stack.at(-1).frameId !== stacks[i-1]?.at(-1)?.frameId);
    assert.deepEqual(calls.slice(-7).map(stack => stack.map(f => f.subsystemKey)), [
      ['base', 'boss-map'], ['base'], ['base', 'game-settings'], ['base'],
      ['base', 'game-settings'], ['base'], ['base', 'boss-map'],
    ]);
    assert.equal(calls.at(-7)[0].frameId, calls.at(-1)[0].frameId);
    assert.notEqual(calls.at(-7)[1].frameId, calls.at(-1)[1].frameId);
    await pad(4);
    await pose('somersault');
    await pose('stand1');
    await page.keyboard.press('KeyE');
    await pose('straight');
    await pose('stand1');
    await pad(1);
    await pose('stand', 'ms-morph');
    await pad(3);
    await pad(4);
    await pose('shockwave', 'ms-morph');
    await page.waitForTimeout(1450);
    await page.screenshot({path: resolve(output, 'shockwave.png')});
    await pose('stand', 'ms-morph');
    await pad(1);
    await pose('stand1');
    await page.keyboard.press('KeyV');
    await pose('stand', 'ms-morph');
    await pad(5);
    await pose('demolition', 'ms-morph');
    await page.waitForTimeout(800);
    await page.screenshot({path: resolve(output, 'demolition.png')});
    await pose('stand', 'ms-morph');
    await page.keyboard.press('KeyV');
    await pose('stand1');
    assert.equal(await page.locator('[data-resource-state=error],[data-render-state=invalid]').count(), 0);
    await page.locator('bb-settings-launcher').getByRole('button', {name: '配置菜单'}).click();
    await menu.locator('[data-key=avatar-setting]').click();
    await dialog.waitFor();
    await selected('拳手');
    assert.deepEqual(await panel.evaluate(el => el.data.active),
      {loadout: 'brawler', speed: 140, jump: 123});
    const pausedAt = (await snapshot())[4];
    await panel.locator('header button').click();
    await waitClose();
    // The dialog detaches before the map resumes sampling movement input.
    await page.waitForFunction(elapsed => {
      const actor = document.querySelector('ms-world-item > ms-avatar');
      return actor && actor.getAttribute('elapsed-ms') !== elapsed;
    }, pausedAt, {timeout:5000});
    await page.keyboard.down('ArrowRight');
    await page.waitForFunction(() => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) >= 507, null, {timeout: 5000});
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(350);
    await page.keyboard.press('ArrowUp');
    await ready('200090010');
    assert.equal(await page.locator('ms-mob').count(), 1);
    await presentation('loading');
    await pad(9);
    await page.waitForTimeout(100);
    assert.equal(await page.locator('bb-basic-menu,bb-settings').count(), 0);
    await presentation('ready');
    await waitOpen('boss-setting');
    assert.deepEqual(await panel.evaluate(el => el.data.active), {zakumHpDivisor: 250, balrogCount: 1, ...bossDefaults});
    assert.equal(await panel.locator('header h2 + .notice').textContent(), '返回自由市场后生效');
    await panel.locator('.title').nth(1).click();
    // Spend more than the invasion delay in the menu. No simulation time should elapse.
    await page.waitForTimeout(process.env.BB_RELEASE === '1' ? 60000 : 5100);
    const mobs = page.locator('ms-world-item[visible=true] > ms-mob');
    assert.equal(await mobs.count(), 0);
    await page.keyboard.down('ArrowRight');
    await selected('2 只');
    await pad(9);
    await waitClose();
    const x = (await snapshot())[0];
    await page.waitForTimeout(1200);
    assert.equal((await snapshot())[0], x);
    assert.equal(await mobs.count(), 0);
    await page.keyboard.up('ArrowRight');
    await pad(9);
    await waitOpen('boss-setting');
    assert.deepEqual(await panel.evaluate(el => [el.data.active.balrogCount, el.data.values.balrogCount]), [1, 2]);
    await pad(13);
    await pad(14);
    await pad(14);
    await selected('12 只');
    await page.keyboard.press('Escape');
    await waitClose();
    await pad(9);
    await waitOpen();
    assert.equal(await panel.locator('.notice').textContent(), '返回自由市场后生效');
    await pad(14);
    await selected('龙骑士');
    await pad(9);
    await waitClose();
    await pose('stand1');
    await pad(3);
    await pose('stand', 'ms-morph');
    await pad(4);
    await pose('snatch', 'ms-morph');
    await mobs.first().waitFor({state: 'attached', timeout: 9000});
    assert.equal(await mobs.count(), 1);
    // After spawn the same rule applies, even across multiple saves.
    for (const [direction, label] of [[14, '8 只'], [15, '12 只']]) {
      await pad(9);
      await waitOpen('boss-setting');
      await pad(13);
      await pad(direction);
      await selected(label);
      await pad(9);
      await waitClose();
      assert.equal(await mobs.count(), 1);
    }
    await page.keyboard.press('ArrowUp');
    await ready('910000000');
    await pose('stand2');
    await pad(9);
    await waitOpen();
    assert.deepEqual(await panel.evaluate(el => el.data.active),
      {loadout: 'dragon-knight', speed: 140, jump: 123});
    const jobs=['hero','paladin','dawn-warrior','captain','chief-bandit','night-lord','marksman','archer','bishop','blaze-wizard','fire-poison','ice-lightning'];
    const route=[...jobs.map(id=>[14,id]), ...jobs.slice(0,-1).reverse().map(id=>[15,id]), [15,'dragon-knight']];
    for (const [direction, expected] of route) {
      await pad(direction);
      await pad(9);
      await waitClose();
      await pose(['dragon-knight','marksman','dawn-warrior','hero'].includes(expected) ? 'stand2' : 'stand1');
      if (expected==='paladin' || expected==='hero') {
        await page.waitForFunction(role=>[...document.querySelectorAll('ms-effect[data-render-state=ready]')]
          .some(e=>e._data?.clip.frames[0].resource.key.startsWith('skill/'+role+'/atlas/')),expected);
        await ready('910000000');
        await pad(9);
        await waitOpen();
        assert.equal(await panel.evaluate(el=>el.data.active.loadout),expected);
        continue;
      }
      if (expected==='dawn-warrior') {
        await page.waitForFunction(()=>[...document.querySelectorAll('ms-effect[data-render-state=ready]')]
          .some(e=>e._data?.clip.frames[0].resource.key.startsWith('skill/11111001/state/')));
        await ready('910000000');
        if (direction===14) await checkDawnButtons(page,pad,pose);
        await pad(9);
        await waitOpen();
        assert.equal(await panel.evaluate(el=>el.data.active.loadout),expected);
        continue;
      }
      // The two-handed presets share stand2. The old sprite can still be present during a swap.
      if (expected==='dragon-knight') await page.waitForFunction(()=>
        [...document.querySelectorAll('ms-effect[data-render-state=ready]')].some(
          e=>e._data?.clip.frames[0].resource.key.startsWith('skill/1311001/')));
      // Several presets share stand1. Wait for the requested skill set as well.
      if (expected === 'captain') {
        await page.waitForFunction(() => [...document.querySelectorAll('ms-effect[data-render-state=ready]')]
          .some(e=>e._data?.clip.frames[0].resource.key.startsWith('skill/5201004/')));
        await ready('910000000');
        if (direction === 14) {
          await pad(4);
          await pose('fake');
          await pose('stand1');
          await pad(5);
          await pose('triplefire');
          await pose('stand1');
          await page.keyboard.down('v');
          try {
            await pose('alert');
            await chargeBar(page,'KeyDownBar');
            await pad(1);
            await pose('stand','ms-morph');
            await chargeBar(page,'KeyDownBar','full');
          } finally { await page.keyboard.up('v'); }
          await chargeBar(page,'KeyDownBar','hidden');
          await pose('stand','ms-morph');
          await page.waitForFunction(() => [...document.querySelectorAll('ms-effect[visible=true]')]
            .some(e=>e._data?.clip.frames[0].resource.key.startsWith('skill/5201002/special/')),null,{timeout:5000});
          await page.keyboard.press('q');
          await pose('cannon','ms-morph');
          await page.screenshot({path:resolve(output,'captain-cannon.png')});
          await pose('stand','ms-morph');
          await page.keyboard.press('e');
          await pose('torpedo','ms-morph');
          await pose('stand','ms-morph');
          await page.keyboard.press('x');
          await pose('stand1');
        }
        await pad(9);
        await waitOpen();
        assert.equal(await panel.evaluate(el => el.data.active.loadout),expected);
        continue;
      }
      if (expected === 'archer' || expected === 'marksman' || expected === 'bishop') {
        await page.waitForFunction(id => [...document.querySelectorAll('ms-effect[data-render-state=ready]')]
          .some(e=>e._data?.clip.frames[0].resource.key.startsWith('skill/'+id+'/effect/')),{archer:'3111004',marksman:'3211004',bishop:'2301005'}[expected]);
        await ready('910000000');
        const elapsed = await page.locator('ms-world-item > ms-avatar').getAttribute('elapsed-ms');
        await page.waitForFunction(last=>document.querySelector('ms-avatar')?.getAttribute('elapsed-ms')!==last,
          elapsed,{timeout:5000});
        if (direction === 14) await ({archer:checkArcherButtons,marksman:checkMarksmanButtons,bishop:checkBishopButtons})[expected](page,pad,pose,output);
        await pad(9);
        await waitOpen();
        assert.equal(await panel.evaluate(el => el.data.active.loadout),expected);
        continue;
      }
      if (expected === 'chief-bandit' || expected === 'night-lord') {
        const lord = expected === 'night-lord';
        await page.waitForFunction(id => [...document.querySelectorAll('ms-effect[data-render-state=ready]')]
          .some(e => e._data?.clip.frames[0].resource.key.startsWith('skill/'+id+'/effect/')), lord ? '4121007' : '4201005');
        await ready('910000000');
        if (direction === 14) await (lord ? checkNightLordButtons : checkBanditButtons)(page,pad,pose);
        await pad(9);
        await waitOpen();
        assert.equal(await panel.evaluate(el => el.data.active.loadout),expected);
        continue;
      }
      if (expected !== 'dragon-knight') {
        await page.waitForFunction(prefix => [...document.querySelectorAll('ms-effect[data-render-state=ready]')]
          .some(e => e._data?.clip.frames[0].resource.key.startsWith(prefix)),
          expected === 'fire-poison' ? 'skill/2111002/special/' : expected === 'ice-lightning' ? 'skill/2211003/' : 'skill/12101006/');
      }
      await ready('910000000');
      const priorZones = direction === 14 ? await checkMageButtons(page, pad, pose, output, expected) : 0;
      if (direction === 14 && expected === 'blaze-wizard') {
        // The 960ms animation outlives its 840ms body. Retain both generations.
        const hold = pressed => page.evaluate(pressed => {
          Object.assign(window.testPad.buttons[5], {pressed, touched:pressed, value:Number(pressed)});
        }, pressed);
        await hold(true);
        try {
          await page.waitForFunction(() => {
            const ages = [...document.querySelectorAll('ms-effect[visible=true]')]
              .filter(e => e.dataset.renderState === 'ready' &&
                e._data?.clip?.frames[0].resource.key.startsWith('skill/12111006/effect/'))
              .map(e => Number(e.getAttribute('elapsed-ms')));
            return ages.length === 2 && Math.max(...ages) >= 840 && Math.min(...ages) < 120;
          }, null, {timeout:5000});
          await page.screenshot({path:resolve(output,'firestrike-overlap.png')});
        } finally { await hold(false); }
        await pose('stand1');
      }
      if (expected !== 'dragon-knight') {
        const [action,path] = {'ice-lightning':['magic2','2211002/effect'], 'fire-poison':['shoot6','2111006/ball'],
          'blaze-wizard':['firestrike','12111006/ball']}[expected];
        await pad(5);
        await pose(action);
        await page.waitForFunction(path=>[...document.querySelectorAll('ms-effect[visible=true]')]
          .some(e=>e._data?.clip?.frames[0].resource.key.startsWith('skill/'+path+'/')),path,{timeout:3500});
        await page.waitForTimeout(125);
        await page.screenshot({path:resolve(output,expected+'-secondary.png')});
        await pose('stand1');
        if (expected === 'ice-lightning') {
          const waitSummon = action => page.waitForFunction(action => {
            const hosts = [...document.querySelectorAll('ms-effect[visible=true]')].filter(e=>
              e._data?.clip?.frames[0].resource.key.startsWith('skill/2121005/summon/'));
            return action ? hosts.length === 1 && hosts[0].dataset.renderState === 'ready' &&
              hosts[0]._data.clip.frames[0].resource.key.includes('/'+action+'/') &&
              (!['summoned','die'].includes(action) || Number(hosts[0].getAttribute('frame-index')) >= 7) : !hosts.length;
          },action,{timeout:6500});
          const capture = action => page.screenshot({path:resolve(output,'ice-'+action+'.png')});
          await pad(3);
          await pose('alert2');
          await waitSummon('summoned');
          await capture('summoned');
          await waitSummon('stand');
          await capture('stand');
          await page.keyboard.down('ArrowRight');
          try {
            await waitSummon('move');
            await capture('move');
          } finally { await page.keyboard.up('ArrowRight'); }
          await pad(3);
          await waitSummon('die');
          await capture('die');
          await waitSummon(null);
          await pose('stand1');
        } else {
          const fog = expected === 'fire-poison';
          if (priorZones) {
            // Test coexistence at a third distinct anchor. A stationary recast
            // can be fully covered and must not require an extra visible tile.
            const [from] = await snapshot();
            await page.keyboard.down('ArrowRight');
            try {
              await page.waitForFunction(x => Number(document.querySelector('ms-avatar')
                .parentElement.getAttribute('world-x')) >= x + 80, Number(from), {timeout:5000});
            } finally { await page.keyboard.up('ArrowRight'); }
            await pose('stand1');
          }
          await pad(3);
          await pose(fog ? 'alert3' : 'flamegear');
          await page.waitForFunction(([path,count]) => [...document.querySelectorAll('ms-effect[visible=true]')]
            .filter(e=>e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith(path)).length === count,
            [fog ? 'skill/2111003/tile/' : 'skill/12111005/tile/', priorZones + 1], {timeout:5000});
          await pose('stand1');
          await page.waitForTimeout(250);
          await page.screenshot({path:resolve(output,expected+'-zone.png')});
        }
      }
      if (expected === 'fire-poison') {
        await page.keyboard.down('q');
        try {
          if (direction === 14) {
            await page.waitForFunction(() => {
              const visible = [...document.querySelectorAll('ms-effect[visible=true]')]
                .map(e => e._data?.clip?.frames[0].resource.key);
              return document.querySelector('ms-avatar')?.getAttribute('action') === 'alert5' &&
                visible.includes('skill/2111002/prepare/0') && !visible.includes('skill/2111002/effect/0');
            }, null, {timeout:2500});
            await page.screenshot({path:resolve(output,'explosion-prepare.png')});
          }
          // The next preparation overlaps only the tail of the previous sparks.
          // The latest pad cast coexists with both earlier controller casts, if any.
          await page.waitForFunction(expectedMist => {
            const particles = [...document.querySelectorAll('ms-effect[visible=true]')]
              .filter(e => e._data?.clip.particles);
            const hosts = particles.filter(e => e._data.clip.frames[0].resource.key.startsWith('skill/2111002/special/'));
            const mist = particles.filter(e => e._data.clip.particles.mist && e.dataset.renderState === 'ready');
            return document.querySelector('ms-avatar')?.getAttribute('action') === 'alert5' &&
              mist.length === expectedMist && hosts.length === 1 && hosts.every(e => {
              const canvas = e.shadowRoot.querySelector('canvas');
              return e._data.clip.particles.sprites.length === 78 && canvas.width > 300 &&
                canvas.offsetWidth === canvas.width && canvas.offsetHeight === canvas.height;
            });
          }, priorZones + 1, {timeout:5000});
        } finally { await page.keyboard.up('q'); }
        await pose('stand1');
      }
      await pad(9);
      await waitOpen();
      assert.equal(await panel.evaluate(el => el.data.active.loadout), expected, JSON.stringify(errors));
    }
    await page.mouse.click(8, 8);
    await waitClose();
    await page.keyboard.down('Tab');
    const controls = page.locator('dialog[data-game-controls-fullscreen-overlay][open]');
    await controls.waitFor({timeout: 2500});
    await page.keyboard.up('Tab');
    await pad(9);
    await page.waitForTimeout(500);
    assert.equal(await page.locator('bb-basic-menu,bb-settings').count(), 0);
    assert.equal(await controls.count(), 1);
    await page.keyboard.press('Escape');
    await controls.waitFor({state: 'detached'});
    await page.keyboard.down('Enter');
    await waitOpen();
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await selected('龙骑士');
    await pad(9);
    await waitClose();
    await pad(9);
    await waitOpen('boss-setting');
    assert.deepEqual(await panel.evaluate(el => el.data.active), {zakumHpDivisor: 250, balrogCount: 12, ...bossDefaults});
    await pad(13);
    await selected('12 只');
    await pad(9);
    await waitClose();
    // The summon follow check walked away from in01. Return to the ship portal at x=520.
    await page.keyboard.down('ArrowLeft');
    try {
      await page.waitForFunction(()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) <= 532,
        null,{timeout:5000});
    } finally { await page.keyboard.up('ArrowLeft'); }
    await pose('stand2');
    await page.keyboard.press('ArrowUp');
    await ready('200090010');
    assert.equal(await page.locator('ms-audio[group=mob]').count(), 12);
    await page.waitForFunction(() =>
      document.querySelectorAll('ms-world-item[visible=true] > ms-mob[data-render-state=ready]').length === 12,
      null, {timeout: 12000});
    // Observe the first attack cycle in real frames. Timing is diagnostic, independent of the CI GPU.
    const sample = await page.evaluate(() => new Promise(resolve => {
      const seen = new Set(), intervals = [];
      let previous, peak = 0;
      const start = performance.now();
      function sample(now) {
        if (previous) intervals.push(now - previous);
        previous = now;
        const attackers = document.querySelectorAll('ms-mob[action^=attack]');
        attackers.forEach(m => seen.add(m));
        peak = Math.max(peak, attackers.length);
        if (now - start < 5500) return requestAnimationFrame(sample);
        intervals.sort((a, b) => a - b);
        resolve({attacked: seen.size, peak, frames: intervals.length, p95: intervals[Math.floor(intervals.length * .95)]});
      }
      requestAnimationFrame(sample);
    }));
    t.diagnostic('12 Balrogs, animation frame intervals (ms): ' + JSON.stringify(sample));
    assert.equal(sample.attacked, 12);
    // A no-op pause during an active invasion retains every actor and the BGM player.
    await pad(9);
    await waitOpen();
    const actors = await page.evaluateHandle(() => [...document.querySelectorAll('ms-scene-view,ms-avatar,ms-mob,ms-audio[group=bgm]')]);
    const shipPose = () => actors.evaluate(nodes => nodes.map(el => [
      el.isConnected, el.getAttribute('elapsed-ms'), el.getAttribute('action'),
      el.parentElement.getAttribute('world-x'), el.parentElement.getAttribute('world-y'),
    ]));
    const invasion = await shipPose();
    await page.waitForTimeout(550);
    assert.deepEqual(await shipPose(), invasion);
    await pad(9);
    await waitClose();
    await page.waitForTimeout(150);
    assert.ok((await shipPose()).every(([connected]) => connected));
    assert.notDeepEqual(await shipPose(), invasion);
    assert.ok(await page.evaluate(() => window.frameStacks.every(stack => stack.length <= 2)));
    await actors.dispose();
    await presentation('loading');
    await pad(5);
    await presentation('ready');
    await pose('burster2');
    await page.waitForFunction(() => document.querySelector('ms-avatar').getAttribute('action') !== 'burster2');
    // Roar is grounded only. Holding it retries after knockback.
    await page.keyboard.down('KeyV');
    try {
      await page.waitForFunction(() => [...document.querySelectorAll('ms-damage-number[visible=true]')]
        .some(n => n._data.glyphs[0].resource.key.startsWith('basic/NoRed')), null, {timeout: 8000});
    } finally { await page.keyboard.up('KeyV'); }
    await page.screenshot({path: resolve(output, 'invasion-12.png')});
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log(errors, await page.evaluate(() => [window.__loomrealmPwa?.failure, document.body.innerText.slice(0,500)]));
    await page.screenshot({path: resolve(output, 'failure.png')});
    throw error;
  }
});
