// #01. Isolate a single attack per stage. No game launch and no audible playback.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchChromium} from '../../../../src/presentation/components/cms-actor/test/harness.mjs';
import {createMapHost} from '../../../../projects/boss-battle/systems/boss-map/runtime.mjs';
import {createMonster} from '../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs';
import {finishMonsterEffects} from '../../../../projects/boss-battle/systems/boss-map/boss/monster-effects.mjs';
import {buildArrivalMovementState} from '../../../../src/simulation/map/portal.mjs';

const {content}=JSON.parse(await readFile(process.argv[2],'utf8'));
const get=(namespace,key)=>content.find(e=>e.namespace===namespace&&e.key===key);
const altar=JSON.parse(Buffer.from(get('struct.BossBattleField','map280030000').body,'base64'));
const {slots,templates,event}=altar.boss;
const viewport={width:1000,height:700};
const browser=await launchChromium();
try {
  const page=await browser.newPage();
  const script=get('resource.Presentation','ms-skill-visual/ms-skill-visual.browser.js');
  await page.addScriptTag({content:Buffer.from(script.body,'base64').toString('utf8')});
  for(const id of ['8800000','8800001','8800002']) {
    const host=createMapHost(altar,buildArrivalMovementState({x:-399,y:-211},altar.footholdCollisionPlan,
      {mapEnvironment:altar.mapEnvironment,facing:'right'}));
    try {
      const mobs=slots.map(s=>createMonster(s,templates[s.templateId],0,event));
      const m=mobs.find(m=>m.templateId===id),t=templates[id],slot=slots[mobs.indexOf(m)];
      Object.assign(m,{hp:t.info.maxHP,mp:t.info.maxMP,hidden:false,locked:false,action:t.idle,readyAt:0,planned:'attack1'});
      Object.assign(host.state.boss,{time:5000,seed:123456,phase:'core',stage:1+Number(id.slice(-1)),mobs,visuals:[],ailments:[]});
      const input={ticks:1,viewport,readyAction:m.key+':attack1:1'};
      const sounds=[], emit=e=>sounds.push([host.state.boss.time-5020,e.data.clip]);
      assert.throws(()=>host.publish(input,()=>{throw Error('failed cast publication');},emit),/failed cast/);
      assert.deepEqual(sounds,[]);
      const offset=id==='8800000'?800:0;
      const frames=[];
      for(let age=0;age<=offset+1520;age+=20) {
        const {root,boss}=host.publish(input,()=>{},emit);
        const main=root.children.find(n=>n.key===slot.effects['attack1:effect']);
        const extra=root.children.filter(n=>n.key.startsWith('tail:encounter:fx:ornament:'));
        const at=age-offset;
        assert.equal(boss.hits,Number(at>=1320));
        assert.equal(extra.length,Number(at>=910 && at<1510));
        if(!extra.length)continue;
        const node=extra[0];
        assert.equal(node.attrs['frame-index'],at<1310?'1':'2');
        if([1100,1300,1320,1500].includes(at)) {
          assert.equal(main.attrs.visible,'true');
          assert.ok(+node.attrs['stack-rank']>+main.attrs['stack-rank']);
          for (const {data,attrs} of [main,node]) {
            const ref=data.clip.frames[+attrs['frame-index']].resource;
            frames.push({at,attrs,data,body:get(ref.namespace,ref.key).body});
          }
        }
        if(at===1320) {
          const cleared={...boss,phase:'victory'};
          finishMonsterEffects(cleared);
          assert.deepEqual(cleared.ornaments,[]);
          assert.equal(boss.ornaments.length,1);
        }
      }
      assert.deepEqual(sounds,[[0,'Attack1'],[offset+1320,'CharDam1']]);
      const clips=sounds.map(([,name])=>get(t.sounds[name].namespace,t.sounds[name].key).body);
      const result=await page.evaluate(async ({frames,clips})=>{
        const bytes=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
        const context=new OfflineAudioContext(2,1,44100);
        const audio=[];
        for(const clip of clips) {
          const data=await context.decodeAudioData(bytes(clip).buffer);
          if (!data.getChannelData(0).some(x=>Math.abs(x)>0.001))throw Error('silent audio');
          audio.push(data.length);
        }
        const traces=[];
        for(const {attrs,data,body} of frames) {
          const bitmap=await createImageBitmap(new Blob([bytes(body)],{type:'image/png'}));
          const effect=document.createElement('ms-effect');
          effect.receiveRenderData(data);
          for(const [k,v] of Object.entries(attrs))effect.setAttribute(k,v);
          document.body.append(effect);
          const selection=effect._selection();
          effect._draw(selection,bitmap);
          const canvas=effect.shadowRoot.querySelector('canvas');
          const rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
          const painted=rgba.some((v,i)=>i%4===3 && v>20);
          const css=getComputedStyle(effect);
          traces.push([Math.round(+canvas.style.opacity*255),Math.round((css.scale==='none'?1:+css.scale)*100),painted]);
          effect.remove();
          if(canvas.width||canvas.height)throw Error('surface survived disconnect');
          bitmap.close();
        }
        return {traces,audio};
      },{frames,clips});
      const extras=result.traces.filter((_,i)=>i%2);
      assert.deepEqual(extras,[[121,100,true],[249,100,true],[205,115,true],[71,385,true]]);
      assert.ok(result.traces.filter((_,i)=>!(i%2)).every(t=>t[2]));
      console.log(id,{sounds,audioFrames:result.audio,extras});
    } finally {host.close();}
  }
} finally {await browser.close();}
