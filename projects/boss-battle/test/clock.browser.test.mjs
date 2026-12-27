import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createGameServer,prefix} from '../scripts/serve.mjs';
import {projectRoot} from '../scripts/content.mjs';
import {RENDER_RESOURCE_DEFAULTS} from '../../../src/presentation/resources/render-resource-service.mjs';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json',import.meta.url))('playwright');
const tower = '220080001', market = '910000000';
const xOfAvatar=()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x'));

async function selectBandit(page) {
  await page.locator('bb-settings-launcher button').click();
  const panel=page.locator('bb-settings');
  await panel.locator('dialog[open]').waitFor();
  for (let i=0;i<6 && await panel.evaluate(n=>n.values.loadout)!=='chief-bandit';i++) {
    await panel.locator('section .next').first().click();
  }
  assert.equal(await panel.evaluate(n=>n.values.loadout),'chief-bandit');
  await panel.locator('header button').click();
  await panel.waitFor({state:'detached'});
  // Closing the dialog precedes the new avatar's scene handoff.
  await page.waitForFunction(()=>document.querySelector('ms-avatar')?.getAttribute('action')==='stand1');
}

async function climb(page,move) {
  const key=page.keyboard;
  for (let attempt=0;attempt<4;attempt++) {
    if (attempt) await move(-815);
    try {
      await key.down('ArrowRight');
      await page.waitForFunction(()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x'))>=-766);
      await key.down('ArrowUp');
      await page.waitForFunction(()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x'))>=-710);
      await key.press('KeyZ',{delay:45});
      const rope=await page.waitForFunction(()=>{
        const p=document.querySelector('ms-avatar').parentElement;
        return Number(p.getAttribute('world-y'))<=-665 ? 'climb' :
          Number(p.getAttribute('world-x'))> -620 ? 'miss' : false;
      },null,{timeout:5500});
      if (await rope.jsonValue()==='miss') continue;
      await key.up('ArrowUp');
      await key.press('KeyZ',{delay:45});
      await page.waitForFunction(()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x'))>=-537,
        null,{timeout:3500});
      await key.up('ArrowRight');
      await page.waitForTimeout(350);
      if (await page.evaluate(()=>Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-y')))===-584 &&
          await page.evaluate(xOfAvatar)>=-544) return;
    } finally {
      await key.up('ArrowUp');
      await key.up('ArrowRight');
    }
  }
  throw Error('Missed the upper platform');
}

for (const role of ['dragon-knight','chief-bandit']) test('Time Tower PWA • '+role+' clears three lives and resets on re-entry',
  {timeout:360000},async t=>{
  const bandit=role==='chief-bandit';
  const out=resolve(projectRoot,'.work/clock-browser',role);
  await mkdir(out,{recursive:true});
  const server = createGameServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:1000,height:700}});
  const errors = [], report = {browser:browser.version(),errors};
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if (m.type()==='error' || /portal failed/.test(m.text())) errors.push(m.text());});
  const screenshot = name=>page.screenshot({path:resolve(out,name+'.png')});
  const arrived = id=>page.waitForFunction(map=>{
    const d = document.querySelector('ms-viewport-frame')?.diagnostics();
    return document.querySelector('ms-scene-view')?._data?.mapId===map &&
      d?.presentation?.state==='ready' && d.transition.phase==='idle' &&
      document.querySelector('ms-avatar')?.dataset.renderState==='ready';
  },id,{timeout:60000});
  const music = key=>page.waitForFunction(key=>{
    const p=document.querySelector('ms-audio[group=bgm]');
    return p?.dataset.track===key && p.music.currentTime>0 && !p.music.paused &&
      p.mixer.audio.state==='running' && p.output.gain.value===1;
  },key,{timeout:6500});
  const move = async target=>{
    for (let n=0;n<5;n++) {
      const dx = target-await page.evaluate(xOfAvatar);
      if (Math.abs(dx)<=17) return;
      const key = dx>0?'ArrowRight':'ArrowLeft';
      await page.keyboard.down(key);
      try {
        await page.waitForFunction(([x,sign])=>sign*(x-Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x')))<=14,
          [target,Math.sign(dx)],{timeout:5000});
      } catch (error) {
        if (error.name!=='TimeoutError' || n===4) throw error;
      } finally {await page.keyboard.up(key);}
      await page.waitForTimeout(220);
    }
    throw Error('Failed to approach '+target);
  };
  try {
    await page.goto('http://127.0.0.1:'+server.address().port+prefix);
    await arrived(market);
    if (bandit) {
      await selectBandit(page);
      await arrived(market);
    }
    await move(827);
    await page.evaluate(()=>{
      const peak={bytes:0,inUse:0,refs:0,queued:0}, frames=[],actions=[],events=[];
      window.clockTrace={peak,frames,actions,events};
      const start=performance.now();
      const proto=customElements.get('ms-audio').prototype, replace=proto.replaceMusic;
      proto.replaceMusic=function(ref) {
        if (ref.key==='Bgm09/TimeAttack') {
          (clockTrace.requests??=[]).push(Math.round(performance.now()-start));
        }
        return replace.call(this,ref);
      };
      function sample(){
        const mob=document.querySelector('ms-mob');
        const hud=document.querySelector('bb-altar-status'), bgm=document.querySelector('ms-audio[group=bgm]');
        const r=document.querySelector('ms-reactor')?._data?.frameIndex;
        if (r!=null && frames.at(-1)!==r) frames.push(r);
        const now=Math.round(performance.now()-start);
        const stage=hud?.dataset.stage, phase=hud?.dataset.phase;
        if (stage && (events.at(-1)?.phase!==phase || events.at(-1)?.stage!==stage)) events.push({stage,phase,now});
        if (bgm?.dataset.track==='Bgm09/TimeAttack') {
          clockTrace.trackMs ??= now;
          if (!bgm.music.paused && bgm.music.currentTime>0 && bgm.output.gain.value>0) clockTrace.playingMs ??= now;
        }
        const action=document.querySelectorAll('ms-mob')[1]?.getAttribute('action');
        if (stage==='2' && action && actions.at(-1)!==action) actions.push(action);
        const service=globalThis[Symbol.for('adventure-island.render-resources.v1')]?.clients.get(mob?._context?.resources);
        if (service) {
          const s=service.diagnostics();
          s.inUse=[...service.records.values()].reduce((n,e)=>n+(e.refs?e.bytes:0),0);
          for (const key of Object.keys(peak)) peak[key]=Math.max(peak[key],s[key]);
        }
        if (!clockTrace.stop) requestAnimationFrame(sample);
      }
      sample();
    });
    await page.keyboard.press('ArrowUp',{delay:60});
    await arrived(tower);
    await music('Bgm07/WhereverYouAre');
    const hud=page.locator('bb-altar-status');
    assert.equal(await hud.getAttribute('data-phase'),'waiting');
    if (!bandit) await move(-540);
    await music('Bgm09/TimeAttack');
    await page.waitForFunction(()=>document.querySelector('ms-reactor')._data.frameIndex===15 &&
      document.querySelector('ms-world-item[visible=true] > ms-mob')?.dataset.renderState==='ready');
    assert.equal(await hud.getAttribute('data-stage'),'1');
    assert.equal(await hud.locator('output').textContent(),'16,000 / 16,000');
    await screenshot('orb');
    // Take two distinct routes through the same installed scene.
    if (bandit) {
      await climb(page,move);
      report.fh6X=await page.evaluate(xOfAvatar);
      await screenshot('platform');
    }
    const opener=bandit?'KeyE':'KeyV';
    await page.keyboard.down(opener);
    try {
      await page.waitForFunction(()=>document.querySelector('bb-altar-status')?.dataset.stage==='2',null,{timeout:105000});
    } finally {await page.keyboard.up(opener);}
    await screenshot('clock');
    const deadline=performance.now()+200000;
    let held='',attack=false,lastStage='2';
    while (performance.now()<deadline) {
      const {stage,phase,cleanse,dx,facing}=await page.evaluate(()=>{
        const h=document.querySelector('bb-altar-status'),p=document.querySelector('ms-avatar');
        const m=document.querySelectorAll('ms-mob')[Number(h.dataset.stage)-1];
        return {...h.dataset,cleanse:!h.shadowRoot.querySelector('.cleanse').hidden,
          dx:Number(m.parentElement.getAttribute('world-x'))-Number(p.parentElement.getAttribute('world-x')),
          facing:p.getAttribute('facing')};
      });
      if (phase==='victory') break;
      if (stage!==lastStage) {lastStage=stage;await screenshot('flight');}
      if (cleanse) await page.keyboard.press('KeyC');
      const close=Math.abs(dx)<=(bandit?62:102), dir=dx<0?'left':'right';
      const steer=close && (dir===facing || Math.abs(dx)<20) ? '' : dx<0?'ArrowLeft':'ArrowRight';
      if (held!==steer) {
        if (held) await page.keyboard.up(held);
        held=steer;
        if (held) await page.keyboard.down(held);
      }
      if (attack!==close) {
        if (close) await page.keyboard.down('KeyE');
        else await page.keyboard.up('KeyE');
        attack=close;
      }
      await page.waitForTimeout(70);
    }
    if (held) await page.keyboard.up(held);
    if (attack) await page.keyboard.up('KeyE');
    assert.equal(await hud.getAttribute('data-phase'),'victory');
    await music('Bgm09/TimeAttack');
    report.result=await hud.locator('.result span').textContent();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('ms-damage-number[visible=true]').count(),0);
    await screenshot('victory');
    const trace=await page.evaluate(()=>{clockTrace.stop=true;return clockTrace;});
    assert.deepEqual(trace.events.filter(e=>e.phase==='active').map(e=>e.stage),['1','2','3']);
    assert.equal(trace.events.filter(e=>e.phase==='victory').length,1);
    assert.ok(trace.frames.includes(7) && trace.frames.includes(14) && trace.frames.at(-1)===15);
    assert.ok(trace.actions.some(n=>/^(attack|skill)/.test(n)));
    assert.equal(trace.requests.length,1);
    assert.ok(trace.playingMs>=trace.trackMs && trace.trackMs>=trace.requests[0]);
    assert.ok(trace.peak.inUse>0 && trace.peak.bytes<=RENDER_RESOURCE_DEFAULTS.maxDecodedBytes);
    await move(-855);
    await page.keyboard.press('ArrowUp',{delay:60});
    await arrived(market);
    await music('Bgm00/FloralLife');
    assert.equal(await hud.count(),0);
    assert.equal(await page.locator('ms-mob,bb-core-preload').count(),0);
    await page.keyboard.down('ArrowUp');
    await arrived(tower);
    await page.waitForTimeout(450);
    await page.keyboard.up('ArrowUp');
    assert.equal(await hud.getAttribute('data-phase'),'waiting');
    assert.ok(await page.locator('ms-reactor').evaluate(n=>n._data.frameIndex<7));
    assert.equal(await page.locator('ms-world-item[visible=true] > ms-mob').count(),0);
    await music('Bgm07/WhereverYouAre');
    assert.deepEqual(errors,[]);
    t.diagnostic(JSON.stringify({result:report.result,peak:trace.peak,events:trace.events,lagMs:trace.playingMs-trace.requests[0]}));
  } finally {
    report.trace=await page.evaluate(()=>window.clockTrace).catch(()=>null);
    await screenshot('last').catch(()=>{});
    await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
