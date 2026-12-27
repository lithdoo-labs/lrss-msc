import assert from 'node:assert/strict';
import {clockSlots, clockInsertionKeys, addClock} from './clock.mjs';
import {extractBoss} from './boss-input.mjs';
import {addAltar, altarParts, summonParts} from './altar.mjs';
import {addShipBoss} from './boss-plan.mjs';
import {encounterFor} from '../systems/boss-map/boss/encounter.mjs';
import {BALROG_COUNTS} from '../systems/game-settings/encounters.mjs';

const definitions = new Map([
  ['ship-invasion', {
    slots: ({templateId}) => Array.from({length:Math.max(...BALROG_COUNTS)},()=>({templateId})),
    // The ship uses the original unsplit deck and an independently ordered backdrop.
    insertionKeys: () => [],
    async compile({arena,placement,map,parserRoot,gameRoot,damage,resources}) {
      assert.deepEqual(map.life, []);
      const boss = await extractBoss(parserRoot,gameRoot);
      const result = await addShipBoss(arena,placement,boss,map.shipObj,gameRoot,damage);
      resources.push(...result.resources);
      return boss.archives;
    },
  }],
  ['sequence', {slots:clockSlots, insertionKeys:clockInsertionKeys, compile:addClock}],
  ['altar', {
    slots: () => [...altarParts,...summonParts],
    insertionKeys: slots => slots.map(s => s.orderKey),
    compile({arena,placement,map,parserRoot,gameRoot,damage,resources}) {
      assert.equal(String(map.reactor?.templateId),'2111001');
      return addAltar(arena,placement,parserRoot,gameRoot,damage,resources);
    },
  }],
]);

// Resolve before static batching. The exact same slot list is checked again after compilation.
export function planEncounters(placements, maps, registry=definitions) {
  const plans = new Map();
  for (const placement of placements) {
    const {mapId,kind} = placement;
    const label = 'Encounter '+mapId+' ('+kind+')';
    assert.ok(Object.hasOwn(maps,mapId), label+' missing map');
    assert.ok(!plans.has(mapId), label+' duplicate map');
    const spec = registry.get(kind);
    assert.ok(spec, label+' unknown type');
    assert.ok(typeof spec.compile === 'function' && typeof spec.slots === 'function' &&
      typeof spec.insertionKeys === 'function', label+' incomplete compiler');
    try { encounterFor(placement); }
    catch (cause) { throw new Error(label+' missing controller',{cause}); }
    const slots = spec.slots(placement);
    assert.ok(slots.length && slots.every(s=>s.templateId), label+' missing templates');
    plans.set(mapId,{placement,slots,insertionKeys:spec.insertionKeys(slots, placement),
      async compile(fields, options) {
        const arena = fields.find(f=>f.mapId===mapId);
        assert.ok(arena && !arena.boss, label+' missing or duplicate field');
        const archives = await spec.compile({...options,arena,placement,map:maps[mapId],slots});
        assert.equal(arena.boss?.event.kind,kind,label+' wrong controller');
        assert.deepEqual(arena.boss.slots.map(s=>s.templateId),slots.map(s=>s.templateId),label+' wrong roster');
        return archives;
      }});
  }
  return plans;
}
