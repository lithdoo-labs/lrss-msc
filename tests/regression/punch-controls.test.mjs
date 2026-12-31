import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {strikerRows,strikerLimits} from '../../src/simulation/skills/brawler.mjs';
import {canRepeatCommand} from '../../src/simulation/skills/cast-admission.mjs';
import {chargeFrames,chargeSupported} from '../../src/simulation/skills/held-skill.mjs';
import {chargeBarTiming} from '../../src/presentation/projection/charge-bar.mjs';
import {chargeSound} from '../../projects/boss-battle/systems/boss-map/audio.mjs';
import {dispelPlayer} from '../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';
import {FORM_ATTACKS,resolveSkillCommand} from '../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs';
import {cancelCharge,prepareBodyArrival} from '../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';
import {createAvatarSkillAdmission} from '../../projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs';
import {applyAdmission,createPresentationState,presentationPhase,advancePresentation}
  from '../../projects/world-travel/systems/adventure-map/presentation/combat/skill-presentation.mjs';

const config = JSON.parse(readFileSync(new URL('../../projects/world-travel/content/skills.json',import.meta.url)));
const clip = durationMs=>({playback:{mode:'hold'},frames:[{durationMs}]});
const effect = durationMs=>({clip:clip(durationMs),durationMs});

// A real control binding with compact action clips, so the tests also run
// without either installation or an actor renderer.
function travel(role) {
  const striker = role === 'striker';
  const forms = striker ? {normal:{bindings:strikerRows.normal}} : structuredClone(config.forms);
  const specs = striker ? Object.fromEntries(Object.keys(strikerLimits).map(id=>[id,{
    form:'normal',action:id==='15101003' ? 'screw' : 'doubleupper',nodes:[0],extraReuseMs:0,
    ...(id==='15101003' && {charge:{action:'dash'}}),
  }])) : FORM_ATTACKS;
  const effects = {chargeBar:effect(68),'15100004':effect(1350),energyAura:effect(1500)};
  for (const form of Object.values(forms)) {
    form.stats = {speed:0,jump:0};
    form.actions = {walk:clip(240),stand:clip(240),alert:clip(240)};
  }
  Object.assign(forms.normal.actions,{walk1:clip(240),stand1:clip(240),dash:clip(1)});
  for (const [id,spec] of Object.entries(specs)) {
    forms[spec.form].actions[spec.action] = clip(spec.action==='screw' ? 840 : 1140);
    effects[id] = effect(720);
  }
  const skillPlan = {forms,specs,effects,presetId:role,
    ...(striker && {energy:{id:'15100004',rank:20,bindings:strikerRows.energy}})};
  const presentation = createPresentationState(1), releases=[];
  const host = {
    skillPlan,presentation,sceneGate:{ready:true},activePlan:{mapEnvironment:{}},fatalCode:null,
    fieldState:{player:{locomotion:'stand',facing:'left'}},movement:{grounded:true},onWallClock(){},
    cancelCharge(){cancelCharge(presentation);},
    withWrites(run) {run({write(name,admission){
      if (name!=='applyAdmission') return;
      applyAdmission(presentation,admission,skillPlan,{locomotion:'stand'});
      if (admission.kind==='attack') releases.push(admission);
    }});},
  };
  const admit = createAvatarSkillAdmission(host);
  const send = (button,action='down') => admit({action,button});
  if (!striker) send('north');
  const phase = locomotion=>presentationPhase(presentation,{plan:skillPlan,locomotion,avatarAction:locomotion+'1'});
  return {host,state:presentation,releases,send,phase};
}

