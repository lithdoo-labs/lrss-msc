import test from 'node:test';
import assert from 'node:assert/strict';
import {contactContent} from '../../../test/contact-content-harness.mjs';
import {buildCanonicalAdventureAvatarContent} from '../../../scripts/pwa/read-adventure-fsdb.mjs';
import {projectAvatarFromPlan} from '../../../../../src/presentation/components/ms-avatar/src/plan-projection.mjs';
import {createContactRuntime,contactMobPositions,prepareContactVisuals,contactBodySelection} from '../combat/contact/contact-runtime.mjs';
import {createContactRandom,createContactRandomSequence} from '../combat/contact/contact-random.mjs';
import {loadSkillPresentationPlan,createPresentationState,applyAdmission,admitSkill,advancePresentation,tickMorph} from '../presentation/combat/skill-presentation.mjs';
import {buildMapSimulationPlan} from '../content-build/map-simulation-plan-build.mjs';
import {createMapRuntime,createMapInstanceAllocator} from '../map/map-runtime-state.mjs';
import {createMovementState} from '../../../../../src/simulation/movement/movement-sim.mjs';
import {planInput} from './mob-plan-fixture.mjs';
const built=await buildCanonicalAdventureAvatarContent();
const avatar=projectAvatarFromPlan(built.plan,{expressionPlans:built.feedbackPlans});
const skillPlan=await loadSkillPresentationPlan(contactContent,null,{includeDamageGlyphs:true});
const visuals=prepareContactVisuals(avatar,skillPlan);
function setup(words=[200,1,0]) {
  const input=planInput();for(const source of input.templateSources)source.record.info.bodyAttack=1;
  const runtime=createMapRuntime(buildMapSimulationPlan(input),createMapInstanceAllocator());
  const owner=createContactRuntime({resultRandom:createContactRandomSequence({id:'result',words}),
    jitterRandom:createContactRandom({id:'jitter',seed:7})});
  const presentation=createPresentationState();presentation.activeBody.key=avatar.key;
  const movement=createMovementState({worldX:25,worldY:50,facing:'left',segments:input.footholdCollisionPlan.segments});
  const fieldState={player:{...movement,locomotion:'stand'}};
  const args={ready:true,previousPlayer:movement,movement,runtime,previousMobs:contactMobPositions(runtime),
    presentation,fieldState,avatar,skillPlan,visuals};
  return {owner,args,presentation};
}

test('live owner selects real source frames and anchors and commits MISS/1/200 once before drawing',()=>{
  for(const amount of [0,1,200]) {
    const {owner,args}=setup([amount]);const result=owner.step(args);
    assert.equal(result.outcome.amount,amount);assert.equal(result.outcome.sourcePlacementId,args.runtime.mobs[0].placementId);
    assert.equal(result.state.protectionRemainingMs,1480);assert.equal(result.state.numbers[0].ageMs,20);
    assert.ok(result.outcome.numberAnchor.worldY<args.movement.worldY);
    assert.equal(result.movement.worldX,args.movement.worldX);assert.equal(result.movement.worldY,args.movement.worldY);
    assert.equal(result.movement===args.movement,amount===0);
    for(let i=0;i<8;i++)contactBodySelection(owner.state,args.presentation,args.fieldState,avatar,skillPlan);
    assert.equal(owner.state.resultRandom.cursor,1);assert.equal(owner.state.eventSequence,1);
    owner.step(args);assert.equal(owner.state.resultRandom.cursor,1);
  }
});

test('loading, zero populations and eight executed ticks age feedback without sampling or phantom time',()=>{
  const {owner,args}=setup();owner.step(args);
  for(let i=0;i<8;i++)owner.step({...args,ready:false,runtime:null});
  assert.equal(owner.state.nextTick,9);assert.equal(owner.state.protectionRemainingMs,1320);
  assert.equal(owner.state.numbers[0].ageMs,180);assert.equal(owner.state.resultRandom.cursor,1);
  const snapshot=owner.state;assert.equal(owner.state,snapshot);
  for(let i=0;i<66;i++)owner.step({...args,ready:false});
  assert.equal(owner.state.protectionRemainingMs,0);assert.equal(owner.state.numbers.length,0);
  owner.step({...args,ready:true,runtime:null});assert.equal(owner.state.eventSequence,1);
  assert.equal(owner.step(args).outcome.amount,1);
});

