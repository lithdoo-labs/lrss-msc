import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareReferenceSkills } from '../scripts/m86/prepare-reference-skills.mjs';
import { createSkillSession, createSkillSessionOwner, stepReferenceEncounter } from '../scripts/m86/reference-skills.mjs';
import { validateMobData } from '../../../src/presentation/components/ms-mob/src/validate.mjs';
import { validateEffectData, validateMorphData } from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import { validateSkillResources } from '../../../src/presentation/components/ms-skill-visual/src/skill-resource-cache.mjs';
import { damageNumberWorldOrderKey } from '../../../src/content/map/world-order.mjs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { readFile,mkdir } from 'node:fs/promises';
import { startFieldServer } from '../../../src/presentation/components/ms-field/test/harness.mjs';
import { buildCanonicalAdventureAvatarContent } from '../scripts/pwa/read-adventure-fsdb.mjs';
import { projectAvatarFromPlan } from '../../../src/presentation/components/ms-avatar/src/plan-projection.mjs';
import { buildBodyVisualPlan } from '../systems/adventure-map/presentation/combat/body-visual-plan.mjs';
import { contentVersionOf } from '../../../src/content/identity/hash.mjs';
import { buildCanonicalAdventureSkillContent } from '../scripts/pwa/read-adventure-skill-content.mjs';
import { buildSkillPresentationPlan, morphRenderNode } from '../systems/adventure-map/presentation/combat/skill-presentation.mjs';

const candidate = process.env.M86_COMPLETE_CANDIDATE;
const real = {skip:!candidate && 'requires a verified complete DR-02 candidate'};
const prepared = candidate && await prepareReferenceSkills(candidate);
const maps = prepared?.maps, project = prepared?.projectRender;
const avatarContent = prepared && await buildCanonicalAdventureAvatarContent();
const avatar = prepared && projectAvatarFromPlan(avatarContent.plan,{expressionPlans:avatarContent.feedbackPlans});
const visualPlan = avatar && buildBodyVisualPlan(avatar);
function sceneInput(x,y) {
  return { player:{worldX:x,worldY:y,layer:4,zM:0,controllerFlag:false,visualPlan,
    action:avatar.attrs.action,frameIndex:0,expression:'default'},
    otherDynamics:[{key:'number',orderKey:damageNumberWorldOrderKey({sceneEpoch:0,eventId:'0:1'})}] };
}
function options(p) {
  return {token:'render',rect:{left:p.worldX-2,right:p.worldX+2,top:p.worldY-4,bottom:p.worldY}};
}
test('all 122 map plans admit their idle bodies; all 15 skill bindings retain source frame, contact and aliased pixels',real,()=>{
  const seen=new Set();
  let idle=0;
  for(const map of maps.values()) {
    const base=createSkillSession(map,options({worldX:0,worldY:0})), view=sceneInput(0,0);
    idle+=project(base,view).nodes.length;
    for(const p of map.placements) {
      const template=map.templates.find(t=>t.templateId===p.templateId);
      for(const [i,b] of template.skillBindings.entries()) {
        const key=p.templateId+'/'+i;
        if(seen.has(key)) continue;
        seen.add(key);
        const room=structuredClone(base.rooms[map.mapId]), a=room.actors[p.placementId];
        a.cast={bindingIndex:i,facing:'right',start:0};
        room.age=b.bodyDurationMs;
        const result=project({...base,rooms:{[map.mapId]:room}},view);
        const body=result.nodes.find(n=>n.key.endsWith(':'+p.placementId)).children[0];
        assert.equal(body.attrs.action,b.action);
        const last=b.clips.body.frames.at(-1);
        assert.equal(body.attrs['elapsed-ms'],String(b.bodyDurationMs-1));
        assert.deepEqual(body.data.actions[b.action].frames.at(-1).resource,last.resource);
        assert.deepEqual(result.contactFrames[p.placementId],{...last.contactFrame,facing:'right',eligible:template.contact.eligible});
        const bad=structuredClone(body.data); bad.actions[b.action].frames[0].resource.contentVersion='sha256:'+'a'.repeat(64);
        assert.throws(()=>validateMobData(bad)); delete body.data.skillTemplate;
        assert.throws(()=>validateMobData(body.data));
      }
    }
  }
  assert.equal(idle,2133);assert.equal(seen.size,15);
});

