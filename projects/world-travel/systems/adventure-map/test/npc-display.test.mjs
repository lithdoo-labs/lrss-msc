import assert from 'node:assert/strict';
import {recordTest} from '../../../test/record-test.mjs';
import { readFile } from 'node:fs/promises';
import { createNpcRuntime,advanceNpcRuntime,createNpcDisplayOwner,captureNpcSnapshot,restoreNpcSnapshot } from '../npc/npc-runtime-state.mjs';
import { npcFrameAt,validateNpcMapPlan } from '../npc/npc-plan.mjs';
import { createNpcVisualAllocator } from '../npc/npc-visual-identity.mjs';
import { buildNpcProjection,createNpcProjectionOwner } from '../npc/npc-projection.mjs';

const path=process.env.M87_NPC_PLANS;
const plans=path?JSON.parse(await readFile(path,'utf8')).map(validateNpcMapPlan):[];
const run = recordTest('M87_NPC_PLANS');
const plan=plans.find(p=>p.demo),demo=plan?.demo.placementId;
const advance=(s,ticks,batch=null)=>advanceNpcRuntime(plan,s,{ticks,batch,contextRevision:7});
const batch=(s,changes)=>({mapId:plan.mapId,expectedPlanStamp:plan.compatibilityStamp,expectedContextRevision:7,revision:s.displayRevision+1,changes});
const demoState=s=>s.placements.find(p=>p.placementId===demo);
const change=markerCandidates=>({placementId:demo,markerCandidates});
function bindingsFor(p,allocator=createNpcVisualAllocator(),epoch=1) {
  const scene=allocator.createScene(epoch),candidate=scene.prepareBindings(p.placements.filter(p=>!p.hidden).map(p=>p.placementId));
  scene.commitBindings(candidate);return {scene,bindings:scene.getBindings(),allocator};
}

run('all 122 real plans initialize and advance with bounded independent phases; hidden/empty maps have no active actors',()=>{
  let actors=0,empty=0;
  for(const p of plans) {
    const state=createNpcRuntime(p),before=JSON.stringify(state),next=advanceNpcRuntime(p,state,{ticks:97});
    assert.equal(JSON.stringify(state),before);assert.equal(next.placements.length,p.placements.filter(x=>!x.hidden).length);
    const {bindings}=bindingsFor(p);const projection=buildNpcProjection({plan:p,state:next,bindings,sceneEpoch:1,sequence:0});
    assert.equal(projection.descriptors.length,next.placements.length);
    actors+=next.placements.length;empty+=p.placements.length===0;
    assert.deepEqual(restoreNpcSnapshot(p,JSON.parse(JSON.stringify(captureNpcSnapshot(p,next)))).state,next);
  }
  assert.equal(actors,175);assert.equal(empty,76);
});

run('demo observes exact 6000/12000/18000/24000 boundaries and reset marker phase only on semantic change',()=>{
  const state=createNpcRuntime(plan);assert.equal(demoState(state).markerSemantic,'available');
  assert.equal(demoState(advance(state,299)).markerSemantic,'available');
  for(const [ticks,semantic] of [[300,'in-progress'],[600,'ready'],[900,'none'],[1200,'available']]) {
    const next=advance(state,ticks);assert.equal(demoState(next).markerSemantic,semantic);assert.equal(demoState(next).markerPhaseMs,0);
    assert.equal(next.demoPhaseMs,ticks*20%24000);
  }
});

run('source cumulative 150ms frames remain 1200ms loops; observations at 140/160ms select without per-frame rounding',()=>{
  const clip=plan.markerClips.available;
  assert.equal(clip.durationMs,1200);assert.equal(npcFrameAt(clip,149),0);assert.equal(npcFrameAt(clip,150),1);
  const s=createNpcRuntime(plan);
  assert.equal(npcFrameAt(clip,demoState(advance(s,7)).markerPhaseMs),0);
  assert.equal(npcFrameAt(clip,demoState(advance(s,8)).markerPhaseMs),1);
  assert.equal(demoState(advance(s,60)).markerPhaseMs,0);
  const missing=plans.flatMap(p=>p.templates).flatMap(t=>t.bodyClip.frames).find(f=>f.sourceDelay===null);
  assert.equal(missing.delayMs,180);assert.equal(missing.delayProvenance,'PRODUCT-DECISION:180');
});

