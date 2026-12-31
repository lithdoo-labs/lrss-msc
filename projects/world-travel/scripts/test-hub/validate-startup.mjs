/** Real same-origin upgrade, interrupted installation, and warm reload regression. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {readReleaseIndex} from '../../../../tools/pwa/offline-release.mjs';
import {createGameServer, prefix} from './serve.mjs';

const root=resolve(import.meta.dirname,'../../../..');
const current=resolve(root,'projects/world-travel/dist/staging/adventure-island');
const previous=process.env.GAME_PREVIOUS_STAGING
  ? resolve(process.env.GAME_PREVIOUS_STAGING)
  : resolve(root,'.work/original-new-comparison/original-staging');
const out=resolve(root,'.work/pwa-refresh/startup-browser');
await mkdir(out,{recursive:true});
const before=JSON.parse(await readFile(resolve(previous,'installation-launch.json'),'utf8'));
const after=JSON.parse(await readFile(resolve(current,'installation-launch.json'),'utf8'));
assert.notEqual(before.bundleId,after.bundleId,'Use the already-built frozen original and current products');
const handlers=[previous,current].map(dir=>createGameServer(dir).listeners('request')[0]);
let version=0, hold=false;
const index = dir => readReleaseIndex(name => readFile(resolve(dir, name)));
const prior = new Set((await index(previous)).packs.map(p=>p.hash));
const changed = (await index(current)).packs.filter(p=>!prior.has(p.hash));
assert.ok(changed.length, 'Use two V3 releases with different packs');
assert.ok(before.offlineRelease.release < after.offlineRelease.release, 'Use a newer candidate');
assert.equal(before.offlineRelease.generation, after.offlineRelease.generation, 'Use same-generation products');
const server=createServer((req,res)=>{
  if(hold && req.url.includes('/packs/')) return;
  handlers[version](req,res);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}${prefix}`;
const {chromium}=createRequire(new URL('../../../../frameworks/loom-realm/apps/pwa/package.json',import.meta.url))('playwright');
const browser=await chromium.launch();
const page=await browser.newPage({viewport:{width:1000,height:700}});
const errors=[],requests=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('request',request=>{if(/\/packs\/[0-9a-f]{64}\.bin$/.test(request.url()))requests.push(request.url());});
const report={status:'running',url,browser:browser.version(),originalBundle:before.bundleId,currentBundle:after.bundleId,steps:[]};
const save=()=>writeFile(resolve(out,'run.json'),JSON.stringify(report,null,2)+'\n');
async function step(name,run){
  const start=Date.now(),row={name};report.steps.push(row);
  try{row.evidence=await run();row.status='passed';}
  catch(error){row.status='failed';row.error=error.stack;throw error;}
  finally{row.durationMs=Date.now()-start;await save();console.log(name,row.status);}
}
async function ready(){
  await page.waitForFunction(()=>document.querySelector('ms-viewport-frame')?.diagnostics().presentation?.state==='ready',null,{timeout:180000});
  return page.evaluate(()=>({installationId:window.__loomrealmPwa.installationId,map:document.querySelector('ms-scene-view')._data.mapId,
    npcs:[...document.querySelectorAll('ms-npc')].map(n=>n.getAttribute('data-render-state'))}));
}
let originalInstallation,currentInstallation;
try{
  await step('original product installed on the origin',async()=>{
    await page.goto(url);const state=await ready();originalInstallation=state.installationId;
    await page.waitForFunction(()=>document.documentElement.dataset.loomrealmOffline==='confirmed');
    assert.equal(state.map,'910000000');return state;
  });
  version=1;hold=true;
  await step('upgrade shows feedback; interrupt only an uncommitted staging install',async()=>{
    const pending = page.waitForRequest(req=>req.url().includes('/packs/'), {timeout:60000});
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('#product-update [data-method=downloadUpdate]').click();
    await pending;
    await page.screenshot({path:resolve(out,'upgrade-loading.png')});
    assert.notEqual(await page.evaluate(()=>document.documentElement.dataset.loomrealmOffline),'confirmed');
    hold=false;
    return {published:false};
  });
  await step('same-origin refresh completes interrupted upgrade',async()=>{
    await page.reload({waitUntil:'domcontentloaded'});
    assert.equal((await ready()).installationId,originalInstallation);
    await page.locator('#product-update [data-method=downloadUpdate]').click();
    await page.locator('#product-update [data-method=activateUpdate]').click({timeout:180000});
    await page.waitForFunction(()=>document.documentElement.dataset.loomrealmOffline==='confirmed');
    const state=await ready();currentInstallation=state.installationId;
    await page.locator('#adventure-startup').waitFor({state:'detached'});
    assert.equal(state.map,'910000000');assert.equal(state.npcs.length,6);assert.ok(state.npcs.every(n=>n==='ready'));
    assert.notEqual(currentInstallation,originalInstallation);
    await page.screenshot({path:resolve(out,'upgrade-ready.png')});return {state};
  });
  await step('two warm refreshes reuse the completed installation without downloading again',async()=>{
    const downloads=requests.length,states=[];
    for(let i=0;i<2;i++){
      await page.reload();const state=await ready();states.push(state);
      assert.equal(state.installationId,currentInstallation);assert.equal(page.url(),url);
      await page.locator('#adventure-startup').waitFor({state:'detached'});
    }
    assert.equal(requests.length,downloads);assert.equal(errors.length,0,errors.join('\n'));
    await page.screenshot({path:resolve(out,'warm-refresh-ready.png')});return {states,packageDownloadsBefore:downloads,packageDownloadsAfter:requests.length};
  });
  report.status='passed';
}catch(error){report.status='failed';report.error=error.stack;await page.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{report.errors=errors;await save();await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
