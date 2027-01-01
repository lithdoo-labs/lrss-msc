// #39 Only the ten authored WT timed maps. Optionally derive the new field
// from a pre-removal installation, without changing anything on disk.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {removalRows} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-removal.mjs';
import {prepareSkillField,loadSkillPlayer} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {applyMobCombatReaction} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {createMapAttackState,mapAttackTargetViews,stepMapAttackTick} from '../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs';
import {captureSnapshot,createMapInstanceAllocator,createMapRuntime,restoreSnapshot,validateMapRuntime,activeMobs,
  sealCombatFrame,forkCombatPopulation}
  from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';

const [dir,mode]=process.argv.slice(2);
assert.ok(dir && (!mode || mode==='--derive'));
const entries=new Map((await readInstalledBundle(dir)).content.map(e=>[e.namespace+'/'+e.key,e]));
const content={record:async(_,ns,k)=>({value:decodeEntry(entries.get(ns+'/'+k))})};
const combatContext={playerId:'player:adventure',playerSessionToken:'timeout',sceneEpoch:1,contextRevision:0};
const fresh=plan=>createMapRuntime(plan,createMapInstanceAllocator(),{combatContext,skillSeed:42});
const maps=['211010000','211020000','211050000','222010300','230000003','230030200','922200000'];
const expanded=entries.has('struct.AdventureFieldPlan/map104010001');
if (expanded) maps.push('103000105','103000202','104010001');
const totals={360:0,1200:0,1800:0},templates=new Set();
for (const id of maps) {
  const original=decodeEntry(entries.get('struct.AdventureFieldPlan/map'+id));
  const {mobRemoval,...old}=original;
  const keys=old.mobPlan.templates.filter(t=>t.diagnostics.includes('remove-after-disabled')).map(t=>t.templateId);
  const rows=removalRows(keys);
  assert.equal(rows.length,keys.length);
  if (!mode) assert.deepEqual(mobRemoval,rows);
  await assert.rejects(prepareSkillField({...old,mobRemoval:[{...rows[0],removeAfter:1},...rows.slice(1)]},content));
  const previous=(await prepareSkillField(old,content)).mobPlan;
  const prepared=await prepareSkillField({...old,mobRemoval:rows},content);
  const plan=prepared.mobPlan;
  assert.equal((await prepareSkillField(prepared,content)).mobPlan,plan);
  assert.notEqual(previous.compatibilityStamp,plan.compatibilityStamp);
  assert.equal(prepared.worldDepthPlan.mobCompatibilityStamp,plan.compatibilityStamp);
  const seconds=rows[0].removeAfter, due=seconds*1000;
  const timed=r=>r.mobs.filter(m=>keys.includes(m.templateId));
  const legacy=fresh(previous);
  legacy.simulationTimeMs=due-20;
  stepMobSimulation(legacy);
  assert.ok(timed(legacy).every(m=>m.combat.life==='alive'));
  const r=fresh(plan);
  r.simulationTimeMs=due-40;
  stepMobSimulation(r);
  const hit=(m,terminal)=>applyMobCombatReaction(plan,m,{eventId:'hit:'+m.instanceId,
    targetInstanceId:m.instanceId,action:terminal?'die1':'hit1',restart:true,direction:1,
    recoil:'replace',terminal,clearTargetEffects:terminal},terminal?3:1,combatContext);
  hit(timed(r)[0],false);
  const before=captureSnapshot(r);
  const resume=snapshot=>{
    const result=restoreSnapshot(plan,snapshot,{combatContext});
    assert.equal(result.kind,'restored');
    return result.runtime;
  };
  const sealed=sealCombatFrame(resume(before));
  const retry={...sealed,mobs:forkCombatPopulation(sealed.mobs)}, dead=resume(before);
  hit(timed(dead)[0],true);
  stepMobSimulation(dead);
  assert.equal(timed(dead)[0].combat.life,'dying');
  assert.equal(timed(dead)[0].combat.retirementReason,undefined);
  validateMapRuntime(dead);
  const owner=createMapAttackState(r,{contentPlan:await loadSkillPlayer(content,null,plan),sceneEpoch:1});
  stepMobSimulation(r);
  stepMobSimulation(retry);
  assert.deepEqual(timed(r),timed(retry));
  assert.equal(timed(sealed)[0].combat.life,'alive');
  assert.equal(sealed.simulationTimeMs,due-20);
  const tick=stepMapAttackTick(r,owner,{sceneEpoch:1,mapGeneration:r.instanceGeneration,atMs:20,
    eventSequence:0,player:{worldX:0,worldY:0},cancel:null,numberSlots:8});
  assert.equal(tick.kind,'stepped');
  assert.equal(tick.reactions.length,0);
  assert.equal(r.simulationTimeMs,due);
  validateMapRuntime(r);
  const after=captureSnapshot(r);
  assert.deepEqual(timed(resume(after)),timed(r));
  const fake=resume(after);
  fake.simulationTimeMs-=20;
  assert.throws(()=>validateMapRuntime(fake),/timed retirement/);
  fake.simulationTimeMs+=20;
  timed(fake)[0].combat.skillHitCount=3;
  assert.throws(()=>validateMapRuntime(fake),/timed retirement/);
  const expired=resume(before);
  expired.simulationTimeMs=due;
  assert.throws(()=>validateMapRuntime(expired),/life\/count/);
  for (const [i,m] of timed(r).entries()) {
    templates.add(m.templateId);
    totals[seconds]++;
    assert.equal(m.combat.life,'retired');
    assert.equal(m.combat.retirementReason,'timeout');
    assert.equal(m.combat.skillHitCount,i===0?1:0);
    assert.equal(m.action,null);
    assert.equal(m.ai.target,null);
    assert.ok(!activeMobs(r).includes(m));
    assert.ok(!mapAttackTargetViews(r).some(v=>v.instanceId===m.instanceId));
  }
}
assert.equal(templates.size,expanded?11:9);
assert.deepEqual(totals,{360:expanded?1:0,1200:6,1800:expanded?12:10});
console.log({maps:maps.length,templates:templates.size,totals,mode:mode??'installed'});
