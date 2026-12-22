/** Isolated starting point for a real worker, keyboard, and renderer trip. */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import {decodeEntry, compressFields} from '../test-hub/field-codec.mjs';
import assert from 'node:assert/strict';
import { buildAdventureIslandPwaStaging } from '../pwa/build-staging.mjs';
import { createGameServer } from '../test-hub/serve.mjs';
const { chromium } = createRequire(
  new URL('../../../../frameworks/loom-realm/package.json', import.meta.url),
)('playwright');
// Each test starts on an authored foothold by the source portal. The worker,
// destination maps, service worker, keyboard handling and clock are unmodified.
const routes = {
  terrace: ['220000000', -96, 29, 2, 6, '220010500', 0],
  clouds: ['220010000', -817, 132, 4, 0, '220010001', 0],
  sky: ['220010500', 978, 132, 4, 0, '220010600', 0],
  factory: ['220010500', 129, 26, 4, 0, '220020300', 1],
  machines: ['220020300', -149, 95, 1, 9, '220030200', 1],
  knight: ['220010000', -937, -108, 4, 16],
  sealed: ['220030200', 135, 14, 3, 15],
  tunnel: ['220030200', 135, 14, 3, 15, '220040200', 0, -96, 132],
  peak: ['220060300', 849, 3638, 3, 0, '220060400', 0, -16, -1962],
  gatekeeper: ['220080000', -2107, -332, 5, 0, '220060400', 0, -16, 586],
  phantom: ['220070300', 15, 1180, 3, 28, '220070301', 0, -734, -266],
  clocktower: ['220070400', -1970, -16, 3, 1, '220080000', 1, -332, 1590],
  meadow: ['221040000', -2313, 806, 3, 0],
  native: ['221040200', -1395, 866, 3, 0, '221040201', 0],
  summon: ['221040301', -4390, 416, 0, 5],
  prairie: ['221000000', -629, 158, 5, 0, '221030000', 1],
  bunker: ['221030300', 2119, 506, 1, 26, '221030301', 0],
  commander: ['221040200', -2366, 806, 3, 0, '221040300', 0],
  entrance: ['221040400', -3630, -184, 2, 9, '221040401', 0],
  base: ['221040401', -4205, 96, 1, 34, '221040402', 0],
  hidden: ['221020700', -1, 1432, 4, 14, '221020701', 0],
  shop: ['220000000', 1466, -677, 0, 85, '220000001', 2],
  home: ['220000300', -2269, 102, 5, 0, '220000301', 1],
  hangar1: ['221000100', 90, 188, 3, 0, '221000200', 6, -3342],
  hangar2: ['221000100', 2, 188, 3, 0, '221000200', 6, -1361],
  hangar3: ['221000100', 160, 188, 3, 0, '221000200', 6, 643],
  floor101: ['221024400', 168, 5, 4, 33, '221024500', 1],
  control: ['222020300', 172, -84, 4, 26, '222020400', 1],
  // Stationary 4230105 at (-690,-265). A patrolling target can leave melee
  // range before the first attack, especially during a cold audio decode.
  'normal-combat': ['200030000', -750, -265, 3, 15],
  'audio-combat': ['200010000', -650, -337, 3, 20],
  audio: ['200000001', 308, 187, 2, 1, '200000000', 30],
  city: ['220000500', -2004, 102, 3, 0, '220000000', 35],
  village: ['220000000', -3498, 102, 3, 0, '220000300', 3],
  tower: ['220000400', -3288, -258, 3, 0, '221024400', 3],
  combat: ['221021100', 166, 4874, 3, 57, '221021200', 0],
  headquarters: ['221000400', -392, 818, 3, 0, '221000000', 17],
};
const mode = process.argv[2]?.slice(2) ?? 'elevator';
assert.ok(mode === 'elevator' || Object.hasOwn(routes, mode));
const [startId, worldX, worldY, layer, zM, targetId, npcCount, landingY, returnX] = routes[mode] ?? [
  '222020100',
  -139,
  290,
  3,
  24,
];
const deepTrip=returnX!==undefined;
const name = mode==='peak' ? 'm10-peak-test' : deepTrip || ['terrace','clouds','sky','factory','machines','knight','sealed'].includes(mode)
  ? 'm10-factory-test' : 'm9-' + mode + '-test';
