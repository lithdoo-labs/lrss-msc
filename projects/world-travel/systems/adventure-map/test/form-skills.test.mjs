import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createAvatarSkillAdmission} from '../avatar/avatar-skill-admission.mjs';
import {applyMovementToFieldState} from '../avatar/movement-field-projection.mjs';
import {evaluatePortalOnUpEdge} from '../portal/logic/portal-decision.mjs';
import {createMovementState,stepMovement} from '../../../../../src/simulation/movement/movement-sim.mjs';
import {FORM_ATTACKS,validateFormConfig,bindTravelSkills,resolveSkillCommand,canUseFormCommand} from '../avatar/form-skills.mjs';
import {createBodyActionState,prepareBodyArrival,advanceBodyAction,admitSkill,applyAdmission,cancelCharge,tickMorph,endMorph} from '../avatar/avatar-body-action.mjs';
import {freezeDeep} from '../combat/mob/mob-contract.mjs';
import {createSceneProjection} from '../../../../../src/presentation/projection/scene-projection.mjs';
import {effectRenderNode,forkPresentation,createPresentationState,presentationPhase,applyAdmission as applyPresentation,advancePresentation} from '../presentation/combat/skill-presentation.mjs';

const config = JSON.parse(await readFile(new URL('../../../content/skills.json',import.meta.url)));
function fixture() {
  const {forms} = validateFormConfig(structuredClone(config));
  const effects = {};
  const clip = {playback:{mode:'hold'},frames:[{durationMs:600}]};
  for (const form of Object.values(forms)) {
    form.stats = {timeMs:120000,speed:40,jump:20};
    form.actions = {stand:clip,alert:clip};
  }
  for (const [id,spec] of Object.entries(FORM_ATTACKS)) {
    forms[spec.form].actions[spec.action] = clip;
    effects[id] = {durationMs:500,clip};
  }
  const plan = {forms,effects};
  function press(state,button,options={}) {
    const admission = admitSkill(state,{button,plan,locomotion:'stand',...options});
    applyAdmission(state,admission,plan,{locomotion:'stand'});
    return admission;
  }
  return {plan,press};
}

test('Travel validates four configurable slots, rejects invalid bodies and reserves South',()=>{
  for (const mutate of [
    c=>{c.forms.normal.bindings.south='5001002';},
    c=>{c.forms.transform.bindings.north='cancel';},
    c=>{c.forms.super.morphId='1001';},
    c=>{c.forms.normal.bindings.rightBumper='5121004';},
    c=>{c.levels['5001002']=21;},
  ]) {
    const c=structuredClone(config);
    mutate(c);
    assert.throws(()=>validateFormConfig(c));
  }
  const swapped=structuredClone(config);
  Object.assign(swapped.forms.normal.bindings,{leftBumper:'5101003',rightBumper:'5001001'});
  assert.equal(resolveSkillCommand(validateFormConfig(swapped),{kind:'avatar'},'leftBumper').skillId,'5101003');
});

test('Travel binds the packaged revision and requires real actions on each body',()=>{
  const {plan}=fixture();
  plan.stamp='packaged-v2';
  plan.attacks=Object.fromEntries(Object.entries(config.levels).map(([id,level])=>[id,{level}]));
  const skill=bindTravelSkills(plan).command('super','leftBumper').definition;
  assert.equal(skill.revision,plan.stamp);
  assert.equal(skill.rank,config.levels['5121005']);
  delete plan.forms.super.actions.snatch;
  assert.throws(()=>bindTravelSkills(plan), {code:'MISSING_SKILL_ACTION'});
  delete plan.forms.super.actions;
  assert.throws(()=>bindTravelSkills(plan), {code:'MISSING_SKILL_ACTION'});
});

