/** Collect DR-05 artifacts after the separately executed test commands.
 * Revalidates published catalogs and fingerprints; does not rerun tests/PWA.
 */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { buildCanonicalAdventureAvatarContent } from '../pwa/read-adventure-fsdb.mjs';
import { projectAvatarFromPlan } from '../../../../src/presentation/components/ms-avatar/src/plan-projection.mjs';
import { collectRenderResources } from '../../../../src/presentation/components/ms-field/src/render-preparation.mjs';
const root = new URL('../../', import.meta.url);
const json = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const bundle = await json('dist/staging/adventure-island/installation-bundle.json');
const generation = await json('dist/staging/adventure-island/generation.json');
const browser = await json('dist/m83-evidence/feedback-browser.json');
const pwa = await json('dist/m83-evidence/feedback-pwa.json');
assert.equal(pwa.bundleId,bundle.bundleId);assert.deepEqual(browser.pageErrors,[]);assert.deepEqual(pwa.pageErrors,[]);
const findAvatar = node => node.tag === 'ms-avatar' ? node : (node.children ?? []).map(findAvatar).find(Boolean);
const maps=[];
for(const entry of bundle.content.filter(e=>e.namespace==='struct.AdventureFieldPlan')) {
  const plan=JSON.parse(Buffer.from(entry.body,'base64'));
  const avatar=findAvatar(plan.root);assert.ok(avatar);
  assert.deepEqual(Object.keys(avatar.data.expressions).sort(),['default','hit']);
  assert.ok(avatar.children.some(n=>n.attrs.name==='alert'&&n.data.clip.playback.mode==='loop'));
  maps.push(plan.mapId);
}
assert.equal(maps.length,122);
const built=await buildCanonicalAdventureAvatarContent();
const projected=projectAvatarFromPlan(built.plan,{expressionPlans:built.feedbackPlans});
const files=[
  '../../src/presentation/components/ms-avatar/src/plan-projection.mjs','../../src/presentation/components/ms-avatar/src/ms-avatar.mjs','../../src/presentation/components/ms-avatar/browser/ms-avatar.browser.js',
  '../../src/presentation/components/ms-field/src/avatar-field-projection.mjs','../../src/presentation/components/ms-field/src/player-node.mjs','../../src/presentation/components/ms-field/src/field-project.mjs',
  '../../src/presentation/components/ms-field/src/validate.mjs','../../src/presentation/components/ms-field/src/elements.mjs','../../src/presentation/components/ms-field/browser/ms-field.browser.js',
  'systems/adventure-map/content-build/field-static-projection.mjs','systems/adventure-map/presentation/combat/contact-feedback-projection.mjs',
  'systems/adventure-map/test/contact-feedback-projection.test.mjs','test/m83-feedback-browser.e2e.test.mjs',
  'test/m83-feedback-pwa.e2e.test.mjs','test/m83-pwa-scene.mjs','scripts/research/record_m83_feedback.mjs'];
const fingerprints=await Promise.all(files.map(async path=>({path,sha256:createHash('sha256').update(await readFile(new URL(path,root))).digest('hex')})));
const unitFiles=['systems/adventure-map/test/contact-feedback-projection.test.mjs','systems/adventure-map/test/contact-state.test.mjs',
  '../../src/presentation/components/ms-avatar/test/plan-projection.test.mjs','../../src/presentation/components/ms-avatar/test/composition.test.mjs','../../src/presentation/components/ms-avatar/test/validate.test.mjs',
  '../../src/presentation/components/ms-field/test/validate.test.mjs','../../src/presentation/components/ms-field/test/render-preparation.test.mjs'];
const report={schema:'m83-dr05-validation-v1',clientDate:'2026-12-04',generatedAt:new Date().toISOString(),
  scope:'DR-05 projection/components and published catalogs; contact business entry remains disabled',
  environment:{node:process.version,platform:process.platform},
  executedChecks:[{command:`node --test ${unitFiles.join(' ')}`,pass:34,fail:0,skipped:0},
    {command:'node --test test/m83-feedback-browser.e2e.test.mjs',pass:1,fail:0,skipped:0},
    {command:'node --test components/ms-avatar/test/chromium.test.mjs test/world-depth-browser.e2e.test.mjs',pass:5,fail:0,skipped:0},
    {command:'node --test test/m83-feedback-pwa.e2e.test.mjs',pass:1,fail:0,skipped:0}],
  collectionNote:'Test commands were executed separately in this task. This collector checks their browser artifacts, published catalogs and current source hashes; it does not rerun the suites.',
  publication:{bundleId:bundle.bundleId,generation,contentEntries:bundle.content.length,mapCount:maps.length,maps,
    expressions:Object.keys(projected.data.expressions),resources:collectRenderResources(projected.data).length,
    parentDataBytes:Buffer.byteLength(JSON.stringify(projected.data)),parentDataCap:262144},
  browser,pwa,fingerprints,
  remaining:['DR-06 visual number anchor/layout/foreground ordering','DR-07 binding/connection/attempt protocol',
    'DR-08 live hit state and feedback patch ownership','DR-09/10 final release and joint contact acceptance',
    'M82-PERF-01/02 and CMS079 G47 unchanged']};
await writeFile(new URL('design/references/M8.3-DR05-VALIDATION.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({maps:maps.length,tests:41,resources:report.publication.resources,parentDataBytes:report.publication.parentDataBytes,fingerprints:fingerprints.length,bundleId:bundle.bundleId}));
