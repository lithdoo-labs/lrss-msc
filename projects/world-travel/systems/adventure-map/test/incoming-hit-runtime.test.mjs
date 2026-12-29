import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture,first,context,engage,setAge } from './mob-ordinary-runtime-fixture.mjs';
import { createIncomingHitRuntime,contactMobPositions,prepareContactVisuals,contactBodySelection } from '../combat/contact/contact-runtime.mjs';
import { createContactRandom,createContactRandomSequence } from '../combat/contact/contact-random.mjs';
import { buildCanonicalAdventureAvatarContent } from '../../../scripts/pwa/read-adventure-fsdb.mjs';
import { projectAvatarFromPlan } from '../../../../../src/presentation/components/ms-avatar/src/plan-projection.mjs';
import { contactContent } from '../../../test/contact-content-harness.mjs';
import { loadSkillPresentationPlan,createPresentationState,applyAdmission,admitSkill,advancePresentation,tickMorph } from '../presentation/combat/skill-presentation.mjs';
import { createMovementState } from '../../../../../src/simulation/movement/movement-sim.mjs';
import { beginMobOrdinaryOccupancy } from '../combat/mob/mob-combat-state.mjs';
import { stepMobSimulation } from '../combat/mob/mob-simulation.mjs';

const built=await buildCanonicalAdventureAvatarContent(),avatar=projectAvatarFromPlan(built.plan,{expressionPlans:built.feedbackPlans});
const skillPlan=await loadSkillPresentationPlan(contactContent,null,{includeDamageGlyphs:true}),visuals=prepareContactVisuals(avatar,skillPlan);
function setup({words=[200],contact=false,due=true,jitterRandom}={}){
  const runtime=fixture({contact,edit:a=>{a.attackAfterMs=0;}});engage(runtime);
  if(due){beginMobOrdinaryOccupancy(runtime.plan,first(runtime),0,'right');setAge(runtime,20);}
  const owner=createIncomingHitRuntime({combatContext:context(),resultRandom:createContactRandomSequence({id:'result',words}),
    jitterRandom:jitterRandom??createContactRandom({id:'jitter',seed:7})});
  const presentation=createPresentationState();presentation.activeBody.key=avatar.key;
  const movement=createMovementState({worldX:10,worldY:50,facing:'left',segments:runtime.plan.footholdCollisionPlan.segments});
  return {owner,presentation,args:{ready:true,ordinaryPrepared:true,travelPending:false,previousPlayer:movement,movement,runtime,
    previousMobs:contactMobPositions(runtime),presentation,fieldState:{player:{...movement,locomotion:'stand'}},avatar,skillPlan,visuals}};
}
test('explicit new owner commits actual ordinary number anchor and impulse once without a second physics step',()=>{
  for(const amount of [0,1,200]){
    const {owner,args,presentation}=setup({words:[amount]});const before=structuredClone(presentation),position={worldX:args.movement.worldX,worldY:args.movement.worldY};
    const result=owner.step(args);assert.equal(result.kind,'committed');assert.equal(result.outcome.sourceKind,'ordinary');assert.equal(result.outcome.amount,amount);
    assert.ok(result.outcome.numberAnchor.worldY<position.worldY);assert.equal(result.movement.worldX,position.worldX);assert.equal(result.movement.worldY,position.worldY);
    assert.equal(result.movement===args.movement,amount===0);assert.deepEqual(presentation,before);assert.equal(owner.state.resultRandom.cursor,1);assert.equal(first(args.runtime).ordinaryAttack.releaseResolved,true);
    assert.throws(()=>owner.step(args),/one executed/);assert.equal(owner.state.eventSequence,1);owner.close();
  }
});
test('pending candidates are read-only, superseded or stale sources cannot commit, and preflight throw invalidates its ticket',()=>{
  const {owner,args}=setup();const before=structuredClone(args.runtime.mobs),base=owner.state;
  const firstTicket=owner.prepare(args),second=owner.prepare(args);assert.equal(owner.commit(firstTicket).kind,'stale');assert.deepEqual(args.runtime.mobs,before);assert.equal(owner.state,base);
  assert.ok(Object.isFrozen(second.runtime.mobs[0].ordinaryAttack));args.runtime.combatContext.contextRevision++;
  assert.equal(owner.commit(second).kind,'stale');assert.equal(owner.state,base);args.runtime.combatContext.contextRevision--;
  let failed;assert.throws(()=>owner.step(args,ticket=>{failed=ticket;throw Error('feedback rejected');}),/feedback rejected/);
  assert.equal(owner.commit(failed).kind,'stale');assert.equal(owner.state,base);assert.deepEqual(args.runtime.mobs,before);
  const result=owner.step(args);assert.equal(result.outcome.amount,200);assert.equal(owner.state.resultRandom.cursor,1);
  assert.throws(()=>{throw Error('post-commit paint failure');});assert.equal(owner.state.eventSequence,1);assert.equal(owner.state.numbers[0].outcome,result.outcome);
  for(const mutate of [args=>{args.movement.worldX++;},args=>{args.presentation.nowMs=(args.presentation.nowMs??0)+20;}]){
    const fresh=setup();fresh.args.movement={...fresh.args.movement};const before=fresh.owner.state,ticket=fresh.owner.prepare(fresh.args);mutate(fresh.args);
    assert.equal(fresh.owner.commit(ticket).kind,'stale');assert.equal(fresh.owner.state,before);assert.equal(first(fresh.args.runtime).ordinaryAttack.releaseResolved,false);
  }
});
test('loading consumes due release without random or Retry replay; travel preparation gates only new starts',()=>{
  const a=setup({words:[]});const result=a.owner.step({...a.args,ready:false});assert.equal(result.outcome,null);assert.equal(result.reason,'admission-closed');assert.equal(first(a.args.runtime).ordinaryAttack.releaseResolved,true);
  stepMobSimulation(a.args.runtime);const retry=a.owner.step(a.args);assert.equal(retry.outcome,null);assert.equal(a.owner.state.resultRandom.cursor,0);
  const b=setup({due:false,words:[]});b.owner.step({...b.args,travelPending:true});assert.equal(first(b.args.runtime).ordinaryAttack,null);assert.equal(first(b.args.runtime).ai.nextAttackSerial,1);
  stepMobSimulation(b.args.runtime);b.owner.step({...b.args,ordinaryPrepared:false});assert.equal(first(b.args.runtime).ordinaryAttack,null);
});
test('C/Morph and actual X/V body frames preserve skill state and use the existing feedback/impulse rules',()=>{
  for(const button of [null,'east','north']){
    const {owner,args,presentation}=setup();applyAdmission(presentation,admitSkill(presentation,{button:'west',locomotion:'stand',plan:skillPlan}),skillPlan);
    owner.bodyChanged();if(button)applyAdmission(presentation,admitSkill(presentation,{button,locomotion:'stand',plan:skillPlan}),skillPlan);
    if(button==='east')advancePresentation(presentation,{deltaMs:presentation.activeCast.body.clip.frames[0].durationMs});
    const before=structuredClone(presentation),result=owner.step(args);assert.deepEqual(presentation,before);
    if(button==='east'){assert.equal(result.reason,'empty-player-body');assert.equal(owner.state.resultRandom.cursor,0);}
    else {assert.equal(result.outcome.sourceKind,'ordinary');assert.equal(result.outcome.amount,200);assert.equal(result.movement.velocityY,-270);}
  }
});
test('new incoming impulse keeps land/water/rope/prone semantics and never changes the active cast',()=>{
  for(const mode of ['water','rope','prone']){
    const {owner,args,presentation}=setup();
    const movement={...args.movement,medium:mode==='water'?'water':'land',ropeContact:mode==='rope'?{id:1}:null,
      locomotion:mode==='prone'?'prone':'stand',grounded:mode!=='rope'};
    const before=structuredClone(presentation);const result=owner.step({...args,movement,fieldState:{player:{...movement,locomotion:movement.locomotion}}});
    assert.deepEqual(presentation,before);assert.equal(result.outcome.sourceKind,'ordinary');assert.equal(result.movement.ropeContact,null);
    assert.equal(result.movement.medium,movement.medium);assert.equal(result.movement.mode,mode==='water'?'swim':'jump');assert.equal(result.movement.worldY,movement.worldY);
  }
});
test('failed transition and body changes do not rewind incoming clocks; only successful travel clears numbers',()=>{
  const {owner,args,presentation}=setup();const hit=owner.step(args),before=owner.state;
  applyAdmission(presentation,admitSkill(presentation,{button:'west',locomotion:'stand',plan:skillPlan}),skillPlan);owner.bodyChanged();
  assert.equal(owner.state.numbers[0].outcome,hit.outcome);const body=owner.state;
  const change={kind:'teleport',context:context({contextRevision:1})},ticket=owner.prepareTransition(change);
  assert.throws(()=>owner.publishTransition(ticket,()=>{throw Error('publish failed');}),/publish failed/);assert.equal(owner.state,body);
  owner.publishTransition(ticket,()=>{});assert.equal(owner.state.numbers.length,0);assert.equal(owner.state.protectionRemainingMs,before.protectionRemainingMs);assert.equal(owner.state.resultRandom,before.resultRandom);
  owner.close();assert.equal(owner.state,null);assert.throws(()=>owner.step(args),/closed/);
});

test('Hero stance keeps ordinary damage, and blind only reduces accuracy until expiry',()=>{
  for (const [word,blind,resisted,amount] of [[42,false,true,42],[1851,false,false,42],[42,true,false,0],[641,true,true,42]]) {
    const {owner,args,presentation}=setup({words:[word]});
    presentation.stanceMs=5000;
    if (blind) first(args.runtime).combat.blindMs=20;
    const result=owner.step(args);
    assert.equal(result.outcome.sourceKind,'ordinary');
    assert.equal(result.outcome.amount,amount);
    assert.equal(!!result.outcome.resisted,resisted);
    assert.equal(!!result.outcome.blinded,blind);
    assert.equal(result.movement===args.movement,resisted || !amount);
    assert.equal(owner.state.resultRandom.cursor,1);
    stepMobSimulation(args.runtime,20);
    assert.equal(first(args.runtime).combat.blindMs,undefined);
    owner.close();
  }
});