test('North advances exactly one form, East is independent and the active body owns every cast',()=>{
  for (const [steps,id,left,right,east] of [
    [0,null,'5001001','5101003','5001002'],
    [1,'1100','5111006','5121007','5101004'],
    [2,'1101','5121005','5121004','5121001'],
  ]) {
    for (const [button,expected] of [['leftBumper',left],['rightBumper',right],['east',east]]) {
      const {press}=fixture(), state=createBodyActionState();
      for (let n=0;n<steps;n++) {
        assert.equal(press(state,'north').kind,'enter');
        assert.equal(press(state,'north',{repeat:true}).code,'repeat');
      }
      assert.equal(state.activeBody.morphId,id);
      assert.equal(state.bodySerial,steps+1);
      for (const b of ['south','west','leftTrigger','rightTrigger']) assert.equal(press(state,b).accepted,false);
      assert.equal(press(state,button,{repeat:true}).accepted,false);
      assert.equal(press(state,button).skillId,expected);
      assert.equal(press(state,'north').code,'busy');
      if (expected==='5101004') assert.equal(press(state,button,{action:'up'}).kind,'attack');
      assert.equal(state.activeCast.body.action,FORM_ATTACKS[expected].action);
      assert.equal(state.activeCast.bodyKey,state.activeBody.key);
      advanceBodyAction(state,{deltaMs:600});
      for (let n=steps;n<3;n++) assert.equal(press(state,'north').kind,n===2?'cancel':'enter');
      assert.equal(state.activeBody.kind,'avatar');
      assert.equal(state.bodySerial,4);
    }
  }
});

test('Travel only releases a live piercing charge on the final East up edge',()=>{
  const bindings={leftBumper:'3211004',rightBumper:'3211003',north:'3221005',east:'3221001'};
  const clip=durationMs=>({playback:{mode:'hold'},frames:[{durationMs}]});
  const actions={shoot2:clip(820),dash:clip(1)};
  const spec={form:'normal',action:'shoot2',nodes:[300],groundOnly:true,extraReuseMs:0};
  const specs=Object.fromEntries(Object.values(bindings).map(id=>[id,spec]));
  specs[bindings.east]={...spec,charge:{action:'dash'}};
  const skillPlan={forms:{normal:{bindings,actions}},specs,effects:{[bindings.east]:{durationMs:600}}};
  const presentation=createPresentationState(), released=[];
  const host={skillPlan,presentation,activePlan:{},movement:{grounded:true},fieldState:{player:{locomotion:'stand'}},
    sceneGate:{ready:true},fatalCode:null,onWallClock(){},cancelCharge(){cancelCharge(presentation);},
    withWrites(run){run({write(name,admission){
      if(name==='applyAdmission') {
        applyAdmission(presentation,admission,skillPlan);
        if(admission.kind==='attack') released.push(admission.chargeMs);
      }
    }});}};
  const admit=createAvatarSkillAdmission(host);
  const down={action:'down',button:'east'},up={action:'up',button:'east'};
  host.heldButtons=['east'];
  admit(down);
  host.cancelCharge();
  admit(down);
  admit(up); // old device released while the new one still holds East
  assert.equal(presentation.activeCast.body.action,'dash');
  assert.equal(presentation.activeCast.serial,2);
  assert.equal(admit({...down,repeat:true}),false);
  for(let i=0;i<120;i++)advanceBodyAction(presentation,{deltaMs:20});
  assert.equal(presentation.activeCast.chargeMs,2000);
  assert.deepEqual(released,[]);
  host.heldButtons=[];
  admit(up);
  assert.equal(presentation.activeCast.body.action,'shoot2');
  assert.equal(presentation.activeCast.serial,2);
  assert.equal(admit(up),false);
  assert.deepEqual(released,[2000]);
  for(let i=0;i<42;i++)advanceBodyAction(presentation,{deltaMs:20});
  admit(down);
  host.sceneGate.ready=false;
  admit(up);
  assert.equal(presentation.activeCast,null);
  assert.deepEqual(released,[2000]);
});

