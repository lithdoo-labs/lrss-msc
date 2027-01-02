/** Compare two full-map source-build reports and the alternating desktop series.
 * By default the original directory also contains ab-{original,candidate}-{1..5}.json.
 * A separate trial directory must still match the actual rebuilt package IDs.
 * The CSV describes this desktop route only. No mobile or combat inference.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compareDesktop} from './desktop-summary.mjs';
import {join} from 'node:path';
import {verifyMapReport} from './scope.mjs';

const [before, after, ...args] = process.argv.slice(2);
const separate = args[0] === '--trials';
const [directory, variant, csv] = separate ? args.slice(1) : [before, 'candidate', args[0]];
if (!before || !after || !directory || variant !== 'candidate' ||
    args.length > (separate ? 4 : 1)) {
  throw Error('Usage: node verify-baseline.mjs ORIGINAL_DIR CANDIDATE_DIR [--trials TRIAL_DIR VARIANT] [NEW_ROUTES.csv]');
}
const json = async (dir, name) => JSON.parse(await readFile(join(dir, name+'.json'),'utf8'));
const builds = await Promise.all([before,after].map(dir => json(dir,'source-build')));
for (const build of builds) verifyMapReport(build);
assert.equal(builds[0].steps.parser.revision,builds[1].steps.parser.revision);
const costs = await Promise.all([before,after].map(dir => json(dir,'hub-costs')));
for (const [i,report] of costs.entries()) {
  const product = builds[i].steps.product;
  assert.ok(product.deterministic);
  assert.equal(report.bundleId,product.bundleId);
  assert.equal(report.sha256,product.installation.sha256);
  assert.equal(report.maps.length,product.costs.maps);
  assert.equal(report.pairs.length,product.costs.pairs);
  assert.deepEqual(report.loadouts,product.costs.loadouts);
  assert.ok(report.loadouts.roles.brawler);
  assert.deepEqual(report.issues,[]);
}
for (const k of ['maps','pairs','peakScene','peakNpc','loadouts','playerSkillCost']) {
  assert.deepEqual(costs[0][k],costs[1][k],'Baseline changed: '+k);
}
await compareDesktop(directory,['original',variant],costs.map(c=>c.bundleId),csv);
