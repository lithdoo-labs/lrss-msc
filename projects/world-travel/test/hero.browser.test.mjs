import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createGameServer} from '../scripts/test-hub/serve.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {settings} from '../systems/game-settings/settings.mjs';
import {sourceRoot} from '../../shared/avatar-presets/content.mjs';
import {openLoadout} from '../../shared/avatar-presets/loadout-browser.mjs';
import {checkHeroButtons} from '../../shared/avatar-presets/hero-browser.mjs';
import {travelControls} from './travel-controls.mjs';

test('World Travel Hero maps the same two rows to keyboard and standard controller', {timeout:300000},async t=>{
  const server=createGameServer(resolve(sourceRoot,process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island'));
  const {page,errors}=await openLoadout(t,server,await launchChromium(),settings,'/','hero');
  const {active,idle,pose,melee,timer,buff}=await checkHeroButtons(page,'wt');
  const {button,attachPad}=await travelControls(page);
  await attachPad();
  await button(1);
  await active('终极斧');
  await idle();
  await button(3);
  await active('斗气集中 0 / 10');
  await idle();
  await button(1);
  assert.equal(await timer.isVisible(),false);
  for (const shoulder of [4,5]) {
    await button(shoulder);
    await pose(melee);
    await idle();
  }
  await button(3);
  await buff.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
});