test('Blaze Wizard teleport keeps its original 600ms cooldown across a same-map portal',()=>{
  // Omega Sector h002 -> h003, with just the two stretches of floor used here.
  const mapId='221000000';
  const portalIndex={mapId,entries:[
    {name:'h002',type:10,x:1413,y:156,enabled:true,targetMap:221000000,targetName:'h003'},
    {name:'h003',type:10,x:4822,y:151,enabled:true,targetMap:221000000,targetName:'h002'},
  ]};
  const segments=[1170,4590].map((x1,id)=>({id:id+1,layer:5,platform:0,x1,x2:x1+450,y1:158,y2:158}));
  const activePlan={mapId,footholdCollisionPlan:{segments}};
  const physics={walkSpeed:125,gravityAcc:2000,fallSpeed:670,jumpSpeed:555};
  const bindings={east:'12101003',north:'12111005',leftBumper:'12101006',rightBumper:'12111006'};
  const spec={form:'normal',action:'magic',nodes:[360]};
  const skillPlan={forms:{normal:{bindings,actions:{magic:{}}}},teleport:{id:bindings.east,range:150,rank:20},
    specs:{[bindings.north]:spec,[bindings.leftBumper]:spec,[bindings.rightBumper]:spec}};
  const presentation=createPresentationState();
  const host={activePlan,skillPlan,presentation,sceneGate:{ready:true},fatalCode:null,onWallClock(){},
    intent:{right:true},movement:createMovementState({worldX:1263,worldY:158,segments}),
    land({movement,readyAt}){this.movement=movement;presentation.teleportReadyAt=readyAt;}};
  const admit=createAvatarSkillAdmission(host);
  function advance(ticks) {
    for(let i=0;i<ticks;i++) {
      host.movement=stepMovement(host.movement,{},activePlan.footholdCollisionPlan,physics);
      advancePresentation(presentation,{deltaMs:20});
    }
    host.fieldState=applyMovementToFieldState({player:{}},host.movement);
  }
  advance(500);
  admit({action:'down',button:'east'});
  assert.equal(host.movement.worldX,1413);
  advance(10);
  const decision=evaluatePortalOnUpEdge({activePlan,portalIndex,fieldState:host.fieldState,movementState:host.movement});
  assert.equal(decision.type,'same-map');
  host.movement=decision.commit.movementState;
  advance(19);
  assert.equal(host.movement.grounded,true);
  admit({action:'down',button:'east'});
  assert.equal(host.movement.worldX,4822,'still cooling down at 580ms');
  advance(1);
  admit({action:'down',button:'east'});
  assert.equal(host.movement.worldX,4972,'ready at 600ms without changing maps');
});

test('cross-map arrivals preserve manual form and cooldown, never a previous cast',()=>{
  for (const key of [1,2]) {
    const {press,plan}=fixture(), old=createPresentationState(2);
    for (let n=0;n<key;n++) press(old,'north');
    tickMorph(old,49000,{plan});
    advanceBodyAction(old,{deltaMs:49000});
    const {skillId}=press(old,'leftBumper');
    const copy=structuredClone(old);
    const next=prepareBodyArrival(old,createPresentationState(3));
    assert.deepEqual(old,copy);
    assert.equal(next.activeBody.morphId,old.activeBody.morphId);
    assert.notEqual(next.activeBody.key,old.activeBody.key);
    assert.equal(next.morphRemainingMs,null);
    assert.equal(next.morphJumpBonus,20);
    assert.equal(next.elapsedMs,0);
    assert.equal(next.reuseDeadlineBySkill[skillId],old.reuseDeadlineBySkill[skillId]-49000);
    assert.equal(next.activeCast,null);
    assert.equal(next.bodyFade,null);
    assert.equal(next.transformEffect,null);
    assert.equal(presentationPhase(next,{locomotion:'stand',plan}).bodyKind,'morph');
    assert.equal(press(next,'leftBumper').code,'reuse');
    assert.equal(press(next,'rightBumper').accepted,true);
    tickMorph(next,240000,{plan});
    assert.equal(next.activeBody.kind,'morph');
    assert.ok(next.activeCast);
    advanceBodyAction(next,{deltaMs:3000});
    for (let n=key;n<3;n++) assert.equal(press(next,'north').accepted,true);
    assert.equal(next.activeBody.kind,'avatar');
    endMorph(old,{plan});
    assert.equal(prepareBodyArrival(old,createBodyActionState(4)).activeBody.kind,'avatar');
  }
});

