import {readProduct} from './read-product.mjs';
/** Exercise the admitted v5 plans, with real simulation ticks and snapshot restoration. */
import assert from 'node:assert/strict';
import batches from './maps.json' with {type:'json'};
import {decodeEntry} from '../test-hub/field-codec.mjs';
import {prepareSkillMap} from '../../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {stepMobOrdinaryAttacks} from '../../systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {beginMobOrdinaryOccupancy,finishMobOrdinaryOccupancy,applyMobCombatReaction,finishMobSkill} from '../../systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobSimulation} from '../../systems/adventure-map/combat/mob/mob-simulation.mjs';
import {projectCasterEffects} from '../../systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {captureSnapshot, restoreSnapshot, createMapRuntime, createMapInstanceAllocator, validateMapRuntime,
  spawnSkillMobs, mobPosition} from '../../systems/adventure-map/map/map-runtime-state.mjs';

const context={playerId:'player:adventure',playerSessionToken:'prairie',sceneEpoch:1,contextRevision:0};
const allocator=createMapInstanceAllocator();
const fresh=plan=>createMapRuntime(plan,allocator,{combatContext:context,skillSeed:17});
const children=r=>r.mobs.filter(m=>m.summon);
const commanders=r=>r.mobs.filter(m=>m.templateId==='4240000');
const restore=(plan,s)=>restoreSnapshot(plan,s,{combatContext:context});
function cast(plan,index,pending=false) {
  const runtime=fresh(plan);
  const boss=commanders(runtime)[index];
  const {worldX,worldY}=mobPosition(plan,boss),point={worldX,worldY};
  boss.ai.target={...context};
  boss.ai.aggroRemainingMs=12000;
  const player={targetId:context.playerId,frame:{facing:'left',mainRect:{left:-5,top:-50,right:5,bottom:0},contactRects:[]},
    motion:{previous:point,current:point,discontinuous:false},numberAnchor:null};
  for(let tick=0;tick<2;tick++){
    stepMobSimulation(runtime);
    stepMobOrdinaryAttacks(runtime,{context,tick,player,geometryRevision:0,ready:true,ordinaryPrepared:true,travelPending:pending && tick===1});
    validateMapRuntime(runtime);
    assert.equal(children(runtime).length,pending ? 0 : tick,plan.mapId+' '+boss.instanceId);
  }
  return runtime;
}

function verifySummon(plan,binding,index) {
  const r=cast(plan,index), owner=commanders(r)[index], [child]=children(r);
  assert.equal(owner.skill.cooldownMs,29980);
  assert.equal(child.summon.owner,owner.instanceId);
  assert.equal(child.templateId,'4230116');
  assert.equal(child.summon.slot,0);
  assert.equal(projectCasterEffects(r).length,1);
  spawnSkillMobs(r,owner,binding);
  assert.equal(children(r).length,1);
  const saved=captureSnapshot(r);
  const back=restore(plan,saved).runtime;
  assert.equal(children(back)[0].instanceId,child.instanceId);
  assert.deepEqual(projectCasterEffects(back),[]);
  assert.equal(commanders(back)[index].skill.cooldownMs,29980);
  for(const mutate of [s=>s.slot++, s=>s.owner='unknown', s=>s.placement.templateId='4240000',
    s=>s.placement.supportId=-1, s=>s.placement.routeId='foreign', s=>s.serial++]) {
    const invalid=structuredClone(saved);
    mutate(children(invalid)[0].summon);
    assert.equal(restore(plan,invalid).kind,'invalid-snapshot');
  }
  for(let i=1;i<=40;i++){
    stepMobSimulation(r);
    assert.equal(projectCasterEffects(r).length,i<40?1:0);
  }
  // Accelerate successive casts only for the live quota boundary.
  const next=()=>{
    owner.skill.cast.serial=owner.skill.nextSerial++;
    spawnSkillMobs(r,owner,binding);
  };
  next(); next(); next();
  assert.equal(children(r).length,3);
  validateMapRuntime(r);
  applyMobCombatReaction(plan,child,{eventId:'retire',targetInstanceId:child.instanceId,action:'die1',
    restart:true,direction:1,recoil:'clear',terminal:true,clearTargetEffects:true},3,context);
  const archived=restore(plan,captureSnapshot(r)).runtime;
  for(let i=0;i<150 && children(archived).length===3;i++)stepMobSimulation(archived);
  assert.equal(children(archived).length,2);
  validateMapRuntime(archived);
  const returned=commanders(archived)[index];
  returned.skill.cast={serial:returned.skill.nextSerial++,facing:'left'};
  spawnSkillMobs(archived,returned,binding);
  returned.skill.cast=null;
  assert.equal(children(archived).length,3);
  assert.equal(new Set(children(archived).map(m=>m.instanceId)).size,3);
  assert.ok(!children(archived).some(m=>m.instanceId===child.instanceId));
  validateMapRuntime(archived);
  validateMapRuntime(r);
  const other=commanders(r).find(m=>m!==owner);
  if(other){
    other.skill.cast={serial:other.skill.nextSerial++,facing:'left'};
    spawnSkillMobs(r,other,binding);
    other.skill.cast=null;
    assert.equal(children(r).length,4);
    validateMapRuntime(r);
  }
  const blocked=cast(plan,index,true);
  const caster=commanders(blocked)[index];
  const routeId=caster.motion.routeId;
  const noFloor={...blocked,plan:{...plan,worldBounds:{...plan.worldBounds,bottom:mobPosition(plan,caster).worldY-2}}};
  spawnSkillMobs(noFloor,caster,binding);
  assert.equal(children(blocked).length,0);
  assert.equal(caster.motion.routeId,routeId);
  while(blocked.mobs.length<80) blocked.mobs.push({combat:{life:'alive'}});
  spawnSkillMobs(blocked,caster,binding);
  assert.equal(children(blocked).length,0);
}

