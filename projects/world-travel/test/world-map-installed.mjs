import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {packPath} from '../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {loadRelease} from '../../../tools/pwa/offline-release.mjs';
import {productScope} from '../../../tools/pwa/product-scope.mjs';
import {verifyFieldKeys} from '../scripts/m11/scope.mjs';
import {decodeEntry} from '../scripts/test-hub/field-codec.mjs';

// Read the sealed release, not a development copy of the installation payload.
export async function installedMaps() {
  const dir = process.env.GAME_STAGING_DIR ?? fileURLToPath(new URL('../dist/staging/adventure-island/', import.meta.url));
  const read = path => readFile(join(dir, path));
  const {index, launch} = await loadRelease({read, appId: 'adventure-island', basePath: productScope('world-travel')});
  verifyFieldKeys(index.content.filter(e => e.namespace === 'struct.AdventureFieldPlan').map(e => e.key));
  const entries = new Map(index.content.map(e => [e.namespace + '/' + e.key, e]));
  const packs = new Map();
  async function bytes(entry) {
    const {pack, offset, size} = entry;
    if (!packs.has(pack)) packs.set(pack, await read(packPath(pack)));
    return packs.get(pack).subarray(offset, offset + size);
  }
  const content = {
    async record(db, namespace, key, {signal} = {}) {
      signal?.throwIfAborted();
      const entry = entries.get(namespace + '/' + key);
      if (db !== 'adventure' || !entry) throw new Error('Unknown record ' + namespace + '/' + key);
      return {value: JSON.parse(await bytes(entry))};
    },
  };
  const {value: plan} = await content.record('adventure', 'struct.AdventureWorldMapPlan', 'default');
  async function field(id) {
    const entry = entries.get('struct.AdventureFieldPlan/map' + id);
    return decodeEntry({...entry, body: (await bytes(entry)).toString('base64')});
  }
  return {plan, bundleId: launch.bundleId, content, field};
}
