import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {Handler} from '../../src/simulation/orchestration/handler.mjs';
import {cancelMagnet} from '../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';
import {resumeFieldAttack} from '../../projects/world-travel/systems/adventure-map/combat/player/player-attack-runtime.mjs';
import {cancelCharge} from '../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';
import {root,baselineCommit} from '../helpers/baseline-map-runtime.mjs';
const path='projects/world-travel/systems/adventure-map/subsystem.mjs';
const original=execFileSync('git',['show',`${baselineCommit}:${path}`],{cwd:root,encoding:'utf8'});
const current=await readFile(resolve(root,path),'utf8');
const extract=s=>s.slice(s.indexOf('      const applySameMapPortalCommit ='),s.indexOf(s.includes('      const rebindHiddenPortals') ? '      const rebindHiddenPortals' : '      const applyCrossMapPortalCommit ='));
const source=await readFile(resolve(root,'projects/world-travel/systems/adventure-map/portal/logic/portal-execution-writes.mjs'),'utf8');
const moduleCode=source.replace(/^import .*;\r?\n/gm,'').replace('export function','function');
const plain=value=>JSON.parse(JSON.stringify(value));
class PublicationError extends Error {}
function run(reference,{legacy=false,fail,presentation={}}={}){
  const events=[],hit=(name,...args)=>{events.push([name,...plain(args)]);if(name===fail)throw name==='render'?new PublicationError('render'):Error(name);};
  const state={fieldState:{player:{worldX:1,worldY:2}},attackOwner:{id:'source',state:{}},eventSequence:0,
    cameraX:'0',cameraY:'0'};
  const ticket={playerEffects:[],state:{id:'incoming'},runtime:{id:'private'},attack:{feedback:{id:'feedback'}},ordinary:{id:'ordinary'}};
  const contact={context:{sceneEpoch:1},attack:{id:'next'},eventSequence:4,
    prepareTransition:input=>{hit('prepare',input);return ticket;},
    publishTransition(value,publish){hit('publish',value);publish();hit('source-install');}};
  const handler=new Handler({avatarId:'portal-probe'});let movement={worldX:1,worldY:2,velocityX:0,velocityY:0};
  const lrss={combat:legacy?null:contact,maps:{active:{runtime:{id:'source-map'}}},
    withAvatarWrites:(providers,work)=>handler.withAvatarWrites(providers,work),
    get movement(){return movement;},set movement(value){hit('movement',value);movement=value;}};
  const deps={presentation,cancelMagnet,closed:false,updateSkillStatus:()=>hit('refresh',presentation),sound:undefined,sceneRoots:(tree,binding)=>[{tree,binding}],transition:{data:null},lrss,contactRuntime:contact,nextCombatContext:c=>({...c,contextRevision:1}),sceneGate:{binding:{epoch:1}},portalIndex:{mapId:'source'},
    cancelPlayerAttackRuntime:(owner,options)=>{hit('cancel',owner,options);return {feedback:{id:'cancelled'},ticket:{runtime:{id:'cancel-draft'},
      assertCurrent(){hit('assert-cancel');},commit(){hit('install-cancel');}}};},
    // Exercise the same cancellation function for an idle cast and an actual charged East action.
    cancelCharge,
    resumeFieldAttack,
    // Match the host's default options when the legacy path omits the argument.
    stagePresentation(field,incoming,camera,feedback,runtime,ordinary,options={}){hit('stage',field,incoming,camera,feedback,runtime,ordinary??null,options);
      return {root:{id:'render'},publish(){assert.ok(!reference);hit('render');},commit(){hit('stage-install');}};},
    applyCrossMapPortalRenderReplace:(commit,domain,binding)=>{
      assert.ok(reference);assert.deepEqual(plain(commit),{renderRoot:{id:'render'}});
      assert.equal(domain,deps.domain);assert.equal(binding,deps.sceneGate.binding);hit('render');
    },PortalRenderPublicationError:PublicationError,
    domain:{replace:tree=>{
      assert.ok(reference);assert.deepEqual(plain(tree),{zIndex:0,roots:[{tree:{id:'render'},binding:{epoch:1}}]});hit('render');
    }},wrapSceneWithViewportFrame:(tree,binding)=>({tree,binding}),
    ordinaryProjection:{clear:()=>hit('clear-ordinary')},automaticPortalGate:{arrive:(...args)=>hit('arrive',...args)},decimalAttr:String};
  deps.portalExecutionWrites=runInNewContext(moduleCode+'\nportalExecutionWrites',deps);
  for(const key of Object.keys(state))Object.defineProperty(deps,key,{get:()=>state[key],set:value=>{hit('set:'+key,value);state[key]=value;},enumerable:true});
  const cancelHold=reference?'':current.slice(current.indexOf('    function cancelHeldMagnet()'),current.indexOf('    function resetInput()'));
  const apply=runInNewContext(cancelHold+extract(reference?original:current)+'\napplySameMapPortalCommit',deps);
  let error;
  try{apply({fieldState:{player:{worldX:20,worldY:30}},movementState:{worldX:20,worldY:30,velocityX:0,velocityY:0},camera:{cameraX:2,cameraY:3}});}catch(e){error={name:e.name,message:e.message};}
  handler.close();return plain({events,state,movement,error});
}
// The pinned legacy protocol installs the source first. Assert each protocol
// independently, including the exact prefix left behind at each failure.
function assertLegacyTrace(pinned, actual, fail) {
  const prefix=['prepare','cancel','stage','assert-cancel','publish','render'];
  const suffix=['install-cancel','set:attackOwner','set:fieldState','movement','arrive','set:cameraX','set:cameraY'];
  const check=(trace, installs, retryable)=>{
    const sequence=[...prefix,...installs,...suffix];
    const stop=fail===undefined ? sequence.length : sequence.indexOf(fail)+1;
    assert.ok(stop>0);
    assert.deepEqual(trace.events.map(([name])=>name),sequence.slice(0,stop));
    assert.deepEqual(trace.error,fail && !(retryable && fail==='render') ? {name:'Error',message:fail} : undefined);
    for (const name of installs) {
      if (sequence.indexOf(name)<stop) assert.deepEqual(trace.events[sequence.indexOf(name)],[name]);
    }
  };
  check(pinned,['source-install','stage-install'],false);
  check(actual,['stage-install','source-install'],true);
  assert.deepEqual(actual.state,pinned.state);
  assert.deepEqual(actual.movement,pinned.movement);
  // Both install events are argument-free. Compare all remaining payloads verbatim.
  const commands=trace=>trace.events.filter(([name])=>name!=='stage-install' && name!=='source-install');
  assert.deepEqual(commands(actual),commands(pinned));
}
test('a rejected same-map portal keeps Pierce and both Screw Punch variants charged, a successful portal cancels once',()=>{
  for (const legacy of [false,true]) for (const skillId of ['3221001','5101004','15101003']) {
    const presentation={activeCast:{skillId,chargeMs:600},locomotionElapsedMs:120,revision:4};
    assert.equal(run(false,{legacy,presentation,fail:'render'}).error,undefined);
    assert.equal(presentation.activeCast.chargeMs,600);
    assert.equal(presentation.revision,4);
    for (let attempt=0;attempt<2;attempt++) {
      assert.equal(run(false,{legacy,presentation}).error,undefined);
      assert.deepEqual(presentation,{activeCast:null,locomotionElapsedMs:0,revision:5,grenadeAt:undefined});
    }
  }
});