run('batching actual ticks equals sequential ticks through demo and media wrap, with no wall-clock input',()=>{
  for(const p of [plan,plans.find(p=>p.templates.some(t=>t.screenPlan))]) {
    const initial=createNpcRuntime(p);let sequential=initial;
    for(let i=0;i<1250;i++)sequential=advanceNpcRuntime(p,sequential);
    assert.deepEqual(advanceNpcRuntime(p,initial,{ticks:1250}),sequential);
  }
  assert.deepEqual(advance(createNpcRuntime(plan),0),createNpcRuntime(plan));
  assert.throws(()=>advance(createNpcRuntime(plan),1.5));assert.throws(()=>advance(createNpcRuntime(plan),1501));
});

run('ready > available > in-progress, none override and clearing resume the current demo clock',()=>{
  let s=createNpcRuntime(plan);
  s=advance(s,1,batch(s,[change(['in-progress','available','ready'])]));assert.equal(demoState(s).markerSemantic,'ready');assert.equal(demoState(s).markerPhaseMs,0);
  s=advance(s,1,batch(s,[change(['available','in-progress'])]));assert.equal(demoState(s).markerSemantic,'available');assert.equal(demoState(s).markerPhaseMs,0);
  s=advance(s,1,batch(s,[change([])]));assert.equal(demoState(s).markerSemantic,'none');
  s=advance(s,600);assert.equal(s.demoPhaseMs,12060);assert.equal(demoState(s).markerSemantic,'none');
  s=advance(s,1,batch(s,[change('use-config')]));assert.equal(demoState(s).markerSemantic,'ready');assert.equal(s.demoPhaseMs,12080);
});

run('same-revision reordered changes/candidates are idempotent and same semantics do not replay',()=>{
  const s=createNpcRuntime(plan),other=s.placements.find(p=>p.placementId!==demo).placementId;
  const input=batch(s,[change(['available','ready']),{placementId:other,markerCandidates:['in-progress']}]);
  const first=advance(s,1,input),reordered={...input,changes:[input.changes[1],change(['ready','available'])]};
  const second=advance(first,1,reordered);
  assert.equal(second.displayRevision,1);assert.equal(demoState(second).markerPhaseMs,20);
  assert.throws(()=>advance(first,1,{...input,changes:[change([])]}));
  const third=advance(second,1,batch(second,[change(['ready'])]));assert.equal(third.displayRevision,2);assert.equal(demoState(third).markerPhaseMs,40);
  assert.deepEqual(third.placements.find(p=>p.placementId===other).markerOverride,['in-progress']);
});

run('invalid batches reject atomically: stale context/stamp/revision, duplicates, hidden, unknown fields or semantics',()=>{
  const s=createNpcRuntime(plan),good=batch(s,[change(['ready'])]),before=JSON.stringify(s);
  const bad=[{...good,expectedContextRevision:6},{...good,expectedPlanStamp:'sha256:'+'0'.repeat(64)},
    {...good,revision:0},{...good,revision:2},{...good,extra:true},{...good,changes:[]},
    {...good,changes:[change(['bogus'])]},{...good,changes:[change(['ready','ready'])]},
    {...good,changes:[change([]),change(['ready'])]}, {...good,changes:[{placementId:'npc:200000300:life:1',markerCandidates:['ready']}]},
    {...good,changes:[{...change([]),worldX:0}]}];
  for(const input of bad)assert.throws(()=>advance(s,1,input));
  assert.equal(JSON.stringify(s),before);assert.throws(()=>advance(s,0,good));
  const hp=plans.find(p=>p.placements.some(x=>x.hidden)),hidden=hp.placements.find(x=>x.hidden);
  assert.throws(()=>advanceNpcRuntime(hp,createNpcRuntime(hp),{batch:{mapId:hp.mapId,expectedPlanStamp:hp.compatibilityStamp,expectedContextRevision:0,
    revision:1,changes:[{placementId:hidden.placementId,markerCandidates:['ready']}]}}));
});