function simulate(template, target, {seed=1, projectTicks=false}={}) {
  const map=[...maps.values()].find(m=>m.placements.some(p=>p.templateId===template));
  const p=map.placements.find(p=>p.templateId===template), view=sceneInput(p.worldX,p.worldY);
  const owner=createSkillSessionOwner(maps,map,{...options(p),seed,...(projectTicks&&{projectRender:project})});
  function tick(input={}) {
    const ticket=owner.prepare([{...input,render:view}]);owner.commit(ticket);return ticket.ticks[0];
  }
  for(let i=0;i<1600;i++){
    const row=tick(i%100===0?{positiveHit:p.placementId}:{});
    if(target(owner.state,row)) return {map,p,view,owner,tick,row};
  }
  assert.fail('scenario never reached target '+template);
}

test('carried seal uses current visual top, survives source retirement, and rejects an invalid private render candidate',real,()=>{
  const s=simulate('3000002',state=>state.session.slots.seal);
  const projectSlot=(state,view)=>project(state,view).nodes.find(n=>n.key.includes(':player:slot:'));
  const slot=projectSlot(s.owner.state,s.view), player=s.view.player;
  assert.equal(+slot.attrs['world-x'],player.worldX-16);
  assert.equal(+slot.attrs['world-y'],player.worldY+visualPlan.expressions.default[player.action][0][0].top);
  assert.equal(slot.attrs.facing,'left');
  s.tick({retire:[s.p.placementId]});
  assert.equal(projectSlot(s.owner.state,s.view).key,slot.key);
  const rect=s.owner.state.rect;
  s.tick({rect:null});
  assert.equal(projectSlot(s.owner.state,s.view),undefined);
  s.tick({rect});const rebuilt=projectSlot(s.owner.state,s.view);
  assert.notEqual(rebuilt.key,slot.key);assert.equal(rebuilt.attrs['elapsed-ms'],'60');
  const next=maps.get('200000000');
  s.tick({acceptedTravel:{mapId:next.mapId,point:{x:15,y:40,sourceIndex:0}}});
  const carried=projectSlot(s.owner.state,sceneInput(15,30));
  assert.notEqual(carried.key,rebuilt.key); assert.equal(carried.attrs['elapsed-ms'],'80');
  const frame=carried.data.clip.frames[0];
  assert.ok(next.preparedImages.some(r=>r.key===frame.resource.key && r.contentVersion===frame.resource.contentVersion));
  for(const change of [{key:'mobSkill/125/1/affected/0'},{contentVersion:'sha256:'+'f'.repeat(64)}]){
    const bad={...frame,resource:{...frame.resource,...change}};
    assert.throws(()=>validateEffectData({clip:{...carried.data.clip,frames:[bad]}}));
    assert.throws(()=>validateSkillResources({resources:[{resource:bad.resource,width:bad.width,height:bad.height}]}));
  }
  assert.throws(()=>validateMorphData({actions:{stand:carried.data.clip}}));
  const guarded=createSkillSessionOwner(maps,s.map,{...options(s.p),projectRender:project});
  const prior=guarded.state;
  assert.throws(()=>guarded.prepare([{positiveHit:s.p.placementId,render:s.view},{render:{}}]));
  assert.equal(guarded.state,prior);
  const valid=guarded.prepare([{positiveHit:s.p.placementId,render:s.view}]);
  guarded.commit(valid); assert.ok(valid.ticks[0].render.nodes.some(n=>n.tag==='ms-effect'));
});

