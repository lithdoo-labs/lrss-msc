import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {launchChromium} from '../../src/presentation/components/cms-actor/test/harness.mjs';
import {createGameServer as travel} from '../../projects/world-travel/scripts/test-hub/serve.mjs';
import {createGameServer as battle, prefix} from '../../projects/boss-battle/scripts/serve.mjs';

const travelRoot = fileURLToPath(new URL('../../projects/world-travel/', import.meta.url));

for (const boss of [true, false]) {
  const name = boss ? 'Boss Battle' : 'World Travel';
  test(name + ' keeps the market visible during outfit changes and delayed morph cancellation',
    {timeout: 420000}, async t => {
      const server = boss
        ? battle(process.env.BB_STAGING_DIR && resolve(process.env.BB_STAGING_DIR))
        : travel(resolve(travelRoot, process.env.GAME_STAGING_DIR ?? 'dist/staging/adventure-island'));
      await new Promise(done => server.listen(0, '127.0.0.1', done));
      t.after(() => { server.closeAllConnections(); server.close(); });
      const browser = await launchChromium();
      t.after(() => browser.close());
      const page = await browser.newPage({viewport:{width:960,height:640}});
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (/failed|error/i.test(m.text())) errors.push(m.text().slice(0,250)); });
      const pose = selector => page.locator('ms-world-item > ' + selector + '[data-render-state=ready]')
        .waitFor({state:'attached', timeout:12000});
      const equip = async (action, direction = 'next') => {
        await page.keyboard.press('Enter', {delay:40});
        await page.locator((boss ? 'bb' : 'wt') + '-basic-menu dialog[open]').waitFor({timeout:8000});
        await page.keyboard.press('KeyZ', {delay:40});
        const panel = page.locator(boss ? 'bb-settings' : 'wt-settings');
        await panel.locator('.selected .' + direction).click({timeout:8000});
        await page.keyboard.press('Enter', {delay:40});
        await panel.waitFor({state:'detached', timeout:8000});
        await pose('ms-avatar[action=' + action + ']');
        await page.waitForTimeout(400);
      };
      await page.goto('http://127.0.0.1:' + server.address().port + (boss ? prefix : '/'));
      await page.waitForFunction(() => {
        const frame = document.querySelector('ms-viewport-frame')?.diagnostics();
        return frame?.presentation?.state === 'ready' && frame.transition.phase === 'idle';
      }, null, {timeout:240000});
      const before = await page.evaluate(() => {
        const frame = document.querySelector('ms-viewport-frame');
        const diagnostics = frame.diagnostics();
        const root = frame.firstElementChild;
        const stats = window.morphChecks = {black:0, replaced:0, snapshots:0, delays:0, cancelPending:0, canceling:false};
        function sample() {
          if (frame.firstElementChild !== root || !frame.isConnected) stats.replaced++;
          if (frame.sceneVisibility !== 1) stats.black++;
          if (stats.canceling) {
            stats.cancelPending = Math.max(stats.cancelPending, frame.diagnostics().preparation.pending);
          }
          requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
        // Hold the first paint of each restored avatar across browser frames.
        const proto = customElements.get('ms-avatar').prototype, paint = proto._paintFrame;
        const delayed = new WeakSet(frame.querySelectorAll('ms-avatar'));
        proto._paintFrame = async function(...args) {
          const host = this.parentElement;
          if (host?.localName === 'ms-world-item' && !delayed.has(this)) {
            delayed.add(this);
            stats.delays++;
            if (host._handoff && !host._handoff.hidden) stats.snapshots++;
            await new Promise(done => setTimeout(done,100));
          }
          return paint.apply(this,args);
        };
        return diagnostics.presentation.attempt;
      });
      const changeForm = () => page.keyboard.press('KeyV', {delay:40});
      const enterMorph = async (id, holdMs) => {
        await changeForm();
        // Both forms use ms-morph, so the previous body can still match the selector.
        const body = page.locator('ms-world-item > ms-morph[data-render-state=ready]');
        await page.waitForFunction(key => {
          const morph = document.querySelector('ms-world-item > ms-morph[data-render-state=ready]');
          return morph?._data?.actions.stand.frames[0].resource.key === key;
        }, 'travel/' + id, {timeout:12000});
        await page.waitForTimeout(holdMs);
        const {key, pages} = await body.evaluate(morph => ({
          key: morph._data.actions.stand.frames[0].resource.key,
          pages: morph.parentElement.getRenderPreparation().resources.length
        }));
        assert.equal(key, 'travel/' + id);
        assert.ok(pages > 0, 'the player should retain normal avatar pages throughout the morph');
      };
      if (boss) await equip('stand1');
      for (let cycle = 0; cycle < 2; cycle++) {
        await enterMorph('1100', cycle === 0 && process.env.MSC8_LONG ? 63000 : 850);
        await enterMorph('1101', 850);
        await page.evaluate(() => { window.morphChecks.canceling = true; });
        await changeForm();
        await pose('ms-avatar[action=stand1]');
        await page.waitForTimeout(800);
        await page.evaluate(() => { window.morphChecks.canceling = false; });
      }
      // Dragon Knight precedes Brawler. Forward now selects a mage.
      await equip('stand2', 'prev');
      await equip('stand1');
      const result = await page.evaluate(() => {
        const frame = document.querySelector('ms-viewport-frame');
        return {...window.morphChecks, attempt:frame.diagnostics().presentation.attempt,
          held:!frame.querySelector('ms-avatar').parentElement._handoff.hidden};
      });
      t.diagnostic(JSON.stringify(result));
      assert.deepEqual(errors, []);
      assert.equal(result.attempt, before);
      assert.equal(result.black, 0);
      assert.equal(result.replaced, 0);
      assert.equal(result.cancelPending, 0);
      assert.equal(result.held, false);
      assert.equal(result.delays, boss ? 5 : 4);
      assert.equal(result.snapshots, result.delays);
    });
}
