import assert from 'node:assert/strict';
import test from 'node:test';
import {GRENADE, BATTLESHIP} from '../../../src/simulation/skills/captain.mjs';
import {avatarSkillWrites,createAvatarSkillAdmission} from '../systems/adventure-map/avatar/avatar-skill-admission.mjs';
import {createBodyActionState,prepareBodyArrival,grenadeReleaseInput} from '../systems/adventure-map/avatar/avatar-body-action.mjs';
import {createPresentationState,advancePresentation,presentationPhase} from '../systems/adventure-map/presentation/combat/skill-presentation.mjs';
import {collectSounds} from '../systems/adventure-map/presentation/audio/combat-audio.mjs';
import {grenadeTracks} from '../systems/adventure-map/presentation/combat/attack-feedback-projection.mjs';

const clip = {playback:{mode:'hold'},frames:[{durationMs:300}]};
const track = {clip,durationMs:300,relation:'after'};
const skillPlan = {
  presetId:'captain',stamp:'captain-test',
  specs:Object.fromEntries([
    [GRENADE,'normal','dash'],['5201004','normal','fake'],['5210000','normal','triplefire'],
    ['5221007','armed','cannon'],['5221008','armed','torpedo'],
  ].map(([id,form,action])=>[id,{form,action,nodes:[0],extraReuseMs:0}])),
  forms:{
    normal:{bindings:{leftBumper:'5201004',rightBumper:'5210000',north:GRENADE,east:BATTLESHIP},
      actions:{stand1:clip,fake:clip,triplefire:clip,dash:clip}},
    armed:{bindings:{leftBumper:'5221007',rightBumper:'5221008',north:'inherit',east:'cancel'},
      enterSkill:BATTLESHIP,morphId:'1932000',stats:{speed:0,jump:0},
      actions:{stand:clip,fly:clip,cannon:clip,torpedo:clip,dash:clip}},
  },
  effects:{[GRENADE]:{tracks:[track],durationMs:300},[BATTLESHIP]:{tracks:[track,{...track,relation:'before'}],durationMs:300}},
};

function controls() {
  const presentation=createPresentationState(1);
  const accepted=[];
  const host={skillPlan,presentation,activePlan:{},fieldState:{player:{facing:'right',locomotion:'swim'}},
    intent:{},sceneGate:{ready:true},fatalCode:null,contactRuntime:{bodyChanged(){}},
    onWallClock(){},publishPresentation(){},skillAccepted(id){accepted.push(id);},
    withWrites(work) {
      const writes=avatarSkillWrites(host);
      work({write:(name,...args)=>writes[name](...args)});
    }};
  const input=createAvatarSkillAdmission(host);
  return {host,presentation,accepted,input:(button,action='down',repeat=false)=>input({button,action,repeat})};
}

test('Travel consumes just one North up across either order of X and V, including an underwater same-tick tap',()=>{
  for (const order of [['north','east'],['east','north']]) {
    const {host,presentation,accepted,input}=controls();
    for (const key of order) assert.ok(input(key));
    assert.equal(presentation.activeBody.morphId,'1932000');
    assert.equal(presentationPhase(presentation,{plan:skillPlan,locomotion:'swim'}).action,'dash');
    assert.equal(input('north','down',true),false);
    assert.equal(presentation.grenadeAt,0);
    assert.deepEqual(accepted,[BATTLESHIP]);
    host.intent.facing='left';
    assert.ok(input('north','up'));
    assert.ok(input('north','up'));
    assert.equal(presentation.activeCast.skillId,GRENADE);
    assert.equal(presentation.activeCast.facing,'left');
    assert.deepEqual(accepted,[BATTLESHIP,GRENADE]);
    advancePresentation(presentation,{deltaMs:300});
    assert.ok(input('east'));
    assert.equal(presentation.activeBody.kind,'avatar');
    assert.equal(presentation.grenadeAt,undefined);
  }
});

test('Travel accepts a release delivered after a map tick, but drops stale holds on blur or a new scene',()=>{
  for (const mode of ['tick','blur','arrival']) {
    const {presentation,input,accepted}=controls();
    const grenade=grenadeReleaseInput();
    grenade.snapshot(presentation,['north'],1);
    input('north');
    advancePresentation(presentation,{deltaMs:400});
    grenade.snapshot(presentation,[],1);
    assert.equal(presentation.grenadeAt,undefined);
    advancePresentation(presentation,{deltaMs:20});
    if (mode==='blur') grenade.snapshot(presentation,[],1);
    grenade.event(presentation,{button:'north',action:'up'},mode==='arrival'?2:1);
    input('north','up');
    input('north','up');
    assert.deepEqual(accepted,mode==='tick'?[GRENADE]:[]);
  }
});

test('Travel keeps the ship on arrival but abandons a held grenade and rejects a sealed release',()=>{
  const {host,presentation,accepted,input}=controls();
  input('east');
  input('north');
  advancePresentation(presentation,{deltaMs:1600});
  const next=prepareBodyArrival(presentation,createBodyActionState(2));
  assert.equal(next.activeBody.morphId,'1932000');
  assert.equal(next.morphRemainingMs,null);
  assert.equal(next.grenadeAt,undefined);
  assert.equal(next.activeCast,null);
  host.combat={seal:true};
  input('north','up');
  assert.equal(presentation.grenadeAt,undefined);
  assert.deepEqual(accepted,[BATTLESHIP]);
});

test('Travel renders overlapping grenades at their world anchors and sounds each burst once even on empty ground',()=>{
  const anchor={id:GRENADE,worldX:32,worldY:26,facing:'right'};
  const feedback={contentPlan:{skills:{[GRENADE]:{effects:{ball:track,special:track}}}},
    grenades:[{...anchor,worldX:1,serial:3,elapsedMs:340}],
    bursts:[{...anchor,serial:1,elapsedMs:20},{...anchor,serial:2,elapsedMs:0}]};
  const tracks=grenadeTracks(feedback,7);
  assert.deepEqual(tracks.map(t=>[t.origin.worldX,t.timing['elapsed-ms']]),[[1,'40'],[32,'20'],[32,'0']]);
  assert.equal(new Set(tracks.map(t=>t.key)).size,3);
  const cues=[];
  collectSounds(cues,{cue:(...args)=>args},{mobs:[]},{},feedback);
  assert.deepEqual(cues,[['skill','player','hit'+GRENADE,2]]);
});
