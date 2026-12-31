import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {settings} from '../systems/game-settings/settings.mjs';
import {createGameServer,prefix} from '../scripts/serve.mjs';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json',import.meta.url))('playwright');
const market = '910000000';
export const xOfAvatar=()=>Number(document.querySelector('ms-avatar,ms-morph').parentElement.getAttribute('world-x'));

export async function selectBossSettings(page, values) {
  await page.locator('bb-settings-launcher button').click();
  await page.locator('bb-basic-menu [data-key=boss-setting]').click();
  const panel = page.locator('bb-settings');
  await panel.locator('dialog[open]').waitFor();
  const before = await panel.evaluate(n => ({active: n.data.active, saved: n.values}));
  const inputs = await panel.evaluate(n => n.data.fields.map(f => [f.key, f.options.length]));
  for (const [i, [key, count]] of inputs.entries()) {
    if (!Object.hasOwn(values, key)) continue;
    const current = () => panel.evaluate((n, k) => n.values[k], key);
    for (let j = 0; j < count && await current() !== values[key]; j++) {
      await panel.locator('section .next').nth(i).click();
    }
    assert.equal(await current(), values[key], key);
  }
  await panel.locator('header button').click();
  await panel.waitFor({state: 'detached'});
  await page.waitForFunction(() => !document.querySelector('bb-basic-menu'));
  return before;
}

async function selectRole(page,role) {
  await page.locator('bb-settings-launcher button').click();
  await page.locator('bb-basic-menu [data-key=avatar-setting]').click();
  const panel=page.locator('bb-settings');
  await panel.locator('dialog[open]').waitFor();
  for (let i=0;i<settings.fields[0].options.length-1 && await panel.evaluate(n=>n.values.loadout)!==role;i++) {
    await panel.locator('section .next').first().click();
  }
  assert.equal(await panel.evaluate(n=>n.values.loadout),role);
  await panel.locator('header button').click();
  await panel.waitFor({state:'detached'});
  // Closing the dialog precedes the new avatar's scene handoff.
  const idle = ['dragon-knight','dawn-warrior','hero'].includes(role) ? 'stand2' : 'stand1';
  await page.waitForFunction(action=>document.querySelector('ms-avatar,ms-morph')?.getAttribute('action')===action,idle);
}

export async function playArena({role,out,stage,traceName,context},play) {
  await mkdir(out,{recursive:true});
  const server = createGameServer(stage);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch();
  const page = await browser.newPage(context??{viewport:{width:1000,height:700}});
  const errors = [], report = {browser:browser.version(),errors};
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if (m.type()==='error' || /portal failed/.test(m.text())) errors.push(m.text());});
  const screenshot = name=>page.screenshot({path:resolve(out,name+'.png')});
  const arrived = id=>page.waitForFunction(map=>{
    const d = document.querySelector('ms-viewport-frame')?.diagnostics();
    return document.querySelector('ms-scene-view')?._data?.mapId===map &&
      d?.presentation?.state==='ready' && d.transition.phase==='idle' &&
      document.querySelector('ms-avatar,ms-morph')?.dataset.renderState==='ready';
  },id,{timeout:60000});
  const music = key=>page.waitForFunction(key=>{
    const p=document.querySelector('ms-audio[group=bgm]');
    return p?.dataset.track===key && p.music.currentTime>0 && !p.music.paused &&
      p.mixer.audio.state==='running' && p.output.gain.value===1;
  },key,{timeout:6500});
  const move = async target=>{
    for (let n=0;n<5;n++) {
      const dx = target-await page.evaluate(xOfAvatar);
      if (Math.abs(dx)<=17) return;
      const key = dx>0?'ArrowRight':'ArrowLeft';
      await page.keyboard.down(key);
      try {
        await page.waitForFunction(([x,sign])=>sign*(x-Number(document.querySelector('ms-avatar,ms-morph').parentElement.getAttribute('world-x')))<=14,
          [target,Math.sign(dx)],{timeout:5000});
      } catch (error) {
        if (error.name!=='TimeoutError' || n===4) throw error;
      } finally {await page.keyboard.up(key);}
      await page.waitForTimeout(220);
    }
    throw Error('Failed to approach '+target);
  };
  try {
    await page.goto('http://127.0.0.1:'+server.address().port+prefix);
    await arrived(market);
    if (role!=='dragon-knight') {
      await selectRole(page,role);
      await arrived(market);
    }
    return await play({page,report,screenshot,arrived,music,move,errors});
  } finally {
    report.trace=await page.evaluate(name=>window[name],traceName).catch(()=>null);
    await screenshot('last').catch(()=>{});
    await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
