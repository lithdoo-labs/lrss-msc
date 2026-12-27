import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { PreparationLifetime, Handler } from '../../src/simulation/index.mjs';
import { root, baselineCommit } from '../helpers/baseline-map-runtime.mjs';
import { resolve } from 'node:path';

const sourcePath='projects/world-travel/systems/adventure-map/subsystem.mjs';
const original=execFileSync('git',['show',`${baselineCommit}:${sourcePath}`],{cwd:root,encoding:'utf8'});
const between=(text,a,b)=>text.slice(text.indexOf(a),text.indexOf(b,text.indexOf(a)));
const baselineCode=between(original,'      const cancelPortalPrepare =','      const applyCrossMapPortalCommit =')+
  between(original,'      const startCrossMapPortalPrepare =','      const tryPortalTravel =');
const currentSource=await readFile(resolve(root,'projects/world-travel/systems/adventure-map/portal/host/portal-preparation.mjs'),'utf8');
const currentCode=currentSource.replace(/^import .*;\r?\n/gm,'').replace('export function','function');
const plain=value=>JSON.parse(JSON.stringify(value));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
class PublicationError extends Error {}

// Only async I/O and publication ports are controlled here. The baseline workflow
// body is read verbatim from pinned Git, never copied into a refreshable fixture.
function world(reference, navigation = false) {
  const events=[],pending={content:[],resource:[],npc:[]},parent=new AbortController();
  let listeners=0;
  const signal={get aborted(){return parent.signal.aborted;},
    addEventListener(...args){listeners++;parent.signal.addEventListener(...args);},
    removeEventListener(...args){listeners--;parent.signal.removeEventListener(...args);}};
  const context={playerSessionToken:'session',sceneEpoch:1,contextRevision:0};
  const maps={active:{runtime:{instanceGeneration:1}},nextEpoch(){events.push('epoch');return 2;},
    async prepareSkillSeed(){events.push('seed');return {seed:7};}};
  const state={fieldState:{player:{worldX:0},portalTravel:{activeToken:0}},activePlan:{mapId:'source'},sceneEpoch:1,
    closed:false,fatalCode:null,scope:{},domain:{},movement:{worldX:0},combat:{context},maps};
  const defer=(kind,args)=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});
    pending[kind].push({args,resolve,reject});events.push(kind);return promise;};
  const deps={
    prepareCrossMapPortalCommit:args=>defer('content',args),
    skillHandoff:{prepare:(_scope,factory,signal)=>{factory('resource-token');return defer('resource',{signal});}},
    prepareNpcTarget:(_scope,_domain,_plan,epoch,signal)=>defer('npc',{epoch,signal}),
    idlePortalTravelAfterFailedPrepare:(field,code)=>({...field,portalTravel:{...field.portalTravel,phase:'idle',code}}),
    portalContentErrorCode:error=>error.code,
    planCrossMapPortalCommit:args=>{events.push(['plan',plain(args)]);return {target:args.targetPlan.mapId};},
    PortalRenderPublicationError:PublicationError,
  };
  const ports={
    ...(navigation && {
      transition: {begin: () => ({delay: Promise.resolve(true), finish: () => events.push('finish')})},
      travelFailed: () => events.push('travel-rejected'),
    }),
    viewportSize:()=>({width:800,height:600}),
    prepareResourceDomain:()=>events.push('resource-domain'),
    applySafely(work,code){try{work();}catch(error){events.push(['failure',code,error.message]);state.fatalCode=code;}},
    onWallClock(){events.push('clock');state.movement={worldX:99};},
    applyCrossMapPortalCommit(commit,seed,banish,resources){
      events.push(['publish',commit,seed,banish,Boolean(resources)]);
      if(state.rejectPublish)throw new PublicationError('reject render');
      state.activePlan={mapId:commit.target};
    },
  };
  let api;
  if(reference){
    const sandbox={...deps,...ports,AbortController,frame:{signal},bootstrap:{value:{mapId:'bootstrap'}},
      lrss:{get combat(){return state.combat;},get maps(){return state.maps;},get movement(){return state.movement;}},
      ADVENTURE_FAILURE_CODES:{portalSceneReplaceFailed:'replace-failed'}};
    for(const key of ['fieldState','activePlan','sceneEpoch','closed','fatalCode','scope','domain'])
      Object.defineProperty(sandbox,key,{get:()=>state[key],set:value=>{state[key]=value;},enumerable:true});
    api=runInNewContext('let portalPrepareGeneration=0,portalPrepareAbort=null;\n'+baselineCode+
      '\n({start:startCrossMapPortalPrepare,cancel:cancelPortalPrepare,get generation(){return portalPrepareGeneration;}})',sandbox);
  }else{
    const factory=new Function(...Object.keys(deps),currentCode+'\nreturn createPortalPreparation;')(...Object.values(deps));
    const lifetime=new PreparationLifetime(),host={...ports,lifetime,signal,bootstrapMapId:'bootstrap',viewport:ports.viewportSize};
    for(const key of Object.keys(state))Object.defineProperty(host,key,{get:()=>state[key],set:value=>{state[key]=value;},enumerable:true});
    api={start:factory(host,'replace-failed'),cancel:()=>lifetime.cancel(),get generation(){return lifetime.generation;}};
  }
  return {state,events,pending,parent,api,
    start(token=1){api.start({fieldState:{player:{worldX:token},portalTravel:{activeToken:token,phase:'preparing'}},travelToken:token,sourcePortal:navigation ? {name:'test',kind:'world-map'} : {name:'out'}});},
    content(index=0,{skills=true,npc=true,ok=true}={}){const row=pending.content[index],a=row.args;
      row.resolve({ok,code:ok?undefined:'missing',ticket:{targetPlan:{mapId:'target',mobPlan:{formatVersion:skills?5:4},...(npc?{npcPlan:{}}:{})},
        sourceMapId:a.sourcePlan.mapId,sourcePortal:a.sourcePortal,targetPortal:{name:'in'},prepareGeneration:a.prepareGeneration,sourceInstanceGeneration:a.sourceInstanceGeneration}});},
    resource(index=0){pending.resource[index].resolve({close:()=>events.push('resource-close')});},
    npc(index=0){pending.npc[index].resolve({close:()=>events.push('npc-close')});},
    snapshot(){return plain({state,events,generation:api.generation,listeners,signals:Object.fromEntries(Object.entries(pending).map(([k,rows])=>[k,rows.map(r=>r.args.signal.aborted)]))});},
  };
}

