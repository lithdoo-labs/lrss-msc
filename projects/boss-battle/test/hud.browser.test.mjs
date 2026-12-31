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
    const pair = {phase:'active',parallel:true,stages:1,stage:1,label:'鱼王',leftHP:192000,leftMax:192000,
      rightHP:240000,rightMax:240000};
    for (const [width, height] of [[280, 640], [320, 568], [390, 844], [640, 360], [844, 390],
      [596, 370], [609, 427], [610, 427], [639, 427], [640, 427], [640, 480], [768, 768], [820, 430],
      [1000, 700], [1280, 720], [1920, 1080], [3840, 2160]]) {
      await page.setViewportSize({width, height});
      const pairHeight = new Map();
      for (const status of [
        pair,
        {...pair,leftHP:24000000,leftMax:24000000,rightHP:30000000,rightMax:30000000},
        {...pair,leftHP:24000000,leftMax:24000000,rightHP:30000000,rightMax:30000000,
          leftShield:140,leftSeconds:12,rightShield:141,rightSeconds:12},
        {...pair,leftHP:24000,rightHP:90000,rightShield:141,rightSeconds:3},
        {...pair,leftShield:140,rightShield:141,leftSeconds:12,rightSeconds:11,cleanse:true},
        {...pair,leftHP:0,rightShield:141,rightSeconds:10},
        {...pair,rightHP:0},
        {...pair,phase:'dying',leftHP:0,rightHP:0},
        {phase:'active',label:'挑战',stages:3,stage:2,elapsed:125,hp:23000000,maxHP:23000000,cleanse:true},
        {phase:'dying',label:'挑战',stages:3,stage:2,elapsed:132,hp:0,maxHP:460000},
        {phase:'active',label:'右鱼王',side:'right',stages:1,stage:1,elapsed:90,hp:30000000,maxHP:30000000},
        {phase: 'arms', stage: 0, cleanse: true, count: 5, total: 8},
        {phase: 'core', stage: 3, hp: 110000000, maxHP: 110000000},
        {phase: 'core-dying', stage: 3, hp: 0, maxHP: 220000},
        {phase: 'victory', stage: 3, elapsed: 184},
      ]) {
        const outcome = await hud.evaluate((host, status) => {
          host.receiveRenderData({status});
          const panel = host.shadowRoot.querySelector('section');
          const box = panel.getBoundingClientRect();
          if (Math.abs(box.left + box.width / 2 - innerWidth / 2) > 1) throw Error('off-center HUD at '+innerWidth);
          if (status.parallel && box.top<44 && box.right+9>innerWidth-92)
            throw Error('Pickpocket overlap at '+innerWidth);
          if (status.phase === 'victory' && Math.abs(box.top + box.height / 2 - innerHeight * .32) > 1)
            throw Error('victory position');
          if (status.parallel) {
            const pair = panel.querySelector('.pair');
            const [left,right] = pair.querySelectorAll('.fish');
            const bars = pair.querySelectorAll('.track [role=progressbar]');
            if (pair.querySelector('time') || bars.length!==2 || bars[0].parentNode!==bars[1].parentNode)
              throw Error('expected a single split track without a timer');
            const center = innerWidth / 2;
            const rect = el => el.getBoundingClientRect();
            if (Math.abs(rect(left.querySelector('b')).left+rect(right.querySelector('b')).right-2*center)>1 ||
                Math.abs(rect(bars[0]).right-center)>1 || Math.abs(rect(bars[1]).left-center)>1 ||
                rect(bars[0]).top!==rect(bars[1]).top) throw Error('asymmetric layout at '+innerWidth);
            for (const [i,side] of ['left','right'].entries()) {
              const item = [left,right][i], name = i ? '右鱼王' : '左鱼王';
              const bar = bars[i], fill = rect(bar.querySelector('i')), edge = i ? 'right' : 'left';
              const value = status[side+'HP'], max = status[side+'Max'];
              if (item.querySelector('b').textContent!==name || bar.getAttribute('aria-label')!==name ||
                  +bar.getAttribute('aria-valuenow')!==value || +bar.getAttribute('aria-valuemax')!==max ||
                  Math.abs(fill.width-rect(bar).width*value/max)>1 || Math.abs(fill[edge]-rect(bar)[edge])>1)
                throw Error('incorrect '+side+' HP at '+innerWidth);
              const effect = item.querySelector('small');
              if (effect.textContent && (i ? rect(effect).right>rect(item.querySelector('b')).left :
                  rect(effect).left<rect(item.querySelector('b')).right)) throw Error('outward status');
            }
          }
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
            visible: items.length, height: box.height,
          };
        }, status);
        const {height: panelHeight, ...layout} = outcome;
        let visible = status.phase === 'victory' ? 3 : 4;
        if (status.parallel) {
          if (!pairHeight.has(status.rightMax)) pairHeight.set(status.rightMax, panelHeight);
          assert.equal(panelHeight, pairHeight.get(status.rightMax), 'immunity or defeat changed HUD height at '+width);
          visible = 5 + Number(!status.leftHP || !!status.leftShield) + Number(!status.rightHP || !!status.rightShield);
        }
        assert.deepEqual(layout, {fits: true, overlap: false, passthrough: true, visible},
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
