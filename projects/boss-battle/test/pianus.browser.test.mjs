import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolve} from 'node:path';
import {projectRoot} from '../scripts/content.mjs';
import {RENDER_RESOURCE_DEFAULTS} from '../../../src/presentation/resources/render-resource-service.mjs';
import {playArena,selectBossSettings} from './play-arena.mjs';
import {publicCave} from './pianus-fixture.mjs';

const cave='230040420',market='910000000';
const jobs=['dragon-knight','chief-bandit','fire-poison','blaze-wizard','brawler','ice-lightning'];
for (const side of ['right','left']) for (const role of jobs) {
  test(side+' Pianus PWA '+role+' clears and returns',{timeout:350000},async t=>{
    const dir=resolve(projectRoot,'.work/pianus',side);
    const stage=publicCave ? undefined : resolve(dir,'staging/boss-battle');
    const out=resolve(dir,publicCave?'public-browser':'browser',role);
    await playArena({role,out,stage,traceName:'fishTrace'},async ({page,report,screenshot,arrived,music,move,errors})=>{
      if (publicCave) await selectBossSettings(page,{pianusMode:side});
      await move(1025);
      await page.evaluate(()=>{
        const peak={inUse:0,bytes:0,refs:0},events=[],actions=[],shields=[];
        const begin=performance.now();
        window.fishTrace={peak,events,actions,shields};
        function sample() {
          const hud=document.querySelector('bb-altar-status');
          const mob=document.querySelector('ms-mob');
          if (hud && mob) {
            const now=Math.round(performance.now()-begin);
            const phase=hud.dataset.phase;
            if (phase!==events.at(-1)?.phase) events.push({phase,now});
            const text=hud.shadowRoot.querySelector('header small').textContent;
            if (/物免|魔免/.test(text) && shields.at(-1)!==text) shields.push(text);
            const action=mob.getAttribute('action');
            if (action!==actions.at(-1)) actions.push(action);
            const service=globalThis[Symbol.for('adventure-island.render-resources.v1')]?.clients.get(mob._context?.resources);
            if (service) {
              const s=service.diagnostics();
              s.inUse=[...service.records.values()].reduce((n,e)=>n+(e.refs?e.bytes:0),0);
              for (const key of Object.keys(peak)) peak[key]=Math.max(peak[key],s[key]);
            }
          }
          if (!fishTrace.stop) requestAnimationFrame(sample);
        }
        sample();
      });
      const k=page.keyboard, right=side==='right', direction=right?'ArrowRight':'ArrowLeft';
      await k.press('ArrowUp',{delay:60});
      await arrived(cave);
      await music('Bgm12/AquaCave');
      const hud=page.locator('bb-altar-status');
      assert.equal(await hud.getAttribute('data-phase'),'waiting');
      const step=async ()=>page.evaluate(()=>{
        const actor=document.querySelector('ms-avatar,ms-morph');
        const status=document.querySelector('bb-altar-status');
        return {x:Number(actor.parentElement.getAttribute('world-x')),y:Number(actor.parentElement.getAttribute('world-y')),
          face:actor.getAttribute('facing'),morph:actor.tagName==='MS-MORPH',phase:status.dataset.phase,
          cleanse:!status.shadowRoot.querySelector('.cleanse').hidden,
          line:[...document.querySelectorAll('ms-effect[visible="true"]')].some(e=>e._data?.clip.frames[0]?.resource.key.startsWith('mob/8510100/warning/') && e._data.clip.frames[0].height===10),
          shield:/物免|魔免/.test(status.shadowRoot.querySelector('header small').textContent)};
      });
      const deadline=performance.now()+250000;
      let walking=false,attacking=false,opener=false,since=0;
      const saved=new Set();
      const capture=async name=>{if (!saved.has(name)) {saved.add(name);await screenshot(name);}};
      while (performance.now()<deadline) {
        const st=await step();
        if (st.phase==='victory') break;
        if (st.phase==='active') await capture('live');
        if (st.line) await capture('line');
        if (st.shield) await capture('immune');
        if (st.cleanse) await k.press('KeyC');
        const approach=(right ? st.x<420 : st.x> -340) || st.face!==(right?'right':'left');
        if (approach!==walking) {
          if (approach) await k.down(direction);
          else await k.up(direction);
          walking=approach;
        }
        if (right && st.y===168 && st.x>155 && st.x<245) await k.press('KeyZ',{delay:40});
        if (approach || st.phase!=='active') {
          if (attacking) {await k.up('KeyE');attacking=false;}
        } else if ((role==='brawler' && !st.morph && performance.now()-since>2200) ||
            (!opener && ['blaze-wizard','ice-lightning'].includes(role))) {
          if (attacking) {await k.up('KeyE');attacking=false;}
          await k.press('KeyV',{delay:70});
          opener=true;
          since=performance.now();
        } else if (!attacking) {await k.down('KeyE');attacking=true;}
        await page.waitForTimeout(85);
      }
      await k.up('KeyE');
      await k.up(direction);
      assert.equal(await hud.getAttribute('data-phase'),'victory');
      report.result=await hud.locator('.result span').textContent();
      assert.match(report.result,/中央光门/);
      await screenshot('victory');
      const trace=await page.evaluate(()=>{fishTrace.stop=true;return fishTrace;});
      assert.deepEqual(trace.events.map(e=>e.phase),['waiting','active','dying','victory']);
      assert.ok(trace.actions.includes('die1') && trace.peak.inUse>0);
      assert.ok(trace.peak.bytes<=RENDER_RESOURCE_DEFAULTS.maxDecodedBytes);
      assert.equal(await page.locator('ms-damage-number[visible=true]').count(),0);
      // Reach the rope from the floor. Holding up through dismount cannot activate out00.
      await page.waitForTimeout(550);
      const back=right?'ArrowLeft':'ArrowRight';
      await move(right?150:36);
      await k.down('ArrowUp');
      await k.down(back);
      try {
        await page.waitForFunction(()=>Number(document.querySelector('ms-avatar,ms-morph').parentElement.getAttribute('world-y'))<145,
          null,{timeout:4000});
        await k.up(back);
        await page.waitForFunction(()=>Number(document.querySelector('ms-avatar,ms-morph').parentElement.getAttribute('world-y'))===18,
          null,{timeout:6000});
        await page.waitForTimeout(300);
        assert.equal(await hud.getAttribute('data-phase'),'victory');
      } finally {await k.up(back);await k.up('ArrowUp');}
      await page.waitForTimeout(130);
      await k.press('ArrowUp',{delay:65});
      await arrived(market);
      await music('Bgm00/FloralLife');
      assert.equal(await hud.count(),0);
      assert.equal(await page.locator('ms-mob,bb-core-preload').count(),0);
      await k.press('ArrowUp',{delay:60});
      await arrived(cave);
      assert.equal(await hud.getAttribute('data-phase'),'waiting');
      assert.deepEqual(errors,[]);
      report.returned=true;
      t.diagnostic(JSON.stringify({side,role,result:report.result,peak:trace.peak,shields:trace.shields.length}));
    });
  });
}
