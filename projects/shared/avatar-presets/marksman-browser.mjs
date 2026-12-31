import assert from 'node:assert/strict';
import {chargeBar} from './charge-browser.mjs';
import {resolve} from 'node:path';

// Read the actual CSS rectangle. Both products reuse one 75 x 81 bitmap
// during the expansion, even when the source is a cropped atlas frame.
async function iceZoom(page) {
  const samples = await page.evaluate(async () => {
    const frames = [];
    const until = performance.now()+6000;
    while (performance.now()<until) {
      await new Promise(requestAnimationFrame);
      const node = [...document.querySelectorAll('ms-effect[visible=true]')].find(e =>
        e._data?.clip?.frames[0].resource.key.startsWith('skill/3211003/effect0/'));
      if (!node && frames.length) break;
      if (node?.dataset.renderState!=='ready' || node.getAttribute('frame-index')!=='1') continue;
      const age = Number(node.getAttribute('elapsed-ms'))-200;
      const canvas = node.shadowRoot.querySelector('canvas');
      if (age===frames.at(-1)?.age || canvas.width!==75 || canvas.height!==81) continue;
      const {left,top,width,height,opacity} = canvas.style;
      frames.push({age,flip:node.getAttribute('facing')==='right',alpha:Math.round(Number(opacity)*255),
        rect:[left,top,width,height].map(n=>parseInt(n,10))});
    }
    return frames;
  });
  assert.ok(samples.length>=2,'missing Ice Arrow zoom samples: '+JSON.stringify(samples));
  for (const {age,flip,alpha,rect} of samples) {
    assert.ok(age>=0 && age<200);
    const w = 75+Math.trunc(75*age/200);
    const x = flip ? -41-Math.trunc(44*age/200)+2*Math.trunc(41*w/75)-w : -41-Math.trunc(37*age/200);
    assert.deepEqual(rect,[x,-75-Math.trunc(40*age/200),w,81+Math.trunc(81*age/200)]);
    assert.equal(alpha,212-Math.trunc(148*age/200));
  }
}

// Exercise actual controls, the mounted body and the HUD of each installed game.
// An empty market must still play the ordinary bolt, but no target eruptions.
export async function checkMarksmanButtons(page,pad,pose,output) {
  const effects = (prefix,count=1) => page.waitForFunction(({prefix,count}) =>
    [...document.querySelectorAll('ms-effect[visible=true]')].filter(e =>
      e.dataset.renderState==='ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/'+prefix+'/')
    ).length===count,{prefix,count},{timeout:6000});
  const bird = page.locator('.marksman .bird');
  const meter = phase=>chargeBar(page,'KeyDownBar',phase);
  assert.equal(await page.locator('.marksman .capacity').count(),0);
  const cast = async (button,action,clip)=>{
    await Promise.all([pose(action),effects(clip),pad(button)]);
    await pose('stand2');
  };
  await cast(4,'shoot2','3211004/effect');
  await effects('3211004/special',0);
  await Promise.all([iceZoom(page),cast(5,'shoot2','3211003/ball')]);
  await effects('3211003/effect0',0);
  await cast(3,'alert2','3221005/summon/summoned');
  await effects('3221005/summon/stand');
  await bird.waitFor({state:'visible',timeout:4000});
  await page.keyboard.down('x');
  try {
    await Promise.all([pose('alert'),effects('3221001/prepare'),meter()]);
    await effects('3221001/keydown');
    await meter('full');
    await effects('3221001/ball',0);
    await page.screenshot({path:resolve(output,'marksman-charge.png')});
  } finally {
    await page.keyboard.up('x');
  }
  await Promise.all([pose('shoot2'),effects('3221001/ball')]);
  await meter('hidden');
  await pose('stand2');
  await effects('3221001/ball',0);
  await effects('3221001/keydown',0);
  assert.ok(await bird.isVisible());
  await Promise.all([effects('3221005/summon/die'),pad(3)]);
  await effects('3221005/summon',0);
  await bird.waitFor({state:'hidden',timeout:3000});

  // Loss of control while held cancels X. The later keyup must not shoot.
  await page.keyboard.down('x');
  try {
    await pose('alert');
    await page.evaluate(()=>window.dispatchEvent(new Event('gamepaddisconnected')));
    await pose('stand2');
  } finally {
    await page.keyboard.up('x');
  }
  await meter('hidden');
  await effects('3221001/ball',0);
}
