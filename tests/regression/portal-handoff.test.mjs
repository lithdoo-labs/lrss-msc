import {createSceneProjection} from '../../src/presentation/projection/scene-projection.mjs';
import {createFeedbackSlots} from '../../src/presentation/projection/feedback-slots.mjs';
import {createFieldView} from '../../src/presentation/projection/field-view.mjs';
import {Actor} from '../../src/simulation/actor/actor.mjs';
import {createDropField,enterDropField} from '../../src/simulation/drops/field-drops.mjs';
import {installBodyCarrier} from '../../projects/world-travel/systems/adventure-map/avatar/body-carrier.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { resolve } from 'node:path';
import { createActorWrites } from '../../src/simulation/actor/actor-writes.mjs';
import { actionDuration } from '../../src/simulation/execution/action-state.mjs';
import { prepareHandoff } from '../../src/simulation/orchestration/handoff.mjs';
import { root, baselineCommit } from '../helpers/baseline-map-runtime.mjs';

const path='projects/world-travel/systems/adventure-map/subsystem.mjs';
const original=execFileSync('git',['show',`${baselineCommit}:${path}`],{cwd:root,encoding:'utf8'});
// vm.Script has no import.meta. Apply the same optional timing flag as the WT release bundle.
const current=(await readFile(resolve(root,path),'utf8')).replaceAll('import.meta.wtFrameTiming','false');
const extract=s=>s.slice(s.indexOf('      const applyCrossMapPortalCommit ='),s.indexOf('      const startCrossMapPortalPrepare'));
const product=await readFile(resolve(root,'projects/world-travel/systems/adventure-map/portal/host/portal-handoff.mjs'),'utf8');
const executionSource=await readFile(resolve(root,'projects/world-travel/systems/adventure-map/portal/logic/portal-execution-writes.mjs'),'utf8');
const executionCode=executionSource.replace(/^import .*;\r?\n/gm,'').replace('export function','function');
const carryCode=(await readFile(resolve(root,'projects/world-travel/systems/adventure-map/portal/logic/portal-control-carry.mjs'),'utf8')).replace(/^import .*;\r?\n/gm,'').replace('export function','function');
const moduleCode=carryCode+'\n'+product.replace(/^import .*;\r?\n/gm,'').replace('export function','function');
const plain=value=>JSON.parse(JSON.stringify(value,(_key,v)=>v instanceof Map?[...v]:v));