test('travel gates respect controls and cancellation even when the number lanes are busy',()=>{
  const input = {ready:true,combat:{stun:true}};
  assert.equal(canUseFormCommand({kind:'enter'},input),false);
  assert.equal(canUseFormCommand({kind:'cancel'},input),true);
  assert.equal(canUseFormCommand({kind:'cancel'},{...input,travelPending:true}),false);
  const skill = {maxTargets:6,nodeTimesMs:[360]};
  const attack = {state:{},feedback:{numbers:Array(6).fill({ageMs:300}),contentPlan:{policy:{skills:{5001002:skill}}}}};
  const command = {kind:'attack',skillId:'5001002'};
  assert.equal(canUseFormCommand(command,{ready:true,attack}),true);
  attack.feedback.numbers = Array(6).fill({ageMs:650});
  assert.equal(canUseFormCommand(command,{ready:true,attack}),true);
});

test('only normal attacks can start in a jump, none can start on a rope',()=>{
  for (const key of [0,1,2]) for (const button of ['leftBumper','rightBumper']) {
    const {press}=fixture(), state=createBodyActionState();
    for (let n=0;n<key;n++) press(state,'north');
    assert.equal(press(state,button,{locomotion:'climb'}).accepted,false);
    assert.equal(press(state,button,{locomotion:'jump'}).accepted,!key);
  }
});

test('fist recovery survives a body switch and remains separate from its action',()=>{
  const {press}=fixture(),state=createBodyActionState();
  press(state,'north'); press(state,'rightBumper');
  assert.equal(state.reuseDeadlineBySkill['5121007'],1400);
  advanceBodyAction(state,{deltaMs:600});
  for (let n=0;n<3;n++) press(state,'north');
  assert.equal(press(state,'rightBumper').code,'reuse');
  advanceBodyAction(state,{deltaMs:800});
  assert.equal(press(state,'rightBumper').accepted,true);
});

test('rock columns stop at the terrain limit, share a frozen facing and outlast the body',()=>{
  for (const waveSteps of [1,3,5]) {
    const {plan,press}=fixture(), state=createPresentationState(7);
    press(state,'north');
    const columns=Array.from({length:5},(_,i)=>({
      durationMs:2430+i*150,clip:{playback:{mode:'hold'},frames:[{durationMs:1380+i*150},{durationMs:1050}]}
    }));
    plan.effects['5111006']={...columns[0],columns:columns.slice(1)};
    const attack=admitSkill(state,{plan,button:'leftBumper',locomotion:'stand',facing:'left'});
    const wave={originX:12,originY:23,waveSteps};
    applyPresentation(state,{...attack,wave},plan);
    assert.equal(state.effects.length,waveSteps);
    assert.equal(new Set(state.effects.map(e=>e.key)).size,waveSteps);
    for (const effect of state.effects) {
      assert.deepEqual(effect.origin,{worldX:12,worldY:23});
      assert.equal(effect.facing,'left');
    }
    advancePresentation(state,{deltaMs:1540});
    const phase=presentationPhase(state,{locomotion:'stand',plan});
    assert.deepEqual(phase.effects.map(e=>Number(e.timing['frame-index'])),[1,1,0,0,0].slice(0,waveSteps));
    advancePresentation(state,{deltaMs:1500});
    assert.equal(state.effects.length,0);
  }
});

test('each attack rejects the last locked step and accepts its own reuse boundary',()=>{
  // These fixture clips all last 600 ms. A rejected press must not move the deadline.
  for (const [form,button,id,extra] of [
    [0,'east','5001002',160], [0,'leftBumper','5001001',0], [0,'rightBumper','5101003',0],
    [1,'leftBumper','5111006',0], [1,'rightBumper','5121007',800],
    [2,'leftBumper','5121005',500], [2,'rightBumper','5121004',900], [2,'east','5121001',0],
  ]) {
    const {press}=fixture(), state=createBodyActionState();
    for (let n=0;n<form;n++) press(state,'north');
    assert.equal(press(state,button).skillId,id);
    advanceBodyAction(state,{deltaMs:580});
    assert.equal(press(state,button).code,'busy',id);
    if (extra) {
      advanceBodyAction(state,{deltaMs:extra});
      assert.equal(press(state,button).code,'reuse',id);
    }
    assert.equal(state.reuseDeadlineBySkill[id],600+extra);
    advanceBodyAction(state,{deltaMs:20});
    assert.equal(press(state,button).accepted,true,id);
  }
});

