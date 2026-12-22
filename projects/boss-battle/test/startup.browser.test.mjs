import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';
import {indexHtml} from '../scripts/shell.mjs';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/package.json', import.meta.url))('playwright');

test('Boss Battle shows actual install progress and keeps the retry path before the first scene', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({locale: 'zh-CN', viewport: {width: 320, height: 480}});
  page.setDefaultTimeout(10000);
  const url = 'http://127.0.0.1/pwa/v2/boss-battle/';
  const content = ['rock', 'lava'].map(name => ({body: Buffer.from(name).toString('base64')}));
  await page.route(url, route => route.fulfill({contentType: 'text/html', body: indexHtml({content})}));
  await page.route(url + 'bootstrap.js', route => route.fulfill({
    contentType: 'text/javascript', body: 'document.documentElement.dataset.loomrealmProduct = "starting";',
  }));
  await page.goto(url);
  const panel = page.locator('#startup');
  assert.equal(await panel.getAttribute('data-product'), 'boss-battle');
  assert.match(await panel.locator('.landscape').evaluate(el => getComputedStyle(el).backgroundImage), /data:image\/webp;base64,/);
  assert.equal(await panel.locator('progress').getAttribute('value'), null);
  for (const size of [{width: 320, height: 480}, {width: 710, height: 320}]) {
    await page.setViewportSize(size);
    assert.ok(await panel.evaluate(el => el.scrollWidth <= innerWidth && el.scrollHeight <= innerHeight));
  }
  await page.evaluate(() => {
    performance.mark('pwa-pack-ready', {detail: {completed:1, total:2, downloaded:0, resumed:1048576, copied:0}});
    performance.clearMarks('pwa-pack-ready');
  });
  await panel.locator('progress[value="50"]').waitFor();
  assert.equal(await panel.locator('[aria-current=step]').innerText(), '安装资源');
  await page.evaluate(() => {
    window.__loomrealmPwa = {failure: 'fixture error'};
    document.documentElement.dataset.loomrealmRenderer = 'error';
  });
  await panel.locator('#startup-retry').waitFor();
  assert.equal(await panel.locator('#failure-detail').textContent(), 'fixture error');
  await Promise.all([page.waitForNavigation(), panel.locator('#startup-retry').click()]);
  assert.equal(page.url(), url);
  await page.evaluate(() => {
    Object.assign(document.documentElement.dataset, {
      loomrealmProduct: 'ready', loomrealmPresentation: 'ready', loomrealmRenderer: 'installed',
    });
  });
  await panel.locator('#startup-title').filter({hasText: '正在载入地图'}).waitFor();
  await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement('ms-viewport-frame'));
    frame.diagnostics = () => ({transition: {phase: 'hold'}});
  });
  await panel.waitFor({state: 'detached'});
});
