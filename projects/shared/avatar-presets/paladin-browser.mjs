import {openLoadout} from './loadout-browser.mjs';
import {chargeBar} from './charge-browser.mjs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

// Exercise actual keyboard edges and visible state in either installed PWA.
// The market intentionally has no targets, so empty releases are observable.
export async function checkPaladinButtons(page, tag) {
  const actor = page.locator('ms-world-item > ms-avatar');
  const launcher = page.locator(tag+'-settings-launcher');
  const status = launcher.locator('.buff');
  const meter = phase=>chargeBar(page,'KeyDownBar1',phase);
  const feedback = visible=>page.waitForFunction(expected=>
    [...document.querySelectorAll('ms-effect[visible=true]')].some(e=>
      e.dataset.renderState==='ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/1221001/catchFail/'))===expected,
    visible,{timeout:4000});
  assert.equal(await launcher.locator('.magnet').count(),0);
  const digest = () => status.evaluate(box=>({
    name:box.getAttribute('aria-label'), mark:box.querySelector('span').textContent,
    shade:box.style.getPropertyValue('--elapsed'),
  }));
  const pose = name=>page.waitForFunction(name=>{
    const actor = document.querySelector('ms-world-item > ms-avatar');
    return actor?.getAttribute('data-render-state')==='ready' &&
      new RegExp('^('+name+')$').test(actor.getAttribute('action'));
  },name,{timeout:7000});
  const tap = key=>page.keyboard.press(key,{delay:50});
  const attack = async (key,name) => {
    await tap(key);
    await pose(name);
    await pose('stand1');
  };
  const melee='swingO[123]|stabO[12]';
  await pose('stand1');
  assert.equal(await status.isVisible(),false);
  await attack('e',melee);
  await attack('q',melee);
  await page.keyboard.down('x');
  await pose('alert');
  await meter('full');
  const x = await actor.evaluate(el=>Number(el.parentElement.getAttribute('world-x')));
  await page.keyboard.down('ArrowLeft');
  await pose('walk1');
  await page.waitForFunction(start=>Number(document.querySelector('ms-world-item > ms-avatar').parentElement.getAttribute('world-x'))<start-6,x,{timeout:2500});
  await meter('full');
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('x');
  await meter('hidden');
  await feedback(true);
  await pose('stand1');
  for (const [name,mark,next] of [['烈焰钝器','火','冰'],['寒冰钝器','冰','雷'],
    ['雷电之击：钝器','雷','圣'],['圣灵之锤','圣','解除']]) {
    await page.keyboard.down('v');
    await pose('alert4');
    await status.waitFor({state:'visible',timeout:3000});
    await pose('stand1');
    await page.keyboard.up('v');
    assert.deepEqual(await digest(),{name,mark,shade:'0%'});
    assert.equal(await launcher.locator('.next').textContent(),'N → '+next);
    await attack('q',melee);
    await attack('e','blast');
    assert.deepEqual(await digest(),{name,mark,shade:'0%'});
    if (mark==='冰') {
      await feedback(false);
      await page.keyboard.down('x');
      await pose('alert');
      await meter();
      await page.evaluate(()=>window.dispatchEvent(new Event('gamepaddisconnected')));
      await meter('hidden');
      await pose('stand1');
      await page.keyboard.up('x');
      await feedback(false);
      assert.equal((await digest()).name,name);
    }
  }
  await tap('v');
  await status.waitFor({state:'hidden',timeout:3000});
  assert.equal(await actor.getAttribute('action'),'stand1');
  await attack('e',melee);
  assert.equal(await page.locator('[data-render-state=invalid],[data-render-state=error]').count(),0);

  const viewport = page.viewportSize();
  await page.setViewportSize({width:360,height:640});
  await launcher.locator('button').click();
  if (tag==='bb') await page.locator('bb-basic-menu [data-key=avatar-setting]').click();
  const panel = page.locator(tag+'-settings');
  await panel.locator('dialog[open]').waitFor();
  const hint = panel.locator('.jump-hint');
  await hint.waitFor({state:'visible'});
  assert.match(await hint.textContent(),/N.*火.*冰.*雷.*圣.*解除.*E.*蓄力聚怪/);
  assert.ok(await hint.evaluate(el=>el.scrollWidth <= el.clientWidth &&
    el.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight))));
  await panel.locator('ms-avatar[data-render-state=ready]').waitFor({state:'attached'});
  await page.screenshot({path:fileURLToPath(new URL('../../../.work/'+tag+'-paladin-mobile.png',import.meta.url))});
  await panel.locator('header button').click();
  await panel.waitFor({state:'detached'});
  await page.setViewportSize(viewport);
  await pose('stand1');
}

export const openPaladin = (t, server, browser, settings, prefix, overrides) =>
  openLoadout(t,server,browser,settings,prefix,'paladin',overrides);
