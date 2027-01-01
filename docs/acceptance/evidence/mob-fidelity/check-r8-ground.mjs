// #25, two installed type 3 WT sources only. No game launch.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapInstanceAllocator,createMapRuntime,mobPosition,validateMapRuntime,captureSnapshot,restoreSnapshot} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {advanceCombatMotion} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {applyMobCombatReaction,mobOrdinaryGeometryReaches} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {drawGroundAreas,groundColumns} from '../../../../src/simulation/contact/ground-areas.mjs';

const context={playerId:'player:adventure',playerSessionToken:'r8',sceneEpoch:1,contextRevision:0};
const {content}=await readInstalledBundle(process.argv[2]);
const records=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,key)=>decodeEntry(records.get(ns+'/'+key));
const reader={record:async (_,ns,key)=>({value:read(ns,key)})};
for (const [map,id] of [['220070301','8143000'],['220070400','8170000']]) {
  const {mobPlan:plan}=await prepareAdventureField(read('struct.AdventureFieldPlan','map'+map),reader);
  const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:17});
  const mob=runtime.mobs.find(m=>m.templateId===id);
  const t=plan.templates.find(t=>t.templateId===id);
  const attack=t.ordinaryAttacks.find(a=>a.sourceType===3);
  const count=attack.geometry.attackCount;
  for (const dir of [1,-1]) {
    const columns=groundColumns([{x1:-400,x2:400,y1:100,y2:100}],0,0,attack.geometry,dir);
    assert.deepEqual(columns.map(p=>p.worldX),[-347,-270,-193,-116,-39,38,115,192,269].map(x=>x*dir));
    const reaches=(x,y)=>mobOrdinaryGeometryReaches(attack,{worldX:0,worldY:0},dir===1?'left':'right',
      {left:dir*x-1,right:dir*x+1,top:y-1,bottom:y+1});
    assert.ok(reaches(-385,-109) && reaches(308,4));
    assert.ok(!reaches(-386,-109) && !reaches(309,4) && !reaches(0,-110) && !reaches(0,5));
  }
  // Exhaust every ordered draw. Each subset of surviving slots is visited count! times.
  const sets=new Map();
  function visit(indices) {
    if (indices.length<count) {
      for (let i=0;i<9-indices.length;i++) visit([...indices,i]);
      return;
    }
    const result=drawGroundAreas([1,2,3,4,5,6,7,8,9],count,()=>indices.shift());
    assert.ok(result.every((v,i)=>!i || result[i-1]<v));
    const key=result.join('');
    sets.set(key,(sets.get(key)??0)+1);
  }
  visit([]);
  assert.equal(sets.size,count===3?84:126);
  assert.deepEqual([...new Set(sets.values())],[count===3?6:120]);
  assert.deepEqual(drawGroundAreas([null,null,3],2,()=>0),[]);
  for (let i=0;i<120 && mob.action==='regen';i++) advanceCombatMotion(runtime,[]);
  Object.assign(mob.ai,{target:{...context},aggroRemainingMs:12000});
  if(t.skillBindings.length) {
    mob.skill.cooldownMs=t.skillBindings[0].cooldownMs;
    mob.skill.cursor=0;
    mob.skill.extraCooldowns=t.skillBindings.slice(1).map(b=>b.cooldownMs);
    mob.skill.ordinaryFirst=true;
  }
  function step(){
    advanceCombatMotion(runtime,[]);
    const {worldX,worldY}=mobPosition(plan,mob),point={worldX,worldY};
    const player={targetId:context.playerId,frame:{facing:'left',mainRect:{left:-5,top:-50,right:5,bottom:0},contactRects:[]},
      motion:{previous:point,current:point,discontinuous:false},numberAnchor:null};
    return stepMobOrdinaryAttacks(runtime,{context,tick:runtime.simulationTimeMs/20,geometryRevision:0,
      player,ready:true,ordinaryPrepared:true,travelPending:false});
  }
  step();
  assert.equal(mob.combat.groundCooldownMs,2500);
  assert.equal(runtime.skillRandom.areaCursor,count);
  const again=restoreSnapshot(plan,captureSnapshot(runtime),{combatContext:context}).runtime;
  assert.equal(again.mobs.find(m=>m.instanceId===mob.instanceId).combat.groundCooldownMs,2500);
  applyMobCombatReaction(plan,mob,{eventId:'stun',targetInstanceId:mob.instanceId,action:'hit1',
    restart:true,direction:1,recoil:'clear',terminal:false,clearTargetEffects:false,stunMs:1000},1,context);
  for(let age=20;age<2500;age+=20) {
    const result=step();
    assert.equal(result.candidates.length,0);
    assert.equal(mob.ordinaryAttack,null);
    assert.equal(mob.combat.groundCooldownMs,2500-age);
    assert.equal(runtime.skillRandom.areaCursor,count);
  }
  step();
  assert.equal(mob.ordinaryAttack.serial,2);
  assert.equal(runtime.skillRandom.areaCursor,count*2);
  validateMapRuntime(runtime);
  applyMobCombatReaction(plan,mob,{eventId:'retire',targetInstanceId:mob.instanceId,action:'die1',
    restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,context);
  assert.equal(mob.combat.groundCooldownMs,undefined);
  validateMapRuntime(runtime);
  console.log(id,{count,sets:sets.size,body:attack.bodyExitAgeMs,recastMs:2500});
}
