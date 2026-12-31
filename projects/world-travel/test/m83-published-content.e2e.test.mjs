/** Reuse staging bytes to test final-bundle rejection, without rebuilding maps. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readInstalledBundle } from '../../../tools/pwa/offline-release.mjs';
import { fileURLToPath } from 'node:url';
import { buildAdventureIslandInstallationBundle } from '../scripts/pwa/build-installation-bundle.mjs';

const payload = await readInstalledBundle(fileURLToPath(new URL('../dist/staging/adventure-island/', import.meta.url)));
const source = payload.content.filter(e => e.namespace !== 'resource.Presentation').map(e => ({
  kind:e.kind, namespace:e.namespace, key:e.key, mime:e.mime, bytes:Buffer.from(e.body,'base64'),
}));
const cases = [
  ['missing hit plan', entries => entries.filter(e => !(e.namespace === 'struct.AdventureAvatarPlan' && e.key === 'feedback.hit')), /missing published hit/],
  ['hit version contradicts PNG', entries => entries.map(e => {
    if (e.namespace !== 'struct.AdventureAvatarPlan' || e.key !== 'feedback.hit') return e;
    const plan = JSON.parse(e.bytes); plan.expression.frames[0].layers[0].resource.contentVersion = `sha256:${'0'.repeat(64)}`;
    return {...e,bytes:Buffer.from(JSON.stringify(plan))};
  }), /invalid published hit resource/],
  ['missing MISS PNG', entries => entries.filter(e => !(e.namespace === 'resource.Effect' && e.key === 'basic/NoViolet0/Miss')), /invalid published incoming glyph PNG/],
  ['glyph dimensions contradict PNG', entries => entries.map(e => {
    if (e.namespace !== 'group.effect.DamageGlyph') return e;
    const rows = e.bytes.toString().trim().split('\n').map(JSON.parse); rows[0].height++;
    return {...e,bytes:Buffer.from(rows.map(r => JSON.stringify(r)).join('\n')+'\n')};
  }), /invalid published incoming glyph PNG/],
];
for (const [name, mutate, error] of cases) test(`M8.3 published closure rejects ${name}`, async () => {
  await assert.rejects(() => buildAdventureIslandInstallationBundle({
    outputFile:fileURLToPath(new URL('../dist/m83-evidence/rejected-content.json',import.meta.url)),
    adventureContent:async () => ({entries:mutate(source)}),
  }), error);
});
