import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'node:http';
import {createGameServer, prefix} from '../scripts/serve.mjs';
import {assertFirstFieldFrame} from '../../../tests/helpers/field-first-frame.mjs';
import {watchSceneMusic, assertSceneMusic} from '../../../tests/helpers/scene-music.mjs';
import {stats, project, threshold} from './altar-config.mjs';
import {projectRoot} from '../scripts/content.mjs';
const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');

const fullFight = process.env.BB_FULL_FIGHT === '1';
test('PWA install, skills, four portal trips, ship invasion and all altar stages', {timeout: fullFight ? 720000 : 210000}, async t => {
  const game = createGameServer(), serve = game.listeners('request')[0];
  const server = createServer((req, res) => {
    if (req.url === '/legacy.html') return res.writeHead(200, {'content-type': 'text/html'}).end('<!doctype html><title>Prior product</title>');
    if (req.url === '/service-worker.js') return res.writeHead(200, {'content-type': 'text/javascript'}).end('self.addEventListener("fetch",()=>{});');
    return serve(req, res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch(), page = await browser.newPage({viewport: {width: 1000, height: 700}, deviceScaleFactor: 2});
  const errors = [], snapshots = [], output = resolve(projectRoot, process.env.BB_BROWSER_OUTPUT || '.work/browser');
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' || message.text().includes('Boss Battle portal failed')) errors.push(message.text()); });
  const snapshot = label => page.evaluate(label => {
    const frame = document.querySelector('ms-viewport-frame'), avatar = document.querySelector('ms-avatar');
    return {label, url: location.href, state: {...document.documentElement.dataset},
      map: document.querySelector('ms-scene-view')?._data?.mapId,
      x: Number(avatar?.parentElement.getAttribute('world-x')), y: Number(avatar?.parentElement.getAttribute('world-y')),
      action: avatar?.getAttribute('action'), frame: avatar?.getAttribute('frame-index'),
      npcs: [...document.querySelectorAll('ms-npc')].map(n => ({template: n._data?.templateId, state: n.getAttribute('data-render-state'), visual: n.getAttribute('visual-state')})),
      mobs: document.querySelectorAll('ms-world-item[visible=true] > ms-mob').length,
      skills: [...document.querySelectorAll('ms-effect[visible=true]')].filter(n =>
        n._data?.clip?.frames[0].resource.namespace === 'resource.Skill').length,
      diagnostics: frame?.diagnostics(), failure: window.__loomrealmPwa?.failure, text: document.body.innerText.slice(0, 1500)};
  }, label);
  const ready = () => page.waitForFunction(() => {
    const frame = document.querySelector('ms-viewport-frame');
    return frame?.diagnostics().presentation?.state === 'ready' && frame.diagnostics().transition.phase === 'idle'
      && document.querySelectorAll('ms-npc[data-render-state="ready"]').length === 6
      && document.querySelector('ms-avatar')?.getAttribute('data-render-state') === 'ready';
  }, null, {timeout: 60000});
  try {
    await mkdir(output, {recursive: true});
    // Reproduce an existing root-scoped worker without clearing registrations or storage.
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.addInitScript(() => {
      window.hasRenderedMob = node => {
        if (node?.getAttribute('data-render-state') !== 'ready') return false;
        const {paints, views = 0} = node.diagnostics();
        if (paints + views < 3) return false;
        const image = node.shadowRoot.querySelector('img');
        let canvas = node.shadowRoot.querySelector('canvas');
        if (image) {
          if (!image.complete || !image.naturalWidth) return false;
          canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          canvas.getContext('2d').drawImage(image, 0, 0);
        }
        return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(v => v > 0);
      };
    });
    await page.goto(origin + '/legacy.html');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/service-worker.js', {scope: '/'});
      await navigator.serviceWorker.ready;
      localStorage.setItem('legacy-product-sentinel', 'preserved');
    });
    await page.reload();
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), origin + '/service-worker.js');
    await watchSceneMusic(page);
    await page.goto(`http://127.0.0.1:${server.address().port}${prefix}`);
    await ready();
    snapshots.push(await snapshot('cold install'));
    assert.equal(snapshots[0].map, '910000000'); assert.equal(snapshots[0].x, 455);
    assert.equal(await page.locator('#startup').count(), 0);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), origin + prefix + 'service-worker.js');
    assert.equal(await page.evaluate(() => localStorage.getItem('legacy-product-sentinel')), 'preserved');
    assert.ok(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).some(r => r.scope === location.origin + '/')));
    await page.screenshot({path: resolve(output, 'free-market.png')});
    // Connect at rest so the first poll establishes a neutral baseline before any button press.
    await page.evaluate(() => {
      const pad = {connected: true, id: 'Test controller', mapping: 'standard', index: 0, axes: [0, 0, 0, 0],
        buttons: Array.from({length: 17}, () => ({pressed: false, value: 0, touched: false}))};
      Object.defineProperty(navigator, 'getGamepads', {configurable: true, value: () => [pad]});
    });
    await page.keyboard.down('ArrowRight');
    await page.waitForFunction(() => Number(document.querySelector('ms-avatar')?.parentElement.getAttribute('world-x')) > 510);
    snapshots.push(await snapshot('walk'));
    assert.equal(snapshots.at(-1).action, 'walk2');
    await page.keyboard.up('ArrowRight');
    await page.keyboard.press('KeyZ');
    await page.waitForFunction(() => document.querySelector('ms-avatar')?.getAttribute('action') === 'jump');
    snapshots.push(await snapshot('jump'));
    await page.waitForFunction(() => document.querySelector('ms-avatar')?.getAttribute('action') === 'stand2');
    await page.keyboard.down('ArrowDown');
    await page.waitForFunction(() => document.querySelector('ms-avatar')?.getAttribute('action') === 'prone');
    await page.keyboard.up('ArrowDown');
    await page.waitForFunction(() => document.querySelector('ms-avatar')?.getAttribute('action') === 'stand2');
    const press = async key => {
      if (typeof key === 'string') return page.keyboard.press(key);
      await page.evaluate(async index => {
        const button = navigator.getGamepads()[0].buttons[index];
        Object.assign(button, {pressed: true, touched: true, value: 1});
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        Object.assign(button, {pressed: false, touched: false, value: 0});
      }, key);
    };
    const music = async track => {
      await page.waitForFunction(key => {
        const player = document.querySelector('ms-audio[group=bgm]');
        return player?.dataset.track === key && player.dataset.state === 'playing' && player.music.currentTime > 0 &&
          player.mixer.audio.state === 'running' && player.output.gain.value === 1;
      }, track, {timeout: 5000});
      assert.equal(await page.locator('ms-audio-mixer').count(), 1);
      assert.equal(await page.locator('ms-audio[group=bgm]').count(), 1);
    };
    await music('Bgm00/FloralLife');
    const cast = async (key, action) => {
      const sounds = page.locator('ms-audio[group=skill]');
      const count = Number(await sounds.getAttribute('data-plays'));
      await press(key);
      await page.waitForFunction(name => document.querySelector('ms-avatar')?.getAttribute('action') === name &&
        document.querySelector('ms-effect[visible=true][data-render-state=ready]'), action, {timeout: 4000});
      await page.waitForTimeout({swingP1: 490, burster2: 750, alert3: 530, rush: 150}[action]);
      await page.screenshot({path: resolve(output, action + '.png')});
      assert.equal(await sounds.getAttribute('data-last-clip'),
        {swingP1: '1311003', burster2: '1311001', alert3: '1311006', rush: '1321003'}[action]);
      assert.equal(Number(await sounds.getAttribute('data-plays')), count + 1);
      await page.waitForFunction(() => ['stand2', 'alert'].includes(document.querySelector('ms-avatar')?.getAttribute('action'))
        && ![...document.querySelectorAll('ms-effect[visible=true]')].some(n => n._data?.clip?.frames[0].resource.namespace === 'resource.Skill'), null, {timeout: 5000});
    };
    await cast(4, 'swingP1');
    await cast(5, 'burster2');
    await cast('KeyQ', 'swingP1');
    await cast('KeyE', 'burster2');
    await cast('KeyV', 'alert3');
    // The self-stun outlasts the 1593 ms body. W must not shorten it.
    await press('KeyC');
    await page.waitForTimeout(500);
    await cast('KeyX', 'rush');
    // Hold a single physical input across a whole action, without OS repeat events.
    const skillAudio = page.locator('ms-audio[group=skill]');
    for (const input of ['KeyE', 4]) {
      const count = Number(await skillAudio.getAttribute('data-plays'));
      const hold = down => typeof input === 'string' ? page.keyboard[down ? 'down' : 'up'](input)
        : page.evaluate(({input, down}) => {
          Object.assign(navigator.getGamepads()[0].buttons[input], {pressed: down, touched: down, value: Number(down)});
        }, {input, down});
      await hold(true);
      try {
        await page.waitForFunction(n => Number(document.querySelector('ms-audio[group=skill]').dataset.plays) >= n,
          count + 2, {timeout: 5000});
      } finally { await hold(false); }
      await page.waitForFunction(() => document.querySelector('ms-avatar').getAttribute('action') === 'stand2');
      await page.waitForTimeout(100);
      assert.equal(Number(await skillAudio.getAttribute('data-plays')), count + 2);
    }
    for (const key of [6, 7, 'ShiftLeft', 'ControlLeft', 'KeyC', 'KeyA', 'KeyS', 'KeyD']) {
      await press(key); await page.waitForTimeout(100);
      assert.equal((await snapshot(key)).action, 'stand2', 'unexpected action for ' + key);
    }
    await page.evaluate(() => { delete navigator.getGamepads; });
    await page.setViewportSize({width: 700, height: 900});
    await page.waitForFunction(() => document.querySelector('ms-viewport-frame')?.diagnostics().screenWidth === 700);
    await ready();
    snapshots.push(await snapshot('portrait'));
    await page.screenshot({path: resolve(output, 'portrait.png')});
    await page.evaluate(() => localStorage.setItem('boss-battle-refresh-sentinel', 'preserved'));
    await page.reload(); await ready();
    snapshots.push(await snapshot('warm refresh'));
    assert.equal(await page.evaluate(() => localStorage.getItem('boss-battle-refresh-sentinel')), 'preserved');
    assert.equal(snapshots.at(-1).x, 455);
    for (const sample of snapshots) { assert.equal(sample.map, '910000000'); assert.equal(sample.mobs, 0); assert.equal(sample.skills, 0); }
    await page.setViewportSize({width: 1000, height: 700});
    const settled = mapId => page.waitForFunction(id =>
      document.querySelector('ms-scene-view')?._data?.mapId === id &&
      document.querySelector('ms-viewport-frame')?.diagnostics().presentation?.state === 'ready' &&
      document.querySelector('ms-viewport-frame').diagnostics().transition.phase === 'idle' &&
      ['stand2', 'alert'].includes(document.querySelector('ms-avatar')?.getAttribute('action')), mapId, {timeout: mapId === '280030000' ? 30000 : 12000});
    const coveredAltar = () => page.waitForFunction(() => {
      const hud = document.querySelector('bb-altar-status');
      if (!hud || document.querySelector('ms-viewport-frame').diagnostics().transition.alpha !== 1) return false;
      if (hud.shadowRoot.querySelector('section').getClientRects().length) throw Error('altar HUD over black frame');
      return true;
    }, null, {timeout: 6000});
    // Recovery from a contact hit can interrupt the next key press in a long fight.
    // Count only confirmed casts, and require an actual pose before the release checks.
    async function castInFight(id, key, action) {
      for (let attempt = 0; attempt < 4; attempt++) {
        await settled(id);
        if (id === '280030000' && await page.locator('bb-altar-status .cleanse').isVisible())
          await page.keyboard.press('KeyC', {delay: 45});
        await page.keyboard.press(key, {delay: 45});
        try {
          await page.waitForFunction(pose => document.querySelector('ms-avatar').getAttribute('action') === pose,
            action, {timeout: 1000});
          return;
        } catch (error) {
          if (error.name !== 'TimeoutError' || attempt === 3) throw error;
        }
      }
    }
    // Attack cues can replace lastClip before the damage glyphs are painted.
    // Count distinct voices that actually played Damage during this cast.
    const damageCues = expected => page.evaluate(expected => new Promise((resolve, reject) => {
      const voices = [...document.querySelectorAll('ms-audio[group=mob]')];
      const heard = new Set();
      const observer = new MutationObserver(records => {
        for (const {target} of records) if (target.dataset.lastClip === 'Damage') heard.add(target);
        if (heard.size >= expected) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(heard.size);
        }
      });
      const timer = setTimeout(() => {
        observer.disconnect();
        reject(new Error('Expected ' + expected + ' damage cues, heard ' + heard.size));
      }, 5000);
      for (const voice of voices) observer.observe(voice, {attributes: true, attributeFilter: ['data-plays']});
    }), expected);
    for (const [x, id, npcCount, floorY] of [[520, '200090010', 0, 166], [673, '280030000', 1, -213],
      [827, '220080001', 1, -386], [1025, '230040420', 0, 18]]) {
      // Key-up can land a frame late under load. Re-approach from either
      // side with real input, keeping the original portal tolerance.
      for (let turn = 0; turn < 3; turn++) {
        const delta = x - await page.locator('ms-avatar').evaluate(n => Number(n.parentElement.getAttribute('world-x')));
        if (Math.abs(delta) <= 20) break;
        const direction = Math.sign(delta);
        const key = direction > 0 ? 'ArrowRight' : 'ArrowLeft';
        await page.keyboard.down(key);
        try {
          await page.waitForFunction(({x, direction}) =>
            (x - Number(document.querySelector('ms-avatar')?.parentElement.getAttribute('world-x'))) * direction <= 13,
          {x, direction}, {timeout: 5000});
        } finally { await page.keyboard.up(key); }
        await settled('910000000');
      }
      const approach = await snapshot('approach ' + id);
      snapshots.push(approach);
      assert.ok(Math.abs(approach.x - x) <= 20, JSON.stringify([id, approach.x]));
      const started = performance.now();
      await Promise.all([assertFirstFieldFrame(page, id), page.keyboard.down('ArrowUp')]);
      await settled(id);
      const entryMs = Math.round(performance.now() - started);
      await page.waitForTimeout(350);
      const boss = await snapshot('arrive ' + id);
      snapshots.push({...boss, entryMs});
      assert.equal(boss.map, id);
      assert.ok(Math.abs(boss.y - floorY) < 2);
      assert.equal(boss.npcs.length, npcCount);
      assert.ok(boss.npcs.every(n => n.state === 'ready'));
      assert.equal(boss.diagnostics.height, npcCount ? 600 : 700);
      if (id === '220080001') {
        const frame = await page.locator('ms-reactor').evaluate(n => n._data.frameIndex);
        await page.waitForFunction(i => document.querySelector('ms-reactor')?._data.frameIndex !== i, frame, {timeout: 3000});
      }
      assert.equal(boss.skills, 0);
      assert.equal(boss.mobs, 0);
      if (id === '280030000') {
        await page.waitForFunction(() => {
          const opening = [...document.querySelectorAll('ms-effect[visible=true]')].filter(n =>
            n._data.clip.frames[0].resource.key.includes('/regen/'));
          return opening.length === 9 && opening.every(n => n.dataset.renderState === 'ready' &&
            Number(n.getAttribute('frame-index')) > 0) && !document.querySelector('ms-world-item[visible=true] > ms-mob');
        }, null, {timeout: 5000});
        await page.screenshot({path: resolve(output, 'altar-regen.png')});
        await page.waitForFunction(() => {
          const parts = [...document.querySelectorAll('ms-world-item[visible=true] > ms-mob')];
          return parts.length === 9 && parts.every(window.hasRenderedMob);
        }, null, {timeout: 5000});
        const parts = await page.locator('ms-world-item[visible=true] > ms-mob').evaluateAll(nodes => nodes.map(n => {
          const world = n.parentElement;
          return {id: n._data.actions.stand.frames[0].resource.key.split('/')[1],
            pose: [world.getAttribute('world-x'), world.getAttribute('world-y'), n.getAttribute('action'),
              n.getAttribute('facing'), n._data.mirroring], rank: Number(world.getAttribute('stack-rank'))};
        }));
        assert.deepEqual(parts.sort((a, b) => a.rank - b.rank).map(p => p.id),
          ['8800003', '8800004', '8800005', '8800006', '8800007', '8800008', '8800009', '8800010', '8800000']);
        for (const part of parts) assert.deepEqual(part.pose, ['-10', '-216', 'stand', 'left', 'fixed']);
        assert.equal(await page.locator('ms-damage-number').count(), 8);
        assert.equal(await page.locator('ms-audio[group=mob]').count(), 46);
        assert.equal(await page.locator('bb-altar-status').getAttribute('data-phase'), 'arms');
        assert.equal(await page.locator('bb-altar-status output').textContent(), '8 / 8');
      }
      await music({'200090010': 'Bgm04/ArabPirate', '280030000': 'Bgm06/FinalFight',
        '220080001': 'Bgm07/WhereverYouAre', '230040420': 'Bgm12/AquaCave'}[id]);
      if (id === '200090010') {
        assert.equal(await page.locator('ms-audio[group=mob]').count(), 2);
        await page.waitForFunction(() => [...document.querySelectorAll('ms-effect')].some(n =>
          n._data.clip.frames[0].resource.key === 'ship/ossyria/97' && n.getAttribute('opacity') === '255'));
        assert.equal((await snapshot('enemy ship')).mobs, 0);
        await page.screenshot({path: resolve(output, 'approach.png')});
        await page.waitForFunction(() => document.querySelectorAll('ms-world-item[visible=true] > ms-mob').length === 2,
          null, {timeout: 7000});
        const mob = page.locator('ms-mob').first();
        assert.equal(await mob.getAttribute('action'), 'fly');
        await page.waitForFunction(() => {
          const n = document.querySelector('ms-mob');
          return window.hasRenderedMob(n);
        }, null, {timeout: 5000});
      }
      assert.equal(await page.locator('ms-portal-visual').count(), 1);
      const depth = await page.evaluate(() => {
        const player = document.querySelector('ms-avatar').parentElement;
        const portal = document.querySelector('ms-portal-visual');
        const rail = [...document.querySelectorAll('ms-map-batch')].find(n =>
          n._data.sprites.pages['obj/vehicle/ship/ossyria/12/0']);
        return [player, portal, rail].filter(Boolean).map(node =>
          [Number(node.getAttribute('stack-rank')), Number(getComputedStyle(node).zIndex)]);
      });
      for (const [rank, painted] of depth) assert.equal(painted, rank, id);
      assert.ok(depth[1][1] > depth[0][1], id + ' portal must cover the player');
      if (id === '200090010') assert.ok(depth[2][1] > depth[1][1], 'ship rail must cover the portal');
      assert.equal(await page.locator('ms-reactor').count(), npcCount);
      // The altar arms can start a non-interruptible attack 2400 ms after
      // spawning. Don't spend that window encoding another full-size PNG.
      if (id !== '280030000') await page.screenshot({path: resolve(output, id + '.png')});
      await page.keyboard.up('ArrowUp');
      if (id === '200090010') {
        await castInFight(id, 'KeyX', 'rush');
        await castInFight(id, 'KeyE', 'burster2');
        await page.waitForFunction(() => document.querySelector('ms-avatar').getAttribute('action') !== 'burster2');
        await page.waitForFunction(() => document.querySelector('ms-avatar').getAttribute('expression') === 'hit'
          && [...document.querySelectorAll('ms-damage-number[visible=true][data-render-state=ready]')]
            .some(n => n._data.glyphs[0].resource.key.startsWith('basic/NoViolet')), null, {timeout: 12000});
        await page.screenshot({path: resolve(output, 'player-hit.png')});
        const [cues, numbers] = await Promise.all([
          damageCues(2),
          page.waitForFunction(() => {
            const hits = [...document.querySelectorAll('ms-damage-number[visible=true][data-render-state=ready]')]
              .filter(n => n._data.glyphs[0].resource.key.startsWith('basic/NoRed'));
            return hits.length === 2 && hits.map(n => Number(n._data.glyphs.map(g => g.resource.key.at(-1)).join('')));
          }, null, {timeout: 5000}),
          castInFight(id, 'KeyV', 'alert3'),
        ]);
        assert.equal(cues, 2);
        const damage = await numbers.jsonValue();
        await numbers.dispose();
        assert.equal(damage.length, 2);
        assert.ok(damage.every(amount => amount >= 2000 && amount <= 4000));
        await page.screenshot({path: resolve(output, 'invasion-hit.png')});
        await page.waitForFunction(() => document.querySelector('ms-avatar').getAttribute('action') !== 'alert3');
        if (fullFight) {
          const visible = page.locator('ms-world-item[visible=true] > ms-mob');
          for (let cast = 0; cast < 55 && await visible.count(); cast++) {
            await castInFight(id, 'KeyV', 'alert3');
            await page.waitForFunction(() => document.querySelector('ms-avatar').getAttribute('action') !== 'alert3');
          }
          assert.equal(await visible.count(), 0);
          assert.deepEqual(await page.locator('ms-audio[group=mob]').evaluateAll(nodes => nodes.map(n => n.dataset.lastClip)), ['Die', 'Die']);
          await page.screenshot({path: resolve(output, 'deck-cleared.png')});
        }
      } else if (id === '280030000') {
        const alwaysReact = threshold <= project.playerDamage.min;
        // Arm the checks before the key press. The pose, glyphs and audio
        // arrive independently and can expire while Playwright takes a screenshot.
        const [cues] = await Promise.all([
          damageCues(4),
          page.waitForFunction(() => document.querySelectorAll('ms-damage-number[visible=true][data-render-state=ready]').length >= 4,
            null, {timeout: 5000}),
          alwaysReact && page.waitForFunction(() => document.querySelectorAll('ms-mob[action=hit1]').length >= 4,
            null, {timeout: 5000}),
          castInFight(id, 'KeyV', 'alert3'),
        ]);
        assert.equal(cues, 4);
        await page.screenshot({path: resolve(output, 'altar-hit.png')});
        await settled(id);
        if (fullFight) {
          const voices = page.locator('ms-audio[group=mob]');
          const visible = page.locator('ms-world-item[visible=true] > ms-mob');
          await page.waitForFunction(() => document.querySelector('ms-mob[action^=attack][data-render-state=ready]') &&
            [...document.querySelectorAll('ms-audio[group=mob]')].some(n => n.dataset.lastClip?.startsWith('Attack')), null, {timeout: 6000});
          await page.screenshot({path: resolve(output, 'altar-windup.png')});
          await page.waitForFunction(() => [...document.querySelectorAll('ms-audio[group=character]')]
            .some(n => n.dataset.lastClip?.startsWith('CharDam')), null, {timeout: 18000});
          await page.screenshot({path: resolve(output, 'altar-incoming.png')});
          await settled(id);
          // Use actual movement from st00. Re-center if contact knocked the player out of range.
          async function walkTo(x) {
            const from = await page.locator('ms-avatar').evaluate(n => Number(n.parentElement.getAttribute('world-x')));
            if (Math.abs(from - x) < 12) return;
            const right = from < x, key = right ? 'ArrowRight' : 'ArrowLeft';
            await page.keyboard.down(key);
            try {
              const reached = ({x, right}) => {
                const worldX = Number(document.querySelector('ms-avatar').parentElement.getAttribute('world-x'));
                return right ? worldX >= x - 13 : worldX <= x + 13;
              };
              if (x === -10) {
                // Step up onto foothold 167. Knockback can interrupt the first jump.
                await page.waitForFunction(reached, {x: right ? -120 : 120, right}, {timeout: 15000});
                for (let i = 0; i < 12; i++) {
                  if (await page.evaluate(reached, {x, right})) break;
                  await page.keyboard.press('KeyC', {delay: 40});
                  await page.keyboard.press('KeyZ');
                  try {
                    await page.waitForFunction(reached, {x, right}, {timeout: 650});
                    break;
                  } catch (error) {
                    if (error.name !== 'TimeoutError' || i === 11) throw error;
                  }
                }
              } else await page.waitForFunction(reached, {x, right}, {timeout: 12000});
            } finally { await page.keyboard.up(key); }
            await settled(id);
          }
          await walkTo(-10);
          for (let cast = 0; cast < Math.ceil(Math.max(...stats.slice(0, 8).map(t => t.hp)) / project.playerDamage.min) + 7; cast++) {
            if (await page.locator('bb-altar-status').getAttribute('data-phase') !== 'arms') break;
            await page.keyboard.press('KeyC', {delay: 35});
            const x = await page.locator('ms-avatar').evaluate(n => Number(n.parentElement.getAttribute('world-x')));
            if (Math.abs(x + 10) > 100) await walkTo(-10);
            await castInFight(id, 'KeyV', 'alert3');
            if (cast === 0) {
              // Arms already casting retain their poses on nonlethal hits.
              await page.waitForFunction(() => document.querySelectorAll('ms-damage-number[visible=true]').length >= 4,
                null, {timeout: 4000});
              await page.screenshot({path: resolve(output, 'altar-eight.png')});
            }
            await settled(id);
            if (await page.locator('ms-mob[action=die1]').count()) {
              await page.screenshot({path: resolve(output, 'altar-dying.png')});
            }
          }
          await page.waitForFunction(() => document.querySelectorAll('ms-world-item[visible=true] > ms-mob').length === 1,
            null, {timeout: 5000});
          assert.equal(await visible.evaluate(n => Object.values(n._data.actions)[0].frames[0].resource.key.split('/')[1]), '8800000');
          assert.deepEqual(await voices.evaluateAll(ns => ns.slice(0, 8).map(n => n.dataset.lastClip)), Array(8).fill('Die'));
          const status = page.locator('bb-altar-status');
          const hp = () => status.locator('[role=progressbar]').evaluate(n =>
            [Number(n.getAttribute('aria-valuenow')), Number(n.getAttribute('aria-valuemax'))]);
          // Re-approach between attacks. A stun can block turning until the west key unlocks.
          async function faceCore() {
            await page.keyboard.press('KeyC', {delay: 40});
            const from = await page.locator('ms-avatar').evaluate(n => Number(n.parentElement.getAttribute('world-x')));
            const left = from < -10;
            const key = left ? 'ArrowRight' : 'ArrowLeft';
            await page.keyboard.down(key);
            try {
              for (let retry = 0; retry < 6; retry++) {
                const reached = await page.locator('ms-avatar').evaluate((n, left) => {
                  const x = Number(n.parentElement.getAttribute('world-x'));
                  return (left ? x >= -180 : x <= 160) && n.getAttribute('facing') === (left ? 'right' : 'left');
                }, left);
                if (reached) break;
                await page.waitForTimeout(250);
                if (await status.locator('.cleanse').isVisible()) await page.keyboard.press('KeyC', {delay: 40});
              }
            } finally { await page.keyboard.up(key); }
            await settled(id);
          }
          const maxima = stats.slice(8).map(t => t.hp);
          for (const [index, maximum] of maxima.entries()) {
            const stage = String(index + 1);
            assert.equal(await status.getAttribute('data-stage'), stage);
            assert.equal(await status.getAttribute('data-phase'), 'core');
            assert.deepEqual(await hp(), [maximum, maximum]);
            await page.screenshot({path: resolve(output, 'altar-core-' + stage + '.png')});
            // Only the opening move is fixed. Later casts and zone counts are tested in simulation.
            // All three stages share the same 19 attack1 images. Check the live actor independently.
            await page.waitForFunction(template =>
              [...document.querySelectorAll('ms-world-item[visible=true] > ms-mob')].some(n =>
                Object.values(n._data.actions).some(a => a.frames[0].resource.key.startsWith('mob/' + template + '/'))) &&
              [...document.querySelectorAll('ms-effect[visible=true][data-render-state=ready]')].some(n =>
                n._data.clip.frames.length === 19 &&
                n._data.clip.frames[0].resource.key === 'mob/8800000/attack1/effect/0'),
              String(8800000 + index), {timeout: 18000});
            assert.equal(await page.locator('bb-core-preload').getAttribute('data-state'), 'ready');
            await page.screenshot({path: resolve(output, 'altar-core-' + stage + '-attack1.png')});
            await settled(id);
            for (let cast = 0; cast < Math.ceil(maximum / (3 * project.playerDamage.min)) + 100; cast++) {
              await faceCore();
              const [before] = await hp();
              await castInFight(id, 'KeyE', 'burster2');
              await settled(id);
              if (await status.getAttribute('data-phase') !== 'core' || await status.getAttribute('data-stage') !== stage) break;
              const [after] = await hp();
              if (after >= before && await visible.count() > 3) {
                // Clear nearby summons that compete for the spear's three target slots.
                await castInFight(id, 'KeyV', 'alert3');
                await settled(id);
                if (await status.getAttribute('data-phase') !== 'core' || await status.getAttribute('data-stage') !== stage) break;
              }
              if (cast % 10 === 0) await page.screenshot({path: resolve(output, 'altar-damage-' + stage + '.png')});
              if (!after) break;
            }
            assert.ok(await status.getAttribute('data-phase') === 'core-dying' ||
              await status.getAttribute('data-stage') !== stage || await status.getAttribute('data-phase') === 'victory');
            await page.waitForFunction(() => document.querySelector('bb-altar-status').dataset.phase !== 'core-dying',
              null, {timeout: 6000});
          }
          assert.equal(await status.getAttribute('data-phase'), 'victory');
          assert.equal(await visible.count(), 0);
          assert.ok(await status.locator('.cleanse').isHidden());
          assert.equal(await status.locator('strong').textContent(), '挑战成功');
          assert.deepEqual(await voices.evaluateAll(ns => ns.slice(0,11).map(n => n.dataset.lastClip)), Array(11).fill('Die'));
          await page.screenshot({path: resolve(output, 'altar-victory.png')});
          snapshots.push(await snapshot('altar victory'));
          // The centre step also blocks walking left from the right half of the altar.
          if (snapshots.at(-1).x > 0) await walkTo(-10);
          await walkTo(-399);
        }
      } else if (id === '220080001') await cast('KeyX', 'rush');
      else await cast('KeyQ', 'swingP1');
      const returnToMarket = async () => {
        if (id !== '200090010' && id !== '280030000') return page.keyboard.press('ArrowUp');
        const exitX = id === '280030000' ? -399 : -2;
        // Rush, recoil and Roar recovery can all overlap the exit approach.
        // Press Up while grounded inside the portal instead of waiting through the next contact.
        const deadline = performance.now()+15000;
        let held = null;
        try {
          while (performance.now()<deadline) {
            const {map,x,y,action} = await snapshot('exit approach');
            if (map === '910000000') break;
            const steer = Math.abs(x-exitX)<=12 ? null : x < exitX ? 'ArrowRight' : 'ArrowLeft';
            if (held !== steer) {
              if (held) await page.keyboard.up(held);
              held = steer;
              if (held) await page.keyboard.down(held);
            }
            if (!held && action !== 'jump' && Math.abs(y-floorY)<2) {
              await page.keyboard.press('ArrowUp',{delay:35});
              await page.waitForTimeout(350);
            } else await page.waitForTimeout(35);
          }
        } finally { if (held) await page.keyboard.up(held); }
      };
      await Promise.all([assertFirstFieldFrame(page, '910000000'), id === '280030000' && coveredAltar(), returnToMarket()]);
      await settled('910000000');
      await ready();
      const back = await snapshot('return ' + id);
      snapshots.push(back);
      assert.equal(back.x, x);
      assert.equal(back.y, 4);
      assert.equal(back.mobs, 0);
      assert.equal(await page.locator('ms-mob,ms-damage-number,bb-altar-status').count(), 0);
      await music('Bgm00/FloralLife');
      assert.equal(await page.locator('ms-audio[group=mob],ms-audio[group=character]').count(), 0);
      assert.equal(back.npcs.length, 6);
      assert.equal(back.diagnostics.preparation.retained, snapshots[0].diagnostics.preparation.retained);
      assert.equal(back.diagnostics.presentation.binding.sceneEpoch, boss.diagnostics.presentation.binding.sceneEpoch + 1);
      if (id === '200090010') {
        await page.keyboard.press('ArrowUp');
        await settled(id);
        assert.equal((await snapshot('fresh approach')).mobs, 0);
        await page.waitForFunction(() => document.querySelectorAll('ms-world-item[visible=true] > ms-mob').length === 2,
          null, {timeout: 8000});
        await page.keyboard.press('ArrowUp');
        await settled('910000000');
        await ready();
        assert.equal(await page.locator('ms-mob').count(), 0);
      } else if (id === '280030000') {
        const start = performance.now();
        await page.keyboard.press('ArrowUp');
        await settled(id);
        const revisitMs = Math.round(performance.now() - start);
        const revisit = await snapshot('altar revisit');
        snapshots.push({...revisit, entryMs: revisitMs});
        assert.equal(revisit.mobs, 0);
        await page.waitForFunction(() => document.querySelector('bb-altar-status')?.dataset.phase === 'arms');
        assert.equal(await page.locator('bb-altar-status output').textContent(), '8 / 8');
        assert.equal(revisit.diagnostics.preparation.retained, boss.diagnostics.preparation.retained);
        assert.equal(revisit.diagnostics.presentation.binding.sceneEpoch, back.diagnostics.presentation.binding.sceneEpoch + 1);
        // Leave during the new wind-up. No pending arm hit can follow the player into the market.
        await page.waitForFunction(() => document.querySelector('ms-mob[action^=attack]'), null, {timeout: 5000});
        await Promise.all([coveredAltar(), page.keyboard.press('ArrowUp')]);
        await settled('910000000');
        await ready();
        const returned = await snapshot('return from second altar visit');
        snapshots.push(returned);
        assert.equal(returned.diagnostics.preparation.retained, back.diagnostics.preparation.retained);
        assert.equal(await page.locator('ms-mob').count(), 0);
      }
    }
    await assertSceneMusic(page, t);
    assert.deepEqual(errors, []);
  } finally {
    try {
      await page.screenshot({path: resolve(output, 'final.png')}).catch(() => {});
      snapshots.push(await snapshot('final diagnostics').catch(error => ({error: String(error)})));
      await writeFile(resolve(output, 'acceptance.json'), JSON.stringify({browser: browser.version(), errors, snapshots}, null, 2));
    } finally {
      await browser.close();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
