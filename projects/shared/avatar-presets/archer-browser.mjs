import {resolve} from 'node:path';

// The market has no targets. Rain has a cast effect, but no falling arrows.
export async function checkArcherButtons(page,pad,pose,output) {
  const effects = (prefix,count=1) => page.waitForFunction(({prefix,count})=>
    [...document.querySelectorAll('ms-effect[visible=true]')].filter(e=>
      e.dataset.renderState==='ready' && e._data?.clip?.frames[0].resource.key.startsWith('skill/'+prefix+'/')
    ).length===count,{prefix,count},{timeout:4500});
  await pad(4);
  await pose('shoot1');
  await effects('3111004/effect');
  await pose('stand1');
  await effects('3111004/special',0);
  await pad(5);
  await pose('shoot1');
  await effects('3111006/ball',4);
  await pose('stand1');
  await pad(3);
  await pose('shoot1');
  await effects('3121003/ball');
  await pose('stand1');
  await page.keyboard.down('x');
  try {
    await pose('shoot1');
    await effects('3121004/prepare');
    await effects('3121004/keydown');
    await effects('3121004/ball',5);
    await effects('3121004/prepare',0);
    await page.screenshot({path:resolve(output,'archer-hurricane.png')});
  } finally {
    await page.keyboard.up('x');
  }
  await effects('3121004/keydownend');
  await pose('stand1');
  await effects('3121004/ball',0);
  await effects('3121004/keydownend',0);
}