test('three carried slots keep independent phases and owner ranks below numbers; mist alpha follows its own two-frame variant',real,()=>{
  const plan=maps.get('200000000'),state=createSkillSession(plan,options({worldX:0,worldY:0})),view=sceneInput(0,0);
  const slots={}, ids=['120/1','123/8','126/2'];
  for(const [i,family] of ['seal','stun','slow'].entries()) {
    const binding=prepared.skillPlan.templates.flatMap(t=>t.bindings).find(b=>b.skillId+'/'+b.level===ids[i]);
    const frames=binding.clips.affected.frames;
    slots[family]={key:ids[i],family,sequence:i+1,elapsedMs:frames.reduce((v,f)=>v+f.durationMs,0)+frames[0].durationMs};
  }
  const both=project({...state,session:{...state.session,slots}},view);
  const effects=both.nodes.filter(n=>n.tag==='ms-effect');
  assert.deepEqual(effects.map(n=>+n.attrs['world-x']),[-16,0,16]);
  assert.ok(effects.every(n=>n.attrs['frame-index']==='1' && +n.attrs['stack-rank']>+both.rankPlan.ranks['player:adventure']
    && +n.attrs['stack-rank']<+both.rankPlan.ranks.number));
  const s=simulate('8141300',state=>state.rooms[state.mapId].areas.length);
  const tile=()=>project(s.owner.state,s.view).nodes.find(n=>n.key.includes(':area:'));
  const start=tile();assert.equal(start.attrs.opacity,'128');
  s.tick();assert.equal(tile().key,start.key);assert.ok(+tile().attrs.opacity>128);
});

