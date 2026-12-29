import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createGameServer} from '../scripts/test-hub/serve.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {settings} from '../systems/game-settings/settings.mjs';
import {sourceRoot} from '../../shared/avatar-presets/content.mjs';
import {checkPaladinButtons,openPaladin} from '../../shared/avatar-presets/paladin-browser.mjs';
import {travelControls} from './travel-controls.mjs';

test('World Travel cycles the Paladin keyboard and gamepad bindings in the installed market',
  {timeout:300000},async t=>{
  const server=createGameServer(resolve(sourceRoot,process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island'));
  const {page,errors}=await openPaladin(t,server,await launchChromium(),settings,'/');
  await checkPaladinButtons(page,'wt');
  const {button,attachPad}=await travelControls(page);
  await attachPad();
  await button(3);
  const buff=page.locator('wt-settings-launcher .buff');
  await buff.waitFor({state:'visible',timeout:5000});
  assert.equal(await buff.getAttribute('aria-label'),'烈焰钝器');
  await page.waitForFunction(()=>document.querySelector('ms-world-item > ms-avatar[action=stand1]'));
  await button(5);
  await page.waitForFunction(()=>document.querySelector('ms-world-item > ms-avatar[action=blast]'),null,{timeout:4000});
  assert.deepEqual(errors,[]);
});
