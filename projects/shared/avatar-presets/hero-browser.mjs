import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

export async function checkHeroButtons(page, tag) {
  const launcher = page.locator(tag+'-settings-launcher');
  const buff = launcher.locator('.buff');
  const timer = launcher.locator('.stance');
  const pose = name=>page.waitForFunction(name=>{
    const avatar = document.querySelector('ms-world-item > ms-avatar');
    return avatar?.getAttribute('data-render-state')==='ready' &&
      new RegExp('^('+name+')$').test(avatar.getAttribute('action'));
  }, name, {timeout:10000});
  const idle = ()=>pose('stand2');
  const tap = key=>page.keyboard.press(key,{delay:60});
  const melee = 'swingT[123]|stabO[12]';
  const swing = async key=>{await tap(key); await pose(melee); await idle();};
  const active = async name=>{
    await launcher.locator('.buff[aria-label="'+name+'"]').waitFor({state:'visible',timeout:6000});
    assert.equal(await buff.evaluate(el=>el.style.getPropertyValue('--elapsed')),'0%');
  };
  await idle();
  assert.equal(await buff.isVisible(),false);
  await swing('q');
  await swing('e');
  await page.keyboard.down('x');
  try {
    await pose('alert2');
    await idle();
    await active('终极斧');
  } finally { await page.keyboard.up('x'); }
  await swing('e');
  await tap('x');
  await buff.waitFor({state:'hidden'});
  await tap('x');
  await active('终极斧');
  await idle();
  await page.keyboard.down('v');
  try {
    await pose('alert4');
    await idle();
    await active('斗气集中 0 / 10');
  } finally { await page.keyboard.up('v'); }
  // Zero orbs enable both alternate swings, but cannot purchase Stance.
  await tap('x');
  await swing('q');
  await swing('e');
  await active('斗气集中 0 / 10');
  assert.equal(await timer.isVisible(),false);
  await tap('v');
  await buff.waitFor({state:'hidden'});
  await idle();
  const viewport=page.viewportSize();
  await page.setViewportSize({width:360,height:640});
  await launcher.locator('button').click();
  if (tag==='bb') await page.locator('bb-basic-menu [data-key=avatar-setting]').click();
  const panel=page.locator(tag+'-settings');
  await panel.locator('dialog[open]').waitFor();
  const hint=panel.locator('.jump-hint');
  await hint.waitFor({state:'visible'});
  assert.match(await hint.textContent(),/进阶斗气.*每球 5 秒/);
  assert.ok(await hint.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await panel.locator('ms-avatar[data-render-state=ready]').waitFor({state:'attached'});
  await page.screenshot({path:fileURLToPath(new URL('../../../.work/'+tag+'-hero-mobile.png',import.meta.url))});
  await panel.locator('header button').click();
  await panel.waitFor({state:'detached'});
  await page.setViewportSize(viewport);
  await idle();
  assert.equal(await page.locator('[data-render-state=invalid],[data-render-state=error]').count(),0);
  return {tap,idle,active,buff,timer,pose,melee};
}
