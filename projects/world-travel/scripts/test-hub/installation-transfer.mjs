import assert from 'node:assert/strict';

import {loadRelease, readReleaseIndex} from '../../../../tools/pwa/offline-release.mjs';

// Inspect the served package without issuing an extra download in the game.
export async function readServedInstallation(url) {
  const {bundle} = await loadRelease({
    materialize: true,
    appId: 'adventure-island', basePath: new URL(url).pathname,
    read: async name => {
      const response = await fetch(new URL(name, url));
      assert.equal(response.status, 200, name);
      return Buffer.from(await response.arrayBuffer());
    },
  });
  return bundle;
}

// Chromium can abort the response after consuming all bytes. Accept only
// a single completed GET per pack, with an independently verified installation.
export function trackInstallationTransfer(page, base) {
  const prefix = new URL('packs/', base).href;
  const aborted = new Set();
  return {
    defer(request) {
      const url = request.url();
      if (!url.startsWith(prefix) || !/^[a-f0-9]{64}\.bin$/.test(url.slice(prefix.length)) ||
          aborted.has(url) || request.method() !== 'GET' || request.failure()?.errorText !== 'net::ERR_ABORTED') return false;
      aborted.add(url);
      return true;
    },
    async verify() {
      if (!aborted.size) return;
      const {packs} = await readReleaseIndex(async name => {
        const response = await fetch(new URL(name, base));
        assert.equal(response.status, 200, name);
        return Buffer.from(await response.arrayBuffer());
      });
      for (const url of aborted) {
        const pack = packs.find(p => url === prefix + p.hash + '.bin');
        assert.ok(pack);
        const result = await page.evaluate(name => ({
          installed: !!window.__loomrealmPwa?.installationId && document.documentElement.dataset.loomrealmProduct === 'ready',
          transfers: performance.getEntriesByName(name).map(r => [r.responseStatus, r.decodedBodySize]),
        }), url);
        assert.deepEqual(result.transfers, [[200, pack.size]], 'Incomplete or repeated pack download');
        assert.ok(result.installed, 'No running installation after pack transfer');
      }
    },
  };
}
