import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameServer,prefix} from '../scripts/serve.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {settings} from '../systems/game-settings/settings.mjs';
import {checkPaladinButtons,openPaladin} from '../../shared/avatar-presets/paladin-browser.mjs';

test('Boss Battle keeps the selected Paladin element across the ship portal', {timeout:180000},async t=>{
  const {page,errors,ready}=await openPaladin(t,createGameServer(),await launchChromium(),settings,prefix,
    {zakumHpDivisor:250,balrogCount:12});
  await checkPaladinButtons(page,'bb');
  await page.keyboard.press('v',{delay:60});
  const buff = page.locator('bb-settings-launcher .buff');
  await buff.waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('ms-world-item > ms-avatar').getAttribute('action')==='stand1');
  await page.keyboard.down('ArrowRight');
  try {
    await page.waitForFunction(()=>+document.querySelector('ms-world-item > ms-avatar')
      .parentElement.getAttribute('world-x')>=508,null,{timeout:8000});
  } finally { await page.keyboard.up('ArrowRight'); }
  await page.waitForTimeout(280);
  await page.keyboard.press('ArrowUp',{delay:60});
  await ready('200090010');
  await buff.waitFor({state:'visible'});
  assert.equal(await buff.getAttribute('aria-label'),'烈焰钝器');
  await page.waitForFunction(()=>document.querySelectorAll('ms-world-item[visible=true] > ms-mob').length===12,
    null,{timeout:20000});
  await page.keyboard.down('e');
  try {
    await page.waitForFunction(()=>document.querySelector('ms-world-item > ms-avatar[action=blast]'));
    await page.waitForFunction(()=>document.querySelector('ms-damage-number[visible=true]'),null,{timeout:20000});
  } finally { await page.keyboard.up('e'); }
  assert.equal(await buff.getAttribute('aria-label'),'烈焰钝器');
  assert.equal(await page.locator('[data-render-state=invalid],[data-render-state=error]').count(),0);
  assert.deepEqual(errors,[]);
});