for (const [role,id,period] of [['brawler','5101004',960],['striker','15101003',1440]]) {
  test(role+' holds independently of the blue bar, light, loop and standby clocks, with one final release',()=>{
    for (const age of [0,500,1000,1020,2420,6020]) {
      const {host,state,send,releases,phase} = travel(role);
      assert.equal(canRepeatCommand({kind:'attack',skillId:id}),false);
      const command = resolveSkillCommand(host.skillPlan,state.activeBody,'east');
      assert.equal(command.skillId,id);
      assert.equal(canRepeatCommand(command),false);
      host.heldButtons=['east'];
      send('east');
      const serial=state.castSerial;
      assert.equal(state.activeCast.skillId,id);
      assert.equal(phase('stand').action,role==='brawler' ? 'alert':'dash');
      advancePresentation(state,{deltaMs:age});
      send('north');
      send('east','up'); // A second controller still holds the button.
      assert.deepEqual(releases,[]);
      assert.equal(state.castSerial,serial);
      assert.equal(state.activeCast.chargeMs,Math.min(age,1000));
      const [frame]=chargeFrames(state.activeCast,{worldX:42,worldY:-3,facing:'right'});
      assert.deepEqual([frame.id,frame.phase,frame.elapsedMs,frame.facing],[id,'keydown',age%period,'right']);
      assert.equal(phase('walk').action,role==='brawler'?'walk':'walk1');
      const gauge = phase('stand').effects.find(e=>e.effectClass==='status');
      assert.equal(gauge.timing['frame-index'],String(Math.min(67,Math.floor(age/15))));
      if (age>5000) assert.equal(phase('stand').action,role==='brawler'?'stand':'stand1');
      const arrival=prepareBodyArrival(state,createPresentationState(2));
      assert.equal(arrival.activeCast,null);
      assert.equal(arrival.activeBody.morphId,state.activeBody.morphId);
      host.intent={facing:'right'};
      host.heldButtons=['north'];
      send('east','up');
      assert.equal(state.activeCast.serial,serial);
      assert.equal(state.activeCast.body.action,'screw');
      assert.equal(state.activeCast.facing,'right');
      assert.equal(chargeBarTiming(state,state.elapsedMs),null);
      assert.equal(send('east','up'),false);
      assert.deepEqual(releases.map(r=>[r.skillId,r.chargeMs]),[[id,Math.min(1000,age)]]);
      advancePresentation(state,{deltaMs:840});
      assert.equal(state.activeCast,null);
    }
  });

  test(role+' cannot charge off the ground, in a restricted field or during shared recovery, interrupted releases disappear',()=>{
    const blocked = [({movement})=>{movement.grounded=false;},({activePlan})=>{activePlan.mapEnvironment.fieldLimit=2;},
      ({presentation})=>{presentation.reuseDeadlineBySkill[id]=1;},host=>{host.sceneGate.ready=false;},
      host=>{host.fieldState.portalTravel={phase:'preparing'};}];
    for (const stop of blocked) for (const mid of [false,true]) {
      const {host,state,send,releases}=travel(role);
      if (mid) send('east');
      stop(host);
      send('east',mid?'up':'down');
      assert.equal(state.activeCast,null);
      assert.deepEqual(releases,[]);
    }
    const cast={skill:{id},chargeMs:800};
    assert.equal(chargeSupported(cast,{medium:'water',grounded:false}),false);
    assert.equal(chargeSupported(cast,{grounded:true,mode:'climb'}),false);
    assert.equal(dispelPlayer({activeCast:cast}).activeCast,null);
  });

  test(role+' stops the last actual loop event on an exact sound boundary',()=>{
    const field={sceneEpoch:3};
    const at=(age,stop=false)=>chargeSound(field,{serial:8,activeCast:{skill:{id},chargeMs:Math.min(1000,age),chargeAgeMs:age}},stop);
    for (const ms of [0,1000,2000,3000]) {
      const cue=at(ms);
      assert.equal(cue.data.clip,'loop'+id);
      assert.equal(at(ms+700),undefined);
      assert.equal(at(ms+1000,true).data.eventId,cue.data.eventId);
      assert.notEqual(at(ms+1000).data.eventId,cue.data.eventId);
    }
  });
}
