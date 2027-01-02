import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import route from '../../design/references/M9-HELIOS-ROUTE.json' with { type: 'json' };
import batches from './maps.json' with { type: 'json' };

const legacy = readFileSync(new URL('../wz_fsdb/village-walk-map-ids.txt', import.meta.url), 'utf8').trim().split(/\s+/u);
const baseline = [...legacy, '910000000', ...route.east.map(String), ...route.west.map(String)];
assert.equal(new Set(baseline).size, baseline.length);
export const corridorRegions = Object.freeze(Object.values(batches).map(ids => Object.freeze(ids)));
export const ordinaryMaps = Object.freeze(corridorRegions.flat());
assert.equal(new Set(ordinaryMaps).size, ordinaryMaps.length);
for (const id of ordinaryMaps) {
  assert.match(id, /^(?:220|221|222020)\d+$/u);
  assert.ok(id.length === 9 && !special(id) && !baseline.includes(id), 'Invalid ordinary map '+id);
}

function special(id) {
  return ['220000111','220080001'].includes(id) || (id >= '221023401' && id <= '221023425');
}

export const corridorFieldIds = Object.freeze([...baseline, ...ordinaryMaps]);

// This checks the corridor's own doors and actors during assembly.
// Product admission always checks the entire map manifest separately.
export function checkScope(fields) {
  const extra = new Set(ordinaryMaps);
  const index = new Map(fields.map(f => [f.mapId, f]));
  assert.equal(index.size, fields.length);
  assert.deepEqual(new Set(index.keys()), new Set(corridorFieldIds));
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
  assert.deepEqual([cross,same,npc,reactors,mobs,automatic], [194,36,55,82,1804,5]);
}
