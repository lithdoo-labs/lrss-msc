import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture,first,context,engage,player,rect,sourceInput,preparedInput,incoming,setAge,movement,reviewed } from './mob-ordinary-runtime-fixture.mjs';
import { stepMobOrdinaryAttacks, ordinaryRelativeSegmentIntersection, prepareMobIncomingTick } from '../combat/mob/mob-ordinary-attack-runtime.mjs';
import { mobOrdinaryGeometryReaches,ordinaryAttackFacing,beginMobOrdinaryOccupancy,applyMobCombatReaction,disengageMobCombat } from '../combat/mob/mob-combat-state.mjs';
import { stepMobSimulation } from '../combat/mob/mob-simulation.mjs';
import { validateMapRuntime,mobPosition,captureSnapshot } from '../map/map-runtime-state.mjs';
import { createContactRandomSequence } from '../combat/contact/contact-random.mjs';
import { createIncomingHitState,stepIncomingHitTick,incomingMobSources } from '../combat/contact/incoming-hit-state.mjs';
import { createMapAttackState,stepMapAttackTick } from '../combat/map-attack-runtime.mjs';
import { beginPlayerAttack } from '../combat/player/player-attack-state.mjs';
import { buildCanonicalAdventureSkillContent } from '../../../scripts/pwa/read-adventure-skill-content.mjs';
import { assertPublishedPlayerAttackContent } from '../../../scripts/pwa/validate-player-attack-content.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const point=(worldX,worldY)=>({worldX,worldY});
const react=(r,amount=101)=>applyMobCombatReaction(r.plan,first(r),{eventId:'1:1',targetInstanceId:first(r).instanceId,action:'hit1',restart:true,direction:1,
  recoil:amount>100?'replace':'preserve',terminal:false,clearTargetEffects:false},first(r).combat.skillHitCount,context());
const quick=a=>{a.attackAfterMs=0;};

test('directed attacks prefer the current facing per candidate and never retry a mirrored ground grid',()=>{
  const source=point(0,0), target=rect(-139,-15,-129,-5);
  const wide={sourceType:0,geometry:{kind:'rectangle',lt:[-321,-272],rb:[142,2]}};
  const narrow={sourceType:0,geometry:{kind:'rectangle',lt:[-296,-274],rb:[119,0]}};
  assert.equal(ordinaryAttackFacing(wide,source,'right',target,true),'right');
  assert.equal(ordinaryAttackFacing(narrow,source,'right',target,true),'left');
  assert.equal(ordinaryAttackFacing(narrow,source,'right',target,false),null);
  assert.equal(ordinaryAttackFacing(wide,source,'right',null,true),null);
  const strip={sourceType:1,geometry:{kind:'circle',sp:[0,-40],radius:180}};
  assert.equal(ordinaryAttackFacing(strip,source,'left',rect(-3,-42,7,-38),true),'left');
  assert.equal(ordinaryAttackFacing({...strip,sourceType:2},source,'left',rect(50,-42,60,-38),true),'right');
  const grid={sourceType:3,geometry:{kind:'ground-areas',lt:[-50,-50],rb:[50,0],start:-2,areaCount:3}};
  assert.equal(ordinaryAttackFacing(grid,source,'right',target,true),null);
  assert.equal(ordinaryAttackFacing(grid,source,'left',target,true),'left');
});