// Evaluate the original final-commit body and current release callbacks.
// Controlled policy/renderer ports expose call and assignment order;
// real map/combat behavior is covered by the independent original runtime suite.
function run(reference,options={}) {
  const events=[],note=(name,...args)=>events.push([name,...plain(args)]);
  const hit=name=>{note(name);if(options.fail===name)throw Error(name);};
  const movement={worldX:1,worldY:2,velocityX:0,velocityY:0};
  const scene={key:'field:new',children:[{key:'player',data:{},attrs:{'stack-rank':'1'},children:[{key:'avatar:new',children:[]}]},
    {key:'portal',children:[],attrs:{'stack-rank':'2',visible:'false'},data:{phase:'sequence'}}]};
  const target={mapId:'target',mobPlan:{formatVersion:5,ordinaryContentStamp:'ordinary'},footholdCollisionPlan:{id:'foothold'},
    ropeCollisionPlan:{id:'rope'},movementConfig:{id:'movement'},portalLogicalIndex:{id:'portals'}};
  const field={player:{worldX:9,worldY:8,layer:3,zM:4,controllerFlag:true}};
  const commit={activePlan:target,fieldState:field,movementState:{...movement,worldX:9,worldY:8},renderRoot:scene,sceneEpoch:2,
    sceneRootKey:scene.key,camera:{cameraX:1,cameraY:2},projection:{id:'projection'}};
  const clear=name=>({clear:()=>hit(name)});
  const resource=name=>({id:name,close:()=>hit(name+':close')});
  const state={activePlan:{mapId:'source',mobPlan:{formatVersion:5}},ordinaryPlan:{compatibilityStamp:'ordinary'},
    presentation:{activeBody:{key:'morph:old'}},skillPlan:{},attackContent:{},eventSequence:7,heldButtons:['right'],
    fieldState:{player:{worldX:1}},sceneEpoch:1,skillResourceDomain:resource('old-resource'),
    ordinaryProjection:clear('ordinary-clear'),numberProjection:clear('numbers-clear'),attackProjection:clear('attack-clear'),
    sceneGate:{prepare(...args){hit('scene-prepare');return {args};},commit:binding=>note('scene-install',binding)},
    automaticPortalGate:{arrive:(...args)=>note('gate-arrive',...args)},
    attackOwner:{id:'old-attack'},contactVisuals:{id:'old-visuals'},avatarTemplate:{key:'old-avatar'}};
  const assigned=['projection','footholdCollisionPlan','ropeCollisionPlan','movementConfig','portalIndex','sceneRootKey',
    // The scene projection now owns child, rank and previous-attribute caches.
    'projectedViewportWidth','projectedViewportHeight','currentRankCapacity',
    'avatarNode','cameraX','cameraY','avatarAction','simAccumulatorMs','movementIntent'];
  assigned.forEach(key=>state[key]=null);
  const contact={id:'source-combat',context:{sceneEpoch:1,contextRevision:0},
    prepareTransition(input){hit('combat-prepare');return {state:{id:'incoming'},runtime:{id:'source-draft'},
      controls:{seal:null,stun:null,slow:{family:'slow'},applicationSequence:3},input};},
    publishTransition(_ticket,publish){hit('combat-publish');publish();hit('source-install');}};
  state.contactRuntime=contact;
  let active={runtime:{id:'old-map'},ranks:{capacity:4}},ownedMovement=movement,combat=options.legacy?null:contact;
  const targetMap={id:'target-map'};
  const maps={get active(){return active;},
    prepare(...args){hit('map-prepare');note('map-input',...args);return {next:{runtime:{id:'new-map'},map:targetMap},renderRoot:scene};},
    publish(candidate,publish){hit('map-publish');publish();hit('map-install');active={...candidate.next,ranks:{capacity:8}};}};
  let staleWrites=false;
  const lrss={actor:new Actor(),maps:options.noMap?null:maps,currentMap:null,
    prepareAvatarWrites:(map,providers)=>createActorWrites(map,providers,()=>{if(staleWrites)throw Error('stale execution authority');}),
    get combat(){return combat;},set combat(v){note('combat-owner',v);combat=v;},
    get movement(){return ownedMovement;},set movement(v){note('movement-install',v);ownedMovement=v;},
    prepareArrival(map,value){if(options.staleWrites)staleWrites=true;return {assertCurrent(){if(options.fail==='residency')throw Error('stale residency');},install(){lrss.movement=value;}};}};
  if(options.noMap)state.attackOwner=null;
  if(options.incompatible)target.mobPlan.formatVersion=4;
  const deps={Map,actionDuration,installBodyCarrier,performance:{now:()=>100},prepareHandoff,lrss,
    enterDropField,dropPlan:{},drops:{items:['old-map']},westPressed:true,northPressed:true,
    PLAYER_WORLD_ITEM_KEY:'player',PLAYER_AVATAR_KEY:'avatar',
    nextCombatContext:(c,e)=>({...c,sceneEpoch:e,contextRevision:c.contextRevision+1}),
    crossMapBodyRoot:(root,key,epoch)=>{note('body-root',key,epoch);return root;},
    prepareContactVisuals:()=>({avatar:{id:'visual'}}),createPresentationState:epoch=>({sceneEpoch:epoch}),
    contactBodySelection:()=>({hostAttrs:{},bodyAttrs:{}}),applyProjectionPatches:children=>children,
    projectControlFeedback:(...args)=>({args}),
    cancelPlayerAttackRuntime:()=>{hit('cancel-attack');return {ticket:{runtime:{id:'cancel-draft'},
      assertCurrent:()=>hit('attack-assert'),commit:()=>hit('attack-install')}};},
    createMapCombatRuntime:(_maps,runtime,input)=>{note('target-combat',runtime,input);return {id:'new-combat',attack:{id:'new-attack'}};},
    createPlayerAttackRuntime:()=>({id:'new-legacy-attack'}),
    authorityAfterCrossMapReplace:c=>({...c,footholdCollisionPlan:c.activePlan.footholdCollisionPlan,
      ropeCollisionPlan:c.activePlan.ropeCollisionPlan,movementConfig:c.activePlan.movementConfig,
      portalIndex:c.activePlan.portalLogicalIndex,activeRenderChildren:c.renderRoot.children}),
    decimalAttr:String,projectAvatarLocomotionAttrs:()=>({facing:'right',action:'stand','elapsed-ms':'0','frame-index':'0'}),
    movementIntentAfterPortal:(held,up)=>({held,up}),viewportSize:()=>options.noViewport?null:{width:800,height:600},
    skillImages:plan=>options.sameResources?[]:[plan.mapId],
    prepareResourceDomain:()=>{hit('resource-create');return resource('local-resource');},
    applyCrossMapPortalRenderReplace:(...args)=>{hit('render');note('render-input',...args);},domain:{id:'domain'},
  };
  deps.portalExecutionWrites=runInNewContext(executionCode+'\nportalExecutionWrites',deps);
  const sandbox={...deps,createSceneProjection,createFeedbackSlots,createFieldView,menu:null,transition:null,audioPlan:null,prepareAudio:()=>undefined};
  for(const key of Object.keys(state))Object.defineProperty(sandbox,key,{get:()=>state[key],set:value=>{note('set:'+key,value);state[key]=value;},enumerable:true});
  if(!reference)sandbox.preparePortalHandoff=runInNewContext(moduleCode+'\npreparePortalHandoff',deps);
  const apply=runInNewContext(extract(reference?original:current)+'\napplyCrossMapPortalCommit',sandbox);
  let error=null;
  try{apply(commit,{seed:3},options.banish?{clips:{affected:{frames:[{durationMs:40},{durationMs:80}]}}}:undefined,
    options.external?resource('external-resource'):undefined);}catch(e){error={name:e.name,message:e.message};}
  if (!reference && options.fail==='render') {
    assert.deepEqual(sandbox.drops.items,['old-map']);
    assert.equal(sandbox.westPressed,true);
  }
  if (!reference && !error) {
    assert.deepEqual(sandbox.drops,createDropField());
    assert.equal(sandbox.westPressed,false);
    assert.equal(sandbox.northPressed,false);
    assert.equal(sandbox.scene.get('player').children[0].key, 'avatar:new');
    assert.equal(sandbox.scene.root.key, scene.key);
    assert.equal(typeof sandbox.viewUpdates, 'function');
    const feedback=sandbox.prepareFeedback([{key:'hit'}],[{key:'hit'}]);
    assert.equal(feedback.nodes[0].key,'msc:feedback:'+commit.sceneEpoch+':0');
  }
  return plain({events,error,state,movement:ownedMovement,active,combat});
}