test('speculative wave ticks reuse only deeply frozen clips and isolate mutable playback',()=>{
  const {plan,press}=fixture(), state=createPresentationState(7);
  press(state,'north');
  const first=plan.effects['5111006'];
  first.columns=Array.from({length:4},()=>structuredClone(first));
  freezeDeep(plan);
  const attack=admitSkill(state,{plan,button:'leftBumper',locomotion:'stand',facing:'left'});
  applyPresentation(state,{...attack,wave:{originX:12,originY:23,waveSteps:5}},plan);
  state.transformEffect={key:'transform',facing:'left',clip:first.clip,ready:true,elapsedMs:0,durationMs:500};
  const before=structuredClone(state),next=forkPresentation(state);
  advancePresentation(next,{deltaMs:20});
  const children=sample=>presentationPhase(sample,{locomotion:'stand',plan}).effects
    .map((e,i)=>effectRenderNode({...e,worldX:12,worldY:23,rank:i+1}));
  const scene=createSceneProjection({key:'root',attrs:{},data:{},children:children(state)});
  const patch=scene.prepare({children:children(next)});
  assert.equal(children(next).length,6);
  assert.ok(children(next).every(node=>node.attrs['elapsed-ms']==='20'));
  assert.deepEqual(patch.nodes,[], 'unchanged frame pixels do not publish six clock-only patches');
  assert.equal(next.activeCast.body.clip,state.activeCast.body.clip);
  assert.equal(next.transformEffect.clip,state.transformEffect.clip);
  assert.equal(next.effects.length,5);
  for(const [i,track] of next.effects.entries()){
    assert.equal(track.clip,state.effects[i].clip);
    assert.equal(track.elapsedMs,20);
    track.origin.worldX++;
  }
  next.reuseDeadlineBySkill['5111006']++;
  assert.deepEqual(state,before);
  const restored=structuredClone(state);
  Object.freeze(restored.effects[0].clip);
  const retry=forkPresentation(restored);
  retry.effects[0].clip.frames[0].durationMs++;
  assert.deepEqual(restored,before);
});

test('MG7 carries only the enabled summon through a speculative portal and rejects repeated input',()=>{
  const id = '2121005', button = 'north';
  const clip = {playback:{mode:'hold'},frames:[{durationMs:600}]};
  const plan = {stamp:'summon-test',forms:{normal:{actions:{alert2:clip},
      bindings:{north:id,east:null,leftBumper:null,rightBumper:null}}},
    attacks:{[id]:{level:30,summon:true}},effects:{[id]:{durationMs:600,tracks:[]}},
    specs:{[id]:{action:'alert2',form:'normal',nodes:[0],extraReuseMs:0}}};
  const source = createBodyActionState(5);
  const request = {button,plan,locomotion:'stand',facing:'left'};
  applyAdmission(source,admitSkill(source,request),plan);
  assert.equal(source.summon.id,id);
  assert.equal(admitSkill(source,{...request,repeat:true}).accepted,false);
  const candidate = prepareBodyArrival(source,createBodyActionState(6));
  assert.deepEqual(candidate.summon,source.summon);
  assert.equal(candidate.activeCast,null);
  assert.ok(!candidate.companion);
  applyAdmission(candidate,admitSkill(candidate,request),plan);
  assert.ok(!candidate.summon);
  assert.equal(source.summon.id,id);
  const again = prepareBodyArrival(source,createBodyActionState(7));
  assert.deepEqual(again.summon,source.summon);
  assert.ok(!prepareBodyArrival(candidate,createBodyActionState(8)).summon);
});