run('publication failure/cancel/stale candidates leave phases, revision and idempotence available for retry',()=>{
  const owner=createNpcDisplayOwner(plan,{contextRevision:7}),initial=owner.state,input=batch(initial,[change(['ready'])]);
  const c=owner.prepare({batch:input});
  assert.throws(()=>owner.commit(c,()=>{throw new Error('preflight failed');}));assert.equal(owner.state,initial);
  assert.throws(()=>owner.commit(c,()=>false));assert.equal(owner.state,initial);
  const retry=owner.prepare({batch:input});owner.commit(retry,()=>true);assert.equal(owner.state.displayRevision,1);
  assert.throws(()=>owner.commit(c,()=>true));
  const cancelled=owner.prepare();owner.cancel(cancelled);assert.throws(()=>owner.commit(cancelled,()=>true));
  const before=owner.state,outer=owner.prepare();
  assert.throws(()=>owner.commit(outer,()=>owner.commit(outer,()=>true)));assert.equal(owner.state,before);
  const restored=owner.snapshot();owner.close();assert.throws(()=>owner.prepare());assert.equal(restoreNpcSnapshot(plan,restored).kind,'hit');
});

run('snapshot round trip pauses exactly and rejects unknown version/stamp/config and invalid phase/override/schema',()=>{
  let s=advance(createNpcRuntime(plan),373);s=advance(s,1,batch(s,[change(['ready'])]));
  const snap=JSON.parse(JSON.stringify(captureNpcSnapshot(plan,s))),restored=restoreNpcSnapshot(plan,snap);
  assert.equal(restored.kind,'hit');assert.deepEqual(restored.state,s);assert.deepEqual(advance(restored.state,1),advance(s,1));
  const timing={fixedStepMs:20},owner=createNpcDisplayOwner(plan,{snapshot:snap,timing});
  timing.fixedStepMs=30;
  assert.deepEqual(owner.snapshot(),snap);
  assert.deepEqual(owner.prepare({ticks:8}),advance(s,8));owner.close();
  assert.throws(()=>createNpcDisplayOwner(plan,{snapshot:snap,timing}),/fixedStepMs/);
  assert.throws(()=>createNpcRuntime(plan,timing),/fixedStepMs/);
  for(const mutate of [x=>x.formatVersion=5,x=>x.planStamp='sha256:'+'0'.repeat(64),x=>x.policyStamp='sha256:'+'0'.repeat(64),
    x=>x.displayConfigStamp='sha256:'+'0'.repeat(64),x=>x.placements[0].bodyPhaseMs=-1,x=>x.placements[0].markerOverride=['invalid'],
    x=>x.placements.push(x.placements[0]),x=>x.placements[0].mediaPhaseMs=20,x=>x.demoPhaseMs=24000,x=>x.demoPhaseMs++,x=>x.visualKeys={}]) {
    const bad=structuredClone(snap);mutate(bad);const miss=restoreNpcSnapshot(plan,bad);assert.equal(miss.kind,'miss');assert.deepEqual(miss.state,createNpcRuntime(plan));
  }
  assert.ok(!JSON.stringify(snap).includes('sceneEpoch'));assert.ok(!JSON.stringify(snap).includes('bodyKey'));
});