test('preparation lifetime preserves generations, parent abort linkage and older completion isolation',()=>{
  const lifetime=new PreparationLifetime(),parent=new AbortController();
  const old=lifetime.begin(parent.signal),next=lifetime.begin(parent.signal);
  assert.equal(old.signal.aborted,true);assert.equal(next.generation,2);
  old.finish();lifetime.cancel();assert.equal(next.signal.aborted,true);assert.equal(lifetime.generation,2);
  const latest=lifetime.begin(parent.signal);next.finish();parent.abort();assert.equal(latest.signal.aborted,true);latest.finish();
  const already=lifetime.begin(parent.signal);assert.equal(already.signal.aborted,false);already.finish();
  const detached=lifetime.begin(new AbortController().signal);detached.finish();lifetime.cancel();assert.equal(detached.signal.aborted,false);
  lifetime.close();assert.throws(()=>lifetime.begin(parent.signal),/closed/);
  const handler=new Handler({avatarId:'test'}),operation=handler.transfers.begin(new AbortController().signal);
  handler.close(0);assert.equal(operation.signal.aborted,true);operation.finish();
});

test('late NPC preparation cannot clear the newer transfer token or its preparing state',async()=>{
  const w=world(false);
  w.start();w.content();await flush();w.resource();await flush();
  w.start(2);w.npc();await flush();
  assert.deepEqual(w.state.fieldState.portalTravel,{activeToken:2,phase:'preparing'});
  w.content(1,{skills:false,npc:false});await flush();
  assert.equal(w.events.filter(e=>e[0]==='publish').length,1);
  assert.equal(w.snapshot().listeners,0);
});

