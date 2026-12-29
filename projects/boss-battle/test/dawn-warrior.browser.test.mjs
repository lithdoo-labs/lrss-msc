import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameServer,prefix} from '../scripts/serve.mjs';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {settings} from '../systems/game-settings/settings.mjs';

test('Dawn Warrior carries zero across the ship portal, earns orbs and closes on Panic before recovery',
  {timeout:90000},async t=>{
  const server=createGameServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>{server.closeAllConnections();server.close();});
  const browser=await launchChromium();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1000,height:700}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if (msg.type()==='error') errors.push(msg.text().slice(0,200));});
  await page.addInitScript(key=>localStorage.setItem(key,JSON.stringify({
    loadout:'dawn-warrior',speed:100,jump:100,zakumHpDivisor:250,balrogCount:12})),settings.storageKey);
  const key=k=>page.keyboard.press(k,{delay:60});
  const ready=id=>page.waitForFunction(id=>{
    const frame=document.querySelector('ms-viewport-frame')?.diagnostics();
    return frame?.presentation?.state==='ready' && frame.transition.phase==='idle' &&
      document.querySelector('ms-scene-view')?._data.mapId===id;
  },id,{timeout:50000});
  const actor=page.locator('ms-world-item > ms-avatar[data-render-state=ready]');
  const pose=id=>page.locator('ms-world-item > ms-avatar[action='+id+'][data-render-state=ready]')
    .waitFor({state:'attached',timeout:5000});
  const status=page.locator('bb-settings-launcher .buff');
  await page.goto('http://127.0.0.1:'+server.address().port+prefix);
  await ready('910000000');
  await pose('stand2');
  await key('v');
  await pose('alert4');
  await pose('stand2');
  await page.keyboard.down('ArrowRight');
  try {
    await page.waitForFunction(()=>+document.querySelector('ms-world-item > ms-avatar')
      .parentElement.getAttribute('world-x')>=508,null,{timeout:7000});
  } finally { await page.keyboard.up('ArrowRight'); }
  await page.waitForTimeout(280);
  await key('ArrowUp');
  await ready('200090010');
  await status.waitFor({state:'visible',timeout:4000});
  assert.equal(await status.getAttribute('aria-label'),'斗气集中 0 / 10');
  // The bats spawn beyond the attack box. Wait until several enter it.
  await page.waitForFunction(()=>{
    const actor=document.querySelector('ms-world-item > ms-avatar').parentElement;
    const mobs=[...document.querySelectorAll('ms-world-item[visible=true] > ms-mob')];
    return mobs.length===12 && mobs.filter(m=>Math.abs(+m.parentElement.getAttribute('world-x')
      - Number(actor.getAttribute('world-x')))<180).length>=4;
  },null,{timeout:20000});
  await key('x');
  await pose('souldriver');
  await page.waitForFunction(()=>document.querySelectorAll('ms-effect[visible=true][scale-percent]').length>1 &&
    document.querySelectorAll('ms-damage-number[visible=true]').length>=4,null,{timeout:4000});
  assert.match(await status.getAttribute('aria-label'),/^斗气集中 [12] \/ 10$/);
  await page.waitForFunction(()=>document.querySelector('ms-world-item > ms-avatar').getAttribute('action')!=='souldriver');
  await key('v');
  await status.waitFor({state:'hidden',timeout:1700});
  assert.match(await actor.getAttribute('action'),/^(swingT[123]|stabO[12])$/);
  await page.waitForFunction(()=>!document.querySelector('ms-effect[visible=true][scale-percent]'));
  await page.waitForFunction(()=>!/^(swingT|stabO)/.test(document.querySelector('ms-world-item > ms-avatar').getAttribute('action')));
  await key('x');
  await pose('alert3');
  assert.equal(await page.locator('[data-render-state=invalid],[data-render-state=error]').count(),0);
  assert.deepEqual(errors,[]);
});