run('stable world positions/flip and marker clip anchors survive phases; one closed visual-state covers all layers',()=>{
  const {bindings}=bindingsFor(plan),state=createNpcRuntime(plan);
  const first=buildNpcProjection({plan,state,bindings,sceneEpoch:1,sequence:0});
  const next=buildNpcProjection({plan,state:advance(state,8),bindings,sceneEpoch:1,sequence:1});
  for(let i=0;i<first.descriptors.length;i++) {
    const a=first.descriptors[i],b=next.descriptors[i],p=plan.placements.find(p=>p.placementId===a.placementId);
    assert.deepEqual(a.markerOffsets,b.markerOffsets);assert.equal(a.worldX,p.worldX);assert.equal(a.worldY,p.worldY);
    assert.equal(a.flipX,p.flipX);assert.deepEqual(a.data,b.data);assert.equal(a.presentation.bodyKey,a.binding.bodyKey);
    assert.ok(Buffer.byteLength(a.visualStateAttr)<=512);assert.ok(Buffer.byteLength(JSON.stringify(a.data))<=262144);
    assert.deepEqual(JSON.parse(b.visualStateAttr),b.visualState);
    assert.deepEqual(Object.keys(a.visualState),['sequence','bodyPhaseMs','bodyFrame','markerSemantic','markerPhaseMs','markerFrame','mediaPhaseMs','mediaFrame']);
  }
  assert.equal(first.descriptors.find(p=>p.placementId===demo).data.namePlan.demoSuffix,' · 状态演示');
});

run('visual scene/serial never recycle after retirement or cancellation; failed projection does not consume sequence',()=>{
  const allocator=createNpcVisualAllocator(),ids=[demo],scene=allocator.createScene(1),cancelled=scene.prepareBindings(ids);scene.cancelBindings(cancelled);
  const c=scene.prepareBindings(ids);assert.ok(c.bindings[demo].visualSerial>cancelled.bindings[demo].visualSerial);scene.commitBindings(c);
  const retained=scene.prepareBindings(ids);assert.equal(retained.bindings[demo],c.bindings[demo]);scene.commitBindings(retained);
  scene.commitBindings(scene.prepareBindings([]));const replacement=scene.prepareBindings(ids);assert.notEqual(replacement.bindings[demo].bodyKey,c.bindings[demo].bodyKey);
  scene.retire();assert.equal(scene.isCurrent(demo,c.bindings[demo]),false);assert.throws(()=>scene.commitBindings(replacement));
  assert.throws(()=>allocator.createScene(1));const newScene=allocator.createScene(2),fresh=newScene.prepareBindings(ids);assert.ok(fresh.bindings[demo].visualSerial>replacement.bindings[demo].visualSerial);
  const {bindings}=bindingsFor(plan),owner=createNpcProjectionOwner(),args={plan,state:createNpcRuntime(plan),bindings,sceneEpoch:1};
  const a=owner.prepare(args);owner.cancel(a);const b=owner.prepare(args);assert.equal(b.sequence,a.sequence);owner.commit(b);assert.throws(()=>owner.commit(a));
  assert.equal(owner.prepare(args).sequence,b.sequence+1);owner.close();assert.throws(()=>owner.prepare(args));
  assert.throws(()=>buildNpcProjection({...args,sceneEpoch:2,sequence:0}));
  const exhausted=createNpcVisualAllocator({lastVisualSerial:Number.MAX_SAFE_INTEGER});assert.throws(()=>exhausted.createScene(1).prepareBindings(ids));
  assert.throws(()=>createNpcProjectionOwner({lastSequence:Number.MAX_SAFE_INTEGER}).prepare(args));
});

run('all four TVs keep complete independent 19980ms media and static banner; no info/default or hidden body is projected',()=>{
  const ids=new Set();
  for(const p of plans.filter(p=>p.templates.some(t=>t.screenPlan))) {
    const s=advanceNpcRuntime(p,createNpcRuntime(p),{ticks:1000}),{bindings}=bindingsFor(p);
    const projection=buildNpcProjection({plan:p,state:s,bindings,sceneEpoch:1,sequence:0});
    for(const d of projection.descriptors.filter(d=>d.data.screenPlan)) {
      ids.add(d.data.templateId);assert.equal(d.visualState.mediaPhaseMs,20);assert.equal(d.data.screenPlan.media.frames.length,135);
      assert.equal(d.data.screenPlan.media.durationMs,19980);assert.equal(d.data.screenPlan.banner.delayMs,undefined);
      assert.equal(d.data.namePlan.sourceName,null);assert.equal(d.data.bodyClip.frames.some(f=>f.sourcePath.includes('/info/default')),false);
    }
  }
  assert.deepEqual([...ids].sort(),['9250023','9250024','9250046','9270004']);
});
