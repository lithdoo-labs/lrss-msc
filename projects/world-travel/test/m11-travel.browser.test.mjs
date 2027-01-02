import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {createGameServer, verifyPreview} from '../scripts/test-hub/serve.mjs';
import {walkPortals} from '../scripts/m11/walk-portals.mjs';
import {chooseSpot,travelControls} from './travel-controls.mjs';

const stage = process.env.GAME_STAGING_DIR ?? fileURLToPath(new URL('../dist/staging/adventure-island/', import.meta.url));
test('Victoria offline navigation, cache churn, music and viewport changes', {timeout:600000}, async t=>{
  const dir = resolve(stage), report = resolve('.work/m11/desktop');
  await mkdir(report,{recursive:true});
  await verifyPreview(dir);
  const {bundleId} = JSON.parse(await readFile(resolve(dir,'installation-launch.json')));
  const server = createGameServer(dir);
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>{server.closeAllConnections();server.close()});
  const browser = await launchChromium();
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:960,height:640},deviceScaleFactor:2});
  const {ready} = await travelControls(page);
  const errors=[], trips=[], messages=[];
  page.on('console',event=>{if(['error','warning'].includes(event.type()))messages.push(event.text().slice(0,700))});
  page.on('pageerror',e=>errors.push(e.message));
  const scenario=process.env.M11_SCENARIO ?? 'pilot';
  const events=[];
  const suffix=['dock','subway'].includes(scenario)? '-'+scenario : '';
  t.after(()=>writeFile(resolve(report,bundleId+suffix+'.json'),JSON.stringify({bundleId,scenario,trips,events,errors,messages},null,2)));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await ready('910000000',300000);
  await page.waitForFunction(()=>document.documentElement.dataset.loomrealmOffline==='confirmed');
  await page.context().setOffline(true);
  await page.reload();
  await ready('910000000');
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.loomrealmOffline),'local');
  const routes = {
    pilot:[['010','100000000'],['030','222000000'],['010','100000000'],
      ['010','100000100'],['010','100000200'],['020','200000000'],['030','222000000'],['010','100000000']],
    training:[['010','104040002'],['030','222000000'],['010','104040001'],['010','101010103'],
      ['010','101030109'],['010','103030200'],['010','104040002']],
    swamp:[['010','107000000'],['030','222000000'],['010','107000200'],['010','106010100'],['010','107000000']],
    dungeon:[['012','105040305'],['040','230040200'],['012','105040305'],['012','105050200'],
      ['012','105090000'],['012','105090900'],['012','105040302'],['012','105040305']],
    dock:[['010','120010000']],
    subway:[['010','103000000']],
    coast:[['010','110000000'],['030','222000000'],['010','120010000'],['011','120000100'],
      ['011','120000300'],['012','105040305'],['010','110000000']],
  };
  const route=routes[scenario];
  assert.ok(route);
  for(const [region,id] of route){
    await page.keyboard.press('Enter',{delay:60});
    await page.locator('wt-basic-menu [data-key=map-router]').click({timeout:5000});
    const router=page.locator('wt-map-router dialog[open]');
    const tab=router.locator('#WorldMap'+region);
    await tab.click();
    await router.locator('#WorldMap'+region+'[aria-selected=true]').waitFor();
    const map=router.locator('wt-world-map[data-render-state=ready]');
    const to=await map.evaluate((v,id)=>v.data.region.spots.find(s=>s.action.targetMapId===id)?.id,id);
    assert.ok(to,id);
    await chooseSpot(page,to);
    await page.waitForFunction(()=>document.querySelector('wt-map-router')?.ready,null,{timeout:5000});
    await page.waitForTimeout(240);
    const start=Date.now();
    await page.keyboard.down('KeyZ');
    try{await ready(id,38000)}
    catch(error){
      const blocked=await page.evaluate(()=>{
        const m=document.querySelector('wt-map-router');
        const d=document.querySelector('ms-viewport-frame')?.diagnostics();
        return {selected:m?.selected,ready:m?.ready,spot:m?.map?.cursor?.dataset.spotId,
          map:document.querySelector('ms-scene-view')?._data?.mapId,phase:d?.transition,
          state:d?.presentation, failure:window.__loomrealmPwa?.failure};
      });
      messages.push(blocked);
      messages.push(await page.evaluate(()=>{
        const v=document.querySelector('ms-viewport-frame');
        const failed=[];
        for(const el of document.querySelectorAll('[data-render-state=error],[data-render-state=invalid],[data-render-state=loading],[data-render-state=failed]')){
          if(failed.length<15)failed.push([el.localName,{...el.dataset}]);
        }
        return {diag:v?.diagnostics(),text:document.body.innerText.slice(-300),failed};
      }));
      await page.screenshot({path:resolve(report,bundleId+'-blocked.png')});
      throw error;
    }finally{await page.keyboard.up('KeyZ')}
    const holdMs=Date.now()-start;
    await page.waitForTimeout(1600);
    const snap=await page.evaluate(()=>{
      const service=document.querySelector('ms-viewport-frame').getRenderResourceService();
      const {bytes,entries,evictions,decodes,active,queued}=service.diagnostics();
      const music=document.querySelector('ms-audio[group=bgm]');
      return {bytes,entries,evictions,decodes,active,queued,track:music?.dataset.track,state:music?.dataset.state,
        audio:document.querySelectorAll('ms-audio[group=bgm]').length,
        menus:document.querySelectorAll('wt-map-router,wt-basic-menu').length,
        scenes:document.querySelectorAll('ms-scene-view').length};
    });
    trips.push({id,to,holdMs,snap});
    assert.ok(snap.scenes===1 && snap.audio===1 && !snap.menus && snap.track,JSON.stringify(snap));
    if(suffix){
      await walkPortals(scenario,{
        ev:expression=>page.evaluate(expression),
        key:(code,down)=>down?page.keyboard.down(code):page.keyboard.up(code),
        ready,events,
      });
      break;
    }
    if(scenario==='swamp' && id==='107000000'){
      await page.waitForTimeout(2200);
      for(const direction of ['ArrowRight','ArrowLeft','ArrowDown']){
        await page.keyboard.down(direction);
        try {await page.keyboard.press('KeyZ',{delay:150});await page.waitForTimeout(direction==='ArrowDown'?750:900)}
        finally{await page.keyboard.up(direction)}
        if(direction!=='ArrowDown')await page.waitForTimeout(500);
      }
      for(const code of ['KeyQ','KeyE','KeyX']){
        await page.keyboard.press(code,{delay:2300});await page.waitForTimeout(600);
        const status=await page.evaluate(()=>({map:document.querySelector('ms-scene-view')?._data?.mapId,
          failure:window.__loomrealmPwa?.failure,body:document.body.innerText.slice(-700)}));
        assert.equal(status.map,id,JSON.stringify(status));
      }
    }
    if(trips.length===1){
      for(const [width,height] of [[390,844],[960,640]]){
        await page.setViewportSize({width,height});
        await page.keyboard.down('ArrowLeft');
        try{await page.waitForTimeout(1800)}finally{await page.keyboard.up('ArrowLeft')}
        await ready(id);
        await page.screenshot({path:resolve(report,bundleId+'-'+width+'.png')});
      }
    }
  }
  if(!suffix)assert.notEqual(trips[0].snap.track,trips[1].snap.track);
  assert.equal(trips[0].snap.track,trips.at(-1).snap.track);
  assert.deepEqual(errors,[]);
  t.diagnostic(JSON.stringify({bundleId,trips:trips.map(t=>[t.id,t.holdMs])}));
});
