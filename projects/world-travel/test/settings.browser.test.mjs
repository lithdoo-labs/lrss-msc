import {checkDawnButtons} from '../../shared/avatar-presets/dawn-browser.mjs';
import {chargeBar} from '../../shared/avatar-presets/charge-browser.mjs';
import {checkArcherButtons} from '../../shared/avatar-presets/archer-browser.mjs';
import {checkMarksmanButtons} from '../../shared/avatar-presets/marksman-browser.mjs';
import {checkBishopButtons} from '../../shared/avatar-presets/bishop-browser.mjs';
import {checkNightLordButtons} from '../../shared/avatar-presets/night-lord-browser.mjs';
import {checkBanditButtons} from '../../shared/avatar-presets/bandit-browser.mjs';
import {travelControls} from './travel-controls.mjs';
import {checkMageButtons} from '../../shared/avatar-presets/mage-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createGameServer} from '../scripts/test-hub/serve.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {settings} from '../systems/game-settings/settings.mjs';
import {sourceRoot} from '../../shared/avatar-presets/content.mjs';

test('installed Travel pauses for Start, equips fourteen roles only in the market and restores offline', {timeout: 540000}, async t => {
  const server = createGameServer(resolve(sourceRoot, process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island'));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 1000, height: 700}});
  const {ready, button, hold, attachPad} = await travelControls(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || msg.text().includes('Cannot apply settings')) errors.push(msg.text().slice(0,350));
  });
  const action = name => page.waitForFunction(name => document.querySelector('ms-avatar')?.getAttribute('action') === name,
    name, {timeout:5000});
  const panel = page.locator('wt-settings');
  const basic = page.locator('wt-basic-menu');
  const enterForm = async delay => {
    await page.keyboard.press('Enter', {delay});
    await basic.locator('dialog[open]').waitFor();
    await page.keyboard.press('KeyZ', {delay: 35});
    await panel.locator('dialog[open]').waitFor();
  };
  const open = async () => {
    await page.locator('wt-settings-launcher button').click();
    await panel.locator('dialog[open]').waitFor();
  };
  const close = async () => {
    const frozen = await page.evaluate(() => document.querySelector('ms-avatar,ms-morph')?.getAttribute('elapsed-ms'));
    await panel.locator('header button').click();
    await panel.waitFor({state: 'detached'});
    // Several outfits share stand1. Wait for a live map tick before sending the
    // next input, even if the paused actor already matches the expected pose.
    await page.waitForFunction(before => {
      const current = document.querySelector('ms-avatar,ms-morph')?.getAttribute('elapsed-ms');
      return window.frameStacks.at(-1)?.at(-1)?.subsystemKey === 'adventure-map' &&
        current != null && current !== before;
    }, frozen, {timeout: 5000});
  };
  const state = () => panel.evaluate(el => ({active: el.data.active, values: el.values, market: el.data.market}));
  const pos = () => page.evaluate(() => {
    const host = document.querySelector('ms-avatar,ms-morph').parentElement;
    return ['world-x', 'world-y'].map(name => Number(host.getAttribute(name)));
  });
  const areaPosition = () => page.evaluate(() => [...document.querySelectorAll('ms-effect[visible=true]')]
    .filter(e => e._data?.clip?.frames[0].resource.key.includes('/tile/'))
    .map(e => ['world-x','world-y'].map(k=>e.getAttribute(k))));
  const market = '910000000';
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  // A cold install writes the full map bundle before it can render the market.
  await ready(market,300000);
  await page.waitForFunction(() => document.documentElement.dataset.loomrealmOffline === 'confirmed');
  await page.evaluate(() => {
    localStorage.setItem('adventure-island:boss-battle:settings:v1', 'untouched');
  });
  await attachPad();
  await page.waitForTimeout(200);
  await button(9);
  await basic.locator('dialog[open]').waitFor();
  await button(0);
  await panel.locator('ms-avatar[data-render-state=ready]').waitFor({state: 'attached'});
  assert.equal(await panel.locator('.skill canvas').count(), 8);
  assert.equal(await panel.locator('section').count(), 3);
  const frozen = await pos();
  await button(14);
  await panel.locator('.skill canvas').nth(3).waitFor({state:'attached'});
  assert.equal(await panel.locator('.skill canvas').count(), 4);
  await button(13);
  await button(14);
  await button(13);
  await button(14);
  const maximum = {loadout: 'dragon-knight', speed: 140, jump: 123};
  assert.deepEqual((await state()).values, maximum);
  assert.deepEqual(await pos(), frozen);
  await button(9);
  await panel.waitFor({state: 'detached'});
  await action('stand2');
  await ready(market);
  const stacks = await page.evaluate(() => window.frameStacks);
  const changes = stacks.filter((stack, i) => stack.length && stack.at(-1).frameId !== stacks[i-1]?.at(-1)?.frameId);
  assert.deepEqual(changes.slice(-7).map(stack => stack.map(frame => frame.subsystemKey)), [
    ['base', 'adventure-map'], ['base'], ['base', 'game-settings'], ['base'],
    ['base', 'game-settings'], ['base'], ['base', 'adventure-map'],
  ]);
  assert.ok(stacks.every(stack => stack.length <= 2));
  assert.notEqual(changes.at(-5)[1].frameId, changes.at(-3)[1].frameId);
  assert.equal(changes.at(-7)[0].frameId, changes.at(-1)[0].frameId);
  assert.notEqual(changes.at(-7)[1].frameId, changes.at(-1)[1].frameId);
  await open();
  assert.deepEqual(await state(), {market: true, active: maximum, values: maximum});
  assert.equal(await panel.locator('header .notice').isVisible(), false);
  await close();

  // Hold Right, South, East and both shoulders across a launcher round trip.
  // Undo the form navigation from Right before closing with the buttons held.
  const held = [15, 0, 1, 4, 5];
  const stationary = await pos();
  await open();
  try {
    await hold(held, true);
    await page.waitForFunction(() => document.querySelector('wt-settings').values.loadout === 'brawler');
    await panel.locator('section').first().locator('.prev').click();
    assert.deepEqual((await state()).values, maximum);
    await close();
    await page.waitForTimeout(500);
    assert.deepEqual(await pos(), stationary);
    assert.equal(await page.locator('ms-avatar').getAttribute('action'), 'stand2');
  } finally { await hold(held, false); }
  const panels = await page.evaluate(() => window.frameStacks.flat()
    .filter(f => f.subsystemKey === 'game-settings').map(f => f.frameId));
  assert.equal(new Set(panels).size, 4, 'one chooser, one form and two direct launcher calls');

  for (const [key, pose, id] of [[4,'swingP1',1311003], [5,'burster2',1311001], [1,'rush',1321003], [3,'alert3',1311006]]) {
    await button(key);
    await action(pose);
    await page.waitForFunction(id => [...document.querySelectorAll('ms-effect[data-render-state=ready]')]
      .some(e => e._data?.clip?.frames[0].resource.key.startsWith('skill/' + id + '/')), id, {timeout:3000});
    await action('stand2');
  }
  await page.waitForTimeout(550);

  // At 100% a 555 px/s jump under 2000 px/s² gravity peaks below 80 px.
  // A 123% jump must clear 95 px. Pause it in flight for longer than a full jump.
  const [, ground] = await pos();
  await button(0);
  await page.waitForFunction(y => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-y')) < y - 95,
    ground, {timeout: 5000});
  await enterForm(35);
  const airborne = await pos();
  assert.ok(airborne[1] < ground);
  await page.waitForTimeout(850);
  assert.deepEqual(await pos(), airborne);
  await close();
  await page.waitForFunction(y => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-y')) === y,
    ground, {timeout: 5000});

  await page.keyboard.down('ArrowRight');
  try {
    await page.waitForFunction(() => Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) >= 514);
  } finally { await page.keyboard.up('ArrowRight'); }
  await page.keyboard.press('ArrowUp', {delay: 40});
  try {
    await ready('200000000');
  } catch (cause) {
    const portal = await page.evaluate(() => {
      const frame = document.querySelector('ms-viewport-frame')?.diagnostics();
      const actor = document.querySelector('ms-avatar,ms-morph')?.parentElement;
      return {map:document.querySelector('ms-scene-view')?._data?.mapId,
        x:actor?.getAttribute('world-x'), y:actor?.getAttribute('world-y'),
        state:frame?.presentation?.state, transition:frame?.transition?.phase};
    });
    throw new Error(`Market exit failed: ${JSON.stringify({portal,errors})}`, {cause});
  }
  await action('stand2');
  await enterForm(50);
  await panel.locator('section').first().locator('.next').click();
  await panel.locator('section').nth(1).locator('.prev').click();
  const notice = panel.locator('header h2 + .notice');
  assert.equal(await notice.textContent(), '已调整 · 返回自由市场后生效');
  assert.equal(await notice.evaluate(el => getComputedStyle(el).fontWeight), '700');
  await close();
  const pending = {...maximum, loadout:'brawler', speed: 130};
  await action('stand2');
  await open();
  assert.deepEqual(await state(), {market: false, active: maximum, values: pending});
  await close();
  await page.keyboard.press('ArrowUp', {delay: 40});
  await ready(market);
  await action('stand1');
  await ready(market);
  await open();
  assert.deepEqual(await state(), {market: true, active: pending, values: pending});
  await close();
  assert.equal(await page.evaluate(() => localStorage.getItem('adventure-island:boss-battle:settings:v1')), 'untouched');
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), settings.storageKey), pending);
  // Replace a transformed brawler without carrying its body or controls to the new role.
  await button(3);
  await page.locator('ms-morph').waitFor({state:'attached',timeout:5000});
  await ready(market);
  await open();
  await panel.locator('section').first().locator('.prev').click();
  await close();
  await action('stand2');
  assert.equal(await page.locator('ms-morph').count(), 0);
  const restored = {...pending, loadout:'dragon-knight'};
  await ready(market);
  await page.context().setOffline(true);
  await page.reload();
  await attachPad();
  await ready(market);
  await action('stand2');
  await open();
  assert.deepEqual(await state(), {market: true, active: restored, values: restored});
  await close();
  // Visit every pair of roles in both directions.
  const ids = settings.fields[0].options.map(o => o.value);
  assert.deepEqual(ids, ['dragon-knight','brawler','ice-lightning','fire-poison','blaze-wizard','bishop','archer','marksman','night-lord',
    'chief-bandit','captain','dawn-warrior','paladin','hero']);
  const visits = new Map();
  let last = 0;
  const poses = {'ice-lightning':'magic1','fire-poison':'magic3','blaze-wizard':'magic5'};
  for (let from=1; from<ids.length; from++) {
    const route = [from];
    for (let j=from+1; j<ids.length; j++) route.push(j,from);
    for (const index of [...route,0]) {
      const id = ids[index];
      const visit = (visits.get(id) ?? 0) + 1;
      visits.set(id,visit);
      await open();
      assert.equal((await state()).active.loadout, ids[last]);
      await panel.evaluate((el,n) => {
        for (let i=0; i<n; i++) el.shadowRoot.querySelector('section .next').click();
      },(index-last+ids.length)%ids.length);
      last = index;
      assert.equal((await state()).values.loadout,id);
      assert.equal(await panel.locator('.skill canvas').count(),
        ['brawler','dawn-warrior','paladin','hero'].includes(id) ? 8 : ['captain','bishop'].includes(id) ? 6 : 4);
      if (id==='chief-bandit' || id==='night-lord') {
        const east = await panel.locator('.skill').last().getAttribute('title');
        assert.equal(east,id==='chief-bandit' ? 'E · 隐身术 Lv.20 → 暗杀 Lv.30' : 'E · 隐身术 Lv.20');
      }
      try {
        await close();
        await ready(market);
        await action(['dragon-knight','dawn-warrior','hero','marksman'].includes(id) ? 'stand2':'stand1');
      } catch (cause) {
        throw new Error(`Failed to resume ${id} on visit ${visit}. ${errors.join(' ')}`,{cause});
      }
      if (visit===1 && id==='dawn-warrior') await checkDawnButtons(page,button,action);
      if (visit===1 && id==='marksman') await checkMarksmanButtons(page,button,action,resolve(sourceRoot,'.work/settings'));
      if (visit===1 && id==='archer') await checkArcherButtons(page,button,action,resolve(sourceRoot,'.work/settings'));
      if (visit===1 && id==='bishop') await checkBishopButtons(page,button,action,resolve(sourceRoot,'.work/settings'));
      // The three crossbow releases complete one rotation of this map's ranged poses.
      if (visit===1 && id==='night-lord') await checkNightLordButtons(page,button,action,'swingO2');
      if (visit===1 && id==='chief-bandit') await checkBanditButtons(page,button,action);
      if (visit===1 && id==='captain') {
        const catalog = await page.evaluateHandle(() => document.querySelector('ms-avatar').parentElement._data.avatarCatalog);
        assert.ok(await catalog.evaluate(value => !!value));
        const pose = name => page.waitForFunction(name => document.querySelector('ms-morph')?.getAttribute('action') === name,
          name, {timeout:5000});
        const visible = path => page.waitForFunction(path => [...document.querySelectorAll('ms-effect[visible=true]')]
          .some(e => e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/'+path+'/')),
          path, {timeout:4000});
        await button(4);
        await action('fake');
        await visible('5201004/effect');
        await action('stand1');
        await page.keyboard.press('e',{delay:50});
        await action('triplefire');
        await visible('5210000/ball');
        await action('stand1');
        await button(3);
        await visible('5201002/special');
        await action('stand1');
        await page.keyboard.press('x',{delay:50});
        await pose('stand');
        await visible('5221006/effect');
        await visible('5221006/effect0');
        await page.keyboard.press('q',{delay:50});
        await pose('cannon');
        await visible('5221007/ball');
        await page.screenshot({path:resolve(sourceRoot,'.work/settings/captain-cannon.png')});
        await pose('stand');
        await button(5);
        await pose('torpedo');
        await visible('5221008/ball');
        await pose('stand');
        await page.keyboard.down('v');
        try {
          await pose('stand');
          await visible('5201002/keydown');
          await chargeBar(page,'KeyDownBar','full');
        } finally { await page.keyboard.up('v'); }
        await chargeBar(page,'KeyDownBar','hidden');
        await visible('5201002/ball');
        await visible('5201002/special');
        await pose('stand');
        await button(1);
        await action('stand1');
        assert.equal(await page.locator('ms-morph').count(),0);
        assert.ok(await catalog.evaluate(value => value === document.querySelector('ms-avatar').parentElement._data.avatarCatalog));
        await catalog.dispose();
      }
      if (visit===1 && poses[id]) {
        await checkMageButtons(page, button, action, resolve(sourceRoot,'.work/settings'), id);
      }
      // Start the keyboard checks after re-equipping, with no previous area on the map.
      if (visit===2 && poses[id]) {
        await page.keyboard.press('q', {delay:55});
        await action(poses[id]);
        if (id === 'fire-poison') await page.waitForFunction(() => {
          const sparks = [...document.querySelectorAll('ms-effect[visible=true]')]
            .filter(e => e._data?.clip?.frames[0].resource.key.startsWith('skill/2111002/special/'));
          if (sparks.length !== 1 || sparks[0].dataset.renderState !== 'ready') return false;
          const {sprites} = sparks[0]._data.clip.particles;
          const canvas = sparks[0].shadowRoot.querySelector('canvas');
          return sprites.length === 78 && new Set(sprites.map(s => s.y)).size > 1 &&
            canvas.width > 300 && canvas.offsetWidth === canvas.width && canvas.offsetHeight === canvas.height;
        }, null, {timeout:3000});
        await action('stand1');
        const [secondary,path] = {'ice-lightning':['magic2','2211002/effect'], 'fire-poison':['shoot6','2111006/ball'],
          'blaze-wizard':['firestrike','12111006/ball']}[id];
        // Keep the shot clear of the market's foreground sign on the left.
        if (id === 'blaze-wizard') {
          await page.keyboard.press('ArrowRight',{delay:320});
          await action('stand1');
        }
        await button(5);
        await action(secondary);
        await page.waitForFunction(path=>[...document.querySelectorAll('ms-effect[visible=true]')]
          .some(e=>e._data?.clip?.frames[0].resource.key.startsWith('skill/'+path+'/')),path,{timeout:3500});
        await page.waitForTimeout(125);
        await page.screenshot({path:resolve(sourceRoot,'.work/settings',id+'-secondary.png')});
        await action('stand1');
        if (id === 'ice-lightning') {
          const waitSummon = action => page.waitForFunction(action => {
            const hosts = [...document.querySelectorAll('ms-effect[visible=true]')].filter(e=>
              e._data?.clip?.frames[0].resource.key.startsWith('skill/2121005/summon/'));
            return action ? hosts.length === 1 && hosts[0].dataset.renderState === 'ready' &&
              hosts[0]._data.clip.frames[0].resource.key.includes('/'+action+'/') &&
              (!['summoned','die'].includes(action) || Number(hosts[0].getAttribute('frame-index')) >= 7) : !hosts.length;
          },action,{timeout:6500});
          const capture = action => page.screenshot({path:resolve(sourceRoot,'.work/settings','ice-'+action+'.png')});
          await button(3);
          await action('alert2');
          await waitSummon('summoned');
          await capture('summoned');
          await waitSummon('stand');
          await capture('stand');
          await page.keyboard.down('ArrowRight');
          try {
            await waitSummon('move');
            await capture('move');
          } finally { await page.keyboard.up('ArrowRight'); }
          await button(3);
          await waitSummon('die');
          await capture('die');
          await waitSummon(null);
          await action('stand1');
        } else {
          const fog = id === 'fire-poison';
          await button(3);
          await action(fog ? 'alert3' : 'flamegear');
          await page.waitForFunction(([path,count]) => [...document.querySelectorAll('ms-effect[visible=true]')]
            .filter(e=>e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith(path)).length === count,
            fog ? ['skill/2111003/tile/',1] : ['skill/12111005/tile/',1], {timeout:5000});
          await action('stand1');
          await page.waitForTimeout(250);
          await page.screenshot({path:resolve(sourceRoot,'.work/settings',id+'-zone.png')});
        }
        const fixed = await areaPosition();
        assert.equal(fixed.length,id === 'ice-lightning' ? 0 : 1);
        const [from] = await pos();
        const direction = from > 500 ? 'ArrowLeft' : 'ArrowRight';
        await page.keyboard.down(direction);
        try {
          await page.keyboard.press('KeyX', {delay:45});
          await page.waitForFunction(from => {
            const actor = document.querySelector('ms-avatar').parentElement;
            const flashes = [...document.querySelectorAll('ms-effect[visible=true]')]
              .filter(e => e._data?.clip?.frames[0].resource.key.startsWith('skill/Teleport/'));
            return flashes.length === 1 && Math.abs(Number(actor.getAttribute('world-x')) - from) > 125 &&
              ['world-x','world-y'].every(k => Number(actor.getAttribute(k)) === Number(flashes[0].getAttribute(k)));
          }, from, {timeout:2500});
        } finally {
          await page.keyboard.up(direction);
        }
        await action('stand1');
        assert.deepEqual(await areaPosition(),fixed);
      }
    }
  }
  await open();
  assert.deepEqual((await state()).active, restored);
  await close();
  assert.deepEqual(errors, []);
});
