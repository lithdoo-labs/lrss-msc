import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {openDropScene,scenes} from '../../tools/testing/drop-scenes.mjs';
import {checkEmptyMesoExplosion} from '../../projects/shared/avatar-presets/bandit-browser.mjs';

const {chromium} = createRequire(new URL('../../frameworks/loom-realm/apps/pwa/package.json',import.meta.url))('playwright');

for (const config of scenes) test(config.id + ' • market drop scene, keyboard C and gamepad West', {timeout:150000},async t=>{
  const {server,url} = await openDropScene(config);
  t.after(()=>server.close());
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1000,height:700}});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',entry=>{
    if (/Boss Battle portal failed|Cannot apply settings|Settings failed/.test(entry.text())) errors.push(entry.text());
  });
  await page.addInitScript(()=>{
    const buttons = Array.from({length:17},()=>({pressed:false,value:0,touched:false}));
    const pad = {connected:true,id:'West test',mapping:'standard',index:0,axes:[0,0,0,0],buttons};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
    window.tapPad = async index => {
      for (const pressed of [true,false]) {
        Object.assign(buttons[index],{pressed,value:Number(pressed),touched:pressed});
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      }
    };
    window.playerX = () => +document.querySelector('ms-avatar').parentElement.getAttribute('world-x');
    window.drops = () => [...document.querySelectorAll('ms-effect')].filter(e=>
      e._data?.clip?.frames[0].resource.key.startsWith('drop/'));
  });
  const landed = () => page.waitForFunction(()=>{
    const status = document.querySelector('ms-viewport-frame')?.diagnostics();
    if (status?.preparation?.state==='error') throw new Error(status.preparation.error);
    const drops = window.drops();
    return status?.presentation?.state==='ready' && status.transition.phase==='idle' &&
      drops.length===4 && drops.every(e=>e.dataset.renderState==='ready') &&
      +drops[3].getAttribute('world-x')===window.playerX()+188;
  },undefined,{timeout:60000});
  await page.goto(url);
  await landed();
  const arts = await page.evaluate(()=>window.drops().map(e=>e._data.clip.frames[0].sourceY));
  assert.deepEqual(arts,[0,96,192,312]);
  await page.keyboard.press('c');
  await page.waitForFunction(()=>{
    const drop = window.drops()[0];
    const sounds = document.querySelector('ms-audio[group=game]').voices;
    return +drop.getAttribute('opacity')<255 && +drop.getAttribute('world-y') < -25 &&
      [...sounds.keys()].some(name=>name.includes('PickUpItem:1'));
  },null,{timeout:5000});
  await page.waitForFunction(()=>window.drops().length===3);
  // Switching outfits in the same market must preserve the three remaining objects.
  const menu = config.id==='world-travel' ? 'wt-settings' : 'bb-settings';
  const panel = page.locator(menu);
  await page.locator(menu+'-launcher button').click();
  await panel.locator('dialog[open]').waitFor();
  const selected = await panel.evaluate(el=>{
    for (let i=0;i<6 && el.values.loadout!=='chief-bandit';i++)
      el.shadowRoot.querySelector('section .next').click();
    return el.values.loadout;
  });
  assert.equal(selected,'chief-bandit');
  await panel.locator('header button').click();
  await panel.waitFor({state:'detached'});
  await page.waitForFunction(()=>{
    const frame = document.querySelector('ms-viewport-frame').diagnostics();
    return frame.presentation?.state==='ready' && frame.transition.phase==='idle' &&
      document.querySelector('ms-avatar')?.getAttribute('action')==='stand1';
  });
  assert.equal(await page.evaluate(()=>window.drops().length),3);
  for (let count=3;count>0;count--) {
    const x = await page.evaluate(()=>+window.drops()[0].getAttribute('world-x'));
    await page.keyboard.down('ArrowRight');
    await page.waitForFunction(x=>window.playerX()>=x-18,x,{timeout:4000});
    await page.keyboard.up('ArrowRight');
    if (count===3) await page.evaluate(()=>window.tapPad(2));
    else await page.keyboard.press('c');
    await page.waitForFunction(n=>window.drops().length===n,count-1,{timeout:5000});
  }
  // The saved outfit returns with a fresh batch. Holding North must never auto-cancel.
  await page.reload();
  await landed();
  const buff = page.locator(menu+'-launcher .buff');
  await page.keyboard.down('v');
  await page.locator('ms-avatar[action=alert4]').waitFor({state:'attached'});
  await buff.waitFor({state:'visible'});
  await page.locator('ms-avatar[action=stand1]').waitFor({state:'attached'});
  await page.keyboard.up('v');
  assert.ok(await buff.isVisible());
  assert.ok(await buff.locator('canvas').evaluate(c=>c.getContext('2d').getImageData(0,0,32,32).data.some(v=>v)));
  // A new map Frame must resume the same drops and timer without replaying menu input.
  const travel = config.id === 'world-travel';
  const pause = page.locator(travel ? 'wt-basic-menu' : menu);
  await page.keyboard.press('Enter',{delay:45});
  await pause.locator('dialog[open]').waitFor();
  const remaining = await buff.locator('span').textContent();
  await page.keyboard.down('c');
  await page.keyboard.down('v');
  try {
    await page.waitForTimeout(1100);
    assert.equal(await buff.locator('span').textContent(),remaining);
    await page.keyboard.press(travel ? 'KeyX' : 'Enter',{delay:45});
    await pause.waitFor({state:'detached'});
    await buff.getByText(remaining,{exact:true}).waitFor({state:'detached',timeout:5000});
    assert.ok(await buff.isVisible());
    assert.equal(await page.evaluate(()=>window.drops().length),4);
  } finally {
    await page.keyboard.up('v');
    await page.keyboard.up('c');
  }
  await page.keyboard.press('c',{delay:60});
  await page.evaluate(()=>window.tapPad(3));
  await page.locator('ms-avatar[action=prone2]').waitFor({state:'attached'});
  await buff.waitFor({state:'hidden'});
  await page.waitForFunction(()=>{
    const blasts = [...document.querySelectorAll('ms-effect[visible=true]')].filter(e=>
      e._data?.clip?.frames[0].resource.key.startsWith('skill/4211006/hit/'));
    return blasts.length===3 && blasts.every(e=>e.dataset.renderState==='ready') &&
      [...document.querySelector('ms-audio[group=skill]').voices.keys()].filter(k=>k.includes(':hit4211006:')).length===1;
  },null,{timeout:5000});
  await page.waitForFunction(()=>window.drops().length===0);
  // Leaving through in01 retires the batch but carries the active buff.
  await page.reload();
  await landed();
  await page.evaluate(()=>window.tapPad(3));
  await buff.waitFor({state:'visible'});
  await page.locator('ms-avatar[action=stand1]').waitFor({state:'attached'});
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(()=>window.playerX()>=512);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('ArrowUp',{delay:40});
  await page.waitForFunction(id=>{
    const frame = document.querySelector('ms-viewport-frame')?.diagnostics();
    return document.querySelector('ms-scene-view')?._data?.mapId===id &&
      frame?.presentation?.state==='ready' && frame.transition.phase==='idle';
  },config.id==='world-travel'?'200000000':'200090010',{timeout:45000});
  assert.equal(await page.evaluate(()=>window.drops().length),0);
  assert.ok(await buff.isVisible());
  await page.keyboard.press('v',{delay:60});
  await buff.waitFor({state:'hidden'});
  await checkEmptyMesoExplosion(page);
  assert.deepEqual(errors,[]);
});
