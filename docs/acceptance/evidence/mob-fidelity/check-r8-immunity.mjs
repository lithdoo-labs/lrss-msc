// #29/30/36. Isolate the shield timeline on two WT templates. Never modify installed records.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {captureSnapshot,createMapInstanceAllocator,createMapRuntime,restoreSnapshot,validateMapRuntime,mobPosition} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {advanceCombatMotion} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {finishMobSkill,applyMobCombatReaction} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {projectCasterEffects} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {loadSkillPlayer} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {beginPlayerAttack} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-state.mjs';
import {createMapAttackState,stepMapAttackTick} from '../../../../projects/world-travel/systems/adventure-map/combat/map-attack-runtime.mjs';
const stage=await readInstalledBundle(process.argv[2]);
const records=new Map(stage.content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,key)=>decodeEntry(records.get(ns+'/'+key));
const reader={record:async (_,ns,key)=>({value:read(ns,key)})};
const field=async id=>prepareAdventureField(read('struct.AdventureFieldPlan','map'+id),reader);

const context={playerId:'player:adventure',playerSessionToken:'shield',sceneEpoch:1,contextRevision:0};
const {mobPlan:plan}=await field('230040000');
const fresh=()=>createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});
const get=(r,tid='8140600')=>r.mobs.find(m=>m.templateId===tid);
const binding=(m,i)=>plan.templates.find(t=>t.templateId===m.templateId).skillBindings[i];
function step(r,m,age,ready=true) {
 if(!m.ai.target){m.ai.target={...context};m.ai.aggroRemainingMs=100000;}
 advanceCombatMotion(r,[]);
 const {worldX,worldY}=mobPosition(plan,m),point={worldX,worldY};
 stepMobOrdinaryAttacks(r,{context,tick:age/20,geometryRevision:0,ready,ordinaryPrepared:false,travelPending:false,player:{
  targetId:context.playerId,numberAnchor:null,frame:{facing:'left',mainRect:{left:-1,top:-4,right:1,bottom:0},contactRects:[]},motion:{previous:point,current:point,discontinuous:false}}});
 const cast=m.skill.cast;
 if(cast && cast.ageMs===binding(m,cast.bindingIndex??0).bodyExitAgeMs)finishMobSkill(plan,m);
}
const r=fresh(),m=get(r);

const contentPlan=await loadSkillPlayer(reader,null,plan);
function strike(snapshot) {
  const restored=restoreSnapshot(plan,snapshot,{combatContext:context});
  assert.equal(restored.kind,'restored');
  const world=restored.runtime, monster=get(world);
  const initial=createMapAttackState(world,{contentPlan,sceneEpoch:1});
  let state=beginPlayerAttack(initial,{sceneEpoch:1,serial:1,skillId:'5121005',facing:'left',
    attackSpeed:6,startedAtMs:0,elapsedMs:0},{ready:true,crossMapPreparing:false}).state;
  let hits=0;
  while(state.atMs<1000) {
    stepMobSimulation(world);
    const point=mobPosition(plan,get(world));
    const tick=stepMapAttackTick(world,state,{sceneEpoch:1,mapGeneration:world.instanceGeneration,atMs:state.atMs+20,
      player:{worldX:point.worldX+100,worldY:point.worldY},cancel:null,eventSequence:state.eventSequenceFloor,numberSlots:8});
    if(tick.kind!=='stepped')throw Error(String(tick.error));
    hits+=tick.outcomes.filter(o=>o.targetInstanceId===monster.instanceId&&o.kind==='damage').length;
    state=tick.state;
  }
  assert.deepEqual([hits,get(world).combat.skillHitCount,get(world).skill.immunityMs],[1,1,9000]);
  validateMapRuntime(world);
}

const badges=(world,actor)=>projectCasterEffects(world)
  .filter(e=>e.effect.owner.instanceId===actor.instanceId&&e.effect.effectClass==='status')
  .map(e=>e.node.key);
function inspect(world,actor,kind,serial) {
  const expected=kind?['m86:'+kind+':1:'+actor.instanceId+':'+serial]:[];
  assert.deepEqual(badges(world,actor),expected);
  const saved=captureSnapshot(world);
  const restored=restoreSnapshot(plan,saved,{combatContext:{...context,sceneEpoch:2}});
  assert.equal(restored.kind,'restored');
  const same=get(restored.runtime,actor.templateId);
  assert.equal(same.skill.immunityMs,actor.skill.immunityMs);
  assert.deepEqual(badges(restored.runtime,same),expected.map(k=>k.replace(':1:mob:',':2:mob:')));
  return saved;
}

for(let age=0;age<=43200;age+=20) {
  step(r,m,age);
  if (age===0 || age===2100 || age===32100 || age===35000)
    assert.equal(m.skill.cast.bindingIndex,[0,35000].includes(age)?0:1);
  if (age===1080 || age===11100 || age===33180 || age===43200) inspect(r,m,null);
  if (age===1100 || age===3200 || age===11080) {
    const saved=inspect(r,m,'physical',1);
    assert.equal(m.skill.immunityMs,11100-age);
    if (age===1100) strike(saved);
  }
  if (age===33200 || age===36100 || age===43180) {
    const saved=inspect(r,m,'magic',3);
    assert.equal(m.skill.immunityMs,43200-age);
    if (age===33200) {
      strike(saved);
      for (const alter of [
        s=>{delete s.immunityIndex;delete s.immunitySerial;},
        s=>{delete s.immunityIndex;},
        s=>{delete s.immunitySerial;},
        s=>{s.immunityIndex=0;},
        s=>{s.immunitySerial=1;},
        s=>{s.extraCooldowns[0]-=20;},
      ]) {
        const bad=structuredClone(saved);
        alter(get(bad).skill);
        assert.equal(restoreSnapshot(plan,bad,{combatContext:context}).kind,'invalid-snapshot');
      }
    }
  }
}
const other=fresh(), single=get(other,'8140555');
step(other,single,0);
inspect(other,single,null);
step(other,single,20);
inspect(other,single,'physical',1);
assert.equal(single.skill.immunityMs,8000);
applyMobCombatReaction(plan,single,{eventId:'death',targetInstanceId:single.instanceId,action:'die1',
  restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,context);
inspect(other,single,null);
console.log('230040000 dual and single shields, rotation, exact expiry, live hits, death, re-entry, six rejected edits');