test('rectangle and circle qualification use strict source geometry, captured horizontal mirroring and no bitmap/shrunken box',()=>{
  const source=point(0,0),rectangle={geometry:{kind:'rectangle',lt:[-20,-10],rb:[-5,0]}};
  assert.equal(mobOrdinaryGeometryReaches(rectangle,source,'left',rect(-21,-5,-20,-4)),false);
  assert.equal(mobOrdinaryGeometryReaches(rectangle,source,'left',rect(-20,-5,-19,-4)),true);
  assert.equal(mobOrdinaryGeometryReaches(rectangle,source,'right',rect(19,-5,20,-4)),true);
  assert.equal(mobOrdinaryGeometryReaches(rectangle,source,'right',rect(20,-5,21,-4)),false);
  for(const facing of ['left','right']){
    const circle={geometry:{kind:'circle-admission',sp:[-10,-10],radius:20}},x=facing==='left'?10:30;
    assert.equal(mobOrdinaryGeometryReaches(circle,source,facing,rect(x,-10,x+1,-9)),false);
    assert.equal(mobOrdinaryGeometryReaches(circle,source,facing,rect(x-.01,-10,x+1,-9)),true);
    assert.equal(mobOrdinaryGeometryReaches(circle,source,facing,null),false);
  }
});
test('all 35 reviewed definitions release on their adopted age, retaining delay adoption and family identity',()=>{
  for(const t of reviewed.plan.templates)for(const a of t.ordinaryAttacks){
    const p=a.geometry.kind==='rectangle'?point((a.geometry.lt[0]+a.geometry.rb[0])/2,(a.geometry.lt[1]+a.geometry.rb[1])/2):point(a.geometry.sp[0],a.geometry.sp[1]);
    assert.equal(mobOrdinaryGeometryReaches(a,point(0,0),'left',rect(p.worldX-1,p.worldY-1,p.worldX+1,p.worldY+1)),true);
    assert.ok(a.releaseAgeMs>=20);assert.equal(a.releaseAgeMs%20,0);assert.ok(a.bodyExitAgeMs>=a.releaseAgeMs+20);
    const r=fixture({family:a.sourceType,templateId:t.templateId,action:a.action});engage(r);beginMobOrdinaryOccupancy(r.plan,first(r),0,'left');
    const target=player(10+p.worldX,50+p.worldY,{mainRect:rect(-1,-1,1,1)});let released=0;
    while(first(r).ordinaryAttack.ageMs<a.releaseAgeMs){stepMobSimulation(r);const result=stepMobOrdinaryAttacks(r,sourceInput(r,target));released+=result.candidates.length;
      if(first(r).ordinaryAttack.ageMs<a.releaseAgeMs)assert.equal(result.candidates.length,0);}
    assert.equal(released,1);assert.equal(first(r).ordinaryAttack.releaseResolved,true);assert.equal(r.attackRngState.cursor,0);
  }
});
test('new cast is age zero, never releases in its acceptance tick, and resolved source phase cannot replay',()=>{
  const r=fixture({edit:quick});engage(r);const start=stepMobOrdinaryAttacks(r,sourceInput(r));
  assert.equal(start.starts.length,1);assert.equal(start.candidates.length,0);assert.equal(first(r).ordinaryAttack.ageMs,0);
  assert.throws(()=>stepMobOrdinaryAttacks(r,sourceInput(r)),/already executed/);
  stepMobSimulation(r);const release=stepMobOrdinaryAttacks(r,sourceInput(r));assert.equal(release.candidates.length,1);assert.equal(first(r).ordinaryAttack.releaseResolved,true);
  stepMobSimulation(r);assert.equal(stepMobOrdinaryAttacks(r,sourceInput(r)).candidates.length,0);assert.equal(first(r).ai.nextAttackSerial,2);
});
test('new starts require target/ready/full preparation/no travel, not proximity or RNG',()=>{
  for(const flag of ['target','ready','ordinaryPrepared','travelPending','cooldown','reaction']){
    const r=fixture({edit:quick});if(flag!=='target')engage(r);
    if(flag==='cooldown')first(r).ai.cooldownRemainingMs=20;if(flag==='reaction')react(r,1);
    const result=stepMobOrdinaryAttacks(r,sourceInput(r,player(),{ready:flag!=='ready',ordinaryPrepared:flag!=='ordinaryPrepared',travelPending:flag==='travelPending'}));
    assert.equal(result.starts.length,0,flag);assert.equal(first(r).ai.nextAttackSerial,1);assert.equal(r.attackRngState.cursor,0);
  }
});
test('instant rectangle/circle release rechecks current source feet and current player, then consumes a miss exactly once',()=>{
  for(const family of [0,1]){
    const r=fixture({family,edit:a=>{quick(a);if(family===0)a.geometry={kind:'rectangle',lt:[-40,-40],rb:[40,40]};else a.geometry={kind:'circle-admission',sp:[0,0],radius:40};}});
    engage(r);stepMobOrdinaryAttacks(r,sourceInput(r));first(r).motion.offsetX=100;stepMobSimulation(r);
    assert.equal(stepMobOrdinaryAttacks(r,sourceInput(r)).candidates.length,0);assert.equal(first(r).ordinaryAttack.releaseResolved,true);
    first(r).motion.offsetX=0;stepMobSimulation(r);assert.equal(stepMobOrdinaryAttacks(r,sourceInput(r)).candidates.length,0);
  }
});
test('logical captured facing stays fixed when player crosses, and noFlip does not block a rightward cast',()=>{
  const r=fixture({noFlip:true,edit:a=>{quick(a);a.geometry={kind:'rectangle',lt:[-50,-30],rb:[-10,10]};}});engage(r);
  stepMobOrdinaryAttacks(r,sourceInput(r,player(30,50)));assert.equal(first(r).ordinaryAttack.facing,'right');
  stepMobSimulation(r);assert.equal(stepMobOrdinaryAttacks(r,sourceInput(r,player(-10,50))).candidates.length,0);
  assert.equal(first(r).ordinaryAttack.facing,'right');assert.equal(first(r).ordinaryAttack.releaseResolved,true);
});
test('round-robin cursor skips nonqualifying definitions and moves only on an accepted start',()=>{
  const r=fixture({dual:true,edit:a=>{a.geometry={kind:'circle-admission',sp:[0,0],radius:50};a.sourceType=1;}});engage(r);
  first(r).ai.attackCursor=1;let result=stepMobOrdinaryAttacks(r,sourceInput(r,player(300,50)));assert.equal(result.starts.length,0);assert.equal(first(r).ai.attackCursor,1);
  stepMobSimulation(r);result=stepMobOrdinaryAttacks(r,sourceInput(r));assert.equal(result.starts[0].action,'attack2');assert.equal(first(r).ai.attackCursor,0);
});
test('source effect timing resolves once and remains independent of damage readiness/results',()=>{
  const r=fixture({family:1,edit:a=>{quick(a);a.effectStartAgeMs=0;}});engage(r);
  let result=stepMobOrdinaryAttacks(r,sourceInput(r));assert.equal(result.sourceEffects.length,1);assert.equal(first(r).ordinaryAttack.effectResolved,true);
  stepMobSimulation(r);result=stepMobOrdinaryAttacks(r,sourceInput(r,player(),{ready:false,ordinaryPrepared:false,travelPending:true}));
  assert.equal(result.sourceEffects.length,0);assert.equal(first(r).ordinaryAttack.releaseResolved,true);
});
test('relative projectile CCD sees moving-player crossings, uses current mirrored shape and rejects edge/corner-only touches',()=>{
  const p=player(-20,0,{mainRect:rect(-1,-1,1,1),previous:point(20,0)});
  assert.ok(ordinaryRelativeSegmentIntersection(point(0,0),point(10,0),p));
  assert.equal(ordinaryRelativeSegmentIntersection(point(0,0),point(10,0),{...p,motion:{...p.motion,discontinuous:true}}),null);
  const still=player(0,0,{mainRect:rect(-1,-1,1,1)});
  for(const [a,b]of [[point(-2,1),point(2,1)],[point(-2,0),point(0,2)],[point(-2,0),point(-1,0)],[point(-1,0),point(-2,0)],[point(0,20),point(20,0)]])assert.equal(ordinaryRelativeSegmentIntersection(a,b,still),null);
  assert.ok(ordinaryRelativeSegmentIntersection(point(0,0),point(2,0),still));
  assert.ok(ordinaryRelativeSegmentIntersection(point(0,0),point(3,0),player(0,0,{mainRect:rect(-4,-1,-2,1),facing:'right'})));
  assert.equal(ordinaryRelativeSegmentIntersection(point(0,0),point(2,0),player(0,0,{mainRect:null})),null);
});
test('type-2 birth inside the current main box consumes immediately; birth never gets a free 20ms movement',()=>{
  const r=fixture({family:2,edit:quick}),a=r.plan.templates[0].ordinaryAttacks[0];engage(r);
  const p=player(10+a.geometry.sp[0],50+a.geometry.sp[1]+10);stepMobOrdinaryAttacks(r,sourceInput(r,p));stepMobSimulation(r);
  const result=stepMobOrdinaryAttacks(r,sourceInput(r,p));assert.equal(result.candidates[0].intersection.kind,'ordinary-projectile-birth');assert.equal(first(r).projectile,null);
  const other=fixture({family:2,edit:quick});engage(other);const target=player(-100,p.motion.current.worldY);
  stepMobOrdinaryAttacks(other,sourceInput(other,target));stepMobSimulation(other);stepMobOrdinaryAttacks(other,sourceInput(other,target));
  const ball=first(other).projectile;assert.ok(ball);assert.equal(ball.ageMs,0);assert.deepEqual(ball.position,ball.origin);
});
test('type-2 captures straight aim at release, does not recheck startup range, and ignores later source recoil/player turning',()=>{
  const r=fixture({family:2,edit:quick});engage(r);const a=r.plan.templates[0].ordinaryAttacks[0],p=player(-100,50+a.geometry.sp[1]+10);
  stepMobOrdinaryAttacks(r,sourceInput(r,p));stepMobSimulation(r);
  stepMobOrdinaryAttacks(r,sourceInput(r,player(-400,p.motion.current.worldY)));const ball=first(r).projectile;
  assert.ok(ball);near(ball.direction.x,-1);near(ball.direction.y,0);const origin={...ball.origin};react(r,101);
  stepMobSimulation(r);stepMobOrdinaryAttacks(r,sourceInput(r,player(100,250)));
  assert.deepEqual(first(r).projectile.origin,origin);near(first(r).projectile.position.worldX,origin.worldX-4.8);assert.equal(first(r).projectile.ageMs,20);
});
test('final truncated ball segment collides before range expiry, while empty-frame flight expires without backscan',()=>{
  const edit=a=>{quick(a);a.geometry={kind:'circle-admission',sp:[0,0],radius:5};};
  for(const hit of [true,false]){
    const r=fixture({family:2,edit});engage(r);const p=player(4.05,50,{mainRect:rect(-1,-1,1,1)});
    stepMobOrdinaryAttacks(r,sourceInput(r,p));stepMobSimulation(r);stepMobOrdinaryAttacks(r,sourceInput(r,p));
    assert.equal(first(r).projectile.ageMs,0);
    stepMobSimulation(r);let result=stepMobOrdinaryAttacks(r,sourceInput(r,hit?p:player(4.05,50,{mainRect:null})));assert.equal(result.candidates.length,0);near(first(r).projectile.distanceRemaining,.2);
    stepMobSimulation(r);result=stepMobOrdinaryAttacks(r,sourceInput(r,hit?p:player(4.05,50,{mainRect:null})));
    assert.equal(result.candidates.length,hit?1:0);assert.equal(first(r).projectile,null);assert.equal(result.retiredProjectiles[0].reason,hit?'hit-attempt':'expired');
  }
});
test('any ball hit attempt retires even if protected/loading; empty main box consumes instant release instead of waiting',()=>{
  for(const admission of ['ready','loading']){
    const r=fixture({family:2,edit:quick});engage(r);const a=r.plan.templates[0].ordinaryAttacks[0],p=player(10+a.geometry.sp[0],50+a.geometry.sp[1]+10);
    stepMobOrdinaryAttacks(r,sourceInput(r,p));stepMobSimulation(r);let s=incoming([0],{admission});
    const ticket=prepareMobIncomingTick(r,s,preparedInput(r,s,p,{ready:admission==='ready'}));ticket.commitSources();
    assert.equal(first(r).ordinaryAttack.releaseResolved,true);assert.equal(first(r).projectile,null);
    assert.equal(ticket.outcome?.kind??null,admission==='ready'?'miss':null);assert.equal(ticket.state.resultRandom.cursor,admission==='ready'?1:0);
  }
  for(const family of [0,1,2]){
    const r=fixture({family,edit:quick});engage(r);stepMobOrdinaryAttacks(r,sourceInput(r));stepMobSimulation(r);
    assert.equal(stepMobOrdinaryAttacks(r,sourceInput(r,player(10,50,{mainRect:null}))).candidates.length,0);assert.equal(first(r).ordinaryAttack.releaseResolved,true);assert.equal(first(r).projectile,null);
  }
  const protectedMap=fixture({family:2,contact:true,edit:quick});engage(protectedMap);beginMobOrdinaryOccupancy(protectedMap.plan,first(protectedMap),0,'left');setAge(protectedMap,20);
  const original=incoming([1]),seed=preparedInput(protectedMap,original),protectedState=stepIncomingHitTick(original,{tick:0,sceneEpoch:1,geometryRevision:0,context:context(),
    player:seed.player,candidates:seed.candidates,ordinaryCandidates:[],sources:incomingMobSources(protectedMap)}).state;
  const def=protectedMap.plan.templates[0].ordinaryAttacks[0],p=player(10+def.geometry.sp[0],50+def.geometry.sp[1]+10);
  const ticket=prepareMobIncomingTick(protectedMap,protectedState,preparedInput(protectedMap,protectedState,p));ticket.commitSources();
  assert.equal(ticket.reason,'protected');assert.equal(ticket.ordinary.candidates.length,1);assert.equal(first(protectedMap).projectile,null);assert.equal(ticket.state.resultRandom.cursor,1);
});
test('private source+incoming+impulse candidate commits once and stale in-place death/context changes cannot install it',()=>{
  for(const mutate of [r=>{first(r).combat.life='dying';},r=>{r.combatContext.contextRevision++;}]){
    const r=fixture({edit:quick});engage(r);beginMobOrdinaryOccupancy(r.plan,first(r),0,'right');setAge(r,20);const s=incoming([200]),before=structuredClone(r.mobs);
    const ticket=prepareMobIncomingTick(r,s,preparedInput(r,s));assert.deepEqual(r.mobs,before);assert.equal(s.resultRandom.cursor,0);assert.equal(ticket.outcome.amount,200);
    mutate(r);assert.throws(()=>ticket.commitSources(),/stale/);assert.equal(s.resultRandom.cursor,0);
  }
  const r=fixture({edit:quick});engage(r);beginMobOrdinaryOccupancy(r.plan,first(r),0,'right');setAge(r,20);const s=incoming([200]);
  const ticket=prepareMobIncomingTick(r,s,preparedInput(r,s));assert.equal(ticket.movement.velocityX,270);ticket.commitSources();assert.equal(first(r).ordinaryAttack.releaseResolved,true);assert.throws(()=>ticket.commitSources(),/stale/);
});
test('RNG/jitter/impulse failures discard pending release, source effect, cast cursor and all feedback',()=>{
  const r=fixture({family:1,edit:a=>{quick(a);a.effectStartAgeMs=0;}});engage(r);
  const empty=incoming([]),before=structuredClone(r.mobs);
  // A new start itself samples nothing; use an already due source to trigger result failure.
  beginMobOrdinaryOccupancy(r.plan,first(r),0,'right');setAge(r,20);const due=structuredClone(r.mobs);
  assert.throws(()=>prepareMobIncomingTick(r,empty,preparedInput(r,empty)),/EXHAUSTED/);assert.deepEqual(r.mobs,due);assert.equal(empty.eventSequence,0);
  const jitter=incoming([200],{jitterRandom:createContactRandomSequence({id:'jitter',words:[]})});assert.throws(()=>prepareMobIncomingTick(r,jitter,preparedInput(r,jitter)),/EXHAUSTED/);assert.deepEqual(r.mobs,due);
  const valid=incoming([200]);assert.throws(()=>prepareMobIncomingTick(r,valid,preparedInput(r,valid,player(),{movement:movement(player(),{velocityX:NaN})})));assert.deepEqual(r.mobs,due);assert.equal(valid.resultRandom.cursor,0);
  assert.equal(before[0].ai.nextAttackSerial,1);assert.equal(first(r).ai.nextAttackSerial,2);
  const fresh=fixture({contact:true,edit:quick});engage(fresh);const sourceBefore=structuredClone(fresh.mobs),noWords=incoming([]);
  assert.throws(()=>prepareMobIncomingTick(fresh,noWords,preparedInput(fresh,noWords)),/EXHAUSTED/);assert.deepEqual(fresh.mobs,sourceBefore);assert.equal(first(fresh).ai.nextAttackSerial,1);
});
test('incoming step uses attackN contact geometry after a new start, and one source can legally produce both kinds',()=>{
  const r=fixture({contact:true,edit:quick});engage(r);const s=incoming([200]);
  const ticket=prepareMobIncomingTick(r,s,preparedInput(r,s));assert.equal(ticket.ordinary.starts.length,1);assert.equal(ticket.outcome.sourceKind,'contact');ticket.commitSources();
  stepMobSimulation(r);const next=prepareMobIncomingTick(r,ticket.state,preparedInput(r,ticket.state));assert.equal(next.ordinary.candidates.length,1);assert.equal(next.reason,'protected');next.commitSources();
  assert.equal(first(r).ordinaryAttack.releaseResolved,true);assert.equal(next.state.resultRandom.cursor,1);
});
test('real CR-01 lethal settlement before release prevents both ordinary and contact incoming on the same tick',async()=>{
  const content=assertPublishedPlayerAttackContent((await buildCanonicalAdventureSkillContent({playerAttackFormat:2})).entries,{formatVersion:2});
  const r=fixture({contact:true,edit:a=>{a.attackAfterMs=400;}});engage(r);first(r).combat.skillHitCount=2;beginMobOrdinaryOccupancy(r.plan,first(r),0,'left');setAge(r,120);
  let state=createMapAttackState(r,{contentPlan:content,sceneEpoch:1});state=beginPlayerAttack(state,{sceneEpoch:1,serial:1,skillId:'5121005',facing:'left',attackSpeed:6,startedAtMs:0,elapsedMs:0},{ready:true,crossMapPreparing:false}).state;
  while(state.atMs<280){stepMobSimulation(r);const p=mobPosition(r.plan,first(r));const result=stepMapAttackTick(r,state,{sceneEpoch:1,mapGeneration:1,atMs:state.atMs+20,player:{worldX:p.worldX+100,worldY:p.worldY},cancel:null,eventSequence:state.eventSequenceFloor,numberSlots:8});assert.equal(result.kind,'stepped');state=result.state;}
  assert.equal(first(r).combat.life,'dying');assert.equal(first(r).ordinaryAttack,null);
  const s=incoming([]),ticket=prepareMobIncomingTick(r,s,preparedInput(r,s,player(),{eventSequence:state.eventSequenceFloor}));assert.equal(ticket.outcome,null);assert.equal(ticket.ordinary.candidates.length,0);assert.equal(ticket.state.resultRandom.cursor,0);
});
