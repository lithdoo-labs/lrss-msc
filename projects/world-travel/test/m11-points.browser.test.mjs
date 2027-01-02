// Offline sweep of the installed full release. Keep every failed
// destination in the report. Recovery only resets the page for the next one.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import test from 'node:test';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {createGameServer} from '../scripts/test-hub/serve.mjs';
import {installedMaps} from './world-map-installed.mjs';
import {chooseSpot,travelControls} from './travel-controls.mjs';

const game = fileURLToPath(new URL('../', import.meta.url));
const stage = process.env.GAME_STAGING_DIR ?? resolve(game, 'dist/staging/adventure-island');
test('every installed World Travel point works offline with keyboard input',
  {timeout:3600000}, async t=>{
    const dir=resolve(stage);
    const {bundleId, plan} = await installedMaps();
    const points = Object.entries(plan.regions).flatMap(([region, {spots}]) =>
      spots.map(({id, name, action}) => ({label:region+'/'+id, name, action})));
    assert.ok(points.length);
    assert.equal(new Set(points.map(p=>p.label)).size,points.length);
    const results=[],errors=[];
    const out=resolve('.work/m11/desktop');
    await mkdir(out,{recursive:true});
    const save=()=>writeFile(resolve(out,bundleId+'-points.json'),JSON.stringify({bundleId,results,errors},null,2));
    const server=createGameServer(dir);
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    t.after(()=>{server.closeAllConnections();server.close()});
    const browser=await launchChromium();
    t.after(()=>browser.close());
    t.after(save);
    const page=await browser.newPage({viewport:{width:960,height:640},deviceScaleFactor:2});
    page.on('pageerror',e=>errors.push({point:results.at(-1)?.label,message:e.message}));
    const {ready}=await travelControls(page);
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    await ready('910000000',300000);
    await page.context().setOffline(true);
    const cold=async()=>{
      await page.reload();
      await ready('910000000');
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.loomrealmOffline),'local');
    };
    await cold();
    const dialog=page.locator('wt-map-router dialog[open]');
    const view=dialog.locator('wt-world-map[data-render-state=ready]');
    const selected=async region=>{
      await dialog.locator('#'+region+'[aria-selected=true]').waitFor({timeout:6000});
      await view.locator('.cursor:visible').waitFor({timeout:6000});
      await page.waitForFunction(id=>{
        const m=document.querySelector('wt-map-router');
        return m?.ready && m.map?.shown && m.selected===id;
      },region,{timeout:6000});
    };
    const seen=new Set();
    for(const {label,name,action} of points){
      const [region,id]=label.split('/');
      const row={label};
      results.push(row);
      try{
        await page.keyboard.press('Enter',{delay:90});
        await page.locator('wt-basic-menu [data-key=map-router]').click({timeout:5000});
        await dialog.locator('#'+region).click({timeout:5000});
        await selected(region);
        await chooseSpot(page,id);
        // Measure the ring in screen coordinates, independently of spotAnchor.
        const info=await view.evaluate(v=>{
          const {spots,background}=v.data.region;
          const s=spots.find(s=>s.id===v.cursor.dataset.spotId);
          const r=v.cursor.getBoundingClientRect(),c=v.canvas.getBoundingClientRect();
          const x=c.x+c.width*(s.position[0]+background.origin[0])/background.width;
          const y=c.y+c.height*(s.position[1]+background.origin[1])/background.height;
          const marker=spots.find(s=>s.mapIds.includes(v.data.mapId))?.id;
          return {id:s.id,name:s.name,action:s.action,marker,shown:!!v.marker?.canvas?.isConnected,
            errorPx:Math.max(Math.abs(r.x+r.width/2-x),Math.abs(r.y+r.height/2-y))};
        });
        Object.assign(row,info);
        assert.equal(info.id,id);
        assert.equal(info.name,name);
        assert.deepEqual(info.action,action);
        assert.ok(info.errorPx<=1);
        if(info.marker!==undefined && !info.shown){
          await view.locator('.surface canvas').nth(1).waitFor({timeout:3000});
          row.shown=true;
        }
        if(!seen.has(region)){
          await page.keyboard.press('KeyZ',{delay:220});
          await page.waitForTimeout(490);
          await selected(region);
          assert.equal(await view.evaluate(v=>v.cursor.dataset.spotId),id);
          row.cancelled=true;
          seen.add(region);
        }
        const start=Date.now();
        await page.keyboard.down('KeyZ');
        try {
          if(action.kind==='region') {
            await selected(action.targetRegionId);
            await page.waitForTimeout(750);
            await selected(action.targetRegionId);
          } else {
            await dialog.waitFor({state:'detached',timeout:8000});
            await ready(action.targetMapId,40000);
          }
        } finally {await page.keyboard.up('KeyZ')}
        row.ms=Date.now()-start;
        if(action.kind==='region'){
          await page.keyboard.press('KeyX',{delay:100});
          await dialog.waitFor({state:'detached',timeout:4000});
          // Returning from the map page may restore the pause menu.
          if(await page.locator('wt-basic-menu').count())await page.keyboard.press('KeyX',{delay:100});
          await page.locator('wt-basic-menu').waitFor({state:'detached',timeout:4000});
        } else {
          await page.waitForTimeout(2050);
          await ready(action.targetMapId,1000);
          const check=await page.evaluate(()=>({
            menu:document.querySelectorAll('wt-map-router,wt-basic-menu').length,
            scenes:document.querySelectorAll('ms-scene-view').length,
            bgm:document.querySelectorAll('ms-audio[group=bgm]').length,
          }));
          assert.deepEqual(check,{menu:0,scenes:1,bgm:1});
        }
        row.passed=true;
      }catch(error){
        row.failure=error.message.slice(0,400);
        console.log(label,row.failure);
        await save();
        // Stop immediately on a broken shared prerequisite.
        if(results.length>=3 && results.slice(-3).every(r=>r.failure))throw error;
        await cold();
      }
      if(results.length%10===0){
        await save();
        console.log('points',results.length,'failures',results.filter(r=>r.failure).length);
      }
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(results.filter(r=>r.failure).map(r=>r.label),[]);
  });
