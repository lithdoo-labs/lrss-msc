/** Opt-in offline smoke matrix on the final package. Real key presses,
 * no edits to the live character, simulation, spawn rules or route. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {launchChromium} from '../../../src/presentation/components/cms-actor/test/harness.mjs';
import {createGameServer, verifyPreview} from '../scripts/test-hub/serve.mjs';
import {chooseSpot,travelControls} from './travel-controls.mjs';
import {stats} from '../scripts/m11/metrics.mjs';

const staging=process.env.GAME_STAGING_DIR ?? process.env.M11_ROLES_DIR;
const roles=['dragon-knight','brawler','ice-lightning','fire-poison','blaze-wizard','bishop','archer',
  'marksman','night-lord','chief-bandit','captain','dawn-warrior','paladin','hero','striker'];

function recordWindow(){
  const frames=[],actions=new Set(),clips=new Set();
  let running,damagePeak=0,mobCount=0;
  function record(t){
    frames.push(t);
    const actor=document.querySelector('ms-avatar,ms-morph');
    if(actor)actions.add(actor.localName+'/'+actor.getAttribute('action'));
    mobCount=Math.max(mobCount,document.getElementsByTagName('ms-mob').length);
    const visible=tag=>Array.from(document.getElementsByTagName(tag))
      .filter(e=>e.parentElement?.getAttribute('visible')==='true');
    damagePeak=Math.max(damagePeak,visible('ms-damage-number').length);
    for(const node of visible('ms-effect')){
      const path=node._data?.clip?.frames?.[0]?.resource?.key;
      if(path) clips.add(path);
    }
    running=requestAnimationFrame(record);
  }
  running=requestAnimationFrame(record);
  window.endRoleWindow=()=>{
    cancelAnimationFrame(running);
    delete window.endRoleWindow;
    return {frames,actions:[...actions],clips:[...clips],damagePeak,mobCount,
      map:document.querySelector('ms-scene-view')?._data?.mapId,failure:window.__loomrealmPwa?.failure};
  };
}

test('M11 role and skill evidence after cold offline entry into the training ground', {
  skip:!staging,timeout:900000,
}, async t=>{
  const dir=resolve(staging);
  await verifyPreview(dir);
  const {bundleId}=JSON.parse(await readFile(resolve(dir,'installation-launch.json')));
  const out=resolve('.work/m11/desktop',bundleId+'-roles.json');
  await mkdir(resolve('.work/m11/desktop'),{recursive:true});
  const server=createGameServer(dir);
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  t.after(()=>{server.closeAllConnections();server.close()});
  const browser=await launchChromium();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:960,height:640}});
  const errors=[],results=[];
  page.on('pageerror',e=>errors.push(e.message));
  const save=()=>writeFile(out,JSON.stringify({bundleId,results,errors},null,2));
  t.after(save);
  const {ready}=await travelControls(page);
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await ready('910000000',240000);
  await page.waitForFunction(()=>document.documentElement.dataset.loomrealmOffline==='confirmed');
  await page.context().setOffline(true);
  const id='104040002';
  for(const loadout of roles){
    const settings={loadout,speed:140,jump:123};
    await page.evaluate(v=>localStorage.setItem('adventure-island:world-travel:settings:v1',JSON.stringify(v)),settings);
    await page.reload();
    await ready('910000000');
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.loomrealmOffline),'local');
    await page.locator('wt-settings-launcher button').click();
    const panel=page.locator('wt-settings');
    await panel.locator('dialog[open]').waitFor();
    assert.deepEqual(await panel.evaluate(el=>el.data.active),settings);
    await panel.locator('header button').click();
    await panel.waitFor({state:'detached'});
    await page.waitForTimeout(350);
    await page.keyboard.press('Enter',{delay:70});
    await page.locator('wt-basic-menu [data-key=map-router]').click({timeout:8000});
    const router=page.locator('wt-map-router dialog[open]');
    await router.locator('#WorldMap010').click();
    await router.locator('#WorldMap010[aria-selected=true]').waitFor();
    const map=router.locator('wt-world-map[data-render-state=ready]');
    const spot=await map.evaluate((v,id)=>v.data.region.spots.find(p=>p.action.targetMapId===id).id,id);
    await chooseSpot(page,spot);
    await page.waitForTimeout(300);
    await page.keyboard.down('KeyZ');
    try{await ready(id,35000)}finally{await page.keyboard.up('KeyZ')}
    await page.waitForTimeout(700);
    const windows=[];
    // A defeated monster leaves the scene. Check the full population before
    // the first key press, then report live counts separately for each window.
    const initialCount=await page.locator('ms-mob').count();
    assert.equal(initialCount,106);
    results.push({loadout,initialCount,windows});
    for(const [code,holdMs] of [['KeyQ',1650],['KeyE',1500],['KeyV',650],['KeyX',1550],['KeyQ',1900]]){
      await page.evaluate(recordWindow);
      await page.keyboard.press(code,{delay:holdMs});
      await page.waitForTimeout(600);
      const {frames,...evidence}=await page.evaluate(()=>window.endRoleWindow());
      windows.push({code,holdMs,...evidence,intervals:stats(frames)});
      assert.ok(!evidence.failure && evidence.map===id,JSON.stringify(evidence));
      assert.ok(evidence.mobCount>0 && evidence.mobCount<=initialCount);
    }
    t.diagnostic(loadout+' damage-number peaks '+windows.map(w=>w.damagePeak).join('/'));
    await save();
  }
  assert.deepEqual(errors,[]);
});
