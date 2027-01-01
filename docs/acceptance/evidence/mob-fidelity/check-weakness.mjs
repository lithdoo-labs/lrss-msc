// WT 32 and 34. Exercise the 122/1 releases on M11 maps using installed bindings.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {createMapRuntime,createMapInstanceAllocator} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {advanceControls} from '../../../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs';
import {canCleanse,cleanseAtTick} from '../../../../projects/world-travel/systems/adventure-map/combat/player-cleanse.mjs';

const entries=(await readInstalledBundle(process.argv[2])).content;
const records=new Map(entries.map(e=>[e.namespace+'/'+e.key,e]));
const content={record:async (_,ns,key)=>({value:decodeEntry(records.get(ns+'/'+key))})};
const combatContext={playerId:'player:adventure',playerSessionToken:'weakness',sceneEpoch:1,contextRevision:0};
const ids=new Set(['3000004','3230301']),checked=new Set();
let maps=0,placements=0;
for (const row of entries) {
  if (row.namespace!=='struct.AdventureFieldPlan'||!row.key.startsWith('map')) continue;
  const raw=decodeEntry(row);
  const matches=raw.mobPlan.placements.filter(p=>ids.has(p.templateId));
  if (!matches.length) continue;
  maps++;
  placements+=matches.length;
  const {mobPlan}=await prepareSkillField(raw,content);
  for (const templateId of new Set(matches.map(p=>p.templateId))) {
    const t=mobPlan.templates.find(t=>t.templateId===templateId);
    const binding=t.skillBindings.find(s=>s.skillId===122);
    const {family,level,durationMs,probabilityPercent,clips}=binding;
    assert.deepEqual([family,level,durationMs,probabilityPercent,clips.affected.frames.length],['weaken',1,30000,50,6]);
    if (checked.has(templateId)) continue;
    const outcomes=new Set();
    for (let skillSeed=0;skillSeed<64 && outcomes.size<2;skillSeed++) {
      const r=createMapRuntime(mobPlan,createMapInstanceAllocator(),{combatContext,skillSeed});
      const {instanceId}=r.mobs.find(m=>m.templateId===templateId);
      const release={binding,templateId,instanceId,serial:1};
      const first=advanceControls({playerEffects:[],applicationSequence:0},[release],r);
      outcomes.add(first.playerEffects.length);
      if (!first.playerEffects.length) continue;
      assert.equal(first.playerEffects[0].remainingMs,30000);
      let state=advanceControls(first,[{...release,serial:2}],r);
      assert.equal(state.applicationSequence,1);
      assert.equal(state.playerEffects[0].remainingMs,29980);
      for (let i=1;i<49;i++) state=advanceControls(state,[],r);
      assert.equal(state.playerEffects[0].elapsedMs,980);
      assert.equal(canCleanse(state),false);
      assert.equal(canCleanse(state,20),true);
      assert.deepEqual(cleanseAtTick(state,20).playerEffects,[]);
    }
    assert.deepEqual(outcomes,new Set([0,1]));
    checked.add(templateId);
  }
}
assert.deepEqual([maps,placements,checked],[15,32,ids]);
console.log({maps,placements,checked});
