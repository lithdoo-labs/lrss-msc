// One bounded, sequential DR-07 run. Never retry a failed acceptance step.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {canonical,setup, travel, ready} from './mob-pwa-shared.mjs';
const dir = process.env.DR07_EVIDENCE_DIR;
assert.ok(dir && /^dist\/m84-dr07-[a-z0-9-]+$/.test(dir), 'use a new attempt-specific evidence directory');
const startedAt = process.env.DR07_STARTED_AT;
assert.ok(Number.isFinite(Date.parse(startedAt)), 'explicit whole-turn budget start required');
await fs.mkdir(dir); // Never overwrite a previous attempt.
const previous=JSON.parse(await fs.readFile('dist/m84-dr07/run.json','utf8'));
const report = {startedAt,deadline:new Date(Date.parse(startedAt)+600000).toISOString(),budgetSeconds:600,
 staging:previous.staging,payloadSha256:previous.payloadSha256,steps:[],status:'running',navigations:[]};
let page, phase = 'startup'; const cleanups = [];
const save = () => fs.writeFile(`${dir}/run.json`, JSON.stringify(report,null,2)+'\n');
const admission = async () => { await ready(page); await page.waitForFunction(()=>{const d=window.mobDiag();return d?.presentation?.accepted&&d?.preparation?.state==='ready';},{},{timeout:20000}); };
async function step(name, fn) { phase=name; assert.ok(Date.now()<Date.parse(report.deadline)-90000,'budget reserved for evidence and documentation'); const row={name,startedAt:new Date().toISOString(),status:'running'}; report.steps.push(row); await save();try {row.evidence=await fn(); row.status='passed';}catch(e){row.status='failed';throw e;}finally{row.endedAt=new Date().toISOString();await save();} }
async function observe(p) {
 page=p;
 page.on('framenavigated',frame=>{if(frame===page.mainFrame())report.navigations.push({url:frame.url(),at:new Date().toISOString()});});
 await page.addInitScript(()=>{
  const count=Number(sessionStorage.getItem('dr07-observer-installs')??0)+1;sessionStorage.setItem('dr07-observer-installs',String(count));
  window.dr07={numbers:[],effects:[],deaths:[],removed:[]};window.dr07Seen=new Set();window.dr07Bodies=new Map();
  dr07.installs=count;dr07.timeOrigin=performance.timeOrigin;dr07.samples=[];
  const scan=()=>{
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
try {
 await step('DR06 payload and staged publication identity',async()=>{
  const bytes=await fs.readFile('dist/m84-dr06/installation-bundle.json');assert.equal(createHash('sha256').update(bytes).digest('hex'),report.payloadSha256);
  const {bundleId,...payload}=canonical;assert.equal(bundleId,report.staging.bundleId);assert.deepEqual(payload,JSON.parse(bytes));return {bundleId,payloadSha256:report.payloadSha256};
 });
 await step('X setup: official staging, Service Worker and admission',async()=>{
  const s=await setup({after:f=>cleanups.push(f)},{ids:['200030000','200000000'],entryPosition:{x:-740,y:-265},viewport:{width:1280,height:720},beforeNavigate:observe});
  await admission();report.fixtureBundleIds=[s.bundleId];report.fixtureChanges='entry/Portal ring/bootstrap/startup cache only; canonical executables, terrain, mobs, images, RNG';
  const observer=await page.evaluate(()=>({installs:dr07.installs,timeOrigin:dr07.timeOrigin}));assert.ok(observer.installs>=2,'observer survives initial SW reload');
  report.initialCount=await page.locator('ms-mob').count();return {bundleId:s.bundleId,count:report.initialCount,coldReadyMs:s.coldReadyMs,observer,diag:await page.evaluate(()=>mobDiag())};
 });
 await step('X multi-hit death and retired surfaces',async()=>{
  await page.keyboard.press('c');await page.waitForFunction(()=>document.querySelector('ms-morph')?.getAttribute('action')==='stand',{},{timeout:10000});
  await admission();
  await page.keyboard.press('x');
  await page.waitForFunction(()=>dr07.numbers.length>=3&&dr07.deaths.length>=1,{},{timeout:12000});
  await page.screenshot({path:`${dir}/x-death.png`});
  await page.waitForFunction(()=>dr07.removed.some(r=>dr07.deaths.some(d=>d.key===r.key)),{},{timeout:10000});
  const e=await page.evaluate(()=>structuredClone(dr07));assert.ok(e.effects.length>0,'target Hit/mob painted');
  assert.deepEqual(e.numbers.map(n=>n.amount),[38,174,131],'three independent natural draws, then no backfill after death');
  assert.ok(e.samples.some(s=>s.action==='hit1'&&s.x>-690),'ordinary recoil');assert.ok(e.samples.filter(s=>s.action==='die1').some((s,i,a)=>i>0&&s.x>a[0].x),'terminal recoil');
  const retired=e.removed.filter(r=>e.deaths.some(d=>d.key===r.key));assert.ok(retired.every(r=>r.leaseNull&&r.width===0&&r.height===0),'retired body releases lease and canvas');
  assert.equal(await page.locator('ms-mob').count(),report.initialCount-1);return e;
 });
 await step('Portal return preserves casualty and clears outgoing feedback',async()=>{
  await page.waitForFunction(()=>document.querySelector('ms-morph')?.getAttribute('action')==='stand',{},{timeout:10000});
  await travel(page,2);await admission();await travel(page,3);await admission();
  assert.equal(await page.locator('ms-mob').count(),report.initialCount-1);
  assert.equal(await page.locator('ms-damage-number').count(),0);
  await page.screenshot({path:`${dir}/return.png`});return await page.evaluate(()=>({poses:mobPose(),diag:mobDiag()}));
 });
 await step('RESOURCE_LIMIT then user Retry preserves casualties',async()=>{
  await page.evaluate(()=>{const v=document.querySelector('ms-viewport-frame');window.dr07Budget=v.getRenderResourceService().config.maxDecodedBytes;v.getRenderResourceService().configure({maxDecodedBytes:1});v._preparation.schedule();});
  await page.getByRole('button',{name:'Retry',exact:true}).waitFor({timeout:15000});
  const rejected=await page.evaluate(()=>mobDiag());
  assert.match(rejected.preparation.error,/RESOURCE_LIMIT/);assert.equal(rejected.preparation.retained,0);
  await page.evaluate(()=>document.querySelector('ms-viewport-frame').getRenderResourceService().configure({maxDecodedBytes:dr07Budget}));
  await page.getByRole('button',{name:'Retry',exact:true}).click();await admission();assert.equal(await page.locator('ms-mob').count(),report.initialCount-1);
  return {rejected,recovered:await page.evaluate(()=>mobDiag())};
 });
 await step('V multi-target natural MISS and knockback',async()=>{
  const s=await setup({after:f=>cleanups.push(f)},{ids:['200080500'],entryPosition:{x:-200,y:-377},viewport:{width:1280,height:720},beforeNavigate:observe});report.fixtureBundleIds.push(s.bundleId);await admission();
  const before=await page.evaluate(()=>mobPose());await page.keyboard.press('c');await page.waitForFunction(()=>document.querySelector('ms-morph')?.getAttribute('action')==='stand',{},{timeout:10000});await page.keyboard.press('v');
  await page.waitForFunction(()=>dr07.numbers.length>=2,{},{timeout:12000});await page.screenshot({path:`${dir}/v-feedback.png`});
  const e=await page.evaluate(()=>({feedback:structuredClone(dr07),poses:mobPose()}));assert.ok(e.feedback.numbers.some(n=>n.keys.some(k=>/miss/i.test(k))),'natural MISS painted');assert.ok(e.feedback.effects.length>0,'positive target effect painted');return {before,...e};
 });
 report.status='passed';
} catch(error) {
 report.status='failed';report.firstFailure={phase,message:error.message,stack:error.stack,at:new Date().toISOString()};
 if(page&&!page.isClosed()) {try{await page.screenshot({path:`${dir}/first-failure.png`,timeout:5000});report.failureEvidence=await page.evaluate(()=>({diag:window.mobDiag?.(),feedback:window.dr07,poses:window.mobPose?.(),body:document.body.innerText}));}catch(e){report.evidenceCaptureError=e.message;}}
 process.exitCode=1;
} finally {
 for(const cleanup of cleanups.reverse()){try{await cleanup();}catch(e){report.cleanupErrors??=[];report.cleanupErrors.push(e.message);report.status='failed';process.exitCode=1;}}
 report.finishedAt=new Date().toISOString();report.elapsedSeconds=(Date.now()-Date.parse(report.startedAt))/1000;await save();console.log(JSON.stringify({status:report.status,steps:report.steps.map(s=>({name:s.name,status:s.status})),firstFailure:report.firstFailure,elapsedSeconds:report.elapsedSeconds}));
}
