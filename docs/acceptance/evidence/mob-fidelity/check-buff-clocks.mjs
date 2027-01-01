/** Measure the complete buff and slot cooldown intervals with no clock edits. */
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapInstanceAllocator,createMapRuntime,mobPosition,validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {advanceCombatMotion} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {disengageMobCombat,finishMobSkill} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {projectCasterEffects} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';

const bundle = await readInstalledBundle(process.argv[2]);
const records = new Map(bundle.content.map(e => [e.namespace+'/'+e.key,e]));
const read = (ns,key) => decodeEntry(records.get(ns+'/'+key));
const reader = {record:async (_,ns,key)=>({value:read(ns,key)})};
const context = {playerId:'player:adventure',playerSessionToken:'buff',sceneEpoch:1,contextRevision:0};
for (const [id,tid] of [
  ['200020000','3000001'], ['200020000','4230106'], ['200070000','5120000'],
  ['211040100','6300000'], ['230040400','8150100'], ['230030200','9410051'],
]) {
  const {mobPlan:plan} = await prepareAdventureField(read('struct.AdventureFieldPlan','map'+id),reader);
  const runtime = createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});
  const mob = runtime.mobs.find(m => m.templateId===tid);
  const target = () => { mob.ai.target = {...context}; mob.ai.aggroRemainingMs = 12000; };
  const badges = () => projectCasterEffects(runtime).filter(e => e.effect.owner.instanceId===mob.instanceId &&
    e.effect.effectClass==='status' && e.node.data.clip.frames.length===1).length;
  const dual = tid==='6300000', cooldown = tid==='3000001'?10000:40000;
  target();
  for (let age=0; age<=Math.max(30020,cooldown+(dual?1900:0)); age+=20) {
    advanceCombatMotion(runtime,[]);
    // Isolate casts from ordinary attacks. Disengage once the last body exits
    // so a ready slot cannot automatically refresh the icon under observation.
    if (mob.ai.target) {
      const {worldX,worldY}=mobPosition(plan,mob), point={worldX,worldY};
      stepMobOrdinaryAttacks(runtime,{context,tick:age/20,geometryRevision:0,ready:true,
        ordinaryPrepared:false,travelPending:false,player:{targetId:context.playerId,numberAnchor:null,
          frame:{facing:'left',mainRect:{left:-1,top:-4,right:1,bottom:0},contactRects:[]},
          motion:{previous:point,current:point,discontinuous:false}}});
      if (mob.skill.cast?.ageMs===900) {
        finishMobSkill(plan,mob);
        if (!dual || age===2800) disengageMobCombat(plan,mob);
      }
    }
    assert.equal(mob.skill.cooldownMs,Math.max(0,cooldown-age));
    if (dual) assert.equal(mob.skill.extraCooldowns[0],age<1900 ? 0 : 41900-age);
    if ([0,20,1900,1920,30000,30020,31900,31920].includes(age)) {
      validateMapRuntime(runtime);
      const icons = Number(age>=20 && age<30020) + Number(dual && age>=1920 && age<31920);
      assert.equal(badges(),icons,tid+' at '+age);
    }
  }
  validateMapRuntime(runtime);
  console.log(id,tid,'duration 30000 ms, cooldown',cooldown,dual?'both slots':'first slot');
}
