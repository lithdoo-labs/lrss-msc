import assert from 'node:assert/strict';
import {resolve} from 'node:path';

// Both products run these checks in the market, using the installed artwork.
export async function checkBishopButtons(page, button, pose, output) {
  // Several roles share stand1. Wait until the new map simulation is ticking.
  const previous = await page.locator('ms-world-item > ms-avatar').getAttribute('elapsed-ms');
  await page.waitForFunction(last=>document.querySelector('ms-avatar')?.getAttribute('elapsed-ms')!==last,
    previous,{timeout:5000});
  const visible = (path,frame=0) => page.waitForFunction(({prefix,frame}) =>
    [...document.querySelectorAll('ms-effect[visible=true]')].some(host =>
      host.dataset.renderState === 'ready' && host._data?.clip?.frames[0].resource.key.startsWith(prefix) &&
      Number(host.getAttribute('frame-index'))>=frame), {prefix:'skill/'+path+'/',frame}, {timeout:4500});
  const cast = async (press, action, path, name) => {
    await Promise.all([pose(action),visible(path,name==='heal' ? 4 : 0),press()]);
    if (name) await page.screenshot({path:resolve(output,'bishop-'+name+'.png')});
    await pose('stand1');
  };
  await cast(()=>button(4),'shoot1','2301005/ball','holy-arrow');
  await cast(()=>button(5),'alert2','2301002/effect','heal');
  // Gate 1 at x=520 is only 70 px from the market step at x=450.
  // Walk toward the longer flat stretch while waiting for the dragon to follow.
  const direction = await page.evaluate(() =>
    Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) > 710 ? 'ArrowLeft' : 'ArrowRight');
  const reverse = direction==='ArrowLeft'?'ArrowRight':'ArrowLeft';
  // When already within a single follow step the dragon can hover. A turn
  // moves its destination across the player, guaranteeing a visible flight.
  const facing = reverse==='ArrowLeft'?'left':'right';
  if (await page.locator('ms-world-item > ms-avatar').getAttribute('facing')!==facing) {
    await page.keyboard.down(reverse);
    try {
      await page.waitForFunction(f=>document.querySelector('ms-avatar')?.getAttribute('facing')===f,
        facing,{timeout:3000});
    } finally {
      await page.keyboard.up(reverse);
    }
    await pose('stand1');
  }
  await cast(()=>button(3),'alert2','2321003/summon/summoned');
  await visible('2321003/summon/stand');
  const move = async (arrow,withDragon)=>{
    const x = () => page.evaluate(()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')));
    await page.keyboard.down(arrow);
    try {
      await pose('walk1');
      if (withDragon) await visible('2321003/summon/fly');
      const before = await x();
      await Promise.all([visible('Teleport'),withDragon ? button(1) : page.keyboard.press('x',{delay:50})])
        .catch(async error=>{
          const pose = await page.locator('ms-world-item > ms-avatar').getAttribute('action');
          throw new Error(`Teleport ${arrow} from ${before} ended at ${await x()} in ${pose}`,{cause:error});
        });
      assert.ok((await x()-before)*(arrow==='ArrowLeft' ? -1 : 1)>125);
    } finally {
      await page.keyboard.up(arrow);
    }
    await pose('stand1');
  };
  await move(direction,true);
  await cast(()=>page.keyboard.press('q',{delay:55}),'shoot1','2321007/ball','angel-ray');
  await page.keyboard.down('e');
  try {
    await pose('magic2');
    await visible('2311004/effect',4);
    await page.screenshot({path:resolve(output,'bishop-shining-ray.png')});
    await page.keyboard.press('v',{delay:55});
    await visible('2321003/summon/die');
    await pose('stand1');
    await page.waitForFunction(()=>![...document.querySelectorAll('ms-effect[visible=true]')].some(host =>
      host._data?.clip?.frames[0].resource.key.startsWith('skill/2321003/summon/')), null, {timeout:3000});
    // A held E must not automatically switch from Shining Ray to Heal.
    await page.waitForFunction(()=>Number(document.querySelector('ms-avatar')?.getAttribute('elapsed-ms'))>=120,
      null,{timeout:3000});
    assert.equal(await page.locator('ms-world-item > ms-avatar').getAttribute('action'),'stand1');
  } finally {
    await page.keyboard.up('e');
  }
  await cast(()=>button(5),'alert2','2301002/effect');
  // Exercise the same teleport without the dragon and return to the market floor.
  await move(reverse,false);
}
