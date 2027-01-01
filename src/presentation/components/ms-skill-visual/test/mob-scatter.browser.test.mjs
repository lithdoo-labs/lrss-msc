import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {launchChromium} from '../../cms-actor/test/harness.mjs';
import {mobScatterClip} from '../../../projection/mob-scatter.mjs';

test('Mob effects use one mirrored particle canvas and turn a native image around its original pixel',async t=>{
  const browser=await launchChromium();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.addScriptTag({path:fileURLToPath(new URL('../browser/ms-skill-visual.browser.js',import.meta.url))});
  const resource={namespace:'resource.Mob',key:'mob/4230119/attack1/ball/0',contentVersion:'sha256:'+'ab'.repeat(32)};
  const frame={resource,durationMs:100,width:31,height:30,origin:[15,15]};
  const ball={sourceFacing:'left',playback:{mode:'loop'},rotatePeriod:200,frames:[frame]};
  const rain=mobScatterClip({sourceFacing:'left',playback:{mode:'hold'},frames:[frame]},
    {variants:[1],x:105,y:130,fall:400,lt:[10,20],rb:[11,21],delay:1000,start:150,duration:150,count:1,interval:90},7);
  const result=await page.evaluate(async ({ball,rain})=>{
    const source=document.createElement('canvas');
    source.width=31;source.height=30;
    source.getContext('2d').fillRect(15,15,1,1);
    const bitmap=new Image();
    bitmap.src=source.toDataURL();
    await bitmap.decode();
    const effect=document.createElement('ms-effect');
    const canvas=effect.shadowRoot.querySelector('canvas');
    const sample=(clip,facing,age)=>{
      effect.receiveRenderData({clip});
      if (!effect._data) throw Error(effect.getAttribute('data-render-error'));
      effect._owner={resourceKey:()=>0,cache:new Map([[0,{bitmap}]])};
      for(const [name,value] of Object.entries({'world-x':0,'world-y':0,'frame-index':0,
        'elapsed-ms':age,'stack-rank':1,visible:true,facing})) effect.setAttribute(name,String(value));
      effect._draw(effect._selection(),bitmap);
      const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      const pixel=Math.floor(rgba.findIndex((v,i)=>i%4===3&&v!==0)/4);
      return [parseInt(canvas.style.left)+pixel%canvas.width,
        parseInt(canvas.style.top)+Math.floor(pixel/canvas.width),canvas.style.transformOrigin,
        canvas.style.rotate, effect.shadowRoot.querySelectorAll('canvas,img').length,rgba[pixel*4+3]];
    };
    return [sample(ball,'left',50), sample(ball,'right',50),
      sample({...ball,sourceFacing:'right',rotateStartTurns:.5},'right',0),
      sample({...ball,sourceFacing:'right',rotateStartTurns:.5},'right',50),
      sample({...ball,rotateStartTurns:.125},'left',50),
      sample(rain,'left',1150),sample(rain,'left',1190),sample(rain,'right',1190)];
  },{ball,rain});
  const [{driftY,travelMs,alpha}]=rain.particles.sprites;
  assert.deepEqual([driftY,travelMs,alpha],[144,265,165]);
  // 40 ms into a 265 ms displacement yields (-15,21), around the cast origin.
  assert.deepEqual(result,[[0,0,'15px 15px','-0.25turn',1,255],[-1,0,'16px 15px','0.25turn',1,255],
    [0,0,'15px 15px','0.5turn',1,255],[0,0,'15px 15px','0.75turn',1,255],[0,0,'15px 15px','-0.125turn',1,255],
    [10,20,'','',1,165],[-5,41,'','',1,165],[4,41,'','',1,165]]);
});
