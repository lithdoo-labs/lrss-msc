import test from 'node:test';
import assert from 'node:assert/strict';
import { createIncomingHitState, stepIncomingHitTick, stepIncomingHitTicks, setIncomingHitAdmission,
  incomingHitContext, incomingHitFeedback, resetIncomingHitContext, synchronizeIncomingHitSequence } from '../combat/contact/incoming-hit-state.mjs';
import { createContactState, stepContactTick, CONTACT_RULES_VERSION } from '../combat/contact/contact-state.mjs';
import { createContactRandom, createContactRandomSequence } from '../combat/contact/contact-random.mjs';
import { inputFor, point } from './contact-state-fixture.mjs';
import { applyContactOutcomeToMovement } from '../combat/contact/contact-impulse.mjs';

const context={playerId:'player:adventure',playerSessionToken:'incoming-test',sceneEpoch:0,contextRevision:0};
function state(words=[1],extra={}){
  return createIncomingHitState({context,admission:'ready',resultRandom:createContactRandomSequence({id:'result',words}),
    jitterRandom:createContactRandom({id:'jitter',seed:123}),...extra});
}
function input(state,{ordinary=true,contact=true}={}){
  const legacy=inputFor(state),source=legacy.candidates[0],ctx=incomingHitContext(state);
  const c={kind:'ordinary',tick:state.nextTick,geometryRevision:state.geometryRevision,sceneEpoch:ctx.sceneEpoch,contextRevision:ctx.contextRevision,
    targetSessionToken:ctx.playerSessionToken,sourceInstanceId:source.instanceId,sourcePlacementId:source.sourcePlacementId,sourceOrder:source.sourceOrder,
    castSerial:1,action:'attack1',sourceType:0,intersection:{kind:'ordinary-rectangle'},sourcePoint:point(),numberAnchor:{...legacy.player.numberAnchor}};
  return {...legacy,context:ctx,candidates:contact?legacy.candidates:[],ordinaryCandidates:ordinary?[c]:[],
    sources:[{instanceId:source.instanceId,sourcePlacementId:source.sourcePlacementId,sourceOrder:source.sourceOrder,alive:true,issuedSerial:1,target:{...ctx}}]};
}
const normalize = value => {
  if(Array.isArray(value))return value.map(normalize);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k])=>k!=='sourceKind').map(([k,v])=>[k,k==='rulesVersion'?CONTACT_RULES_VERSION:normalize(v)]));
  return value;
};

