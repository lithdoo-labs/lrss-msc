/** Keyboard-only portal checks. Read the presented actor position for feedback,
 * and let normal collision, jump, up-edge and transition handling do the work. */
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {playerInPortalTriggerBox} from '../../../../src/simulation/map/portal.mjs';

export const routes={
  market:[
    ['211000100',-390,94,'910000000'],
  ],
  dock:[
    ['120010000',513,122,'120000000'],
  ],
  subway:[
    ['103000000',652,425,'103000100'],
    ['103000100',197,186,'103000101'],
    ['103000101',3120,155,'103000102'],
    ['103000102',1034,1054,'103000200'],
    ['103000200',3096,158,'103000201'],
  ],
};

export async function walkPortals(name,{ev,key,ready,events}) {
  const state=()=>ev(`(()=>{
    const a=document.querySelector('ms-world-item>ms-avatar,ms-world-item>ms-morph');
    const p=a?.parentElement;
    return {id:document.querySelector('ms-scene-view')?._data?.mapId,
      worldX:Number(p?.getAttribute('world-x')),worldY:Number(p?.getAttribute('world-y')),
      action:a?.getAttribute('action'),count:document.getElementsByTagName('ms-mob').length,
      failure:window.__loomrealmPwa?.failure};
  })()`);
  async function hold(code,work){
    await key(code,true);
    try{await work()}finally{await key(code,false)}
  }
  const press=(code,ms)=>hold(code,()=>wait(ms));
  for(const [id,x,y,target] of routes[name]){
    const start=Date.now(),event={id,x,y,target,start,samples:[]};
    events.push(event);
    let avatar;
    const sample=async()=>{
      avatar=await state();
      event.samples.push({at:Date.now()-start,...avatar});
      assert.ok(!avatar.failure && avatar.id===id && avatar.action,JSON.stringify(avatar));
    };
    await wait(450);
    await sample();
    // The entrance wall at x=-161 blocks the top landing. Descend the
    // steps first. Use the lower platform under x=750 to change lines.
    for(let attempt=0;attempt<15 && !playerInPortalTriggerBox(avatar,{x,y});attempt++){
      const [wayX,wayY]=id==='103000100' && avatar.worldY<100 ? [-212,187] :
        id==='103000102' && avatar.worldY<730 ? [750,733] : [x,y];
      const dx=wayX-avatar.worldX,dy=wayY-avatar.worldY;
      if(Math.abs(dx)>18){
        const sign=Math.sign(dx);
        await hold(sign>0?'ArrowRight':'ArrowLeft',async()=>{
          const until=Date.now()+25000;
          let lastMoved=Date.now(),last=avatar.worldX,stuck=0;
          while((wayX-avatar.worldX)*sign>17 && Date.now()<until){
            await wait(48);
            await sample();
            if(Math.abs(avatar.worldX-last)>4){
              lastMoved=Date.now();last=avatar.worldX;stuck=0;
            } else if(Date.now()-lastMoved>620){
              assert.ok(++stuck<=3,'Blocked on approach '+JSON.stringify(avatar));
              await press('KeyZ',120);
              lastMoved=Date.now();
            }
          }
        });
      } else if(dy>50) {
        await hold('ArrowDown',async()=>{await wait(90);await press('KeyZ',145)});
        await wait(500);
      } else if(dy< -50) {
        await press('KeyZ',120);
      }
      await wait(260);
      await sample();
    }
    assert.ok(playerInPortalTriggerBox(avatar,{x,y}),JSON.stringify({id,x,y,avatar}));
    event.atDoor=avatar;
    await press('ArrowUp',115);
    await ready(target);
    await wait(500);
    event.landing=await state();
    assert.equal(event.landing.id,target);
    if(target==='103000201')assert.equal(event.landing.count,120);
    console.log('walk',id,target,event.landing.count);
  }
}
