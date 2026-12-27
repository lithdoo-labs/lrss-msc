import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');

test('standalone HUD fits portrait, landscape and desktop screens without capturing game input', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<button style="position:fixed;inset:0">game</button><bb-altar-status></bb-altar-status>');
    await page.addScriptTag({path: fileURLToPath(new URL('../presentation/boss-hud.browser.js', import.meta.url))});
    const hud = page.locator('bb-altar-status');
    for (const [width, height] of [[280, 640], [320, 568], [390, 844], [640, 360], [844, 390],
      [596, 370], [640, 480], [768, 768], [820, 430], [1000, 700], [1280, 720], [1920, 1080], [3840, 2160]]) {
      await page.setViewportSize({width, height});
      for (const status of [
        {phase:'active',parallel:true,stages:1,stage:1,label:'鱼王',elapsed:101,leftHP:96000,leftMax:96000,
          rightHP:120000,rightMax:120000,leftShield:140,rightShield:141,leftSeconds:12,rightSeconds:11,cleanse:true},
        {phase:'active',parallel:true,stages:1,stage:1,label:'鱼王',elapsed:166,leftHP:0,leftMax:96000,
          rightHP:120000,rightMax:120000,rightShield:141,rightSeconds:10},
        {phase:'active',label:'挑战',stages:3,stage:2,elapsed:125,hp:230000,maxHP:230000,cleanse:true},
        {phase:'dying',label:'挑战',stages:3,stage:2,elapsed:132,hp:0,maxHP:230000},
        {phase: 'arms', stage: 0, cleanse: true, count: 5, total: 8},
        {phase: 'core', stage: 3, hp: 110000000, maxHP: 110000000},
        {phase: 'core-dying', stage: 3, hp: 0, maxHP: 220000},
        {phase: 'victory', stage: 3, elapsed: 184},
      ]) {
        const outcome = await hud.evaluate((host, status) => {
          host.receiveRenderData({status});
          const panel = host.shadowRoot.querySelector('section');
          const box = panel.getBoundingClientRect();
          if (status.parallel && box.top<44 && box.right+9>innerWidth-92)
            throw Error('Pickpocket overlap at '+innerWidth);
          if (status.phase === 'victory' && (Math.abs(box.left + box.width / 2 - innerWidth / 2) > 1 ||
              Math.abs(box.top + box.height / 2 - innerHeight * .32) > 1)) throw Error('victory position');
          host.setAttribute('departing', 'true');
          if (panel.getClientRects().length) throw Error('HUD visible during cover');
          host.setAttribute('departing', 'false');
          if (!panel.getClientRects().length) throw Error('HUD missing after cancelled departure');
          const hint = panel.querySelector('.cleanse');
          const rect = hint.getBoundingClientRect();
          if (hint.hidden === !!status.cleanse || hint.textContent !== '按 C 键解除异常' ||
              (status.cleanse && (rect.top < box.bottom || rect.bottom > innerHeight || rect.left < 0 || rect.right > innerWidth)))
            throw Error('invalid cleanse prompt');
          const items = [...panel.querySelectorAll('b,small,output,.track,strong,span,time')]
            .map(el => el.getBoundingClientRect()).filter(r => r.width > 0);
          return {
            fits: box.left >= 8 && box.right <= innerWidth - 8 && box.top >= 0 && box.bottom <= innerHeight &&
              items.every(r => r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom),
            overlap: items.some((a, i) => items.slice(i + 1).some(b =>
              a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)),
            passthrough: document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2).tagName === 'BUTTON',
            visible: items.length,
          };
        }, status);
        assert.deepEqual(outcome, {fits: true, overlap: false, passthrough: true, visible: status.parallel ? 9 : status.phase === 'victory' ? 3 : 4},
          width + 'x' + height + ' ' + status.phase);
      }
    }
  } finally { await browser.close(); }
});

test('T24 a blocked, failed or superseded track never stops the committed scene music',async()=>{
  const {build} = await import('esbuild');
  const {readFile} = await import('node:fs/promises');
  const bundle=JSON.parse(await readFile(new URL('../dist/installation-bundle.json',import.meta.url)));
  const music=bundle.content.find(e=>e.namespace==='resource.Sound' && e.key==='Bgm06/FinalFight');
  assert.ok(music);
  const script=await build({entryPoints:[fileURLToPath(new URL('../../../src/presentation/components/ms-audio/src/ms-audio.mjs',import.meta.url))],
    bundle:true,write:false,format:'iife',platform:'browser'});
  const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});
  try {
    const page=await browser.newPage();
    await page.addScriptTag({content:script.outputFiles[0].text});
    const result=await page.evaluate(async encoded=>{
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const mixer=document.createElement('ms-audio-mixer');
      const player=document.createElement('ms-audio');
      player.setAttribute('loop','true');
      const errors=[];
      const pending = Promise.withResolvers();
      const version='sha256:'+'a'.repeat(64);
      const context={resources:{async resource(db,ns,key){
        if (key==='missing') throw Error('read');
        if (key==='stale') await pending.promise;
        return {bytes,mime:'audio/mpeg',contentVersion:version};
      }},emitCustomEvent:(name,data)=>errors.push([name,data.key])};
      mixer.receiveRenderContext(context);
      mixer.receiveRenderData({volume:0});
      document.body.append(mixer);
      mixer.append(player);
      player.receiveRenderContext(context);
      const load=key=>player.receiveRenderData({track:{namespace:'resource.Sound',key,contentVersion:version}});
      const wait=async check=>{
        for(let i=0;i<250 && !check();i++) await new Promise(resolve=>setTimeout(resolve,20));
        if (!check()) throw Error('track transition timed out '+player.dataset.state);
      };
      load('initial');
      await wait(()=>player.music?.currentTime>0);
      const initial=player.music;
      load('missing');
      await wait(()=>errors.length===1);
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=async()=>{throw new DOMException('blocked','NotAllowedError');};
      load('blocked');
      await wait(()=>errors.length===2);
      const retained=initial===player.music && !initial.paused;
      HTMLMediaElement.prototype.play=play;
      load('stale');
      load('next');
      await wait(()=>player.music!==initial && player.music.currentTime>0);
      pending.resolve();
      await new Promise(resolve=>setTimeout(resolve,100));
      const answer={retained,oldStopped:initial.paused,track:player.dataset.track,errors};
      mixer.remove();
      return answer;
    },music.body);
    assert.deepEqual(result,{retained:true,oldStopped:true,track:'next',
      errors:[['audio.error','missing'],['audio.blocked','blocked']]});
  } finally { await browser.close(); }
});