test('ordinary beats same-source contact with one draw/event/number/impulse and one timer advance',()=>{
  const s=state([200]),result=stepIncomingHitTick(s,input(s));
  assert.equal(result.outcome.sourceKind,'ordinary');assert.equal(result.outcome.amount,200);assert.equal(result.outcome.castSerial,1);
  assert.equal(result.state.eventSequence,1);assert.equal(result.state.resultRandom.cursor,1);assert.equal(result.state.jitterRandom.cursor,3);
  assert.equal(result.state.protectionRemainingMs,1480);assert.equal(result.state.alertRemainingMs,4980);assert.equal(result.state.numbers[0].ageMs,20);
  assert.deepEqual(result.outcome.impulseRequest,{velocityX:270,velocityY:-270});assert.equal(s.eventSequence,0);
});
test('ordinary preserves all 201 equally mapped outcomes and MISS has protection without jitter/impulse',()=>{
  for(let word=0;word<=200;word++){
    const s=state([word]),r=stepIncomingHitTick(s,input(s));assert.equal(r.outcome.amount,word);
    assert.equal(r.outcome.kind,word?'damage':'miss');assert.equal(r.state.resultRandom.cursor,1);
    assert.equal(r.state.jitterRandom.cursor,word?String(word).length:0);assert.equal(r.state.protectionRemainingMs,1480);
    if(!word){assert.equal(r.outcome.impulseRequest,null);const movement={ropeContact:{id:1},seat:1};assert.equal(applyContactOutcomeToMovement(movement,r.outcome),movement);}
  }
});
test('contact-only unified output matches the original contact reducer, including clocks, RNG and feedback',()=>{
  const initial=state([0,1,200]);
  let unified=initial,legacy=createContactState({resultRandom:initial.resultRandom,jitterRandom:initial.jitterRandom,admission:'ready'});
  for(let tick=0;tick<=150;tick++){
    const old=stepContactTick(legacy,inputFor(legacy)),next=stepIncomingHitTick(unified,input(unified,{ordinary:false}));
    assert.deepEqual(normalize(next),old);legacy=old.state;unified=next.state;
    assert.deepEqual(incomingHitFeedback(unified,{bodyKind:'morph',idle:false,skillActive:true}),
      {hitRemainingMs:unified.lastOutcomeKind==='damage'?unified.protectionRemainingMs:0,expression:'default',bodyTint:unified.lastOutcomeKind==='damage'&&unified.protectionRemainingMs>0&&unified.blinkPhase<2?'#808080':'#ffffff',idleAction:null});
  }
});
test('ordinary/contact alternating sources share exact 75-tick protection, including MISS, and never pre-decrement it',()=>{
  for(const first of [0,200]){
    let s=state([first,200,1]);const accepted=[];
    for(let tick=0;tick<=150;tick++){
      const r=stepIncomingHitTick(s,input(s,{ordinary:tick%2===0}));s=r.state;if(r.outcome)accepted.push([tick,r.outcome.amount]);
    }
    assert.deepEqual(accepted,[[0,first],[75,200],[150,1]]);assert.equal(s.resultRandom.cursor,3);
  }
});
test('stable ordinary sorting precedes lower-order contact and supports the full 128+128 candidate bound',()=>{
  const s=state([1]),i=input(s),base=i.ordinaryCandidates[0],contact=i.candidates[0];i.sources=[];i.ordinaryCandidates=[];i.candidates=[];
  for(let n=0;n<128;n++){
    const instanceId=`mob:${n}`,placementId=`placement:${n}`;
    i.sources.push({instanceId,sourcePlacementId:placementId,sourceOrder:n,alive:true,issuedSerial:1,target:{...context}});
    i.ordinaryCandidates.push({...base,sourceInstanceId:instanceId,sourcePlacementId:placementId,sourceOrder:n});
    i.candidates.push({...contact,instanceId,sourcePlacementId:placementId,sourceOrder:n});
  }
  const r=stepIncomingHitTick(s,{...i,ordinaryCandidates:[...i.ordinaryCandidates].reverse()});assert.equal(r.outcome.sourceInstanceId,'mob:0');assert.equal(r.outcome.sourceKind,'ordinary');assert.equal(r.state.resultRandom.cursor,1);
  const sparse={...i,ordinaryCandidates:[i.ordinaryCandidates[127]]};assert.equal(stepIncomingHitTick(s,sparse).outcome.sourceInstanceId,'mob:127');
  assert.throws(()=>stepIncomingHitTick(s,{...i,ordinaryCandidates:[...i.ordinaryCandidates,base]}));
  assert.throws(()=>stepIncomingHitTick(s,{...i,ordinaryCandidates:[i.ordinaryCandidates[0],i.ordinaryCandidates[0]]}),/duplicate/);
});
test('gates and stale/retired/foreign candidates do not sample or fabricate MISS',()=>{
  const initial=state([]);
  for(const admission of ['loading','error','closed']){
    const s=setIncomingHitAdmission(initial,admission),r=stepIncomingHitTick(s,input(s));assert.equal(r.outcome,null);assert.equal(r.reason,'admission-closed');assert.equal(r.state.resultRandom.cursor,0);
  }
  for(const mutate of [i=>{i.player.frame.mainRect=null;},i=>{i.player.numberAnchor=null;i.ordinaryCandidates[0].numberAnchor=null;},
    i=>{i.ordinaryCandidates[0].tick++;},i=>{i.ordinaryCandidates[0].sceneEpoch++;},i=>{i.ordinaryCandidates[0].geometryRevision++;},
    i=>{i.ordinaryCandidates[0].contextRevision++;},i=>{i.ordinaryCandidates[0].targetSessionToken='old';},i=>{i.ordinaryCandidates[0].castSerial=2;},
    i=>{i.sources[0].alive=false;},i=>{i.sources[0].target=null;},i=>{i.sources=[];}]){
    const i=input(initial,{contact:false});mutate(i);const r=stepIncomingHitTick(initial,i);assert.equal(r.outcome,null);assert.equal(r.state.resultRandom.cursor,0);
  }
  const i=input(initial);i.context={...context,contextRevision:1};assert.throws(()=>stepIncomingHitTick(initial,i),/stale/);
});
test('shared event floor and immutable submitted feedback survive source retirement without a second random flow',()=>{
  let s=synchronizeIncomingHitSequence(state([1]),40);const accepted=stepIncomingHitTick(s,input(s));s=accepted.state;
  assert.equal(accepted.outcome.eventId,'0:41');const i=input(s);i.sources[0].alive=false;
  const next=stepIncomingHitTick(s,i);assert.equal(next.outcome,null);assert.equal(next.state.numbers[0].outcome,accepted.outcome);
  assert.equal(next.state.numbers[0].ageMs,40);assert.equal(next.state.resultRandom.cursor,1);
});
test('body/travel context changes retain clocks and token, clear only committed travel feedback and reject old geometry',()=>{
  const first=state([200]);const hit=stepIncomingHitTick(first,input(first)).state;
  const body=resetIncomingHitContext(hit,{kind:'body'});assert.equal(body.numbers,hit.numbers);assert.equal(body.protectionRemainingMs,1480);
  assert.throws(()=>stepIncomingHitTick(body,input(hit)),/stale/);
  const contextNext={...context,contextRevision:1};const moved=resetIncomingHitContext(hit,{kind:'teleport',context:contextNext});
  assert.equal(moved.numbers.length,0);assert.equal(moved.protectionRemainingMs,1480);assert.equal(moved.resultRandom,hit.resultRandom);
  assert.throws(()=>resetIncomingHitContext(hit,{kind:'teleport',context}),/increase/);
  assert.throws(()=>resetIncomingHitContext(hit,{kind:'scene',context:{...context,sceneEpoch:1,contextRevision:1,playerSessionToken:'other'}}),/Frame/);
});
test('eight actual snapshots equal single ticks; errors never mutate the source RNG/state',()=>{
  const initial=state([200]),inputs=Array.from({length:8},(_,tick)=>{const i=input(initial);i.tick=tick;i.ordinaryCandidates[0].tick=tick;return i;});
  let s=initial;for(const i of inputs)s=stepIncomingHitTick(s,i).state;assert.deepEqual(stepIncomingHitTicks(initial,inputs).state,s);
  assert.throws(()=>stepIncomingHitTicks(initial,[...inputs,inputs[0]]));
  const badJitter=state([200],{jitterRandom:createContactRandomSequence({id:'jitter',words:[]})});assert.throws(()=>stepIncomingHitTick(badJitter,input(badJitter)),/EXHAUSTED/);assert.equal(badJitter.resultRandom.cursor,0);
  const noWords=state([]);assert.throws(()=>stepIncomingHitTick(noWords,input(noWords)),/EXHAUSTED/);assert.equal(noWords.nextTick,0);
});