test('pinned original async portal workflow matches extraction under success, late completion and rejection',async()=>{
  const cases={
    async success(w){w.start();w.content();await flush();w.resource();await flush();w.npc();await flush();},
    async noResources(w){w.start();w.content(0,{skills:false,npc:false});await flush();},
    async missing(w){w.start();w.content(0,{ok:false});await flush();},
    async replacement(w){w.start();w.content();await flush();w.start(2);w.resource();await flush();w.content(1);await flush();w.resource(1);await flush();w.npc();await flush();},
    async changedContext(w){w.start();w.content();await flush();w.state.combat.context.sceneEpoch++;w.resource();await flush();},
    async changedSource(w){w.start();w.content();await flush();w.resource();await flush();w.state.maps.active.runtime.instanceGeneration++;w.npc();await flush();},
    async changedToken(w){w.start();w.state.fieldState.portalTravel.activeToken++;w.content();await flush();},
    async rejectResources(w){w.start();w.content();await flush();w.pending.resource[0].reject(Error('resource failed'));await flush();},
    async rejectNpc(w){w.start();w.content();await flush();w.resource();await flush();w.pending.npc[0].resolve(null);await flush();},
    async rejectPublication(w){w.state.rejectPublish=true;await cases.success(w);},
    async contentCancelled(w){w.start();w.api.cancel();w.pending.content[0].reject(Object.assign(Error('cancelled'),{code:'CONTENT_CANCELLED'}));await flush();},
    async contentFailed(w){w.start();w.pending.content[0].reject(Error('load failed'));await flush();},
    async frameAbort(w){w.start();w.content();await flush();w.parent.abort();w.resource();await flush();},
    async closed(w){w.start();w.content();await flush();w.state.closed=true;w.api.cancel();w.resource();await flush();},
  };
  const rows=[];
  for(const [name,run] of Object.entries(cases)){
    const reference=world(true),current=world(false);await run(reference);await run(current);
    assert.deepEqual(current.snapshot(),reference.snapshot(),name);
    assert.equal(current.snapshot().listeners,0,name+' detaches parent listeners');
    rows.push({name,traceSha256:createHash('sha256').update(JSON.stringify(current.snapshot())).digest('hex'),events:current.events});
  }
  assert.ok(rows.find(r=>r.name==='success').events.some(e=>e[0]==='publish'));
  const out=resolve(root,'.work/lrss-portal-preparation');await mkdir(out,{recursive:true});
  await writeFile(resolve(out,'preparation-comparison.json'),JSON.stringify({status:'passed',baselineCommit,
    scope:'Verbatim pinned Subsystem async workflow versus extracted product workflow, with controlled I/O/publication ports; does not simulate gameplay or real resource readiness.',
    sourcePath,sourceSha256:createHash('sha256').update(original).digest('hex'),workflowSha256:createHash('sha256').update(baselineCode).digest('hex'),rows},null,2)+'\n');
});

for (const fault of ['skills', 'npc', 'publication', 'cancel']) {
  test('navigation releases resources and settles the transition after ' + fault, async () => {
    const h = world(false, true);
    h.start();
    await flush();
    h.content();
    await flush();
    if (fault === 'skills') h.pending.resource[0].reject(new Error('skill rejected'));
    else {
      h.resource();
      await flush();
      if (fault === 'cancel') h.parent.abort();
      if (fault === 'npc') h.pending.npc[0].resolve(null);
      else {
        h.state.rejectPublish = true;
        h.npc();
      }
    }
    await flush();
    assert.equal(h.state.activePlan.mapId, 'source');
    assert.equal(h.state.fatalCode, null);
    assert.equal(h.events.filter(e => e === 'travel-rejected').length, fault === 'cancel' ? 0 : 1);
    assert.equal(h.events.filter(e => e === 'finish').length, 1);
    if (fault !== 'skills') assert.equal(h.events.filter(e => e === 'resource-close').length, 1);
  });
}