const stagingDir = resolve('dist/staging', name);
const payloadOutputFile = resolve('dist', name + '.json');
await buildAdventureIslandPwaStaging({
  stagingDir,
  payloadOutputFile,
  runPayloadBuilder: async ({ outputFile }) => {
    const payload = JSON.parse(await readFile(process.env.GAME_PAYLOAD ?? 'dist/adventure-island-installation-bundle.json'));
    const fields = payload.content.filter((e) => e.namespace === 'struct.AdventureFieldPlan');
    const start = decodeEntry(fields.find((e) => e.key === 'map' + startId));
    Object.assign(start.fieldState.player, { worldX, worldY, layer, zM });
    const boot = fields.find((e) => e.key === 'bootstrap');
    const {audio, format, skillStamp} = JSON.parse(Buffer.from(boot.body, 'base64'));
    boot.body = Buffer.from(JSON.stringify(start)).toString('base64');
    if (format) compressFields([boot], audio, skillStamp);
    await writeFile(outputFile, JSON.stringify(payload));
    return { outputFile };
  },
});
const server = createGameServer(stagingDir);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const errors = [];
  let busy = false;
  page.on('response', r => {
    if (r.status() === 429) {
      busy = true;
      console.warn('Content busy:', new URL(r.url()).pathname);
    }
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 500));
  });
  const sample = () =>
    page.evaluate(() => {
      const host = document.querySelector('ms-avatar,ms-morph')?.parentElement;
      const door = document.querySelector('ms-reactor');
      return {
        map: document.querySelector('ms-scene-view')?._data?.mapId,
        x: host?.getAttribute('world-x'),
        y: host?.getAttribute('world-y'),
        frame: door?._data?.frameIndex,
        state: document.querySelector('ms-viewport-frame')?.diagnostics?.().presentation?.state,
        product: document.documentElement.dataset.loomrealmProduct,
        error:
          document.documentElement.dataset.loomrealmPresentationError ?? window.__loomrealmPwa?.failure,
        preparation: document.querySelector('ms-viewport-frame')?.diagnostics?.().preparation?.error,
      };
    });
  if (deepTrip) await page.addInitScript(()=>{
    // Diagnostics report decoded renderer bytes, not the process or GPU RSS.
    window.travelSamples={peak:0,frames:0};
    function observe(){
      const resources=document.querySelector('ms-viewport-frame')?.diagnostics?.({includeResources:true})?.resources;
      if (resources) {
        window.travelSamples.peak=Math.max(window.travelSamples.peak,resources.bytes);
        window.travelSamples.frames++;
      }
      requestAnimationFrame(observe);
    }
    requestAnimationFrame(observe);
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/pwa/v2/world-travel/');
  let booting = true;
  const wait = async (map) => {
    try {
      for (let attempt=0; ; attempt++) {
        const status = await page.waitForFunction(id => {
          const diagnostics = document.querySelector('ms-viewport-frame')?.diagnostics?.();
          if (document.documentElement.dataset.loomrealmProduct === 'failed' ||
            diagnostics?.preparation?.state === 'error') return 'error';
          return document.querySelector('ms-scene-view')?._data?.mapId === id &&
            diagnostics?.presentation?.state === 'ready' && diagnostics.transition.phase === 'idle' && 'ready';
        }, map, { timeout: booting ? Number(process.env.GAME_INSTALL_TIMEOUT_MS ?? (deepTrip ? 240000 : 120000)) : 65000 });
        if (await status.jsonValue() === 'ready') break;
        if (!busy || attempt > 0) throw new Error('map preparation failed');
        busy = false;
        await page.waitForTimeout(1000);
        await page.getByRole('button',{name:'Retry',exact:true}).click();
        await page.waitForFunction(()=>document.querySelector('ms-viewport-frame')?.diagnostics?.().preparation?.state !== 'error');
      }
    } catch (err) {
      console.log(await sample(), errors);
      throw err;
    }
    booting = false;
    console.log(await sample());
  };
  const up = () => page.keyboard.press('ArrowUp', { delay: 100 });
  // If contact pushed the character out of a gate, approach it again via
  // keyboard input. Do not reset the scene or suppress ordinary attacks.
  async function enterGate(id,x,y) {
    const deadline=Date.now()+20000;
    while(Date.now()<deadline) {
      const s=await sample();
      if(s.map!==id) return;
      const dx=x-Number(s.x);
      if(Math.abs(dx)<=16 && Math.abs(y-Number(s.y))<=45) {
        await up();
        await page.waitForTimeout(500);
        continue;
      }
      await page.keyboard.press(dx>0?'ArrowRight':'ArrowLeft',{delay:Math.min(250,Math.max(60,Math.abs(dx)*4))});
      await page.waitForTimeout(100);
    }
    throw Error('Could not re-enter gate '+id+' '+JSON.stringify(await sample()));
  }
  const open = () =>
    page.waitForFunction(() => document.querySelector('ms-reactor')?._data?.frameIndex === 0);
  if (mode === 'knight') {
    await wait(startId);
    await page.keyboard.press('KeyC');
    const icon = () => page.evaluate(() => [...document.querySelectorAll('ms-effect')].some(el =>
      el._data?.presentation?.effectKey?.startsWith('m10:selfBuff:')));
    assert.ok(!(await icon()));
    for (let i=0;i<5 && !(await icon());i++) {
      await page.keyboard.press('KeyE',{delay:60});
      await page.waitForTimeout(1500);
    }
    assert.ok(await icon(), 'missing knight status after hit');
    await page.waitForTimeout(1000);
    assert.ok(await icon(), 'status must outlast the action');
    console.log('knight self buff passed');
  } else if (mode === 'sealed') {
    await wait(startId);
    await up();
    await page.waitForTimeout(1200);
    await wait(startId);
    assert.equal(await page.locator('ms-reactor').count(),4);
    console.log('time tunnel remains closed');
  } else if (mode === 'meadow') {
    await wait(startId);
    const land = y => page.waitForFunction(target =>
      document.querySelector('ms-avatar')?.parentElement?.getAttribute('world-y')===String(target),y);
    await page.keyboard.down('ArrowUp');
    await page.keyboard.press('KeyZ',{delay:60});
    await land(446);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.down('ArrowDown');
    await land(806);
    await page.keyboard.up('ArrowDown');
    console.log('meadow ladder 10 both ways passed');
  } else if (mode === 'summon') {
    await wait(startId);
    assert.equal(await page.locator('ms-mob').count(),9);
    await page.keyboard.press('KeyC');
    const birth=page.waitForFunction(()=>[...document.querySelectorAll('ms-effect')].some(el=>
      el._data?.presentation?.effectKey?.startsWith('m86:summon:')),null,{timeout:20000});
    await page.keyboard.press('KeyE',{delay:60});
    await birth;
    const count=await page.locator('ms-mob').count();
    assert.ok(count>9 && count<=11);
    await page.waitForFunction(()=>![...document.querySelectorAll('ms-effect')].some(el=>
      el._data?.presentation?.effectKey?.startsWith('m86:summon:')));
    assert.equal(await page.locator('ms-mob').count(),count);
    console.log('commander summon and birth effect passed',count);
  } else if (mode === 'normal-combat') {
    await wait(startId);
    await page.keyboard.press('KeyC');
    await page.waitForFunction(() => document.querySelector('ms-audio[group=skill]')?.dataset.state === 'ready');
    for (const [key,skill] of [['KeyQ','5001002'],['KeyE','5001001']]) {
      const hit = () => page.evaluate(id => [...document.querySelector('ms-audio[group=skill]').seen]
        .some(event => event.includes(':hit'+id+':')),skill);
      for (let i = 0; i < 3 && !await hit(); i++) {
        await page.keyboard.press(key,{delay: 50});
        await page.waitForTimeout(1100);
      }
      console.log(await sample(),await page.locator('ms-audio[group=skill]').evaluate(el=>[...el.seen]));
      assert.ok(await hit(), skill+' must commit damage on a live mob');
    }
    assert.equal(await page.locator('ms-avatar').count(), 1);
    console.log('ordinary avatar damage and Hit playback passed');
  } else if (mode === 'audio-combat') {
    await wait(startId);
    await page.keyboard.press('KeyC');
    await page.waitForFunction(() => document.querySelector('ms-audio[group=mob]')?.dataset.state === 'ready');
    await page.keyboard.press('KeyV', {delay: 60});
    await page.waitForFunction(() => document.querySelector('ms-audio[group=skill]')?.dataset.lastClip === '5121003');
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(i % 2 ? 'KeyQ' : 'KeyE', {delay: 70});
      await page.waitForTimeout(800);
      if (await page.evaluate(() => Array.from(document.querySelector('ms-audio[group=mob]').seen)
        .some(key => key.includes(':Damage:')))) break;
    }
    const played = await page.evaluate(() => Array.from(document.querySelectorAll('ms-audio[data-plays]'),
      el => ({group:el.getAttribute('group'), plays:el.dataset.plays, last:el.dataset.lastClip, ids:[...el.seen]})));
    console.log(played);
    assert.ok(played.find(p => p.group === 'mob')?.ids.some(key => key.includes(':Damage:')));
    assert.ok(played.find(p => p.group === 'skill')?.plays > 1);
    assert.ok(played.find(p => p.group === 'skill')?.ids.some(id => /:hit512100[45]:/.test(id)));
  } else if (targetId) {
    await wait(startId);
    let music;
    if (mode === 'audio') {
      await page.keyboard.press('KeyC');
      await page.waitForFunction(() => document.querySelector('ms-audio[group=bgm]')?.music?.currentTime > 0);
      music = await page.evaluateHandle(() => document.querySelector('ms-audio[group=bgm]').music);
    }
    if (deepTrip || mode==='clouds' || mode==='sky') await enterGate(startId,worldX,worldY);
    else await up();
    await wait(targetId);
    if (music) assert.ok(await page.evaluate(original =>
      document.querySelector('ms-audio[group=bgm]')?.music === original && !original.paused, music));
    assert.equal(await page.locator('ms-npc').count(), npcCount);
    if (targetId === '221000200') {
      assert.equal(await page.locator('ms-reactor').count(), 9);
      await page.waitForFunction(y => Number(document.querySelector('ms-avatar')?.parentElement?.getAttribute('world-y')) === y, landingY);
    }
    if (mode === 'factory' || mode === 'machines') {
      assert.equal(await page.locator('ms-reactor').count(),4);
      assert.equal(await page.locator('ms-mob').count(),mode === 'factory' ? 28 : 35);
    }
    if (mode === 'native') assert.equal(await page.locator('ms-mob').count(),21);
    if (mode === 'bunker' || mode === 'base')
      assert.equal(await page.locator('ms-reactor').count(),mode === 'base' ? 1 : 8);
    if (['combat','tower','commander','hidden'].includes(mode)) assert.ok((await page.locator('ms-mob').count()) > 0);
    if (deepTrip) {
      if (mode==='clocktower') assert.equal(await page.locator('ms-reactor').count(),3);
      if (mode==='phantom' || mode==='gatekeeper' || mode==='peak')
        assert.equal(await page.locator('ms-mob').count(),mode==='phantom'?14:2);
      await enterGate(targetId,returnX,landingY);
    } else if(mode==='sky') await enterGate(targetId,-977,132);
    else await up();
    await wait(startId);
    if (deepTrip) {
      const resources=()=>page.evaluate(()=>{
        const {bytes,refs,decodes,evictions}=document.querySelector('ms-viewport-frame')
          .diagnostics({includeResources:true}).resources;
        return {...window.travelSamples,bytes,refs,decodes,evictions};
      });
      const cold=await resources();
      await enterGate(startId,worldX,worldY);
      await wait(targetId);
      await enterGate(targetId,returnX,landingY);
      await wait(startId);
      const warm=await resources();
      assert.ok(cold.frames>0 && cold.peak>0 && warm.peak<=256*1024*1024);
      console.log('Decoded cache',JSON.stringify({mode,cold,warm}));
    }
    if (music) assert.ok(await page.evaluate(original =>
      document.querySelector('ms-audio[group=bgm]')?.music === original && !original.paused, music));
  } else {
    await wait('222020100');
    await open();
    await up();
    await wait('222020110');
    await wait('222020111');
    await wait('222020200');
    await open();
    await page.keyboard.down('ArrowLeft');
    try {
      await page.keyboard.press('KeyZ', { delay: 100 });
      await page.waitForFunction(
        () =>
          Number(document.querySelector('ms-avatar,ms-morph')?.parentElement?.getAttribute('world-x')) <=
          -116,
      );
    } finally {
      await page.keyboard.up('ArrowLeft');
    }
    await page.waitForTimeout(1100);
    if (Number((await sample()).y) === 2040) {
      await page.keyboard.press('KeyZ', { delay: 100 });
      await page.waitForTimeout(1200);
    }
    const platform = await sample();
    console.log(platform);
    // The sloping approach and the upper lip both lie inside in00's trigger box.
    assert.ok(Math.abs(Number(platform.y) - 1963) <= 50 && Math.abs(Number(platform.x) + 133) <= 20);
    await up();
    await wait('222020210');
    await wait('222020211');
    await wait('222020100');
    await open();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
