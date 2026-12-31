/** Isolated WZ geometry preflight. Does not import a field into the game. */
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {projectionHash} from '../../../../src/content/identity/hash.mjs';
import {SOURCE_ABSENT, SOURCE_PRESENT} from '../../../../src/content/map/status.mjs';
import {buildAndAssertFootholdCollisionPlan} from '../../systems/adventure-map/content-build/foothold-collision-plan-build.mjs';
import {buildRopeCollisionPlan} from '../../systems/adventure-map/content-build/rope-collision-plan-build.mjs';
import {buildMapSimulationPlan} from '../../systems/adventure-map/content-build/map-simulation-plan-build.mjs';
import {planInput} from '../../systems/adventure-map/test/mob-plan-fixture.mjs';
import {fieldIds} from './scope.mjs';

const py = fileURLToPath(new URL('verify-source.py', import.meta.url));
const {stdout} = await promisify(execFile)(process.env.PYTHON ?? 'python',
  ['-B','-X','utf8',py,'--geometry',...process.argv.slice(2)], {maxBuffer:32*1024*1024});
const remaining = new Set(fieldIds(6).slice(fieldIds(0).length));
const stats = {maps:0, above512:0, maxTerrain:0, maxRopes:0, quarantined:[]};
for (const row of stdout.trimEnd().split(/\r?\n/u)) {
  const {mapId, footholds, ropes} = JSON.parse(row);
  assert.ok(remaining.delete(mapId), 'Unexpected field ' + mapId);
  try {
    const terrain = buildAndAssertFootholdCollisionPlan(footholds);
    // Validate terrain with the actual mob contract, without claiming spawn or combat coverage.
    const input = {...planInput(mapId), footholdCollisionPlan:terrain, placements:[], templateSources:[]};
    const simulation = buildMapSimulationPlan(input);
    assert.equal(simulation.footholdCollisionPlan.segments.length, footholds.length);
    const lines = ropes.map(r => ({...r, stableId:`rope/${r.sourceOrder}/${r.id}`}));
    const source = {groupFileKey:'map.'+mapId+'.jsonl', contentVersion:projectionHash(ropes)};
    const check = rows => buildRopeCollisionPlan(mapId, rows, rows.length ? SOURCE_PRESENT : SOURCE_ABSENT, source);
    const invalid = lines.filter(r => r.y1 >= r.y2);
    if (invalid.length) {
      // Prove the malformed rung is rejected. No runtime exemption or corrected coordinate.
      assert.throws(() => check(lines), /y1 < y2/);
      stats.quarantined.push(...invalid.map(r => [mapId, r.id, r.y1, r.y2]));
    }
    const ropePlan = check(lines.filter(r => r.y1 < r.y2));
    assert.equal(ropePlan.segments.length, ropes.length-invalid.length);
    stats.maps++;
    if (footholds.length > 512) stats.above512++;
    stats.maxTerrain = Math.max(stats.maxTerrain, footholds.length);
    stats.maxRopes = Math.max(stats.maxRopes, ropePlan.segments.length);
  } catch (error) {
    throw new Error('Geometry preflight failed in ' + mapId, {cause:error});
  }
}
assert.equal(remaining.size, 0);
assert.deepEqual(stats, {maps:234, above512:32, maxTerrain:1531, maxRopes:74,
  quarantined:[['105040302', 6, 374, 372]]});
console.log(JSON.stringify(stats));