test('Chromium classic components draw the prepared PNGs and share leases across cold, hot, failed and retired scenes',
  {...real,timeout:120000},async t=>{
  const seal=simulate('3000002',state=>state.session.slots.seal);
  const mist=simulate('8141300',state=>state.rooms[state.mapId].areas.length);
  const summon=simulate('8220001',(_,row)=>row.events.some(e=>e.kind==='summoned'));
  const immune=simulate('8140555',state=>Object.values(state.rooms[state.mapId].actors).some(a=>a.immunity));
  const ban=simulate('6090001',state=>state.arrival);
  const stun=simulate('3000001',state=>state.session.slots.stun), slow=simulate('5100005',state=>state.session.slots.slow);
  slow.tick({morph:true});
  assert.ok(slow.owner.state.morph);
  const {entries}=await buildCanonicalAdventureSkillContent();
  const rows=(ns,key)=>entries.find(e=>e.namespace===ns && e.key===key).bytes.toString('utf8').trim().split(/\r?\n/u).map(line=>JSON.parse(line));
  const skillAssets=new Map(entries.filter(e=>e.kind==='resource' && e.namespace==='resource.Skill').map(e=>[e.key,e.bytes]));
  const {morph}=buildSkillPresentationPlan({morphFrames:rows('group.skill.MorphFrame','morph.1001'),
    effectFrames:Object.fromEntries(['5121004','5121005'].map(id=>[id,rows('group.skill.VisualFrame','skill.'+id)])),
    contentVersionFor:key=>contentVersionOf(skillAssets.get(key))});
  const smallest=Object.entries(morph.actions).flatMap(([action,c])=>c.frames.map((f,i)=>({action,i,f})))
    .sort((a,b)=>a.f.height-b.f.height)[0];
  const morphBody=morphRenderNode({key:'morph:0',sceneEpoch:0,action:smallest.action,facing:'left',
    timing:{'frame-index':String(smallest.i),'elapsed-ms':'0'},actions:morph.actions});
  slow.view={...slow.view,player:{...slow.view.player,visualPlan:buildBodyVisualPlan(morphBody),action:smallest.action,frameIndex:smallest.i}};
  const dispel=simulate('8150100',(_,row)=>row.events.some(e=>e.kind==='dispel'));
  const carried={owner:stepReferenceEncounter(maps,seal.owner.state,{acceptedTravel:{mapId:'200000000',point:{x:0,y:100,sourceIndex:0}}})};
  const scenes=[seal,mist,summon,immune,ban,stun,slow,dispel,carried];
  const images={}, plans={};
  for(const s of scenes){
    const map=maps.get(s.owner.state.mapId);
    plans[map.mapId]={formatVersion:map.formatVersion,skillPolicyId:map.skillPolicyId,compatibilityStamp:map.compatibilityStamp,
      preparedImages:map.preparedImages};
    const imagePlan=prepared.prepareMapImages(map.mapId);
    for(const r of map.preparedImages) images[r.key]={namespace:r.namespace,version:r.contentVersion,bytes:imagePlan.resolve(r).bytes.toString('base64')};
  }
  for(const e of avatarContent.entries.filter(e=>e.kind==='resource')){
    images[e.key]={namespace:e.namespace,version:contentVersionOf(e.bytes),bytes:e.bytes.toString('base64')};
  }
  for(const c of Object.values(morph.actions))for(const f of c.frames){
    const r=f.resource;images[r.key]={namespace:r.namespace,version:r.contentVersion,bytes:skillAssets.get(r.key).toString('base64')};
  }
  const server=await startFieldServer({index:new Map(),scriptBytes:new Uint8Array()});t.after(()=>server.close());
  const {chromium}=createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json',import.meta.url))('playwright');
  const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:800,height:600}}), errors=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto(server.origin);
  for(const name of ['ms-field','ms-skill-visual','ms-mob','ms-viewport']){
    await page.addScriptTag({content:await readFile(new URL('../../../src/presentation/components/'+name+'/browser/'+name+'.browser.js',import.meta.url),'utf8')});
  }
  const bundle=await build({entryPoints:['scripts/m86/skill-scene-resources.mjs'],bundle:true,format:'iife',globalName:'M86',write:false});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(async ({images,plans,avatar,morphBody})=>{
    const {WebProjector}=await import('/packages/renderer/dist/internal/web-projector.js');
    const reads=[], failures=[], gates=new Map();
    const client={resource:async(_db,ns,key)=>{
      reads.push(key);await gates.get(key)?.promise;
      if(key===window.failKey) throw Error('controlled skill PNG failure');
      const row=images[key]; if(row?.namespace!==ns)throw Error('outside scene closure '+ns+'/'+key);
      return {bytes:Uint8Array.from(atob(row.bytes),c=>c.charCodeAt(0)),mime:'image/png',contentVersion:row.version};
    }};
    const projector=new WebProjector({document,resourceClient:client,reportFailure:e=>failures.push(e.message)});
    const owner=M86.createSkillSceneResources(projector.resources);
    window.probe={owner,reads,failures,plans,
      hold(key){let done;const promise=new Promise(r=>done=r);gates.set(key,{promise,done});},
      release(key){gates.get(key).done();gates.delete(key);},
      prepare(id){return owner.prepare(plans[id]);},
      teardown(){projector.teardown();owner.close();},
      paint({scene,player,morphed}){
        const body=morphed?morphBody:avatar;
        const presentation={sceneEpoch:scene.sceneEpoch,bodyKey:(morphed?'morph:':'avatar:')+scene.sceneEpoch};
        const playerNode={key:'player:adventure',tag:'ms-world-item',attrs:{'world-x':String(player.worldX),'world-y':String(player.worldY),
          'stack-rank':scene.rankPlan.ranks['player:adventure'],visible:'true'},data:{actorVisualId:'player:adventure',anchor:'feet',presentation},
          children:[{...body,key:presentation.bodyKey,data:{...body.data,presentation}}]};
        const root={key:'viewport',tag:'ms-viewport-frame',attrs:{},data:{},children:[{key:'scene:'+scene.mapId+':'+scene.sceneEpoch,tag:'ms-scene-view',
          attrs:{'camera-x':String(Math.round(player.worldX-400)),'camera-y':String(Math.round(player.worldY-330)),visible:'true'},
          data:{mapId:scene.mapId,pixelSnap:'round'},children:[...scene.nodes,playerNode]}]};
        projector.reevaluate({read:()=>({sessionId:'dr05',subsystems:[{subsystemKey:'game',generation:1,eligible:true,
          domains:[{domainId:'map',zIndex:0,roots:[root]}]}]})},()=>{});
      },
      async compare(){
        const out=[];
        for(const e of document.querySelectorAll('ms-mob,ms-effect')){
          const effect=e.localName==='ms-effect', action=e.getAttribute('action');
          if(!effect && !action.startsWith('skill') && !e._data.presentation.bodyKey.includes('summon:')) continue;
          const clip=effect?e._data.clip:e._data.actions[action],f=clip.frames[+e.getAttribute('frame-index')];
          const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(images[f.resource.key].bytes),c=>c.charCodeAt(0))],{type:'image/png'}));
          const mirror=(effect||e._data.mirroring==='directional')&&e.getAttribute('facing')!==clip.sourceFacing;
          const canvas=e.shadowRoot.querySelector('canvas'), image=e.shadowRoot.querySelector('img');
          const surface=image ?? canvas, ref=document.createElement('canvas');
          let painted=canvas;
          if(image){
            await image.decode();
            if(canvas.style.visibility!=='hidden' || image.style.transform!==(mirror?'scaleX(-1)':'') ||
              image.naturalWidth!==f.width || image.naturalHeight!==f.height)throw Error('invalid shared image '+f.resource.key);
            painted=document.createElement('canvas');
            painted.width=image.width;painted.height=image.height;
            const draw=painted.getContext('2d');
            if(image.style.transform){draw.translate(image.width,0);draw.scale(-1,1);}
            draw.drawImage(image,0,0);
          }
          // Both renderers reuse backing stores. Mirror about the original PNG
          // and compare every pixel, including the transparent padding.
          const fits=bitmap.width===f.width && bitmap.height===f.height &&
            painted.width>=f.width && painted.height>=f.height &&
            (painted.width===f.width && painted.height===f.height || (!image &&
              painted.width*painted.height<=Math.min(128*1024,(effect?4:6)*f.width*f.height)));
          ref.width=painted.width;
          ref.height=painted.height;
          const ctx=ref.getContext('2d');
          if(mirror){ctx.translate(bitmap.width,0);ctx.scale(-1,1);}ctx.drawImage(bitmap,0,0);bitmap.close();
          const actual=painted.getContext('2d').getImageData(0,0,painted.width,painted.height).data;
          const want=ctx.getImageData(0,0,ref.width,ref.height).data;
          out.push({key:f.resource.key,mirror,ok:fits && surface.style.visibility!=='hidden' && surface.style.display!=='none' &&
            (!effect || image || (canvas.style.width===canvas.width+'px' && canvas.style.height===canvas.height+'px')) &&
            surface.style.left===(mirror?f.origin[0]-f.width:-f.origin[0])+'px' && surface.style.top===-f.origin[1]+'px' &&
            Math.abs(Number(surface.style.opacity)-Number(e.getAttribute('opacity'))/255)<0.000001 &&
            actual.length===want.length && want.every((v,i)=>v===actual[i])});
        }
        return out;
      },
    };
  },{images,plans,avatar,morphBody});
  // An obsolete cold load must not become the active map when its last PNG arrives.
  const blocked=mist.map.preparedImages.find(r=>r.key.includes('/tile/')).key;
  await page.evaluate(({id,key})=>{probe.hold(key);window.obsolete=probe.prepare(id).then(()=>false,()=>true);},{id:mist.map.mapId,key:blocked});
  await page.waitForFunction(k=>probe.reads.includes(k),blocked);
  await page.evaluate(id=>probe.prepare(id),seal.map.mapId);
  await page.evaluate(k=>probe.release(k),blocked);
  assert.equal(await page.evaluate(()=>obsolete),true);
  const ready=()=>page.waitForFunction(()=>document.querySelector('ms-viewport-frame')?.diagnostics().preparation.state==='ready');
  async function paint(s){
    const state=s.owner.state, view=state.arrival?sceneInput(state.arrival.x,state.arrival.y):s.view;
    const scene=project(state,view);
    await page.evaluate(arg=>probe.paint(arg),{scene,morphed:state.morph,player:{worldX:view.player.worldX,worldY:view.player.worldY}});await ready();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const pixels=await page.evaluate(()=>probe.compare());assert.ok(pixels.length && pixels.every(f=>f.ok),JSON.stringify(pixels));
    return pixels;
  }
  const first=await paint(seal);
  assert.ok(first.some(f=>f.key.includes('/affected/')) && first.some(f=>f.key.includes('/effect/')));
  await page.evaluate(()=>{window.sealBody=document.querySelector('ms-mob[action=skill1]');});
  const stats=()=>page.evaluate(()=>({reads:probe.reads.length,decodes:document.querySelector('ms-viewport-frame').diagnostics({includeResources:true}).resources.decodes}));
  const cold=await stats();
  seal.tick();await paint(seal);
  assert.deepEqual(await stats(),cold);assert.ok(await page.evaluate(()=>sealBody===document.querySelector('ms-mob[action=skill1]')));
  // A failed new scene retains the previous active lease and can retry in place.
  const bad=summon.map.preparedImages.find(r=>r.key.includes('reference/Summon/')).key;
  assert.equal(await page.evaluate(async ({id,key})=>{window.failKey=key;try{await probe.prepare(id);return false;}catch{return true;}},{id:summon.map.mapId,key:bad}),true);
  assert.equal(await page.evaluate(()=>probe.owner.activeStamp),seal.map.compatibilityStamp);
  await page.evaluate(()=>{window.failKey=null;});
  for(const s of [immune,mist,summon,ban,stun,slow,dispel,carried]){
    await page.evaluate(id=>probe.prepare(id),s.owner.state.mapId);
    const pixels=await paint(s);
    if(s===immune){
      const opacity=await page.evaluate(async()=>{
        const mob=document.querySelector('ms-mob[action=skill1]'), img=mob.shadowRoot.querySelector('img');
        const previous=mob.getAttribute('opacity');
        mob.setAttribute('opacity','102');await Promise.resolve();
        const faded=img.style.opacity;
        mob.setAttribute('opacity',previous);await Promise.resolve();
        return [faded,img.style.opacity,img===mob.shadowRoot.querySelector('img')];
      });
      assert.deepEqual(opacity,['0.4','1',true],'opacity-only updates reach the retained image');
    }
    const branch=s===immune?'/mob/':s===mist?'/tile/':s===summon?'reference/Summon/':'/affected/';
    assert.ok(pixels.some(f=>f.key.includes(branch)),branch);
    if(s===slow) assert.equal(await page.evaluate(()=>{
      const morph=document.querySelector('ms-morph'), effect=[...document.querySelectorAll('ms-effect')].find(e=>e._data.presentation.effectKey.includes(':player:slot:'));
      return Number(effect.getAttribute('world-y')) - Number(morph.parentElement.getAttribute('world-y'))
        - parseFloat(morph.shadowRoot.querySelector('canvas').style.top);
    }),0);
    if(process.env.M86_RENDER_EVIDENCE && s===mist){
      await mkdir(process.env.M86_RENDER_EVIDENCE,{recursive:true});
      await page.screenshot({path:process.env.M86_RENDER_EVIDENCE+'/mist-230040200.png'});
    }
  }
  assert.deepEqual(await page.evaluate(()=>probe.failures),[]);
  const refs=await page.evaluate(()=>{
    const service=document.querySelector('ms-viewport-frame').getRenderResourceService();
    probe.teardown();return service.diagnostics().refs;
  });
  assert.equal(refs,0);assert.deepEqual(errors,[]);
});
