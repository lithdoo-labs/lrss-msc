import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {projectRoot} from '../scripts/content.mjs';
import {createGameServer, prefix} from '../scripts/serve.mjs';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url))('playwright');

test('transformed brawler travels to the altar and lands Fist on a live arm', {timeout: 100000}, async t => {
  const server = createGameServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:960, height:640}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', m => { if (m.type() === 'error' || /portal failed|Settings failed/.test(m.text())) errors.push(m.text()); });
  const output = resolve(projectRoot, '.work/settings');
  await mkdir(output, {recursive:true});
  const ready = id => page.waitForFunction(id => {
    const frame = document.querySelector('ms-viewport-frame')?.diagnostics();
    return document.querySelector('ms-scene-view')?._data?.mapId === id &&
      frame?.presentation?.state === 'ready' && frame.transition.phase === 'idle';
  }, id, {timeout:40000});
  const waitBody = selector => page.locator('ms-world-item > ' + selector + '[data-render-state=ready]')
    .waitFor({state:'attached', timeout:10000});
  const walk = async x => {
    await page.keyboard.down('ArrowRight');
    try {
      await page.waitForFunction(x => Number(document.querySelector('ms-morph').parentElement.getAttribute('world-x')) >= x,
        x, {timeout:5000});
    } finally { await page.keyboard.up('ArrowRight'); }
    await waitBody('ms-morph[action=stand]');
  };
  try {
    await page.goto('http://127.0.0.1:' + server.address().port + prefix);
    await ready('910000000');
    await page.keyboard.press('Enter');
    await page.locator('bb-basic-menu [data-key=avatar-setting]').click();
    await page.locator('bb-settings .selected .next').click();
    await page.keyboard.press('Enter');
    await waitBody('ms-avatar[action=stand1]');
    await ready('910000000');
    await page.keyboard.press('KeyX');
    await waitBody('ms-morph');
    await walk(661);
    await page.keyboard.press('ArrowUp');
    await ready('280030000');
    await waitBody('ms-morph[action=stand]');
    await walk(-330);
    await page.keyboard.down('KeyE');
    try { await waitBody('ms-morph[action=fist]'); }
    finally { await page.keyboard.up('KeyE'); }
    await page.waitForFunction(() => document.querySelector('ms-audio[group=skill]')?.dataset.lastClip === 'hit5121007',
      null, {timeout:4500});
    await page.waitForFunction(() => [...document.querySelectorAll('ms-damage-number[visible=true]')]
      .filter(n => n._data.glyphs[0].resource.key.startsWith('basic/NoRed')).length >= 3, null, {timeout:3500});
    await page.screenshot({path:resolve(output, 'zakum-fist.png')});
    await waitBody('ms-morph[action=stand]');
    assert.equal(await page.locator('[data-resource-state=error],[data-render-state=invalid],[data-render-state=error]').count(), 0);
    assert.deepEqual(errors, []);
  } catch (error) {
    await page.screenshot({path:resolve(output, 'brawler-failure.png')});
    t.diagnostic(JSON.stringify({errors, data: await page.evaluate(() => [window.__loomrealmPwa?.failure,
      document.querySelector('ms-morph')?.outerHTML.slice(0,220),document.querySelector('ms-audio[group=skill]')?.dataset.lastClip])}));
    throw error;
  }
});