test('Type 3 retains ground-area provenance and beats contact with one settlement',()=>{
  const s=state([200]),tick=input(s);
  const candidate=tick.ordinaryCandidates[0];
  candidate.sourceType=3;
  candidate.intersection={kind:'ordinary-ground-areas'};
  const {outcome}=stepIncomingHitTick(s,tick);
  assert.equal(outcome.sourceKind,'ordinary');
  assert.equal(outcome.sourceType,3);
  assert.equal(outcome.amount,200);
});

test('released areas compete with ordinary attacks independently of emitter survival and input order',()=>{
  for (const amount of [0,200]) for (const order of [0,1,2]) for (const reverse of [true,false]) {
    const s=state([amount,99]), first=input(s);
    first.sources[0].generation=2;
    const area={areaId:'retired:1',sourcePlacementId:'placement:1',sourceInstanceId:'old',sourceOrder:order,
      generation:1,serial:1,tick:0,geometryRevision:0,target:context,sourcePoint:point(100,0),
      rect:{left:-22,right:22,top:-100,bottom:0}};
    first.releasedAreas=[area,{...area,areaId:'later',serial:2,sourcePoint:point(-100,0)}];
    if (reverse) first.releasedAreas.reverse();
    const hit=stepIncomingHitTick(s,first);
    const winner=order<=1;
    assert.equal(hit.outcome.sourceKind,winner?'area':'ordinary');
    assert.equal(hit.outcome.areaId,winner?area.areaId:undefined);
    assert.equal(hit.outcome.amount,amount);
    assert.equal(hit.state.protectionRemainingMs,1480);
    assert.equal(hit.state.numbers.length,1);
    assert.equal(hit.state.resultRandom.cursor,1);
    assert.equal(incomingHitContext(hit.state).playerId,context.playerId);
    if (amount && winner) {
      assert.equal(hit.outcome.impulseRequest.velocityX,-270);
      assert.equal(applyContactOutcomeToMovement({...point(),medium:'land',velocityX:0,velocityY:0},hit.outcome).velocityX,-270);
    }
    const next = stepIncomingHitTick(hit.state,{...input(hit.state),releasedAreas:[{...area,tick:1}]});
    assert.equal(next.outcome,null);
    assert.equal(next.state.protectionRemainingMs,1460);
    assert.equal(next.state.resultRandom.cursor,1);
  }
});

test('released areas require current context, tick and strict overlap, take priority over contact and mist',()=>{
  const s=state([200]);
  const area={areaId:'late:1',sourcePlacementId:'p',sourceInstanceId:'retired',sourceOrder:4,
    generation:2,serial:3,tick:0,geometryRevision:0,target:context,sourcePoint:point(100,0),
    rect:{left:21,right:80,top:-100,bottom:0}};
  for (const patch of [{tick:1},{geometryRevision:1},{target:{...context,sceneEpoch:2}},
    {target:{...context,playerSessionToken:'other'}},{rect:{...area.rect,left:22}},{rect:{...area.rect,left:25}}]) {
    const r=stepIncomingHitTick(s,{...input(s,{ordinary:false,contact:false}),releasedAreas:[{...area,...patch}]});
    assert.equal(r.outcome,null);
  }
  const mist={selected:{sourcePlacementId:'fog',instanceId:'fog',motion:{current:point()}},intersection:{kind:'mist'}};
  for (const contact of [true,false]) {
    const r=stepIncomingHitTick(s,{...input(s,{ordinary:false,contact}),releasedAreas:[area,area]},mist);
    assert.equal(r.outcome.sourceKind,'area');
    assert.equal(r.state.eventSequence,1);
    assert.equal(r.state.resultRandom.cursor,1);
  }
});
