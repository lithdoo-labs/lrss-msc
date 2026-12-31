import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { installIndexHtml } from '../scripts/pwa/install-shell.mjs';

const { chromium } = createRequire(
  new URL('../../../frameworks/loom-realm/apps/pwa/package.json', import.meta.url),
)('playwright');

test('startup shell covers pending bootstrap, readiness, failure and same-origin retry', async (t) => {
  const server = createServer((req, res) => {
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(installIndexHtml());
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/pwa/v3/world-travel/`;
  const browser = await chromium.launch();
  try {
    await t.test(
      'feedback is visible before the runtime module arrives and waits for all ready signals',
      async () => {
        const page = await browser.newPage({ locale: 'en-US' });
        let release;
        const gate = new Promise((resolve) => {
          release = resolve;
        });
        await page.route('**/bootstrap.js', async (route) => {
          await gate;
          await route.fulfill({
            contentType: 'text/javascript',
            body: 'document.documentElement.dataset.loomrealmProduct="starting";',
          });
        });
        await page.goto(url, { waitUntil: 'commit' });
        await page.locator('#adventure-startup').waitFor({ state: 'visible' });
        const banner = page.locator('#adventure-startup .landscape');
        assert.match(await banner.innerText(), /World\s+Travel/);
        assert.match(await banner.evaluate(el => getComputedStyle(el).backgroundImage), /data:image\/webp;base64,/);
        assert.match(await page.locator('#adventure-startup-detail').innerText(), /Keep this page open/);
        assert.equal(await page.locator('#adventure-startup-retry').isVisible(), false);
        release();
        await page.waitForFunction(() => document.documentElement.dataset.loomrealmProduct === 'starting');
        assert.equal(await page.locator('#adventure-startup').getAttribute('data-state'), 'preparing');
        await page.evaluate(() => {
          document.documentElement.dataset.loomrealmProduct = 'ready';
        });
        assert.equal(await page.locator('#adventure-startup').isVisible(), true);
        await page.evaluate(() => {
          document.documentElement.dataset.loomrealmPresentation = 'ready';
        });
        assert.equal(await page.locator('#adventure-startup').isVisible(), true);
        await page.evaluate(() => {
          const frame = document.body.appendChild(document.createElement('ms-viewport-frame'));
          frame.diagnostics = () => ({ transition: { phase: 'hold' } });
          document.documentElement.dataset.loomrealmRenderer = 'installed';
        });
        await page.locator('#adventure-startup').waitFor({ state: 'detached' });
        // Later resource failures belong to the existing in-game Retry UI.
        await page.evaluate(() => {
          document.documentElement.dataset.loomrealmPresentation = 'failed';
        });
        assert.equal(await page.locator('#adventure-startup').count(), 0);
        await page.close();
      },
    );
    await t.test('a missing viewport cannot keep a ready game covered indefinitely', async () => {
      const page = await browser.newPage();
      await page.clock.install();
      await page.route('**/bootstrap.js', route => route.fulfill({
        contentType: 'text/javascript',
        body: 'Object.assign(document.documentElement.dataset,{loomrealmProduct:"ready",loomrealmPresentation:"ready",loomrealmRenderer:"installed"});',
      }));
      await page.goto(url);
      const panel = page.locator('#adventure-startup');
      assert.equal(await panel.isVisible(), true);
      await page.clock.fastForward(31000);
      assert.equal(await panel.count(), 0);
      await page.close();
    });
    await t.test('Chinese progress follows V3 shell updates and waits for runtime readiness', async () => {
      const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 320, height: 520 } });
      await page.route('**/bootstrap.js', (route) =>
        route.fulfill({ contentType: 'text/javascript', body: '' }),
      );
      await page.goto(url + '?progress');
      const mark = completed => page.evaluate(n => {
        if (!window.loomrealmPwa) {
          const listeners = new Set();
          window.loomrealmPwa = {
            subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
            notify(state) { for (const listener of listeners) listener(state); },
          };
          window.dispatchEvent(new Event('loomrealm-pwa-ready'));
        }
        window.loomrealmPwa.notify({activity:'installing',progress:{completed:n,total:4,downloadedBytes:1048576,reusableBytes:2097152}});
      }, completed);
      // beta.4 starts preparing the installation after publishing "starting".
      await page.evaluate(() => {
        document.documentElement.dataset.loomrealmProduct = 'starting';
      });
      const meter = page.locator('#adventure-startup-meter');
      assert.equal(await meter.getAttribute('value'), null);
      await page
        .locator('#adventure-startup-elapsed')
        .filter({ hasText: /0:0[1-9]/ })
        .waitFor({ timeout: 5000 });
      await mark(1);
      await page.locator('#adventure-startup-meter[value="25"]').waitFor({ timeout: 5000 });
      assert.equal(await page.locator('#adventure-startup-title').innerText(), '正在安装资源');
      await mark(2);
      await page.locator('#adventure-startup-meter[value="50"]').waitFor({ timeout: 5000 });
      assert.equal(await page.locator('#adventure-startup-percent').innerText(), '50%');
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
      await page.evaluate(() => {
        document.documentElement.dataset.loomrealmPresentation = 'ready';
      });
      await page.locator('#adventure-startup[data-state="starting"]').waitFor();
      assert.equal(await meter.getAttribute('value'), null);
      await page.evaluate(() => {
        const frame = document.body.appendChild(document.createElement('ms-viewport-frame'));
        frame.diagnostics = () => ({ presentation: { state: 'loading' } });
        Object.assign(document.documentElement.dataset, {
          loomrealmProduct: 'ready',
          loomrealmPresentation: 'ready',
          loomrealmRenderer: 'installed',
        });
      });
      await page.getByText('正在载入地图').waitFor();
      await page.evaluate(() => {
        document.querySelector('ms-viewport-frame').diagnostics = () => ({
          presentation: { state: 'ready' },
        });
      });
      await page.locator('#adventure-startup').waitFor({ state: 'detached', timeout: 3000 });
      await page.close();
    });
    await t.test('local version checks once and lets the user download, retry and activate', async () => {
      const page = await browser.newPage({locale:'zh-CN',viewport:{width:360,height:640}});
      page.setDefaultTimeout(5000);
      await page.route('**/bootstrap.js', route => route.fulfill({contentType:'text/javascript', body:''}));
      await page.goto(url);
      await page.evaluate(() => {
        const listeners = new Set();
        const state = {mode:'local',phase:'starting',activity:'idle'};
        const publish = patch => {
          Object.assign(state, patch);
          for (const fn of listeners) fn({...state});
        };
        window.calls = [];
        window.loomrealmPwa = {
          getState: () => state,
          subscribe(fn) { listeners.add(fn); fn({...state}); return () => listeners.delete(fn); },
          async checkForUpdate() {
            window.calls.push('check');
            publish({update:{release:2,status:'available'}});
          },
          async downloadUpdate() {
            window.calls.push('download');
            if (window.calls.length === 2) {
              publish({failure:{code:'quota',operation:'downloading'}});
              throw Error('quota');
            }
            publish({failure:undefined,update:{release:2,status:'downloaded'}});
          },
          async activateUpdate() {
            window.calls.push('activate');
            publish({update:{release:2,status:'waiting-for-close'}});
          },
        };
        window.dispatchEvent(new Event('loomrealm-pwa-ready'));
        document.querySelector('[data-map-startup]').remove();
        publish({phase:'ready'});
      });
      const bar = page.locator('#product-update');
      assert.deepEqual(await page.evaluate(()=>window.calls),['check']);
      await bar.getByText('下载更新').click();
      assert.match(await bar.innerText(), /释放空间/);
      await bar.getByText('重试更新').click();
      await bar.getByText('应用更新').click();
      assert.match(await bar.innerText(), /关闭此游戏/);
      assert.deepEqual(await page.evaluate(()=>window.calls),['check','download','download','activate']);
      await bar.getByText('稍后').click();
      assert.ok(await bar.isHidden());
      await page.close();
    });
    for (const failure of ['module-fetch', 'module-execution', 'product', 'presentation', 'renderer']) {
      await t.test(
        `${failure} produces an actionable error and retry preserves origin/storage`,
        async () => {
          const page = await browser.newPage({ locale: 'en-US' });
          let requests = 0;
          await page.route('**/bootstrap.js', async (route) => {
            requests++;
            if (requests === 1 && failure === 'module-fetch') return route.abort();
            const body =
              requests > 1
                ? `const frame = document.body.appendChild(document.createElement('ms-viewport-frame'));
                   frame.diagnostics = () => ({ transition: { phase: 'hold' } });
                   Object.assign(document.documentElement.dataset,{loomrealmProduct:"ready",loomrealmPresentation:"ready",loomrealmRenderer:"installed"});`
                : failure === 'module-execution'
                  ? 'throw new Error("fixture bootstrap failure");'
                  : `document.documentElement.dataset.loomrealm${failure[0].toUpperCase() + failure.slice(1)}="failed";`;
            await route.fulfill({ contentType: 'text/javascript', body });
          });
          await page.goto(url);
          await page.locator('#adventure-startup-retry').waitFor({ state: 'visible' });
          assert.match(await page.locator('#adventure-startup-title').innerText(), /could not start/);
          await page.evaluate(() => localStorage.setItem('startup-regression-sentinel', 'preserved'));
          await Promise.all([
            page.waitForNavigation(),
            page.getByRole('button', { name: 'Retry', exact: true }).click(),
          ]);
          await page.locator('#adventure-startup').waitFor({ state: 'detached' });
          assert.equal(page.url(), url);
          assert.equal(
            await page.evaluate(() => localStorage.getItem('startup-regression-sentinel')),
            'preserved',
          );
          assert.equal(requests, 2);
          await page.close();
        },
      );
    }
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