// Sustain aggro while isolating skill readiness. Advance 90 seconds at the
// actual simulation rate, including the fourth release at the owner's limit.
function verifyCooldown(plan) {
  const r=fresh(plan),owner=commanders(r)[0];
  const {worldX,worldY}=mobPosition(plan,owner),point={worldX,worldY};
  const player={targetId:context.playerId,frame:{facing:'left',mainRect:{left:-5,top:-50,right:5,bottom:0},contactRects:[]},
    motion:{previous:point,current:point,discontinuous:false},numberAnchor:null};
  owner.ai.target={...context};
  const releases=[];
  for(let tick=0;tick<=4501;tick++){
    owner.ai.aggroRemainingMs=12000;
    stepMobSimulation(r);
    stepMobOrdinaryAttacks(r,{context,tick,player,geometryRevision:0,ready:true,ordinaryPrepared:false,travelPending:false});
    if(owner.skill.cast?.ageMs===20) releases.push([r.simulationTimeMs,children(r).length]);
    if(owner.skill.cast?.ageMs===900) finishMobSkill(plan,owner);
  }
  assert.deepEqual(releases,[[40,1],[30040,2],[60040,3],[90040,3]]);
  validateMapRuntime(r);
}

function verifyAttack(plan,template) {
  const r=fresh(plan),mob=r.mobs.find(m=>m.templateId===template.templateId);
  if(!mob)return false;
  const [attack]=template.ordinaryAttacks;
  const pos=mobPosition(plan,mob);
  const point={worldX:pos.worldX-70,worldY:pos.worldY-5};
  const player={targetId:context.playerId,frame:{facing:'right',mainRect:{left:-5,top:-25,right:5,bottom:0},contactRects:[]},
    motion:{previous:point,current:point,discontinuous:false},numberAnchor:null};
  mob.ai.target={...context};
  mob.ai.aggroRemainingMs=12000;
  beginMobOrdinaryOccupancy(plan,mob,0,'left');
  let hits=0;
  for(let tick=1;tick<=Math.ceil(attack.bodyExitAgeMs/20)+30;tick++){
    stepMobSimulation(r);
    const {candidates}=stepMobOrdinaryAttacks(r,{context,tick,player,geometryRevision:0,ready:true,ordinaryPrepared:true,travelPending:false});
    if(tick*20<attack.releaseAgeMs)assert.equal(candidates.length,0);
    hits+=candidates.filter(c=>c.sourceInstanceId===mob.instanceId).length;
    finishMobOrdinaryOccupancy(plan,mob);
    if(hits)break;
  }
  assert.equal(hits,1,template.templateId);
  return true;
}

export async function verifyPrairie(maps) {
  let total=0, bosses=0, native=0;
  const attacks=new Set(), flyers=new Set(), casters=[];
  for(const id of batches[2]){
    const plan=await prepareSkillMap(maps.get(id));
    const runtime=fresh(plan);
    validateMapRuntime(runtime);
    total+=runtime.mobs.length;
    stepMobSimulation(runtime);
    validateMapRuntime(runtime);
    for(const t of plan.templates) {
      if(t.ordinaryAttacks.length && !attacks.has(t.templateId) && verifyAttack(plan,t))attacks.add(t.templateId);
      if(t.templateId!=='4240000') assert.deepEqual(t.skillBindings,[]);
    }
    for(const mob of runtime.mobs.filter(m=>m.templateId==='4230117')){
      assert.equal(mob.motion.kind,'free');
      flyers.add(id);
    }
    const owners=commanders(runtime);
    if(!owners.length)continue;
    casters.push(id);
    if(id==='221040301')verifyCooldown(plan);
    const guards=runtime.mobs.filter(m=>m.templateId==='4230116');
    assert.equal(guards.length>0,id==='221040201');
    native+=guards.length;
    const [b]=plan.templates.find(t=>t.templateId==='4240000').skillBindings;
    assert.deepEqual([b.skillId,b.level,b.sourceFields.limit,b.clips.externalSummon.frames.length],[200,27,3,8]);
    for(const [i] of owners.entries())verifySummon(plan,b,i);
    bosses+=owners.length;
  }
  assert.deepEqual(casters,['221040201','221040300','221040301','221040400']);
  assert.ok(flyers.has('221040300'));
  assert.deepEqual([total,bosses,attacks.size],[464,9,8]);
  console.log({total,bosses,native,casters,flyers:[...flyers],attacks:[...attacks]});
}

if(process.argv[1] && process.argv[1].endsWith('verify-prairie.mjs')){
  const payload=await readProduct(process.argv[2]);
  const maps=new Map(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan'&&batches[2].includes(e.key.slice(3)))
    .map(e=>[e.key.slice(3),decodeEntry(e).mobPlan]));
  await verifyPrairie(maps);
}
