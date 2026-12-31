import assert from 'node:assert/strict';

const cave='230040420',market='910000000';

export async function enterPianus({page,arrived,music}) {
  await page.keyboard.press('ArrowUp',{delay:60});
  await arrived(cave);
  await music('Bgm12/AquaCave');
  const hud=page.locator('bb-altar-status');
  assert.equal(await hud.getAttribute('data-phase'),'waiting');
  return hud;
}

export async function reenterPianusViaMarket({page,arrived,music,move},hud,right) {
  const k=page.keyboard;
  assert.equal(await page.locator('ms-damage-number[visible=true]').count(),0);
  // Reach the rope from the floor. Holding up through dismount cannot activate out00.
  await page.waitForTimeout(550);
  const back=right?'ArrowLeft':'ArrowRight';
  await move(right?150:36);
  await k.down('ArrowUp');
  await k.down(back);
  try {
    await page.waitForFunction(()=>Number(document.querySelector('ms-avatar,ms-morph').parentElement.getAttribute('world-y'))<145,
      null,{timeout:4000});
    await k.up(back);
    await page.waitForFunction(()=>Number(document.querySelector('ms-avatar,ms-morph').parentElement.getAttribute('world-y'))===18,
      null,{timeout:6000});
    await page.waitForTimeout(300);
    assert.equal(await hud.getAttribute('data-phase'),'victory');
  } finally {await k.up(back);await k.up('ArrowUp');}
  await page.waitForTimeout(130);
  await k.press('ArrowUp',{delay:65});
  await arrived(market);
  await music('Bgm00/FloralLife');
  assert.equal(await hud.count(),0);
  assert.equal(await page.locator('ms-mob,bb-core-preload').count(),0);
  await k.press('ArrowUp',{delay:60});
  await arrived(cave);
  assert.equal(await hud.getAttribute('data-phase'),'waiting');
}
