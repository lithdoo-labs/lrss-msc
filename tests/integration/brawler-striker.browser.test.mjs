import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {launchChromium} from '../../src/presentation/components/cms-actor/test/harness.mjs';
import * as travel from '../../projects/world-travel/scripts/test-hub/serve.mjs';
import * as battle from '../../projects/boss-battle/scripts/serve.mjs';
import {travelControls} from '../../projects/world-travel/test/travel-controls.mjs';
import {chargeBar} from '../../projects/shared/avatar-presets/charge-browser.mjs';

// Exercise the installed workers and Common Controls. Only the same local
// preference restored by the settings page is set between offline launches.
for (const [product,app,dir] of [
  ['world-travel',travel,process.env.GAME_STAGING_DIR],
  ['boss-battle',battle,process.env.BB_STAGING_DIR],
]) test(product+' | Brawler and Striker in the installed market', {timeout:420000}, async t=>{
  const server=app.createGameServer(dir && resolve(dir));
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>{server.closeAllConnections();server.close();});
  const browser=await launchChromium();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:960,height:640}});
  const {ready,button,attachPad}=await travelControls(page);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if (m.type()==='error') errors.push(m.text().slice(0,400));});
  const output=resolve('.work/brawler-browser',product);
  await mkdir(output,{recursive:true});
  const shot=name=>page.screenshot({path:resolve(output,name+'.png')});
  const checkStatus=async (energy=false)=>{
    const launcher=product==='world-travel'?'wt-settings-launcher':'bb-settings-launcher';
    const icon=page.locator(launcher+' .buff');
    await icon.waitFor({state:energy?'visible':'hidden',timeout:4000});
    assert.equal(await page.locator(launcher+' .next').textContent(),'');
  };
  const key='adventure-island:'+product+':settings:v1';
  const pose=async (action,morph=false)=>{
    const selector='ms-world-item > '+(morph?'ms-morph':'ms-avatar')+'[data-render-state=ready][action="'+action+'"]';
    await page.locator(selector).waitFor({state:'attached',timeout:6000});
  };
  const attack=async (input,name,morph=false)=>{
    if (typeof input==='number') await button(input);
    else await page.keyboard.press(input,{delay:55});
    await pose(name,morph);
    await pose(morph?'stand':'stand1',morph);
  };
  const uppercut=async ()=>{
    await page.keyboard.down('e');
    try {
      await pose('doubleupper');
      await page.waitForFunction(()=>Number(document.querySelector('ms-avatar')?.getAttribute('frame-index'))>=5);
      await page.waitForFunction(()=>document.querySelector('ms-avatar')?.getAttribute('action')==='doubleupper' &&
        Number(document.querySelector('ms-avatar').getAttribute('frame-index'))<3,null,{timeout:3000});
    } finally {await page.keyboard.up('e');}
    await pose('stand1');
  };
  const charge=async morph=>{
    await page.keyboard.down('x');
    try {
      await chargeBar(page,'KeyDownBar1','full');
      await page.keyboard.press('v',{delay:50});
      await chargeBar(page,'KeyDownBar1','full');
      await shot(morph?'morph-charge':'striker-charge');
    } finally {await page.keyboard.up('x');}
    await pose('screw',morph);
    await chargeBar(page,'KeyDownBar1','hidden');
    await pose(morph?'stand':'stand1',morph);
  };
  try {
    await page.addInitScript(key=>{
      if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({loadout:'brawler',speed:100,jump:100}));
    },key);
    await page.goto('http://127.0.0.1:'+server.address().port+app.prefix);
    await ready('910000000',240000);
    await page.waitForFunction(()=>document.documentElement.dataset.loomrealmOffline==='confirmed');
    await attachPad();
    await pose('stand1');
    await checkStatus();
    await attack(4,'straight');
    await uppercut();
    await attack(1,'somersault');
    await page.keyboard.press('v',{delay:600});
    await pose('stand',true);
    await checkStatus();
    await charge(true);
    await attack(4,'shockwave',true);
    const first=await page.locator('ms-morph').elementHandle();
    await button(3);
    await first.waitForElementState('hidden',{timeout:6000});
    await pose('stand',true);
    await checkStatus();
    await button(1);
    await pose('dragonstrike',true);
    await page.waitForTimeout(1000);
    await shot('dragon');
    await pose('stand',true);
    await button(3);
    await pose('stand1');
    await page.evaluate(key=>localStorage.setItem(key,JSON.stringify({loadout:'striker',speed:100,jump:100})),key);
    await page.context().setOffline(true);
    await page.reload();
    await ready('910000000');
    await attachPad();
    await pose('stand1');
    await checkStatus();
    await attack(4,'backspin');
    await uppercut();
    await charge(false);
    await page.keyboard.press('v',{delay:600});
    await checkStatus(true);
    await attack(4,'eburster');
    await attack(5,'eorb');
    await button(1);
    await pose('wave');
    await page.waitForTimeout(690);
    await shot('shark');
    await pose('stand1');
    assert.equal(await page.locator('ms-morph').count(),0);
    await button(3);
    await checkStatus();
    await attack('e','doubleupper');
    assert.equal(await page.locator('[data-resource-state=error],[data-render-state=invalid]').count(),0);
    assert.deepEqual(errors,[]);
  } catch (error) {
    await shot('failure').catch(()=>{});
    t.diagnostic(JSON.stringify(errors));
    throw error;
  }
});
