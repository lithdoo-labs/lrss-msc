import assert from 'node:assert/strict';

// The market is empty. Both attacks still animate and launch without any victim.
export async function checkNightLordButtons(page, pad, pose, openingPose = 'swingO1') {
  await pad(4);
  await pose(openingPose);
  const balls = (id,count) => page.waitForFunction(({id,count}) =>
    [...document.querySelectorAll('ms-effect[visible=true]')].filter(e =>
      e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/'+id+'/ball/')
    ).length === count, {id,count}, {timeout:4000});
  await balls('4121007',3);
  await pose('stand1');
  await pad(5);
  await pose('avenger');
  await balls('4111005',1);
  await pose('stand1');
  await pad(3);
  await pose('alert');
  const status = page.locator('wt-settings-launcher .buff,bb-settings-launcher .buff');
  await status.waitFor({state:'visible'});
  assert.equal(await status.getAttribute('aria-label'),'影分身');
  assert.equal(await status.locator('span').textContent(),'影');
  const partner = (opacity, frame) => page.waitForFunction(({opacity,frame})=>{
    const body = document.querySelector('ms-avatar');
    const layers = [...document.querySelectorAll('ms-effect[visible=true]')].filter(e=>
      e._data?.clip?.frames[0].resource.key.startsWith('skill/4111002/special/'));
    const e = layers[0];
    return layers.length===1 && e.dataset.renderState==='ready' && e.getAttribute('opacity')===opacity &&
      e.getAttribute('facing')===body.getAttribute('facing') && (frame===null ||
        Number(e.getAttribute('frame-index')) === frame + Number(body.getAttribute('frame-index')));
  },{opacity,frame},{timeout:3500});
  await partner('255',0);
  await pose('stand1');
  await pad(5);
  await pose('avenger');
  await partner('255',3);
  await balls('4111005',2);
  await pose('stand1');
  await page.keyboard.press('q',{delay:45});
  // A volley lasts longer than its body. Only the sixth trajectory crosses the feet by 18 px.
  await page.waitForFunction(()=>[...document.querySelectorAll('ms-effect[visible=true]')].some(e =>
    e._data?.clip?.frames[0].resource.key.startsWith('skill/4121007/ball/') &&
    Number(e.getAttribute('world-y')) > Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-y'))+18
  ),null,{timeout:3500});
  await pose('stand1');
  await pad(1);
  const opacity = value => page.waitForFunction(v =>
    Number(document.querySelector('ms-avatar')?.getAttribute('opacity')) === v, value, {timeout:4000});
  await opacity(128);
  await partner('128',null);
  await pose('stand1');
  await page.keyboard.press('x',{delay:45});
  await opacity(255);
  await partner('255',null);
  const direction = await page.evaluate(()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')) > 500 ? 'ArrowLeft' : 'ArrowRight');
  await page.keyboard.down(direction);
  await pad(0);
  await pose('jump');
  await page.keyboard.press('z',{delay:45});
  await page.waitForFunction(() => [...document.querySelectorAll('ms-effect[visible=true]')].some(e =>
    e.dataset.renderState === 'ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/4111006/effect/')),
    null,{timeout:3000});
  await page.keyboard.up(direction);
  await pose('stand1');
  const dismissed = async () => {
    await status.waitFor({state:'hidden',timeout:3000});
    await page.waitForFunction(() => ![...document.querySelectorAll('ms-effect[visible=true]')].some(e =>
      e._data?.clip?.frames[0].resource.key.startsWith('skill/4111002/special/')),null,{timeout:3000});
  };
  await page.keyboard.press('v',{delay:65});
  await dismissed();
  await page.keyboard.down('v');
  await pose('alert');
  await pose('stand1');
  await page.keyboard.down('v'); // Key repeat must not switch the partner off.
  await page.keyboard.up('v');
  await partner('255',null);
  assert.equal(await status.isVisible(),true);
  await pad(3);
  await dismissed();
}
