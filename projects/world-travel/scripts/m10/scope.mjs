import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import route from '../../design/references/M9-HELIOS-ROUTE.json' with { type: 'json' };
import batches from './maps.json' with { type: 'json' };

const legacy = readFileSync(new URL('../wz_fsdb/village-walk-map-ids.txt', import.meta.url), 'utf8').trim().split(/\s+/u);
const baseline = [...legacy, '910000000', ...route.east.map(String), ...route.west.map(String)];
assert.equal(baseline.length, 180);
assert.equal(new Set(baseline).size, 180);
const all = Object.values(batches).flat();
assert.deepEqual(Object.values(batches).map(ids => ids.length), [21, 21, 25, 24]);
assert.equal(new Set(all).size, 91);
for (const id of all) {
  assert.match(id, /^(?:220|221|222020)\d+$/u);
  assert.ok(id.length === 9 && !special(id) && !baseline.includes(id), 'Invalid ordinary map '+id);
}

function special(id) {
  return ['220000111','220080001'].includes(id) || (id >= '221023401' && id <= '221023425');
}

export function ordinaryMaps(stage = 0) {
  assert.ok([0,1,2,3,4].includes(stage), 'Only M10.0 through M10.4 are admitted');
  return Object.values(batches).slice(0,stage).flat();
}

export const m10FieldIds = Object.freeze([...baseline, ...ordinaryMaps(4)]);

// Browser tests run against an already installed package. Require the complete
// reviewed delta, even when no build flags are available to the test runner.
export function installedStage(fieldKeys) {
  const keys = new Set(fieldKeys);
  const stage = [4,3,2,1].find(i => batches[i].some(id => keys.has('map'+id))) ?? 0;
  const extra = ordinaryMaps(stage);
  assert.ok(keys.has('bootstrap'));
  assert.equal(keys.size, fieldKeys.length);
  assert.deepEqual(keys, new Set(['bootstrap', ...[...baseline,...extra].map(id => 'map'+id)]));
  return stage;
}

export function checkScope(fields, stage) {
  const extra = new Set(ordinaryMaps(stage));
  const index = new Map(fields.map(f => [f.mapId, f]));
  assert.equal(index.size, fields.length);
  assert.deepEqual(new Set(index.keys()), new Set([...baseline,...extra]));
  let npc = 0, cross = 0, same = 0, reactors = 0, mobs = 0, automatic = 0;
  for (const field of fields) {
    const id = field.mapId;
    assert.ok(!special(id));
    if (extra.has(id)) {
      if (batches[1].includes(id)) assert.equal(field.mobPlan.placements.length, 0);
      mobs += field.mobPlan.placements.length;
      npc += field.npcPlan.placements.length;
      reactors += field.root.children.filter(n => n.tag === 'ms-reactor').length;
    }
    for (const p of field.portalLogicalIndex.entries) {
      const target = String(p.targetMap);
      if (!p.enabled) continue;
      assert.ok(!special(target), 'Special exit '+id+' '+p.name);
      if (!(extra.has(id) || extra.has(target))) continue;
      assert.ok([1,2,3,10].includes(p.type), 'Unexpected M10 portal type');
      if (p.type === 3) {
        assert.ok(id === '221040401' && target === id && /^h00[3-7]$/u.test(p.name) && p.targetName === 'h009');
        automatic++;
      }
      const landing = index.get(target)?.portalLogicalIndex.entries.filter(q => q.name === p.targetName);
      assert.equal(landing?.length, 1, id+' '+p.name+' missing or ambiguous destination');
      if (target === id) same++;
      else {
        const [q] = landing;
        assert.ok(q.enabled && String(q.targetMap) === id && q.targetName === p.name, id+' '+p.name+' no return');
        cross++;
      }
    }
  }
  assert.deepEqual([cross,same,npc,reactors,mobs,automatic], [[0,0,0,0,0,0],[48,3,28,9,0,0],[90,35,43,36,464,5],[144,36,49,79,1185,5],[194,36,55,82,1804,5]][stage]);
}
