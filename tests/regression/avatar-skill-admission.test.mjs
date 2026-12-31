import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { resolve } from 'node:path';
import { Handler } from '../../src/simulation/index.mjs';
import { GRENADE, GRENADE_LIMIT } from '../../src/simulation/skills/captain.mjs';
import { PALADIN } from '../../src/simulation/skills/paladin.mjs';
import { root, baselineCommit } from '../helpers/baseline-map-runtime.mjs';

import {createBodyActionState,prepareBodyArrival,advanceBodyAction,cancelCharge,cancelMagnet}
  from '../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';
import {FORM_BUTTONS} from '../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs';
import {drawAttackChance,createAttackRandomSequence}
  from '../../projects/world-travel/systems/adventure-map/combat/player/player-attack-random.mjs';

test('Dark Sight carries only remaining simulation time into a fresh World Travel scene', () => {
  const body = createBodyActionState(1);
  body.darkSightMs = 200000;
  body.activeCast = {body:{durationMs:100},elapsedMs:0};
  advanceBodyAction(body,{deltaMs:20});
  const arrival = prepareBodyArrival(body,createBodyActionState(2));
  assert.equal(arrival.darkSightMs,199980);
  assert.equal(arrival.activeCast,null);
  advanceBodyAction(arrival,{deltaMs:199960});
  assert.equal(arrival.darkSightMs,20);
  advanceBodyAction(arrival,{deltaMs:20});
  assert.equal(arrival.darkSightMs,0);
  assert.equal(body.darkSightMs,199980);
});

test('Assaulter stun accepts rolls below 80 and rejects biased uint32 tail values', () => {
  const first = drawAttackChance(createAttackRandomSequence([0xffffffff,79,80]),80);
  assert.equal(first.success,true);
  assert.equal(first.source.cursor,2);
  const second = drawAttackChance(first.source,80);
  assert.equal(second.success,false);
  assert.equal(second.source.cursor,3);
});

const sourcePath='projects/world-travel/systems/adventure-map/subsystem.mjs';
const original=execFileSync('git',['show',`${baselineCommit}:${sourcePath}`],{cwd:root,encoding:'utf8'});
const current=await readFile(resolve(root,sourcePath),'utf8');
const between=(text,a,b)=>{const start=text.indexOf(a),end=text.indexOf(b,start);assert.ok(start>=0&&end>start);return text.slice(start,end);};
const baselineCode=between(original,'            if (event?.action === "down" && event.repeat !== true && SKILL_BY_BUTTON[event.button]) {','            if (presentation.activeCast) return;');
// Include the live interruption helpers so the fixture cannot diverge from the host binding.
const hostCode=between(current,'    function cancelHeldMagnet()', '    function resetInput()')+
  between(current,'      const skillAdmissionHost=','      function attach(frame, resume)');
const productSource=await readFile(resolve(root,'projects/world-travel/systems/adventure-map/avatar/avatar-skill-admission.mjs'),'utf8');
const executionSource=await readFile(resolve(root,'projects/world-travel/systems/adventure-map/avatar/avatar-execution-writes.mjs'),'utf8');
const executionCode=executionSource.replace(/^import .*;\r?\n/gm,'').replaceAll('export function','function');
const productCode=productSource.replace(/^import .*;\r?\n/gm,'').replaceAll('export function','function');
const plain=value=>JSON.parse(JSON.stringify(value));

// Pin the original orchestration verbatim; controlled product ports expose order,
// input values and partial effects. Runtime/browser suites exercise real policies.
function world(reference,options={}) {
  const events=[];
  const state={closed:false,fatalCode:null,presentation:{activeBody:{key:'morph',kind:'morph'},activeCast:null},
    fieldState:{player:{locomotion:'stand',facing:'right'},portalTravel:null},skillPlan:{id:'skills'},
    activePlan:{mapEnvironment:{fieldLimit:42}},sceneGate:{ready:true},attackOwner:{state:{error:null,serial:0}},...options.state};
  const record=(name,...args)=>{events.push([name,...plain(args)]);if(options.fail===name)throw Error(name+' failed');};
  const deps={
    GRENADE, GRENADE_LIMIT,
    PALADIN,FORM_BUTTONS,cancelMagnet,cancelCharge,
    updateSkillStatus(){record('status');},
    SKILL_BY_BUTTON:{c:'5121003',x:'5121004',v:'5121005'},
    projectAvatarLocomotionAttrs:field=>({facing:field.player.facing}),
    admitSkill(presentation,input){
      // The old trace predates physical support. Check that new input by
      // identity against the live handler before comparing all original fields.
      const {movement,...legacy} = input;
      if (!reference) assert.equal(movement,handler.movement);
      record('admit',presentation,legacy);
      return {accepted:!options.reject,skillId:input.button};
    },
    applyAdmission(presentation,admission,plan,input){record('apply',admission,plan,input);presentation.activeCast={serial:1,skillId:admission.skillId};
      if(admission.skillId==='c'||options.changeBody)presentation.activeBody={key:'changed',kind:'avatar'};},
    admitPlayerAttack(owner,cast,input){record('legacyAttack',owner,cast,input);return {state:{error:null,serial:cast.serial}};},
    cancelPlayerAttackRuntime(owner){record('legacyCancel',owner);return {state:{error:null,serial:0}};},
  };
  const combat=options.legacy?null:{stun:options.stun??null,seal:options.seal??null,
    attack:state.attackOwner,close(){},
    admit(cast,input){record('attack',cast,input);this.attack={state:{error:null,serial:cast.serial}};return this.attack;},
    bodyChanged(){record('cancel');this.attack={state:{error:null,serial:0}};},
  };
  state.contactRuntime=combat??{bodyChanged(){record('contactBody');}};
  const ports={onWallClock(){record('clock');options.clock?.(state,combat);},publishPresentation(){record('publish',state.presentation,state.attackOwner);}};
  const handler=new Handler({avatarId:'avatar'}),map={installAvatarAccess(access){this.avatar=access;}};
  handler.combat=combat;
  if(!options.noMap){handler.maps={active:{map},prepare(){},close(){}};
    handler.prepareArrival(map,{worldX:0,worldY:0,velocityX:0,velocityY:0}).install();}
  const sandbox={...deps,...ports,sound:null,drops:undefined,lrss:handler,heldButtons:[],transition:{playable:options.playable??true}};
  for(const key of Object.keys(state))Object.defineProperty(sandbox,key,{get:()=>state[key],set:value=>{state[key]=value;},enumerable:true});
  const run=reference
    ? runInNewContext('(event)=>{'+baselineCode.replaceAll('return;','return true;')+'return false;}',sandbox)
    : runInNewContext(executionCode+'\n'+productCode+'\n'+hostCode+'\nadmitAvatarSkill',sandbox);
  return {state,events,handler,run(event){let consumed,error;try{consumed=run(event);}catch(e){error=e.message;}
    return plain({consumed,error,state,events,combatAttack:combat?.attack});}};
}

