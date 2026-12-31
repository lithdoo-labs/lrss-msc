// DR07 attempt 3: bounded independent paths; failures retain evidence and continue.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {canonical,setup,ready} from './mob-pwa-shared.mjs';
import {playerInPortalTriggerBox} from '../systems/adventure-map/portal/logic/portal-trigger.mjs';
const dir=process.env.DR07_EVIDENCE_DIR??'dist/m84-dr07-attempt03',startedAt=process.env.DR07_STARTED_AT??'2026-12-05T16:02:17Z';
await fs.mkdir(dir);
const previous=JSON.parse(await fs.readFile('dist/m84-dr07/run.json'));
const report={attempt:3,startedAt,deadline:new Date(Date.parse(startedAt)+600000).toISOString(),budgetSeconds:600,stopOnFirstFailure:false,steps:[],navigations:[],staging:previous.staging,payloadSha256:previous.payloadSha256,reusedXEvidence:'design/references/M8.4-DR07-ATTEMPT02.json'};
let page,plans;const cleanups=[];
const save=()=>fs.writeFile(`${dir}/run.json`,JSON.stringify(report,null,2)+'\n');
const admission=async()=>{await ready(page);await page.waitForFunction(()=>mobDiag()?.presentation?.accepted&&mobDiag().presentation.state==='ready',null,{timeout:20000});};
async function snap(){return page&&!page.isClosed()?page.evaluate(()=>({player:window.dr07Player?.(),arrivals:window.mobEvidence?.arrivalCount,diag:window.mobDiag?.(),feedback:window.dr07,poses:window.mobPose?.()})):null;}
async function step(name,fn){const row={name,startedAt:new Date().toISOString()};report.steps.push(row);if(Date.now()>Date.parse(report.deadline)-90000){row.status='budget-skipped';await save();return false;}try{row.evidence=await fn();row.status='passed';return true;}catch(e){row.status='failed';row.error={message:e.message,stack:e.stack};try{row.failure=await snap();if(page&&!page.isClosed())await page.screenshot({path:`${dir}/failure-${report.steps.length}.png`,timeout:5000});}catch(c){row.captureError=c.message;}return false;}finally{row.endedAt=new Date().toISOString();await save();}}
async function bodyReady(){await page.waitForFunction(()=>['stand','walk'].includes(document.querySelector('ms-morph')?.getAttribute('action')),null,{timeout:10000});await admission();}
async function morph(){if(!await page.locator('ms-morph').count()){await page.keyboard.press('KeyC');await bodyReady();}}
async function portal(){
 const state=await page.evaluate(()=>({mapId:document.querySelector('ms-scene-view')._data.mapId,player:dr07Player(),arrivals:mobEvidence.arrivalCount}));
 const plan=plans.find(p=>p.mapId===state.mapId),entry=plan.portalLogicalIndex.entries[0];
 const trace=[state.player];
 // Walk normally on the platform; never teleport or mutate Runtime state.
 for(let i=0;i<80&&!playerInPortalTriggerBox(trace.at(-1),entry);i++){
  const pos=trace.at(-1);assert.ok(Math.abs(pos.worldY-entry.y)<=50,`Portal vertical miss: player=${JSON.stringify(pos)} portal=${JSON.stringify(entry)}`);
  const key=pos.worldX<entry.x?'ArrowRight':'ArrowLeft';await page.keyboard.down(key);await new Promise(r=>setTimeout(r,60));await page.keyboard.up(key);trace.push(await page.evaluate(()=>dr07Player()));
 }
 const confirmed=await page.evaluate(()=>dr07Player());assert.ok(playerInPortalTriggerBox(confirmed,entry),'confirmed player inside Portal trigger before Up');
 const checkpoint={mapId:state.mapId,entry,trace,confirmed,inside:true,arrivalsBefore:state.arrivals};report.portalChecks??=[];report.portalChecks.push(checkpoint);await save();
 await page.keyboard.press('ArrowUp',{delay:50});await page.waitForFunction(n=>mobEvidence.arrivalCount===n,state.arrivals+1,{timeout:15000});await admission();checkpoint.after=await page.evaluate(()=>({player:dr07Player(),mapId:document.querySelector('ms-scene-view')._data.mapId,arrivals:mobEvidence.arrivalCount}));return checkpoint;
}
async function observe(p) {
 page=p;
 page.on('framenavigated',frame=>{if(frame===page.mainFrame())report.navigations.push({url:frame.url(),at:new Date().toISOString()});});
 await page.addInitScript(()=>{
  const count=Number(sessionStorage.getItem('dr07-observer-installs')??0)+1;sessionStorage.setItem('dr07-observer-installs',String(count));
  window.dr07={numbers:[],effects:[],deaths:[],removed:[]};window.dr07Seen=new Set();window.dr07Bodies=new Map();
  window.dr07Player=()=>{const b=document.querySelector('ms-morph,ms-avatar');let h=b;while(h&&!h.hasAttribute('world-x'))h=h.parentElement;return h?{worldX:Number(h.getAttribute('world-x')),worldY:Number(h.getAttribute('world-y')),action:b.getAttribute('action'),facing:b.getAttribute('facing')}:null;};dr07.players=[];dr07.installs=count;dr07.timeOrigin=performance.timeOrigin;dr07.samples=[];
  const scan=()=>{const p=dr07Player();const last=dr07.players.at(-1);if(p&&dr07.players.length<3000&&(!last||last.worldX!==p.worldX||last.worldY!==p.worldY||last.action!==p.action))dr07.players.push({...p,time:performance.now()});
   for(const n of document.querySelectorAll('ms-damage-number')) {
    const d=n._data, keys=d?.glyphs?.map(g=>g.resource.key)??[];
    const id=d?.presentation?.eventId;
    if(keys.some(k=>k.includes('NoRed'))&&n.getAttribute('data-render-state')==='ready'&&!dr07Seen.has('n'+id)) {dr07Seen.add('n'+id);dr07.numbers.push({id,keys,amount:keys.some(k=>/miss/i.test(k))?0:Number(keys.map(k=>k.split('/').at(-1).replace(/\.png$/,'')).join('')),x:n.getAttribute('world-x'),y:n.getAttribute('world-y'),rank:n.getAttribute('stack-rank'),time:performance.now()});}
   }
   for(const e of document.querySelectorAll('ms-effect')) {const key=e._data?.presentation?.effectKey;if(key?.startsWith('attack:')&&!dr07Seen.has(key)&&e.getAttribute('data-render-state')==='ready'){dr07Seen.add(key);dr07.effects.push({key,time:performance.now()});}}
   for(const m of document.querySelectorAll('ms-mob')) {const key=m._data?.presentation?.bodyKey;if(!key)continue;dr07Bodies.set(key,m);const action=m.getAttribute('action'),x=Number(m.parentElement.getAttribute('world-x'));if(key==='mob:e0:v1:body'&&dr07.samples.length<2000){const last=dr07.samples.at(-1);if(!last||last.x!==x||last.action!==action)dr07.samples.push({x,action,time:performance.now()});}if(action?.startsWith('die')&&!dr07Seen.has('d'+key)){dr07Seen.add('d'+key);dr07.deaths.push({key,time:performance.now(),x});}}
   for(const [key,m] of dr07Bodies) if(!m.isConnected&&!dr07Seen.has('r'+key)){dr07Seen.add('r'+key);dr07.removed.push({key,leaseNull:m._lease==null,width:m._canvas?.width,height:m._canvas?.height});}
  }; new MutationObserver(scan).observe(document,{subtree:true,childList:true,attributes:true});scan();
 });
}
try{
 const valid=await step('DR06 identity and reused X evidence',async()=>{const bytes=await fs.readFile('dist/m84-dr06/installation-bundle.json');assert.equal(createHash('sha256').update(bytes).digest('hex'),report.payloadSha256);const {bundleId,...payload}=canonical;assert.equal(bundleId,report.staging.bundleId);assert.deepEqual(payload,JSON.parse(bytes));const x=JSON.parse(await fs.readFile(report.reusedXEvidence));assert.equal(x.steps[2].status,'passed');return {bundleId,xPassed:x.steps[2].name};});
 let initialized=false,hurt=false,returned=false,dead=false;
 if(valid)initialized=await step('Safe entry and persistent observer',async()=>{const s=await setup({after:f=>cleanups.push(f)},{ids:['200030000','200000000'],entryPosition:{x:-800,y:-265},viewport:{width:1280,height:720},beforeNavigate:observe});plans=s.plans;await admission();report.fixtureBundleIds=[s.bundleId];report.initialCount=await page.locator('ms-mob').count();const p=await page.evaluate(()=>dr07Player());assert.ok(playerInPortalTriggerBox(p,plans[0].portalLogicalIndex.entries[0]));return {bundleId:s.bundleId,player:p,observer:await page.evaluate(()=>dr07.installs)};});
 if(initialized){
  hurt=await step('Prepare nonlethal casualty using V',async()=>{await morph();await page.keyboard.press('KeyV');await page.waitForFunction(()=>dr07.numbers.length>=1,null,{timeout:10000});await bodyReady();const d=await snap();assert.equal(d.feedback.numbers[0].amount,38);assert.equal(d.feedback.deaths.length,0);assert.ok(d.feedback.effects.some(e=>e.key.includes(':200030000:0:')),'first stationary target hit');return d;});
  returned=await step('Confirmed Portal roundtrip with injured targets',async()=>{assert.ok(hurt,'nonlethal setup required');const a=await portal(),b=await portal();assert.equal(await page.locator('ms-mob').count(),report.initialCount);return {outbound:a,return:b,state:await snap()};});
  dead=await step('Returned non-MISS count: X needs only two further positives',async()=>{assert.ok(returned,'return required');await morph();const baseline=await page.evaluate(()=>({numbers:dr07.numbers.length,deaths:dr07.deaths.length}));await page.keyboard.press('KeyX');await page.waitForFunction(n=>dr07.deaths.length>n,baseline.deaths,{timeout:10000});await bodyReady();const d=await snap(),numbers=d.feedback.numbers.slice(baseline.numbers);assert.equal(numbers.filter(n=>n.amount>0).length,2);assert.equal(await page.locator('ms-mob').count(),report.initialCount-1);await page.screenshot({path:`${dir}/returned-death.png`});return {numbers,state:d};});
  await step('Confirmed Portal roundtrip preserves retired casualty',async()=>{assert.ok(dead,'death setup required');const a=await portal(),b=await portal();assert.equal(await page.locator('ms-mob').count(),report.initialCount-1);return {outbound:a,return:b,state:await snap()};});
  await step('RESOURCE_LIMIT and Retry keep existing casualties',async()=>{const before=await snap(),count=await page.locator('ms-mob').count();await page.evaluate(()=>{const v=document.querySelector('ms-viewport-frame');window.dr07Budget=v.getRenderResourceService().config.maxDecodedBytes;v.getRenderResourceService().configure({maxDecodedBytes:1});v._preparation.schedule();});try{await page.waitForFunction(()=>mobDiag().preparation.state==='error',null,{timeout:15000});const rejected=await snap();assert.match(rejected.diag.preparation.error,/RESOURCE_LIMIT/);assert.equal(rejected.diag.preparation.retained,0);await page.evaluate(()=>document.querySelector('ms-viewport-frame').getRenderResourceService().configure({maxDecodedBytes:dr07Budget}));await page.getByRole('button',{name:'Retry',exact:true}).click();await admission();assert.equal(await page.locator('ms-mob').count(),count);const after=await snap();assert.ok(after.diag.presentation.attempt>before.diag.presentation.attempt);assert.equal(after.feedback.numbers.length,before.feedback.numbers.length);return {before,rejected,after};}finally{await page.evaluate(()=>document.querySelector('ms-viewport-frame').getRenderResourceService().configure({maxDecodedBytes:dr07Budget}));}});
 }
 if(valid)await step('V natural multi-target MISS and positive feedback',async()=>{const s=await setup({after:f=>cleanups.push(f)},{ids:['200080500'],entryPosition:{x:-55,y:-377},viewport:{width:1280,height:720},beforeNavigate:observe});plans=s.plans;report.fixtureBundleIds??=[];report.fixtureBundleIds.push(s.bundleId);await admission();await morph();const before=await snap();await page.keyboard.press('KeyV');await page.waitForFunction(()=>dr07.numbers.length>=2,null,{timeout:10000});await page.screenshot({path:`${dir}/v-feedback.png`});await bodyReady();const after=await snap();assert.equal(after.feedback.numbers[0].amount,102);assert.equal(after.feedback.numbers[1].amount,0);assert.ok(after.feedback.effects.some(e=>e.key.endsWith(':hit')));return {before,after};});
}finally{
 for(const cleanup of cleanups.reverse()){try{await cleanup();}catch(e){report.cleanupErrors??=[];report.cleanupErrors.push(e.message);}}
 report.status=report.steps.every(s=>s.status==='passed')&&!report.cleanupErrors?'passed':'partial';report.finishedAt=new Date().toISOString();report.elapsedSeconds=(Date.now()-Date.parse(startedAt))/1000;await save();console.log(JSON.stringify({status:report.status,steps:report.steps.map(s=>({name:s.name,status:s.status,error:s.error?.message})),elapsedSeconds:report.elapsedSeconds}));
}