test('a rejected same-map portal preserves Captain charge until the teleport commits',()=>{
  for (const legacy of [false,true]) {
    const presentation={grenadeAt:0};
    run(false,{legacy,presentation,fail:'render'});
    assert.equal(presentation.grenadeAt,0);
    assert.equal(run(false,{legacy,presentation}).error,undefined);
    assert.equal(presentation.grenadeAt,undefined);
  }
});
test('pinned same-map cancellation and staged formal/legacy installation failure order',async()=>{
  const rows=[];
  for(const legacy of [false,true])for(const fail of [undefined,'prepare','stage','publish','render','stage-install','source-install','set:attackOwner','set:fieldState','movement','arrive','set:cameraX','set:cameraY',...(legacy?['cancel','assert-cancel','install-cancel']:['clear-ordinary','set:eventSequence'])]){
    const options={legacy,fail},expected=run(true,options),actual=run(false,options);
    if(legacy)assertLegacyTrace(expected,actual,fail);
    else assert.deepEqual(actual,expected,JSON.stringify(options));
    rows.push({legacy,fail:fail??null,traceSha256:createHash('sha256').update(JSON.stringify(actual)).digest('hex'),events:actual.events});
  }
  const out=resolve(root,'.work/lrss-execution');await mkdir(out,{recursive:true});
  await writeFile(resolve(out,'portal-cancellation-comparison.json'),JSON.stringify({status:'passed',baselineCommit,rows,
    scope:'Verbatim pinned and current same-map host code, actual product cancellation command adapter, controlled publication ports, legacy staging before source install and retryable render rejection.'},null,2)+'\n');
});
test('same-map portal cancels a held magnet once and preserves the permanent enchantment',()=>{
  const presentation={magnet:{elapsedMs:640},activeCast:{},revision:7,enchant:'1211004'};
  const {events,error}=run(false,{presentation});
  assert.equal(error,undefined);
  assert.deepEqual(presentation,{magnet:null,activeCast:null,grenadeAt:undefined,locomotionElapsedMs:0,revision:8,enchant:'1211004'});
  assert.deepEqual(events.filter(([name])=>name==='refresh'),[['refresh',plain(presentation)]]);
  assert.equal(events[0][0],'refresh');
});
