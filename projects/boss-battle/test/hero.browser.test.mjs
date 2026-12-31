import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameServer,prefix} from '../scripts/serve.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {settings} from '../systems/game-settings/settings.mjs';
import {openLoadout} from '../../shared/avatar-presets/loadout-browser.mjs';
import {checkHeroButtons} from '../../shared/avatar-presets/hero-browser.mjs';

test('Boss Battle Hero carries combo onto the ship and keeps Stance after cancelling it', {timeout:240000},async t=>{
  const {page,errors,ready}=await openLoadout(t,createGameServer(),await launchChromium(),settings,prefix,
    'hero',{zakumHpDivisor:250,balrogCount:12});
  const {tap,idle,active,buff,timer,pose}=await checkHeroButtons(page,'bb');
  await tap('v');
  await active('斗气集中 0 / 10');
  await idle();
  await page.keyboard.down('ArrowRight');
  try {
    await page.waitForFunction(()=>+document.querySelector('ms-world-item > ms-avatar')
      .parentElement.getAttribute('world-x')>=508,null,{timeout:8000});
  } finally { await page.keyboard.up('ArrowRight'); }
  await page.waitForTimeout(280);
  await tap('ArrowUp');
  await ready('200090010');
  await active('斗气集中 0 / 10');
  await page.waitForFunction(()=>document.querySelectorAll('ms-world-item[visible=true] > ms-mob').length===12,
    null,{timeout:20000});
  await page.keyboard.down('q');
  try {
    await page.waitForFunction(()=>parseInt(document.querySelector('bb-settings-launcher')
      .shadowRoot.querySelector('.buff span').textContent)>=3,null,{timeout:45000});
  } finally { await page.keyboard.up('q'); }
  // Repeated contact keeps the hero in alert even after a swing is complete.
  const recovered=()=>pose('stand2|alert|jump|walk2');
  await recovered();
  const orbs=parseInt(await buff.locator('span').textContent());
  assert.equal(await page.locator('bb-settings-launcher .next').textContent(),'E · '+orbs*5+' 秒');
  await tap('x');
  await timer.waitFor({state:'visible',timeout:6000});
  await active('斗气集中 0 / 10');
  const remaining=async ()=>Number(await timer.locator('span').textContent());
  assert.ok(await remaining()<=orbs*5);
  await recovered();
  await tap('v');
  await buff.waitFor({state:'hidden',timeout:6000});
  assert.ok(await timer.isVisible());
  await tap('x');
  await active('终极斧');
  assert.ok(await timer.isVisible());
  assert.ok(await remaining()>0);
  assert.equal(await page.locator('[data-render-state=invalid],[data-render-state=error]').count(),0);
  assert.deepEqual(errors,[]);
});