test('fixed baseline final handoff preserves publication, resources, combat and Avatar installation order',async()=>{
  const cases={formal:{},legacy:{legacy:true},noMap:{legacy:true,noMap:true},banish:{banish:true},
    externalResources:{external:true},sameResources:{sameResources:true},noViewport:{noViewport:true},
    incompatible:{incompatible:true},mapRejected:{fail:'map-prepare'},sceneRejected:{fail:'scene-prepare'},
    resourcesRejected:{fail:'resource-create'},combatRejected:{fail:'combat-publish'},
    renderRejected:{fail:'render'},externalRenderRejected:{external:true,fail:'render'},
    sourceInstallFailed:{fail:'source-install'},oldResourceCloseFailed:{fail:'old-resource:close'},
    legacyAttackRejected:{legacy:true,fail:'attack-assert'}};
  const rows=[];
  for(const [name,options] of Object.entries(cases)){
    const expected=run(true,options),actual=run(false,options);
    assert.deepEqual(actual,expected,name);
    if(name==='formal'){
      const order=actual.events.map(e=>e[0]);
      for(const [before,after] of [['render','map-install'],['map-install','source-install'],['source-install','old-resource:close'],
        ['old-resource:close','combat-owner'],['scene-install','movement-install'],['movement-install','gate-arrive']])
        assert.ok(order.indexOf(before)<order.indexOf(after),before+' before '+after);
    }
    if(name==='renderRejected')assert.equal(actual.movement.worldX,1);
    rows.push({name,traceSha256:createHash('sha256').update(JSON.stringify(actual)).digest('hex'),error:actual.error,
      order:actual.events.map(e=>e[0])});
  }
  const out=resolve(root,'.work/lrss-residency');await mkdir(out,{recursive:true});
  await writeFile(resolve(out,'handoff-comparison.json'),JSON.stringify({status:'passed',baselineCommit,
    scope:'Original and release-mode host final-commit bodies and current product handoff with controlled policy/publication ports. Real gameplay is covered separately.',
    sourcePath:path,sourceSha256:createHash('sha256').update(original).digest('hex'),
    workflowSha256:createHash('sha256').update(extract(original)).digest('hex'),rows},null,2)+'\n');
});

test('new residency guard rejects before publication and releases only locally prepared resources',()=>{
  for(const external of [false,true]){
    const result=run(false,{fail:'residency',external}),order=result.events.map(e=>e[0]);
    assert.equal(result.error.message,'stale residency');assert.equal(result.movement.worldX,1);
    assert.equal(order.includes('render'),false);assert.equal(order.includes('map-install'),false);
    assert.equal(order.includes('local-resource:close'),!external);
    assert.equal(order.includes('external-resource:close'),false);
  }
});


test('prepared departure rechecks write authority before publication without installing cancellation',()=>{
  for(const external of [false,true]){
    const result=run(false,{legacy:true,staleWrites:true,external}),order=result.events.map(e=>e[0]);
    assert.equal(result.error.message,'stale execution authority');
    assert.ok(order.includes('cancel-attack'));assert.equal(order.includes('attack-install'),false);
    assert.equal(order.includes('render'),false);assert.equal(order.includes('source-install'),false);
    assert.equal(order.includes('local-resource:close'),!external);assert.equal(order.includes('external-resource:close'),false);
    assert.equal(result.movement.worldX,1);
  }
});
