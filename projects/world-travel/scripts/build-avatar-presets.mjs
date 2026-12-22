import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';
import {buildAvatarPresets} from '../../shared/avatar-presets/loadouts.mjs';
import {readProductInput} from '../../shared/avatar-presets/product-input.mjs';
import {stageParser} from '../../shared/avatar-presets/parser.mjs';
import {sha256, sourceRoot} from '../../shared/avatar-presets/content.mjs';
import {settings} from '../systems/game-settings/settings.mjs';

const work = resolve(sourceRoot, '.work/avatar-presets');
export const output = resolve(work, 'entries.json');
const keyOf = entry => entry.namespace + '/' + entry.key;

// Add only resources not already supplied by Travel. A collision with different
// bytes would silently change an existing map or the default brawler.
export function travelPresetEntries(payload, {presets, preview, resources}) {
  const existing = new Map(payload.content.map(entry => [keyOf(entry), entry]));
  const available = new Map(resources.map(entry => [keyOf(entry), entry]));
  const entries = new Map();
  // Also verify the native full preset against the smaller installed preview.
  const records = {'preview-all': preview, ...presets};
  for (const [key, data] of Object.entries(records)) {
    const entry = {databasePath: 'adventure', namespace: settings.namespace, key, kind: 'record',
      mime: 'application/json; charset=utf-8', encoding: 'base64', body: Buffer.from(JSON.stringify(data)).toString('base64')};
    const installed = existing.get(keyOf(entry));
    if (installed) {
      assert.equal(installed.body, entry.body, 'Conflicting installed preset ' + key);
      continue;
    }
    entries.set(keyOf(entry), entry);
  }
  const dependencies = collectRenderResources(records).map(({resource}) => resource);
  for (const {set} of Object.values(presets)) dependencies.push(...Object.values(set.sounds));
  for (const ref of dependencies) {
    const id = keyOf(ref);
    const entry = existing.get(id) ?? available.get(id);
    assert.ok(entry?.kind === 'resource', 'Missing preset resource ' + id);
    assert.equal('sha256:' + sha256(Buffer.from(entry.body, 'base64')), ref.contentVersion, 'Preset conflict ' + id);
    if (!existing.has(id)) entries.set(id, entry);
  }
  // Installed and newly compiled roles can be enumerated in different orders.
  return [...entries.keys()].sort().map(key => entries.get(key));
}

// Independent preset verification. The released installation and its manifest stay untouched.
export async function buildTravelPresets() {
  const sourceReport = resolve(sourceRoot, '.work/source-build/out/source-build.json');
  const {payload, fieldInput, source} = await readProductInput({sourceRoot, sourceReport});
  await mkdir(work, {recursive: true});
  const root = await mkdtemp(resolve(work, 'compile-'));
  try {
    const pack = await buildAvatarPresets({
      root, parserRoot: await stageParser(root), payload, player: fieldInput.original.fieldState.player, rank: 30, native: 'brawler',
    });
    const entries = travelPresetEntries(payload, pack);
    const json = JSON.stringify({source: source.steps.product.payloadSha256, entries});
    await writeFile(output, json);
    return {sourceReport, output, entries: entries.length, bytes: Buffer.byteLength(json), sha256: sha256(json)};
  } finally {
    await rm(root, {recursive: true, force: true, maxRetries: 4});
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  console.log(await buildTravelPresets());
}