test('map publication failure retains numbers and clocks; stale async candidates cannot rewind ticks',()=>{
  const {owner,args}=setup();owner.step(args);const before=owner.state;
  const ticket=owner.prepareTransition({kind:'scene',sceneEpoch:1});
  assert.throws(()=>owner.publishTransition(ticket,()=>{throw Error('replace failed');}),/replace failed/);
  assert.equal(owner.state,before);assert.equal(owner.state.numbers.length,1);
  owner.step({...args,ready:false});
  assert.throws(()=>owner.publishTransition(ticket,()=>assert.fail('stale publication')),/stale/);
  const latest=owner.state,accepted=owner.prepareTransition({kind:'scene',sceneEpoch:2});
  owner.publishTransition(accepted,next=>{assert.equal(owner.state,latest);assert.equal(next.numbers.length,0);});
  assert.equal(owner.state.sceneEpoch,2);assert.equal(owner.state.protectionRemainingMs,1460);
  assert.equal(owner.state.resultRandom,latest.resultRandom);assert.equal(owner.state.admission,'loading');
  assert.throws(()=>owner.publishTransition(accepted,()=>{}),/stale/);
});

test('same-map travel clears only committed numbers; C and same-tick expiry preserve feedback',()=>{
  const {owner,args,presentation}=setup();const hit=owner.step(args);
  applyAdmission(presentation,admitSkill(presentation,{button:'west',locomotion:'stand',plan:skillPlan}),skillPlan);
  owner.bodyChanged();assert.equal(owner.state.numbers[0].outcome,hit.outcome);
  const old=owner.state;const attrs=contactBodySelection(old,presentation,args.fieldState,avatar,skillPlan);
  assert.equal(attrs.phase.bodyKind,'morph');assert.equal(attrs.bodyAttrs.expression,undefined);
  presentation.morphRemainingMs=20;advancePresentation(presentation,{deltaMs:20});tickMorph(presentation,20,{plan:skillPlan,locomotion:'stand'});
  owner.bodyChanged();assert.equal(contactBodySelection(owner.state,presentation,args.fieldState,avatar,skillPlan).bodyAttrs.expression,'hit');
  const ticket=owner.prepareTransition({kind:'teleport'});owner.publishTransition(ticket,()=>{});
  assert.equal(owner.state.numbers.length,0);assert.equal(owner.state.protectionRemainingMs,old.protectionRemainingMs);
  assert.equal(owner.state.alertRemainingMs,old.alertRemainingMs);owner.close();
  assert.equal(owner.state,null);assert.throws(()=>owner.step(args),/closed/);
});

test('real X empty frame rejects contact and V contact preserves the active cast',()=>{
  for(const button of ['east','north']) {
    const {owner,args,presentation}=setup();
    applyAdmission(presentation,admitSkill(presentation,{button:'west',locomotion:'stand',plan:skillPlan}),skillPlan);
    applyAdmission(presentation,admitSkill(presentation,{button,locomotion:'stand',plan:skillPlan}),skillPlan);
    if(button==='east')advancePresentation(presentation,{deltaMs:presentation.activeCast.body.clip.frames[0].durationMs});
    const before=structuredClone(presentation);const result=owner.step(args);
    assert.deepEqual(presentation,before);
    if(button==='east'){assert.equal(result.reason,'empty-player-body');assert.equal(owner.state.resultRandom.cursor,0);}
    else assert.equal(result.reason,'accepted');
  }
});

test('Hero stance cancels only the contact impulse and blind follows the selected source',()=>{
  for (const [word,blind,resisted,amount] of [[42,false,true,42],[1851,false,false,42],[42,true,false,0]]) {
    const {owner,args,presentation}=setup([word]);
    presentation.stanceMs=5000;
    if (blind) for (const mob of args.runtime.mobs) mob.combat.blindMs=9000;
    const result=owner.step(args);
    assert.equal(result.outcome.amount,amount);
    assert.equal(!!result.outcome.resisted,resisted);
    assert.equal(!!result.outcome.blinded,blind);
    assert.equal(result.movement===args.movement,resisted || !amount);
    assert.ok(result.state.protectionRemainingMs>0);
    assert.equal(result.state.resultRandom.cursor,1);
    owner.close();
  }
});