test('a blocked East release interrupts Pierce or Magnet without starting an attack', t => {
  for (const magnet of [false,true]) {
    const presentation = {revision:7,locomotionElapsedMs:120,
      activeCast:magnet ? {serial:1} : {serial:1,chargeMs:600},
      ...(magnet && {magnet:{serial:1,elapsedMs:600},enchant:'1211004'})};
    const probe = world(false,{playable:false,state:{presentation,skillPlan:{forms:{},enchant:magnet}}});
    t.after(() => probe.handler.close());
    const result = probe.run({action:'up',button:'east'});
    assert.equal(result.error,undefined);
    assert.equal(result.consumed,true);
    assert.deepEqual(result.state.presentation,{revision:8,locomotionElapsedMs:0,activeCast:null,
      ...(magnet && {magnet:null,enchant:'1211004'})});
    assert.deepEqual(result.events,magnet ? [['clock'],['status']] : [['clock']]);
  }
});

test('pinned skill admission matches controlled writes for rejection, cancellation and partial commit failures',async()=>{
  const cases={
    attack:{},transform:{event:{button:'c'}},attackChangesBody:{changeBody:true},legacyAttack:{legacy:true},legacyTransform:{legacy:true,event:{button:'c'}},
    noMapTransform:{noMap:true,legacy:true,event:{button:'c'},state:{attackOwner:null}},
    noMapRejected:{noMap:true,legacy:true,reject:true},
    noAttackOwner:{state:{attackOwner:null}},repeat:{event:{repeat:true}},release:{event:{action:'up'}},unknown:{event:{button:'q'}},
    closed:{state:{closed:true}},fatal:{state:{fatalCode:'failed'}},notReady:{state:{sceneGate:{ready:false}}},
    preparing:{state:{fieldState:{player:{locomotion:'stand'},portalTravel:{phase:'preparing'}}}},
    attackError:{state:{attackOwner:{state:{error:'failed'}}}},dispelled:{state:{attackOwner:{state:{},dispelledCast:true}}},
    stunnedAttack:{stun:{}},sealedAttack:{seal:{}},stunnedMorphExit:{stun:{},event:{button:'c'}},
    sealedMorphEntry:{seal:{},event:{button:'c'},state:{presentation:{activeBody:{key:'avatar',kind:'avatar'},activeCast:null}}},
    rejected:{reject:true},clockCloses:{clock:s=>{s.closed=true;}},clockChangesInputs:{clock:s=>{s.fieldState.player={locomotion:'jump',facing:'left'};}},
    clockMakesReady:{state:{sceneGate:{ready:false}},clock:s=>{s.sceneGate.ready=true;}},
    failedClock:{fail:'clock'},failedAdmission:{fail:'admit'},failedApply:{fail:'apply'},failedAttack:{fail:'attack'},
    failedCancel:{fail:'cancel',event:{button:'c'}},failedPublish:{fail:'publish'},legacyCancelFailure:{legacy:true,fail:'legacyCancel',event:{button:'c'}},
  };
  const rows=[];
  for(const [name,options] of Object.entries(cases)){
    const reference=world(true,structuredCloneOptions(options)),actual=world(false,structuredCloneOptions(options));
    const event={action:'down',repeat:false,button:'x',...options.event};
    const expected=reference.run(event),result=actual.run(event);
    assert.deepEqual(result,expected,name);
    if(name==='failedPublish')assert.equal(result.state.attackOwner.state.serial,1,'publication error must not roll back the original admitted attack');
    if(name==='failedAttack')assert.equal(result.state.presentation.activeCast.serial,1,'prior presentation write is retained');
    rows.push({name,traceSha256:createHash('sha256').update(JSON.stringify(result)).digest('hex'),events:result.events});
    reference.handler.close();actual.handler.close();
  }
  const out=resolve(root,'.work/lrss-actor-writes');await mkdir(out,{recursive:true});
  await writeFile(resolve(out,'admission-comparison.json'),JSON.stringify({status:'passed',baselineCommit,sourcePath,
    scope:'Pinned original control-event skill block versus extracted product policy and actual Subsystem binding, with controlled synchronous product ports; real policy coverage remains in runtime/browser suites.',
    sourceSha256:createHash('sha256').update(original).digest('hex'),workflowSha256:createHash('sha256').update(baselineCode).digest('hex'),rows},null,2)+'\n');
});
function structuredCloneOptions(options){return {...options,...(options.state&&{state:structuredClone(options.state)})};}
