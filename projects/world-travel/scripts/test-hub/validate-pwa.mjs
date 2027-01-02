import {verifyFieldKeys} from '../m11/scope.mjs';
import {readInstalledBundle, installedBundleDigest} from '../../../../tools/pwa/offline-release.mjs';
/** Unmodified shipped worker, actual install, actual Controls: all installed hub round trips. */
import {decodeEntry} from './field-codec.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createServer} from 'node:http';
import {resolve,join} from 'node:path';
import {createRequire} from 'node:module';
import {createGameServer,prefix} from './serve.mjs';
import {trackInstallationTransfer} from './installation-transfer.mjs';
const staging=resolve(process.env.GAME_STAGING_DIR??'dist/staging/adventure-island'),out=process.env.GAME_BROWSER_OUTPUT??'.work/test-hub/pwa';await mkdir(out,{recursive:true});
const payload=await readInstalledBundle(staging);
const route=JSON.parse(await readFile('content/test-hub/routes.json')),errors=[];
verifyFieldKeys(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>e.key));
assert.equal(route.links.length,5);
const server=createGameServer(staging);
await new Promise(r=>server.listen(0,'127.0.0.1',r));const {chromium}=createRequire(resolve('../../frameworks/loom-realm/apps/pwa/package.json'))('playwright'),browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1000,height:700}});page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});const musicUrls=new Set();
const transfer=trackInstallationTransfer(page,'http://127.0.0.1:'+server.address().port+prefix);
page.on('requestfailed',r=>{
 if(transfer.defer(r))return;
 if(musicUrls.has(r.url()) && r.failure()?.errorText==='net::ERR_ABORTED')return;
 errors.push(r.url()+': '+r.failure()?.errorText);
});page.setDefaultTimeout(15000);
const report={schemaVersion:1,bundleId:payload.bundleId,sha256:installedBundleDigest(payload).sha256,browser:browser.version(),steps:[],fixture:'none; unmodified staging scripts, Content, executable and clock'};
const audioEntry=payload.content.find(e=>e.namespace==='struct.AdventureAudioPlan');
const audio=audioEntry && decodeEntry(audioEntry);
const forms = process.env.GAME_FROZEN_PRESENTATION !== '1' && payload.content.some(e=>e.namespace==='struct.AdventurePlayerSkillPlan');
async function expectBody(id) {
 const node=page.locator(id ? 'ms-morph' : 'ms-avatar');
 await node.waitFor({state:'attached'});
 await page.waitForFunction(tag=>document.querySelector(tag)?.getAttribute('data-render-state')==='ready',id?'ms-morph':'ms-avatar');
 if(id) await page.waitForFunction(key=>document.querySelector('ms-morph')?._data?.actions.stand.frames[0].resource.key===key,'travel/'+id);
}
async function padPress(index) {
 await page.evaluate(async i=>{
  const button=navigator.getGamepads()[0].buttons[i];
  const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  Object.assign(button,{pressed:true,touched:true,value:1});
  await tick();
  Object.assign(button,{pressed:false,touched:false,value:0});
  await tick();
 },index);
}
async function attack(key,action) {
 if(typeof key==='number') await padPress(key);
 else await page.keyboard.press(key,{delay:35});
 await page.waitForFunction(a=>document.querySelector('ms-avatar,ms-morph')?.getAttribute('action')===a,action);
 await page.waitForFunction(a=>document.querySelector('ms-avatar,ms-morph')?.getAttribute('action')!==a,action);
}
// The Savage Blow impact channel shares the skill group with the player.
// Check the unique owner of the requested clip, independent of DOM order.
async function skillPlays(id) {
 const counts=await page.locator('ms-audio[group=skill]').evaluateAll((players,clip)=>
  players.filter(el=>el.clips.has(clip)).map(el=>Number(el.dataset.plays??0)),id);
 assert.equal(counts.length,1,'Expected one skill player for '+id);
 return counts[0];
}
async function checkMusic(mapId) {
 if(!audio)return;
 const track=audio.resources[audio.maps[mapId]].key;
 await page.waitForFunction(key=>{
  const el=document.querySelector('ms-audio[group=bgm]');
  return el?.dataset.track===key && el.music?.currentTime>0 && el.dataset.state==='playing' && el.mixer.audio.state==='running';
 },track);
 assert.equal(await page.locator('ms-audio-mixer').count(),1);
 assert.equal(await page.locator('ms-audio[group=bgm]').count(),1);
 musicUrls.add(await page.locator('ms-audio[group=bgm]').evaluate(el=>el.music.src));
}
const ready=(timeout=60000)=>page.waitForFunction(frozen=>{
 const state=document.querySelector('ms-viewport-frame')?.diagnostics();
 return state?.presentation?.state==='ready' && (state.transition?.phase==='idle' || (frozen && !state.transition));
},process.env.GAME_FROZEN_PRESENTATION==='1',{timeout});
const snapshot=()=>page.evaluate(()=>{const f=document.querySelector('ms-viewport-frame'),b=document.querySelector('ms-avatar,ms-morph'),h=b?.parentElement;
 return {map:document.querySelector('ms-scene-view')?._data.mapId,x:Number(h?.getAttribute('world-x')),y:Number(h?.getAttribute('world-y')),
  action:b?.getAttribute('action'),npcs:[...document.querySelectorAll('ms-npc')].map(n=>({id:n._data.templateId,ready:n.getAttribute('data-render-state'),state:n._state,name:n._data.namePlan})),
  documentState:document.readyState,bodyText:document.body.innerText.slice(0,2000),preparation:f?.diagnostics().preparation,resources:f?.diagnostics({includeResources:true}).resources,failure:window.__loomrealmPwa?.failure};});
