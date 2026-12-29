import assert from 'node:assert/strict';

export async function checkEmptyMesoExplosion(page) {
  await page.locator('ms-avatar[action=prone2]').waitFor({state:'attached',timeout:4000});
  await page.waitForFunction(() => [...document.querySelectorAll('ms-effect[visible=true]')].some(e =>
    e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/4211006/effect/')),
    null,{timeout:2500});
  // Item blasts would still be visible when the casting pose ends.
  await page.locator('ms-avatar[action=prone2]').waitFor({state:'detached',timeout:4000});
  const hit = await page.evaluate(() => [...document.querySelectorAll('ms-effect[visible=true]')].some(e =>
    e._data?.clip?.frames[0].resource.key.startsWith('skill/4211006/hit/')) ||
    [...document.querySelector('ms-audio[group=skill]').voices.keys()].some(k=>k.includes(':hit4211006:')));
  assert.equal(hit,false);
}

// The market has no monsters. Assaulter must not move the player there.
export async function checkBanditButtons(page, pad, pose) {
  const position = () => page.evaluate(() => document.querySelector('ms-avatar').parentElement.getAttribute('world-x'));
  const opacity = value => page.waitForFunction(v =>
    Number(document.querySelector('ms-avatar')?.getAttribute('opacity')) === v, value, {timeout:4000});
  // A previous role's jump can leave residual motion after the standing pose.
  // Sample the empty-market baseline only once live ticks advance at rest.
  await page.waitForFunction(async () => {
    const actor = document.querySelector('ms-avatar'), host = actor.parentElement;
    const x = host.getAttribute('world-x'), time = actor.getAttribute('elapsed-ms');
    await new Promise(resolve => setTimeout(resolve,160));
    return actor.getAttribute('elapsed-ms') !== time && host.getAttribute('world-x') === x;
  },null,{timeout:5000});
  const x = await position();
  await pad(4);
  await pad(3);
  await pose('alert4');
  const status = page.locator('wt-settings-launcher .buff,bb-settings-launcher .buff');
  await status.waitFor({state:'visible'});
  await pose('stand1');
  await page.keyboard.press('v',{delay:45});
  await status.waitFor({state:'hidden'});
  await checkEmptyMesoExplosion(page);
  assert.equal(await position(),x);
  await pad(5);
  await pose('savage');
  await page.waitForFunction(() => [...document.querySelectorAll('ms-effect[visible=true]')].some(e =>
    e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/4201005/effect/')),
    null,{timeout:2500});
  await pose('stand1');
  await pad(1);
  await opacity(128);
  await pose('stand1');
  await page.keyboard.down('e');
  try {
    await page.waitForTimeout(150);
    await opacity(128);
    await page.keyboard.press('x',{delay:45});
    await opacity(255);
    await page.waitForTimeout(120);
    assert.equal(await page.locator('ms-avatar').getAttribute('action'),'stand1');
  } finally { await page.keyboard.up('e'); }
  await page.keyboard.press('e',{delay:45});
  await pose('savage');
  await pose('stand1');
  const start = Number(await position());
  await pad(0);
  await pose('jump');
  await page.keyboard.press('z',{delay:45});
  await page.waitForFunction(x => {
    const effect = [...document.querySelectorAll('ms-effect[visible=true]')].find(e =>
      e._data?.clip?.frames[0].resource.key.startsWith('skill/4111006/effect/'));
    const avatar = document.querySelector('ms-avatar');
    return effect?.dataset.renderState === 'ready' && Math.abs(Number(effect.getAttribute('world-x')) - x) <= 1 &&
      Math.abs(Number(avatar.parentElement.getAttribute('world-x')) - x) > 20;
  },start,{timeout:3000});
  await pose('stand1');
}
