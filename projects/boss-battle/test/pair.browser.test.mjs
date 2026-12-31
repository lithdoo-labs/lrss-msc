import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolve} from 'node:path';
import {projectRoot} from '../scripts/content.mjs';
import {RENDER_RESOURCE_DEFAULTS} from '../../../src/presentation/resources/render-resource-service.mjs';
import {playArena} from './play-arena.mjs';

const cave='230040420',market='910000000';
const jobs=['dragon-knight','chief-bandit','fire-poison','blaze-wizard','brawler','ice-lightning'];
for (const role of [...jobs,'handheld']) {
  const handheld=role==='handheld',job=handheld?'chief-bandit':role;
  test('Paired Pianus PWA '+role+' clears and returns',{timeout:810000},async t=>{
    const stage=resolve(projectRoot,'dist/staging/boss-battle');
    const sample=process.env.BB_PAIR_SAMPLE??'';
    assert.match(sample,/^\d{0,3}$/);
    const out=resolve(projectRoot,'.work/pair-browser'+(sample?'-'+sample:''),role);
    const context=handheld ? {viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true} : undefined;
    await playArena({role:job,out,stage,context,traceName:'fishTrace'},async ({page,report,screenshot,arrived,music,move,errors})=>{
      await move(1025);
      await page.evaluate(()=>{
        const peak={inUse:0,bytes:0,idleBytes:0,pendingBytes:0,refs:0,active:0,queued:0,raw:0};
        const events=[],actions=[[],[]],shields=[],frames=[],down=[];
        const begin=performance.now();
        let last=0,service;
        window.fishTrace={peak,events,actions,shields,down,width:innerWidth,height:innerHeight};
        function sample() {
          const hud=document.querySelector('bb-altar-status');
          const mobs=document.querySelectorAll('ms-mob');
          const now=Math.round(performance.now()-begin);
          if (hud && mobs.length && !fishTrace.done) {
            const phase=hud.dataset.phase;
            const buff=document.querySelector('bb-settings-launcher')?.shadowRoot.querySelector('.buff');
            if (phase==='active' && buff && !buff.hidden && hud.shadowRoot.querySelectorAll('.fish').length===2) {
              const box=hud.shadowRoot.querySelector('section').getBoundingClientRect(),icon=buff.getBoundingClientRect();
              fishTrace.pocket=true;
              if (box.right>icon.left && box.top<icon.bottom) fishTrace.overlap=true;
            }
            if (phase!==events.at(-1)?.phase) events.push({phase,now});
            if (last) frames.push(now-last);
            last=now;
            if (phase==='victory') {
              frames.sort((a,b)=>a-b);
              fishTrace.frames={count:frames.length,p95:frames[Math.floor(.95*frames.length)],worst:frames.at(-1),
                over100:frames.filter(x=>x>100).length};
              fishTrace.done=true;
            }
            for (const item of hud.shadowRoot.querySelectorAll('.fish')) {
              const text=item.querySelector('small').textContent;
              if (/物免|魔免/.test(text) && text!==shields.at(-1)) shields.push(text);
              if (text==='已击败' && !down.some(d=>d.side===item.dataset.side)) down.push({side:item.dataset.side,now});
            }
            for (const [i,m] of [...mobs].slice(0,2).entries()) {
              const name=m.getAttribute('action');
              if (name!==actions[i].at(-1)) actions[i].push(name);
            }
            service=globalThis[Symbol.for('adventure-island.render-resources.v1')]?.clients.get(mobs[0]._context?.resources)??service;
          }
          if (service) {
            const s=service.diagnostics();
            s.raw=s.reads.bytes;
            s.inUse=0;
            s.pendingBytes=0;
            for(const e of service.records.values()) {
              if(e.refs) s.inUse+=e.bytes;
              if(!e.bitmap) s.pendingBytes+=e.bytes;
            }
            s.idleBytes=s.bytes-s.inUse;
            fishTrace.last=s;
            for (const key of Object.keys(peak)) peak[key]=Math.max(peak[key],s[key]);
          }
          if (!fishTrace.stop) requestAnimationFrame(sample);
        }
        sample();
      });
      const k=page.keyboard;
      let right=true,direction='ArrowRight';
      await k.press('ArrowUp',{delay:60});
      await arrived(cave);
      await music('Bgm12/AquaCave');
      const hud=page.locator('bb-altar-status');
      assert.equal(await hud.getAttribute('data-phase'),'waiting');
      assert.equal(await page.locator('bb-core-preload').count(),2);
      if(job==='chief-bandit') await k.press('KeyV',{delay:70});
      const step=async ()=>page.evaluate(()=>{
        const actor=document.querySelector('ms-avatar,ms-morph');
        const status=document.querySelector('bb-altar-status');
        return {x:Number(actor.parentElement.getAttribute('world-x')),y:Number(actor.parentElement.getAttribute('world-y')),
          face:actor.getAttribute('facing'),morph:actor.tagName==='MS-MORPH',phase:status.dataset.phase,
          cleanse:!status.shadowRoot.querySelector('.cleanse').hidden,
          summon:[...document.querySelectorAll('ms-effect[visible=true]')].some(e=>
            e._data?.clip?.frames[0].resource.key.startsWith('skill/2121005/summon/')),
          line:[...document.querySelectorAll('ms-effect[visible="true"]')].some(e=>e._data?.clip.frames[0]?.resource.key.startsWith('mob/8510100/warning/') && e._data.clip.frames[0].height===10),
          defeated:status.shadowRoot.querySelector('[data-side=right]')?.dataset.down==='true',
          shield:!!status.shadowRoot.querySelector('.fish[data-shield="140"],.fish[data-shield="141"]')};
      });
      const deadline=performance.now()+720000;
      let walking=false,attacking=false,opener=false,since=0;
      const saved=new Set();
      const capture=async name=>{if (!saved.has(name)) {saved.add(name);await screenshot(name);}};
      while (performance.now()<deadline) {
        const st=await step();
        if (st.phase==='victory') break;
        if (st.phase==='active') await capture('live');
        if (st.line) await capture('line');
        if (st.shield) await capture('immune');
        if (right && st.defeated) {
          await k.up('KeyE');
          await k.up(direction);
          walking=attacking=opener=right=false;
          direction='ArrowLeft';
          await capture('single');
        }
        if (st.cleanse) await k.press('KeyC');
        const approach=(right ? st.x<420 : st.x> -340) || st.face!==(right?'right':'left');
        if (approach!==walking) {
          if (approach) await k.down(direction);
          else await k.up(direction);
          walking=approach;
        }
        if (approach && st.y===168 && (right ? st.x>155 && st.x<245 : st.x>295 && st.x<390)) await k.press('KeyZ',{delay:40});
        if (approach || st.phase!=='active') {
          if (attacking) {await k.up('KeyE');attacking=false;}
        } else if ((job==='brawler' && !st.morph && performance.now()-since>2200) ||
            (job==='ice-lightning' && !st.summon && performance.now()-since>1800) ||
            (job==='blaze-wizard' && !opener)) {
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
      const trace=await page.evaluate(()=>fishTrace);
      if (job==='chief-bandit') assert.ok(trace.pocket && !trace.overlap);
      assert.deepEqual(trace.events.map(e=>e.phase),['waiting','active','dying','victory']);
      assert.deepEqual(trace.down.map(e=>e.side),['right','left']);
      assert.ok(trace.actions.every(a=>a.includes('die1')) && trace.peak.inUse>0);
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
      await page.waitForTimeout(300);
      report.reentry=await page.evaluate(()=>{fishTrace.stop=true;return fishTrace.last;});
      const final=await page.evaluate(()=>fishTrace);
      assert.ok(final.peak.bytes<=RENDER_RESOURCE_DEFAULTS.maxDecodedBytes);
      assert.ok(final.peak.raw<=RENDER_RESOURCE_DEFAULTS.maxRawBytes);
      assert.deepEqual(errors,[]);
      report.returned=true;
      t.diagnostic(JSON.stringify({role,result:report.result,peak:final.peak,shields:trace.shields.length}));
    });
  });
}