async function moveX(x){const p=await snapshot();if(Math.abs(p.x-x)<6)return;const key=p.x<x?'ArrowRight':'ArrowLeft';await page.keyboard.down(key);
 try{await page.waitForFunction(({x,right})=>{const b=document.querySelector('ms-avatar,ms-morph'),p=Number(b?.parentElement?.getAttribute('world-x'));return right?p>=x-4:p<=x+4;},{x,right:p.x<x},{timeout:18000});}
 finally{await page.keyboard.up(key);}}
async function step(name,fn){const row={name};report.steps.push(row);try{row.evidence=await fn();row.status='passed';}catch(e){row.status='failed';row.error=e.stack;throw e;}finally{await writeFile(join(out,'run.json'),JSON.stringify(report,null,2)+'\n');console.log(name,row.status);}}
try{
 const origin='http://127.0.0.1:'+server.address().port;
 const response=await page.goto(origin+'/');assert.equal(response.status(),200);assert.equal(new URL(page.url()).pathname,prefix);await ready(180000);
 await transfer.verify();
 await step('fresh install starts in Free Market with six ready NPCs and its TV',async()=>{
  if(audio){await page.keyboard.press('KeyC');await checkMusic('910000000');}
  const s=await snapshot();assert.equal(s.map,'910000000');assert.equal(s.npcs.length,6);assert.ok(s.npcs.every(n=>n.ready==='ready'));assert.ok(s.npcs.some(n=>n.id==='9250025'));
  await page.waitForFunction(()=>document.documentElement.dataset.loomrealmOffline==='confirmed');
  assert.equal(await page.evaluate(async()=> (await (await fetch('./installation-launch.json')).json()).bundleId),payload.bundleId);
  await page.screenshot({path:join(out,'startup.png')});return s;
 });
 if(forms) {
  await page.evaluate(()=>{
   const pad={connected:true,id:'Travel test',mapping:'standard',index:0,axes:[0,0,0,0],
    buttons:Array.from({length:17},()=>({pressed:false,touched:false,value:0}))};
   Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad]});
  });
  await page.waitForTimeout(250);
  try {
   await attack(0,'jump');
   for (const key of [6,7,'ShiftLeft','ControlLeft']) {
    if (typeof key === 'number') await padPress(key);
    else await page.keyboard.press(key,{delay:35});
    await page.waitForTimeout(100);
    assert.equal((await snapshot()).action,'stand1','reserved input '+key);
   }
   await attack(1,'somersault');
   await attack(4,'straight');
   await attack(5,'doubleupper');
   if (audio?.skills['5001001']) {
    const before = await skillPlays('5001001');
    await page.keyboard.down('KeyQ');
    try {
     await page.waitForFunction(count=>[...document.querySelectorAll('ms-audio[group=skill]')]
       .some(el=>el.clips.has('5001001') && Number(el.dataset.plays)>=count+2),before,{timeout:5000});
    } finally {await page.keyboard.up('KeyQ');}
    await page.waitForFunction(()=>document.querySelector('ms-avatar').getAttribute('action')!=='straight');
    await page.waitForTimeout(250);
    assert.equal(await skillPlays('5001001'),before+2);
   }
   await padPress(3);await expectBody('1100');
   await attack(1,'screw');
   await attack(4,'shockwave');
   // Free Market has no receivers. A failed Fist cannot consume an action or play Use.
   const plays = () => skillPlays('5001001');
   const before = audio ? await plays() : null;
   await padPress(5);
   await page.waitForTimeout(200);
   assert.notEqual((await snapshot()).action,'fist');
   if (audio) assert.equal(await plays(),before);
   console.log('gamepad jump, normal attacks, transform, charged punch, wave and empty Fist passed');
  } finally {await page.evaluate(()=>{delete navigator.getGamepads;});}
 }
 // The frozen worker only knows the original three Free Market routes.
 const trips = process.env.GAME_FROZEN_PRESENTATION === '1' ? route.links.slice(0,3) : route.links;
 for(const link of trips)await step(link.label+' real keyboard round trip',async()=>{
  const entry=decodeEntry(payload.content.find(e=>e.namespace==='struct.AdventureFieldPlan'&&e.key==='bootstrap')).portalLogicalIndex.entries.find(p=>p.name===link.hubPortal);
  await moveX(entry.x);await page.keyboard.press('ArrowUp',{delay:30});await page.waitForFunction(id=>document.querySelector('ms-scene-view')?._data.mapId===id,link.mapId);await ready();
  await checkMusic(link.mapId);
  if(forms) await expectBody(link===route.links[0]?'1100':'1101');
  const city=await snapshot();assert.equal(city.map,link.mapId);await page.screenshot({path:join(out,link.mapId+'.png')});
  await page.keyboard.press('ArrowUp',{delay:30});await page.waitForFunction(()=>document.querySelector('ms-scene-view')?._data.mapId==='910000000');await ready();
  await checkMusic('910000000');
  if(forms) {
   await expectBody(link===route.links[0]?'1100':'1101');
   if(link===route.links[0]){
    await attack('KeyQ','shockwave');
    await page.keyboard.press('KeyV',{delay:40});await expectBody('1101');
    await attack('KeyX','dragonstrike');await expectBody('1101');
   }
   if(link===route.links.at(-1)){
    await page.keyboard.press('KeyV',{delay:40});await expectBody(null);
   }
  }
  const back=await snapshot();assert.ok(Math.abs(back.x-entry.x)<=5);await page.screenshot({path:join(out,'return-'+link.hubPortal+'.png')});return {city,back};
 });
 await step('Retry recovers resource rejection on the actual hub',async()=>{const limit=await page.evaluate(()=>{const f=document.querySelector('ms-viewport-frame'),s=f.getRenderResourceService(),limit=s.config.maxDecodedBytes;s.configure({maxDecodedBytes:1});f._preparation.schedule();return limit;});
  await page.waitForFunction(()=>document.querySelector('ms-viewport-frame').diagnostics().preparation.state==='error');await page.evaluate(limit=>document.querySelector('ms-viewport-frame').getRenderResourceService().configure({maxDecodedBytes:limit}),limit);
  await page.getByRole('button',{name:'Retry',exact:true}).click();await ready();return snapshot();});
 await step('removed left exit has no portal or door artwork and Up cannot leave the hub',async()=>{
  await moveX(-950);await page.keyboard.press('ArrowUp',{delay:30});await page.waitForTimeout(300);const s=await snapshot();assert.equal(s.map,'910000000');
  await page.screenshot({path:join(out,'removed-exit.png')});return s;
 });
 await step('held direction resumes after super transform and both bumper skills',async()=>{
  const samples=[];await page.keyboard.down('ArrowRight');
  try{
   if(forms){await page.keyboard.press('KeyV',{delay:40});await expectBody('1100');}
   const keys=forms?['KeyV','KeyE','KeyQ']:['KeyC','KeyX','KeyV'];
   for(const [index,key] of keys.entries()){
    const skill=['5121003','5121004','5121005'][index];
    const count=audio?.skills[skill] ? await skillPlays(skill) : null;
    await page.keyboard.press(key,{delay:30});
    if(count!==null){
      await page.waitForFunction(id=>[...document.querySelectorAll('ms-audio[group=skill]')]
        .some(el=>el.clips.has(id) && el.dataset.lastClip===id),skill);
      assert.equal(await skillPlays(skill),count+1);
    }
    await page.waitForTimeout(250);
    await page.waitForFunction(()=>!['demolition','snatch'].includes(document.querySelector('ms-avatar,ms-morph')?.getAttribute('action')),null,{timeout:10000});
    const before=await snapshot();
    await page.waitForTimeout(250);const after=await snapshot();
    assert.ok(after.x>before.x+5,`${key} lost held movement: ${before.x} -> ${after.x}`);
    samples.push({key,before:{x:before.x,action:before.action},after:{x:after.x,action:after.action}});
   }
  }finally{await page.keyboard.up('ArrowRight');}
  await page.screenshot({path:join(out,'held-skills.png')});return samples;
 });
 report.retiredPrototypeStatus=(await page.request.get(origin+'/play')).status();assert.equal(report.retiredPrototypeStatus,410);
 assert.deepEqual(errors,[]);report.status='passed';
}catch(e){report.status='failed';report.error=e.stack;report.failure=await snapshot().catch(()=>null);await page.screenshot({path:join(out,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{report.errors=errors;await writeFile(join(out,'run.json'),JSON.stringify(report,null,2)+'\n');await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
