import {bindAvatarCatalog} from '../../../src/presentation/projection/avatar-catalog.mjs';
import {MsWorldItem} from '../../../src/presentation/components/ms-field/src/elements.mjs';
import {createSessionEventHarness, openContactGate} from './scene-presentation-harness.mjs';
import {PLAYER_WORLD_ITEM_KEY} from "../systems/adventure-map/avatar/avatar-locomotion.mjs";
import {contactContent,attackContentRecord} from "./contact-content-harness.mjs";
import {createContactRandom,drawContactAmount} from '../systems/adventure-map/combat/contact/contact-random.mjs';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {replayRenderOps} from './render-replay.mjs';
import {seekClipPresentation} from '../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
// Runtime contract tests for the Base → Adventure Map vertical slice
// (issue #62, T1–T3 of docs/implementation/
// 2026-11-06-base-adventure-map-actor-slice-draft.md §5).
//
// T1 — Base lifecycle: Frame params are forwarded verbatim, exactly ONE
//       Controls Producer RenderDomain exists while the child Frame is
//       active, and the producer is closed when the child completes, is
//       cancelled, fails, or throws. Base touches no other scope capability.
// T2 — Map actions: the REAL pinned createControlsConsumer +
//       createDirectionalControlsTracker drive the locomotion/facing mapping
//       (left/right walk + facing, up jump, down stand, release → stand with
//       facing kept, repeated states produce no extra updates) and the
//       Viewport-centered x/y projection on resize.
// T3 — Map failure/cancel: Content unavailability fails with a stable code,
//       Abort cancels, sync projection errors surface as
//       ADVENTURE_INPUT_PROJECTION_FAILED / ADVENTURE_VIEWPORT_PROJECTION_FAILED,
//       init errors map to ADVENTURE_MAP_INIT_FAILED — and every path releases
//       consumer, the Viewport subscription, and the RenderDomain.
//
// The subsystem sources are imported directly (they resolve their pinned
// framework deps through the root workspace); the Controls consumer and the
// directional tracker are the REAL pinned implementations — this file never
// re-implements the held-key state machine.

import assert from "node:assert/strict";
import { COVER_MS } from "../../../src/presentation/components/ms-viewport/src/scene-presentation-contract.mjs";
import { TickDriver } from "../../../src/simulation/map/tick-driver.mjs";
import { Handler } from "../../../src/simulation/index.mjs";
import { npcFrameAt } from "../systems/adventure-map/npc/npc-plan.mjs";
import test from "node:test";

import baseSubsystem from "../systems/base/subsystem.mjs";
import mapSubsystem from "../systems/adventure-map/subsystem.mjs";
import {
  FIELD_PLAN_KEY,
  FIELD_PLAN_NAMESPACE,
} from "../systems/adventure-map/map/field-plan-model.mjs";
import { FIELD_SCENE_ROOT_KEY } from "../systems/adventure-map/presentation/field/field-scene-runtime.mjs";
import { buildCanonicalAdventureFieldPlanContent } from "../scripts/pwa/read-adventure-field-plan.mjs";
import { sourceGameRoot } from "../scripts/source-build/test-support.mjs";
import { fieldPlanContentKey,fieldPlanRecordKeyForMap } from "../systems/adventure-map/map/field-plan-keys.mjs";
import { fileURLToPath } from "node:url";

const repoRootPath = fileURLToPath(new URL("../", import.meta.url));

const canonicalFieldPlan = (await buildCanonicalAdventureFieldPlanContent({ gameRoot: repoRootPath })).plan;
const canonicalTargetFieldPlan = (await buildCanonicalAdventureFieldPlanContent({
  gameRoot: repoRootPath,
  mapId: "222000001",
})).plan;


function controlledBusinessClock(t) {
  let now=0,serial=0;const callbacks=new Map();
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setInterval',(callback,ms)=>{assert.equal(ms,4);callbacks.set(++serial,callback);return serial;});
  t.mock.method(globalThis,'clearInterval',id=>callbacks.delete(id));
  // The status-effect fixtures need to isolate one monster release while other
  // actors keep moving. Restrict only combat admission for the selected timer.
  // Never emit scene loading to do that: real loading must stop the entire clock.
  const suppressed = new Set(), timers = new Map();
  const prepare = TickDriver.prototype.prepareTicks;
  function runWithoutIncoming(callback) {
    const mock = t.mock.method(TickDriver.prototype, 'prepareTicks', function(count, step, ...rest) {
      const withoutIncoming = (...args) => ({ ...step(...args), ready: false, ordinaryPrepared: false });
      return prepare.call(this, count, withoutIncoming, ...rest);
    });
    try { callback(); }
    finally { mock.mock.restore(); mock.mock.resetCalls(); }
  }
  return {
    get timers() { return callbacks.size; },
    // One wake at full black. M8.4 separately covers ticks during the fade.
    cover() { this.advance(COVER_MS, COVER_MS); },
    controlMobAdmission(h) {
      openContactGate(h);
      if (!timers.has(h)) {
        const claimed = new Set(timers.values());
        const fresh = [...callbacks.values()].filter(callback => !claimed.has(callback));
        assert.equal(fresh.length, 1, 'bind exactly one new map timer');
        timers.set(h, fresh[0]);
      }
      const callback = timers.get(h);
      const suspend = () => suppressed.add(callback);
      suspend.ready = () => suppressed.delete(callback);
      suspend.ready();
      return suspend;
    },
    advance(ms, batch = 20) {
      for (let rest = ms; rest > 0;) {
        const delta = Math.min(rest, batch);
        now += delta;
        rest -= delta;
        for (const callback of callbacks.values()) {
          if (suppressed.has(callback)) runWithoutIncoming(callback);
          else callback();
        }
      }
    },
  };
}

function currentField(h) {
  return h.domain().state.roots[0].children[0];
}
// A feedback host survives retirement and can be rebound to another event.
function visibleNumbers(root, glyph) {
  const nodes=root.children.filter(n=>n.tag==='ms-damage-number' && n.attrs.visible!=='false' &&
    n.data.glyphs[0].resource.key.includes(glyph));
  const ids=nodes.map(n=>n.data.presentation.eventId);
  assert.ok(ids.every(Boolean));
  assert.equal(new Set(ids).size,nodes.length,'one visible number per event');
  return nodes;
}
const outgoingNumbers = root => visibleNumbers(root,'NoRed');
const incomingNumbers = root => visibleNumbers(root,'NoViolet');
function targetEffects(root) {
  const effects=root.children.filter(n=>n.tag==='ms-effect' && n.attrs.visible!=='false' &&
    n.data.presentation.effectKey.startsWith('attack:'));
  assert.equal(new Set(effects.map(n=>n.data.presentation.effectKey)).size,effects.length);
  return effects;
}
const playerX = root => Number(root.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).attrs['world-x']);
const playerMoves = ops => ops.filter(op=>op.key===PLAYER_WORLD_ITEM_KEY && op.attrs?.set?.['world-x']!==undefined)
  .map(op=>Number(op.attrs.set['world-x']));

// Reject just the arrival publication. Nothing may reach the receiver until retry.
function rejectArrival(domain, method, destinationX) {
  const publish=domain[method], rejected=[];
  domain[method]=value=>{
    if (!playerMoves(value.ops ?? value.nodes).includes(destinationX)) return publish(value);
    rejected.push(value);
    throw Error('controlled same-map publication rejection');
  };
  return {rejected, restore(){domain[method]=publish;}};
}
// Observe the real owner through the test's scoped call history. The render
// receiver can retain an older sample even as the accepted clock advances.
function observeHandler(t) {
  const arrival=t.mock.method(Handler.prototype,'prepareArrival');
  return ()=>arrival.mock.calls.at(-1).this;
}

function sourceSnapshot(h, owner) {
  const frame=mapFrameSnapshot(h.frame);
  assert.ok(frame);
  return {frame, map:structuredClone({time:owner.map.simulationTimeMs, mobs:owner.map.mobs})};
}

function assertEffectSample(node, ageMs, timeline=node.data.clip, retainedMs) {
  const clip=node.data.clip, sample=Number(node.attrs['elapsed-ms']);
  assert.equal(node.tag,'ms-effect');
  assert.equal(node.attrs.visible,'true');
  assert.ok(!clip.particles && Number.isSafeInteger(sample) && sample>=0);
  if (retainedMs===undefined) assert.ok(sample<=ageMs);
  else assert.equal(sample,retainedMs);
  const {frameIndex,elapsedWithinFrame}=seekClipPresentation(clip,ageMs);
  assert.equal(Number(node.attrs['frame-index']),frameIndex,node.key);
  assert.equal(seekClipPresentation(clip,sample).frameIndex,frameIndex,node.key);
  const frame=timeline.frames[frameIndex], alpha=frame.alpha;
  const opacity=alpha?Math.floor(alpha.a0+(alpha.a1-alpha.a0)*elapsedWithinFrame/frame.durationMs):255;
  assert.equal(Number(node.attrs.opacity ?? 255),opacity,node.key);
}

// Only substitute a verified clock for the particular sampled sprites. Every
// other attribute (including continuous damage number ages) still compares exactly.
function withEffectAges(root, records) {
  const ages=new Map(records.map(r=>[r.key,r]));
  assert.equal(ages.size,records.length);
  const children=root.children.map(node=>{
    const key=node.data?.presentation?.effectKey, record=ages.get(key);
    if (!record) return node;
    assertEffectSample(node,record.ageMs,record.clip,record.retainedMs);
    ages.delete(key);
    return {...node,attrs:{...node.attrs,'elapsed-ms':String(record.ageMs)}};
  });
  assert.equal(ages.size,0,'all logical effects have a visible host');
  return {...root,children};
}

const firstMob = root => root.children.find(n=>n.children?.[0]?.tag==='ms-mob' && Number(n.attrs['world-x'])>=-712 && Number(n.attrs['world-x'])<=-668);
function contactMissSeed(t, skillSeed, seed=0) {
  while(drawContactAmount(createContactRandom({id:'probe',seed})).amount!==0)seed++;
  t.mock.method(globalThis.crypto,'getRandomValues',array=>{
    array[0]=array.length===1 ? skillSeed ?? seed : seed;
    if(array.length>1)array[1]=7;
    return array;
  });
}

test('M8.4 formal clock: loading blocks casts and freezes accepted X until retry, then kills and retires',async t=>{
  // Keep the same target across all three casts even after knockback changes its distance.
  const plan=await stationaryContactPlan({singleTarget:true}),clock=controlledBusinessClock(t);contactMissSeed(t);
  plan.fieldState.player.worldX=-780;
  const h=startMapFrame({content:createContentHarness({fieldPlan:plan})});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M84 scene');assert.equal(clock.timers,1);
  const initial=currentField(h);
  pressDirection(h,'west',[]);pressDirection(h,'east',[]);
  clock.advance(540);
  assert.deepEqual(currentField(h),initial,'the first scene is held until ready');
  const gate=openContactGate(h);
  pressDirection(h,'west',[]);pressDirection(h,'east',[]);
  const casting=currentField(h);
  assert.equal(casting.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).children[0].attrs.action,'demolition');
  gate();clock.advance(540);
  assert.deepEqual(currentField(h),casting,'loading pauses accepted casts');
  gate.ready();
  clock.advance(520);assert.equal(outgoingNumbers(currentField(h)).length,0);
  clock.advance(20);let root=currentField(h);assert.equal(outgoingNumbers(root).length,1);
  assert.equal(outgoingNumbers(root)[0].attrs['elapsed-ms'],'0');assert.equal(firstMob(root).children[0].attrs.action,'hit1');
  assert.equal(firstMob(root).children[0].attrs['elapsed-ms'],'0');assert.equal(targetEffects(root).length,2);
  const targetKey=firstMob(root).key, target=root=>root.children.find(n=>n.key===targetKey);
  gate();gate.error();clock.advance(180);
  assert.deepEqual(currentField(h),root,'error preserves the first number and the cast clock');
  gate();gate.ready();clock.advance(160);
  assert.equal(outgoingNumbers(currentField(h)).length,1,'retry does not catch up paused ticks');
  clock.advance(20);assert.equal(outgoingNumbers(currentField(h)).length,2);
  clock.advance(180);root=currentField(h);
  assert.equal(outgoingNumbers(root).length,3);assert.equal(target(root).children[0].attrs.action,'hit1');
  assert.equal(targetEffects(root).length,2,'three damage lines do not kill');
  assert.equal(incomingNumbers(root).length,0,'X empty body keeps its existing contact exclusion');
  const deadKey=target(root).key;
  clock.advance(900,160);assert.equal(target(currentField(h)).children[0].attrs.action,'hit1');
  clock.advance(2220,160);
  for(let cast=2;cast<=3;cast++) {
    pressDirection(h,'east',[]);
    clock.advance(1780,160);assert.notEqual(target(currentField(h)).children[0].attrs.action,'die1');
    clock.advance(20);root=currentField(h);
    assert.equal(target(root).children[0].attrs.action,cast===3?'die1':'hit1');
    if(cast===3) {assert.equal(targetEffects(root).length,0);assert.equal(target(root).children[0].attrs['elapsed-ms'],'0');}
    else clock.advance(2220,160);
  }
  clock.advance(2000,160);root=currentField(h);
  assert.equal(root.children.some(n=>n.key===deadKey),false);assert.equal(outgoingNumbers(root).length,0);
  assert.equal(h.domain().closed,false);assert.equal(clock.timers,1);
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});assert.equal(clock.timers,0);
});

test('M8.4 formal clock: nonlethal attack and contact share ordered IDs, Morph cancellation keeps the number',async t=>{
  const plan=await stationaryContactPlan(),clock=controlledBusinessClock(t);contactMissSeed(t);
  plan.fieldState.player.worldX=-699;
  const h=startMapFrame({content:createContentHarness({fieldPlan:plan})});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M84 scene');openContactGate(h);
  pressDirection(h,'west',[]);pressDirection(h,'north',[]);clock.advance(260);clock.advance(20);
  let root=currentField(h);if(h.domain().closed)assert.fail(JSON.stringify(await h.outcome));
  assert.equal(outgoingNumbers(root).length,3);assert.equal(incomingNumbers(root).length,1);
  assert.equal(outgoingNumbers(root)[0].data.presentation.eventId,'0:1');
  assert.equal(incomingNumbers(root)[0].data.presentation.eventId,'0:4');
  assert.equal(outgoingNumbers(root)[0].attrs['elapsed-ms'],'0');
  clock.advance(740);pressDirection(h,'west',[]);root=currentField(h);
  assert.equal(root.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).children[0].tag,'ms-avatar');
  assert.equal(targetEffects(root).length,0);assert.equal(outgoingNumbers(root).length,3);
  clock.advance(500);assert.equal(outgoingNumbers(currentField(h)).length,0);
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
});

test('M8.4 formal clock: the third V hit kills an overlapping contact candidate before incoming settlement',async t=>{
  const plan=await stationaryContactPlan();plan.fieldState.player.worldX=-699;
  const clock=controlledBusinessClock(t);contactMissSeed(t,undefined,26415); // Two misses, with no knockback between casts.
  const h=startMapFrame({content:createContentHarness({fieldPlan:plan})});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M84 scene');openContactGate(h);pressDirection(h,'west',[]);
  for(let cast=0;cast<3;cast++) {
    pressDirection(h,'north',[]);
    clock.advance(260);clock.advance(20);
    const root=currentField(h);assert.equal(firstMob(root).children[0].attrs.action,cast===2?'die1':'hit1');
    assert.equal(incomingNumbers(root).length,cast===2?0:1,'only the lethal strike preempts contact');
    if(cast<2)clock.advance(1220,160);
  }
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
});

test('M8.4 formal clock: same-map busy rejection preserves feedback; successful publication clears it without rebuilding mobs',async t=>{
  const plan=await stationaryContactPlan();plan.fieldState.player.worldX=-699;
  contactMissSeed(t);
  const clock=controlledBusinessClock(t),h=startMapFrame({content:createContentHarness({fieldPlan:plan})});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M84 scene');openContactGate(h);pressDirection(h,'west',[]);pressDirection(h,'north',[]);
  clock.advance(280);const before=currentField(h),mobKeys=before.children.filter(n=>n.children?.[0]?.tag==='ms-mob').map(n=>n.key);
  assert.equal(outgoingNumbers(before).length,3);pressDirection(h,'up',[]);
  assert.deepEqual(outgoingNumbers(currentField(h)),outgoingNumbers(before));assert.equal(targetEffects(currentField(h)).length,6);
  clock.advance(720,160);pressDirection(h,'up',[]);const after=currentField(h);
  assert.equal(outgoingNumbers(after).length,0);assert.equal(targetEffects(after).length,0);
  assert.equal(after.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).attrs['world-x'],'-680');
  assert.deepEqual(after.children.filter(n=>n.children?.[0]?.tag==='ms-mob').map(n=>n.key),mobKeys);
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
});

test('M8.4 formal clock: failed same-map publication retains the last published outgoing number and source scene',async t=>{
  const handler=observeHandler(t);
  const plan=await stationaryContactPlan();plan.fieldState.player.worldX=-699;
  contactMissSeed(t);
  const clock=controlledBusinessClock(t),h=startMapFrame({content:createContentHarness({fieldPlan:plan})});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M84 scene');openContactGate(h);pressDirection(h,'west',[]);pressDirection(h,'north',[]);
  clock.advance(1000,160);const before=currentField(h);assert.equal(outgoingNumbers(before).length,3);
  const owner=handler(), source=sourceSnapshot(h,owner);
  const failure=rejectArrival(h.domain(),'update',-680);
  pressDirection(h,'up',[]);
  assert.equal(failure.rejected.length,1);
  assert.equal(h.domain().closed,false);assert.deepEqual(currentField(h),before);
  assert.deepEqual(sourceSnapshot(h,owner),source);
  failure.restore();pressDirection(h,'up',[]);
  assert.deepEqual(h.domain().updates.at(-1),failure.rejected[0]);
  assert.equal(playerX(currentField(h)),-680);
  assert.equal(outgoingNumbers(currentField(h)).length,0);
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
});

test('M8.4 formal clock: 16 business ticks in two capped drains equal sixteen single-tick drains',async t=>{
  const plan=await stationaryContactPlan();plan.fieldState.player.worldX=-780;
  const handler=observeHandler(t),clock=controlledBusinessClock(t),roots=[];contactMissSeed(t);
  for(const batch of [20,160]) {
    const h=startMapFrame({content:createContentHarness({fieldPlan:plan})});t.after(()=>h.frame.abort());
    await waitFor(()=>h.domain(),'M84 scene');openContactGate(h);pressDirection(h,'west',[]);pressDirection(h,'east',[]);
    clock.advance(500);clock.advance(320,batch);
    assert.equal(handler().map.simulationTimeMs,820);
    const root=currentField(h), numbers=outgoingNumbers(root);
    assert.equal(numbers.length,2);
    const marker=targetEffects(root).find(n=>n.data.clip.playback.mode==='loop');
    // Each hit refreshes this target's marker, while the hit clip continues.
    const ages=numbers.map(n=>Number(n.attrs['elapsed-ms']));
    assert.deepEqual(ages,[280,100]);
    // At 660 ms the first drain sampled frame 1. The second hit at 720 ms
    // restarts the clock but selects that same frame again at 820 ms.
    const key=marker.data.presentation.effectKey;
    const markerAge=()=>mapFrameSnapshot(h.frame).markers.find(m=>m.key===key).ageMs;
    assert.equal(markerAge(),100);
    roots.push(withEffectAges(root,[{key,ageMs:markerAge(),retainedMs:batch===160 ? 120 : 100}]));
    for (const age of [120,140,160,0,20,40,60,80,100]) {
      clock.advance(20);
      assert.equal(markerAge(),age);
      const visible=targetEffects(currentField(h)).find(n=>n.data.presentation.effectKey===key);
      assertEffectSample(visible,age);
    }
    h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
  }
  assert.deepEqual(roots[0],roots[1]);
});

test('M8.4 formal Portal: preparation preserves the advancing source; commit caches its latest hit/count/RNG and return has fresh keys',async t=>{
  const a=await stationaryContactPlan(),[,b]=await mobTravelPlans();a.fieldState.player.worldX=-780;contactMissSeed(t);
  a.portalLogicalIndex={formatVersion:1,mapId:a.mapId,entries:[{sourceOrder:0,name:'test',type:3,x:-780,y:-255,
    targetMap:Number(b.mapId),targetName:'test',enabled:true}]};
  b.portalLogicalIndex.entries[0].targetMap=Number(a.mapId);
  let releaseTarget;const content=createContentHarness({fieldPlan:a,targetFieldPlan:b}),record=content.record,group=content.group;
  content.record=async (...args)=>args[2]===fieldPlanContentKey(b.mapId)
    ? new Promise(resolve=>{releaseTarget=()=>resolve({value:b});})
    : args[2]===fieldPlanContentKey(a.mapId)?{value:a}:record(...args);
  content.group=async (...args)=>{const r=await group(...args);return args[1]==='group.skill.Level'
    ?{rows:r.rows.map(row=>({...row,properties:{...row.properties,time:0.74}}))}:r;};
  const clock=controlledBusinessClock(t),h=startMapFrame({content});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M84 scene');openContactGate(h);pressDirection(h,'west',[]);pressDirection(h,'east',[]);
  clock.advance(740,160);assert.equal(outgoingNumbers(currentField(h)).length,2);
  const original=firstMob(currentField(h));pressDirection(h,'up',[]);
  clock.advance(160);
  assert.equal(releaseTarget,undefined,'no target read before full black');
  pressDirection(h,'west',[]);pressDirection(h,'east',[]);
  assert.equal(currentField(h).children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).children[0].attrs.action,'stand1','preparing drops new attack');
  clock.advance(20);
  await waitFor(()=>releaseTarget,'deferred target');
  const source=currentField(h),sourceMob=firstMob(source);
  clock.advance(600);
  assert.deepEqual(currentField(h),source,'source freezes at full black');
  assert.equal(source.data.mapId,a.mapId);assert.equal(outgoingNumbers(source).length,2);
  assert.equal(sourceMob.children[0].attrs['elapsed-ms'],'180');
  releaseTarget();await waitFor(()=>currentField(h).data.mapId===b.mapId,'cross-map publication');
  assert.equal(outgoingNumbers(currentField(h)).length,0);assert.equal(targetEffects(currentField(h)).length,0);
  openContactGate(h);pressDirection(h,'up',[]);clock.advance(180);await waitFor(()=>currentField(h).data.mapId===a.mapId,'cached return');
  const returned=firstMob(currentField(h));
  const returnedTarget=()=>currentField(h).children.find(n=>n.key===returned.key);assert.notEqual(returned.key,original.key);
  assert.equal(returned.children[0].attrs.action,'hit1');assert.equal(returned.children[0].attrs['elapsed-ms'],'180');
  assert.equal(returned.attrs['world-x'],sourceMob.attrs['world-x']);
  assert.equal(outgoingNumbers(currentField(h)).length,0);
  openContactGate(h);pressDirection(h,'west',[]);pressDirection(h,'east',[]);clock.advance(540,160);
  assert.equal(returnedTarget().children[0].attrs.action,'hit1','two damage nodes in the cancelled source cast count as one skill');
  assert.equal(outgoingNumbers(currentField(h)).length,1);
  const returnedNumber=outgoingNumbers(currentField(h))[0];
  assert.equal(returnedNumber.data.presentation.eventId,'2:3','the shared sequence is not reset by map travel');
  assert.equal(returnedNumber.data.glyphs.map(g=>g.resource.key.split('/').at(-1)).join(''),'131','the cached RNG resumes at its third draw');
  clock.advance(200,160);assert.equal(returnedTarget().children[0].attrs.action,'hit1');
  clock.advance(3280,160);pressDirection(h,'west',[]);pressDirection(h,'east',[]);clock.advance(720,160);
  assert.notEqual(returnedTarget().children[0].attrs.action,'die1');
  clock.advance(20);assert.equal(returnedTarget().children[0].attrs.action,'die1','third positive cast settles on Morph cancellation');
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
});

test('M8.4 formal Portal: failed target preparation keeps source damage and numbers; abort ignores a late successful target',async t=>{
  const a=await stationaryContactPlan(),[,b]=await mobTravelPlans();a.fieldState.player.worldX=-699;
  a.portalLogicalIndex={formatVersion:1,mapId:a.mapId,entries:[{sourceOrder:0,name:'test',type:3,x:-699,y:-255,
    targetMap:Number(b.mapId),targetName:'test',enabled:true}]};
  contactMissSeed(t);
  let finish;const content=createContentHarness({fieldPlan:a}),record=content.record;
  content.record=async (...args)=>args[2]===fieldPlanContentKey(b.mapId)?new Promise(resolve=>{finish=resolve;}):record(...args);
  const clock=controlledBusinessClock(t),h=startMapFrame({content});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M84 scene');openContactGate(h);pressDirection(h,'west',[]);pressDirection(h,'north',[]);
  clock.advance(1000,160);pressDirection(h,'up',[]);clock.advance(180);await waitFor(()=>finish,'deferred target');clock.advance(100);
  const before=currentField(h);finish({value:{...b,mobPlan:undefined}});await settle();await settle();
  assert.equal(h.domain().closed,false);assert.deepEqual(currentField(h),before);assert.equal(outgoingNumbers(before).length,3);
  finish=null;pressDirection(h,'up',[]);clock.advance(180);await waitFor(()=>finish,'second target');
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});const publications=h.domain().publications.length;
  finish({value:b});await settle();assert.equal(h.domain().publications.length,publications);
});

test('M8.4 formal clock: Morph deadline wins an X hit-node tie without a roll or target feedback',async t=>{
  const plan=await stationaryContactPlan(),clock=controlledBusinessClock(t);
  const content=createContentHarness({fieldPlan:plan}),group=content.group;
  content.group=async (...args)=>{const result=await group(...args);return args[1]==='group.skill.Level'
    ? {rows:result.rows.map(row=>({...row,properties:{...row.properties,time:0.54}}))}:result;};
  const h=startMapFrame({content});t.after(()=>h.frame.abort());await waitFor(()=>h.domain(),'M84 scene');
  openContactGate(h);pressDirection(h,'west',[]);pressDirection(h,'east',[]);
  assert.equal(currentField(h).children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).children[0].attrs.action,'demolition');
  clock.advance(540,160);const root=currentField(h);
  assert.equal(outgoingNumbers(root).length,0);assert.equal(targetEffects(root).length,0);
  assert.equal(firstMob(root).children[0].attrs.action,'stand');
  assert.equal(root.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).children[0].tag,'ms-avatar');
  clock.advance(1600,160);assert.equal(outgoingNumbers(currentField(h)).length,0);
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
});
// --- Shared fakes -----------------------------------------------------------

function createDomainHarness({ failOnAttr = null, failReplace = false } = {}) {
  const domains = [];
  const createRenderDomain = (state) => {
    const keys=nodes=>new Set(nodes.flatMap(n=>[n.key,...keys(n.children ?? [])]));
    let liveKeys=keys(state.roots);const consumed=new Set();
    const domain = {
      initialState: state, state, patches: [],
      patch(patch) {
        assert.equal(domain.closed, false);
        const next = replayRenderOps(domain.state, patch.ops);
        const nextKeys = keys(next.roots);
        for (const key of nextKeys) assert.ok(liveKeys.has(key) || !consumed.has(key), 'consumed key ' + key);
        for (const key of liveKeys) if (!nextKeys.has(key)) consumed.add(key);
        liveKeys = nextKeys;
        domain.state = next;
        domain.patches.push(patch);
        domain.publications.push({patch});
      },
      updates: [],
      replacements: [],
      publications: [],
      closed: false,
      update(update) {
        if (domain.closed) throw new Error("update after close");
        if (failOnAttr !== null && update.nodes?.some(n => Object.hasOwn(n.attrs?.set ?? {}, failOnAttr))) {
          throw new Error(`projection failed while setting ${failOnAttr}`);
        }
        domain.state = replayRenderOps(domain.state, update.nodes ?? []);
        domain.updates.push(update);
        domain.publications.push({ update });
      },
      replace(state) {
        if (domain.closed) throw new Error("replace after close");
        if (failReplace) throw new Error("replace rejected");
        const nextKeys=keys(state.roots);
        for(const key of nextKeys)assert.ok(liveKeys.has(key)||!consumed.has(key),`consumed Render key reintroduced: ${key}`);
        for(const key of liveKeys)if(!nextKeys.has(key))consumed.add(key);
        liveKeys=nextKeys;
        domain.state = state;
        domain.replacements.push(state);
        domain.publications.push({ state });
      },
      emit() {},
      close() { domain.closed = true; },
    };
    domains.push(domain);
    return domain;
  };
  return { domains, createRenderDomain };
}

function createViewportHarness(initial = { width: 800, height: 600 }) {
  const listeners = new Set();
  const unsubscribed = [];
  const viewport = {
    current: initial,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        unsubscribed.push(true);
      };
    },
  };
  return {
    viewport,
    notify(value) {
      viewport.current = value;
      for (const listener of [...listeners]) listener(value);
    },
    get listenerCount() { return listeners.size; },
    get unsubscribeCount() { return unsubscribed.length; },
  };
}

/** Fake PresentationEventClient wired to the REAL pinned Controls consumer. */
function createPresentationEventsHarness() {
  const listeners = [];
  const client = {
    createListener({ channels }) {
      const handlers = new Map();
      const listener = {
        channels: [...channels],
        handlers,
        closed: false,
        on(channel, handler) {
          handlers.set(channel, handler);
          return () => handlers.delete(channel);
        },
        setChannels(next) { listener.channels = [...next]; },
        close() {
          listener.closed = true;
          handlers.clear();
        },
      };
      listeners.push(listener);
      return listener;
    },
  };
  return {
    client,
    listeners,
    /** Dispatch one Presentation Event the way the projector would. */
    dispatch(channel, name, data) {
      for (const listener of listeners) {
        if (listener.closed) continue;
        const handler = listener.handlers.get(channel);
        if (typeof handler === "function") handler({ channel, name, data, source: {} });
      }
    },
  };
}

function createContentHarness({
  recordError = null,
  fieldPlan = canonicalFieldPlan,
  targetFieldPlan = canonicalTargetFieldPlan,
} = {}) {
  const calls = [];
  const content = {
    calls,
    async record(databasePath, namespace, key, options) {
      calls.push({ databasePath, namespace, key, options });
      if (databasePath !== "adventure") throw new Error(`unexpected database ${databasePath}`);
      if (recordError !== null) throw recordError;
      if (attackContentRecord(namespace,key)) return attackContentRecord(namespace,key);
      if (namespace === FIELD_PLAN_NAMESPACE && key === FIELD_PLAN_KEY) {
        return Object.freeze({ value: fieldPlan });
      }
      if (namespace === FIELD_PLAN_NAMESPACE && key === fieldPlanContentKey(targetFieldPlan.mapId)) {
        return Object.freeze({ value: targetFieldPlan });
      }
      throw new Error(`unexpected content record ${namespace}/${key}`);
    },
    ...contactContent,
  };
  return content;
}

function createFrame({ params = null } = {}) {
  const controller = new AbortController();
  return {
    id: "test-frame",
    params,
    signal: controller.signal,
    abort: () => controller.abort(),
    call: async () => { throw new Error("unexpected frame.call"); },
  };
}

function denyScopeExtra(capabilities) {
  const used = [];
  const deny = (capability) => () => {
    used.push(capability);
    throw new Error(`unexpected scope capability use: ${capability}`);
  };
  return {
    used,
    scope: Object.freeze({
      signal: new AbortController().signal,
      state: Object.freeze({ read: deny("state"), subscribe: deny("state") }),
      events: Object.freeze({ publish: deny("events"), subscribe: deny("events") }),
      content: Object.freeze({ record: deny("content.record"), group: deny("content.group"), resource: deny("content.resource") }),
      viewport: Object.freeze({ current: null, subscribe: deny("viewport.subscribe") }),
      presentationEvents: Object.freeze({ createListener: deny("presentationEvents.createListener") }),
      ...capabilities,
    }),
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const waitForBusinessTicks = () => new Promise((resolve) => setTimeout(resolve, 50));
async function waitFor(check, label, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`timed out waiting for ${label}`);
}

function fieldPlanAtPortal(plan = canonicalFieldPlan) {
  return Object.freeze({
    ...plan,
    fieldState: Object.freeze({
      ...plan.fieldState,
      player: Object.freeze({
        ...plan.fieldState.player,
        worldX: -508,
        // Keep the seeded player airborne so initial support snapping does not
        // move the feet to the lower y=333 platform outside the trigger box.
        worldY: 194,
      }),
    }),
  });
}

function fieldPlanAtRopeEntry(plan = canonicalTargetFieldPlan) {
  return Object.freeze({
    ...plan,
    fieldState: Object.freeze({
      ...plan.fieldState,
      player: Object.freeze({
        ...plan.fieldState.player,
        worldX: -51,
        worldY: 514,
        locomotion: "stand",
      }),
    }),
  });
}

function fieldPlanAtRopeExit(plan = canonicalTargetFieldPlan) {
  return Object.freeze({
    ...plan,
    fieldState: Object.freeze({
      ...plan.fieldState,
      player: Object.freeze({
        ...plan.fieldState.player,
        worldX: -51,
        worldY: -450,
        locomotion: "climb",
      }),
    }),
  });
}

function contentReadError(code) {
  const error = new Error(code);
  error.name = "ContentReadError";
  error.code = code;
  return error;
}

// ---------------------------------------------------------------------------
// T1 — Base lifecycle
// ---------------------------------------------------------------------------

test("T1: Base forwards params verbatim through exactly one Controls Producer and closes it on child completion", async () => {
  const domains = [];
  const guard = denyScopeExtra({
    createRenderDomain: (state) => {
      domains.push({ state, closed: false });
      return { update() {}, replace() {}, emit() {}, close() { domains.at(-1).closed = true; } };
    },
  });
  const observed = [];
  const params = { stage: 1, note: "forward-me" };
  const frame = createFrame({ params });
  frame.call = async (subsystem, forwarded) => {
    observed.push({ subsystem, forwarded });
    assert.equal(domains.length, 1, "exactly one Controls Producer while the child Frame is active");
    assert.equal(domains[0].closed, false, "the producer stays open while the child Frame is active");
    return Object.freeze({ type: "completed", value: { ok: true } });
  };

  const outcome = await baseSubsystem(guard.scope).frame(frame);

  assert.deepEqual(observed, [{ subsystem: "adventure-map", forwarded: params }], "params must be forwarded verbatim");
  assert.equal(observed[0].forwarded, params, "the params OBJECT is forwarded, not a copy");
  assert.deepEqual(outcome, { type: "completed", value: { ok: true } });
  assert.equal(domains.length, 1, "Base never creates a second Producer");
  assert.equal(domains[0].closed, true, "the Producer is closed after the child completes");
  assert.deepEqual(guard.used, [], "Base touches no scope capability besides createRenderDomain/frame.call");
  assert.deepEqual(
    domains[0].state,
    {
      zIndex: 0,
      roots: [{
        key: "game-controls-input",
        tag: "game-controls-input",
        attrs: { "initial-gamepad-press": "emit" },
        data: {},
        children: [],
      }],
    },
    "the single root is the unified Controls component at zIndex 0",
  );
});

test("T1: Base closes the Controls Producer when the child is cancelled, fails, or throws", async () => {
  for (const [label, childOutcome, expectRejection] of [
    ["cancelled", Object.freeze({ type: "cancelled" }), false],
    ["failed", Object.freeze({ type: "failed", error: { code: "CHILD_FAILED" } }), false],
    ["thrown", null, true],
  ]) {
    const domains = [];
    const guard = denyScopeExtra({
      createRenderDomain: (state) => {
        domains.push({ state, closed: false });
        return { update() {}, replace() {}, emit() {}, close() { domains.at(-1).closed = true; } };
      },
    });
    const frame = createFrame();
    frame.call = async () => {
      if (expectRejection) throw new Error("child exploded");
      return childOutcome;
    };
    const definition = baseSubsystem(guard.scope);
    if (expectRejection) {
      await assert.rejects(() => definition.frame(frame), /child exploded/, `${label}: the child error propagates`);
    } else {
      assert.deepEqual(await definition.frame(frame), childOutcome, `${label}: the child outcome is returned as-is`);
    }
    assert.equal(domains.length, 1, `${label}: still exactly one Producer`);
    assert.equal(domains[0].closed, true, `${label}: the Producer is closed in the finally block`);
  }
});

test("T1: each new Base Frame activation owns a fresh single Producer", async () => {
  const created = [];
  const guard = denyScopeExtra({
    createRenderDomain: (state) => {
      const domain = { state, closed: false, update() {}, replace() {}, emit() {}, close() { domain.closed = true; } };
      created.push(domain);
      return domain;
    },
  });
  const definition = baseSubsystem(guard.scope);
  for (let index = 0; index < 2; index += 1) {
    const frame = createFrame({ params: index });
    frame.call = async () => Object.freeze({ type: "completed", value: index });
    assert.deepEqual(await definition.frame(frame), { type: "completed", value: index });
  }
  assert.equal(created.length, 2, "one Producer per Frame activation");
  assert.ok(created.every((domain) => domain.closed), "every Producer is closed");
});

// ---------------------------------------------------------------------------
// T2 — Adventure Map static Field scene and camera projection
// ---------------------------------------------------------------------------

async function packagedMapSubsystem(file) {
  const {readFile} = await import('node:fs/promises');
  const bundle = JSON.parse(await readFile(file, 'utf8'));
  const worker = bundle.executables.find(entry => entry.logicalModule === 'subsystems/adventure-map.mjs');
  return (await import('data:text/javascript;base64,' + Buffer.from(worker.source).toString('base64'))).default;
}
const runtimeUnderTest = process.env.M86_FINAL_WORKER
  ? await packagedMapSubsystem(process.env.M86_FINAL_WORKER) : mapSubsystem;

function startMapFrame({ content, viewport, events, sessionEvents, domains, failOnAttr, params, subsystem=runtimeUnderTest } = {}) {
  const domainHarness = domains ?? createDomainHarness({ failOnAttr });
  const viewportHarness = viewport ?? createViewportHarness();
  const eventsHarness = events ?? createPresentationEventsHarness();
  const sessionHarness = sessionEvents ?? createSessionEventHarness();
  const contentHarness = content ?? createContentHarness();
  const frame = createFrame();
  if (params !== undefined) frame.params = params;
  const scope = Object.freeze({
    signal: new AbortController().signal,
    state: Object.freeze({ read() { throw new Error("no state"); }, subscribe() { throw new Error("no state"); } }),
    events: sessionHarness.client,
    content: contentHarness,
    viewport: viewportHarness.viewport,
    presentationEvents: eventsHarness.client,
    createRenderDomain(state) {
      const domain=domainHarness.createRenderDomain(state);
      const node=state.roots[0], token=node.attrs?.['handoff-token'];
      if(token && !sessionEvents)queueMicrotask(()=>sessionHarness.dispatch('adventure.skill-handoff','skill.handoff',
        {domainId:'test-resource-domain',targetKey:node.key,data:{token,state:'ready'}}));
      return domain;
    },
  });
  return {
    frame,
    outcome: subsystem(scope).frame(frame),
    domains: domainHarness.domains,
    domain: () => domainHarness.domains.find((domain) => domain.initialState.roots[0].tag === "ms-viewport-frame"),
    viewportHarness,
    eventsHarness,
    sessionHarness,
    contentHarness,
  };
}

/** Press a direction through the REAL consumer: fresh state + down event. */
function pressDirection(harness, button, held) {
  harness.eventsHarness.dispatch("controls.state", "input.state", { down: held ?? [button] });
  harness.eventsHarness.dispatch("controls.event", "input.event", { action: "down", button, repeat: false });
}

async function stationaryContactPlan({singleTarget=false}={}) {
  const {buildCanonicalAdventureMapSimulationPlanContent:buildMob}=await import('../scripts/pwa/read-adventure-map-simulation-plan.mjs');
  let {plan:mobPlan}=await buildMob({mapId:'200030000'});
  if(singleTarget) {
    const {projectionHash}=await import('../../../src/content/identity/hash.mjs');
    const {compatibilityStamp,placements,templates,...base}=mobPlan;
    const target=placements.find(p=>p.kind==='stationary' && p.worldX===-690 && p.worldY===-265);
    const payload={...base,placements:[target],templates:templates.filter(t=>t.templateId===target.templateId),routes:[]};
    mobPlan={...payload,compatibilityStamp:projectionHash(payload)};
  }
  const {plan}=await buildCanonicalAdventureFieldPlanContent({mapId:'200030000',mobPlan});
  return {...plan,fieldState:{...plan.fieldState,player:{...plan.fieldState.player,worldX:-690,worldY:-265,layer:3,zM:15}},
    portalLogicalIndex:{formatVersion:1,mapId:plan.mapId,entries:[
      {sourceOrder:0,name:'contact',type:1,x:-690,y:-255,targetMap:200030000,targetName:'arrival',enabled:true},
      {sourceOrder:1,name:'arrival',type:3,x:-680,y:-255,targetMap:200030000,targetName:'contact',enabled:false},
    ]}};
}

test('M8.3 live handshake admits one real contact; loading freezes the published number until ready',async t=>{
  let seed=0;while(drawContactAmount(createContactRandom({id:'probe',seed})).amount!==200)seed++;
  t.mock.method(globalThis.crypto,'getRandomValues',array=>{array[0]=seed;array[1]=7;return array;});
  const plan=await stationaryContactPlan(),h=startMapFrame({content:createContentHarness({fieldPlan:plan,targetFieldPlan:plan})});
  t.after(()=>h.frame.abort());await waitFor(()=>h.domain(),'contact scene');
  await waitForBusinessTicks();assert.equal(h.domain().patches.length,0,'no trusted ready, no hit');
  const closeGate=openContactGate(h);
  await waitFor(()=>incomingNumbers(currentField(h)).length,'real contact');
  const hit=currentField(h);
  assert.equal(validateFieldTree(hit).ok,true);
  const number=hit.children.find(n=>n.tag==='ms-damage-number');
  assert.equal(number.data.glyphs.length,3);assert.ok(Number(number.attrs['elapsed-ms'])>=20);
  const hurtBody=hit.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).children[0];
  assert.equal(hurtBody.attrs.expression,'hit');assert.equal(hurtBody.attrs.action,'jump');
  assert.equal(hurtBody.attrs['elapsed-ms'],number.attrs['elapsed-ms'],'impulse begins the new locomotion clock in this tick');
  const anchor={x:number.attrs['world-x'],y:number.attrs['world-y']};closeGate();
  const paused=currentField(h);
  await waitForBusinessTicks();
  assert.deepEqual(currentField(h),paused,'loading pauses movement and the number clock');
  closeGate.ready();
  await waitFor(()=>!incomingNumbers(currentField(h)).length,'number retirement after ready',2000);
  assert.equal(h.domain().replacements.length,0);
  const ops=h.domain().patches.flatMap(p=>p.ops);
  assert.equal(ops.filter(op=>op.op==='insert'&&op.node.key===number.key).length,1);
  assert.equal(ops.filter(op=>op.op==='remove'&&op.key===number.key).length,0);
  const retired=currentField(h).children.find(n=>n.key===number.key);
  assert.equal(retired.attrs.visible,'false');
  assert.equal(retired.data.presentation.eventId,number.data.presentation.eventId);
  const numberPatches=h.domain().updates.flatMap(u=>u.nodes).filter(n=>n.key===number.key);
  assert.equal(numberPatches.filter(n=>n.attrs.set.visible==='false').length,1);
  assert.equal(numberPatches.at(-1).attrs.set.visible,'false');
  assert.ok(numberPatches.some(n=>Number(n.attrs.set['elapsed-ms'])>20));
  assert.ok(numberPatches.every(n=>!('world-x' in n.attrs.set)&&!('world-y' in n.attrs.set)));
  assert.ok(Number(anchor.y)<-265);h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
  assert.ok(h.sessionHarness.listeners.every(l=>l.closed));
});

test('M8.3 same-map publication clears numbers only on success and carries remaining hit feedback',async t=>{
  const handler=observeHandler(t);
  let seed=0;while(drawContactAmount(createContactRandom({id:'probe',seed})).amount!==200)seed++;
  t.mock.method(globalThis.crypto,'getRandomValues',array=>{array[0]=seed;array[1]=7;return array;});
  const plan=await stationaryContactPlan();
  for(const fail of [false,true]) {
    const h=startMapFrame({content:createContentHarness({fieldPlan:plan,targetFieldPlan:plan})});t.after(()=>h.frame.abort());
    await waitFor(()=>h.domain(),'contact scene');const closeGate=openContactGate(h);
    await waitFor(()=>incomingNumbers(currentField(h)).length,'contact');closeGate();
    const hit=currentField(h),number=incomingNumbers(hit)[0];assert.ok(number);
    pressDirection(h,'up',['up']);
    assert.equal(currentField(h),hit,'loading blocks same-map travel');
    closeGate.ready();
    const owner=handler(), source=sourceSnapshot(h,owner);
    const failure=fail && rejectArrival(h.domain(),'update',-680);
    pressDirection(h,'up',['up']);
    if(fail) {
      assert.equal(failure.rejected.length,1);
      assert.equal(h.domain().closed,false);
      assert.equal(currentField(h),hit);
      assert.deepEqual(sourceSnapshot(h,owner),source);
      failure.restore();pressDirection(h,'up',[]);pressDirection(h,'up',['up']);
      assert.deepEqual(h.domain().updates.at(-1),failure.rejected[0]);
    }
    const arrived=currentField(h);
    assert.equal(h.domain().replacements.length,0);
    assert.equal(playerX(arrived),-680);
    assert.ok(arrived.children.every(n=>n.tag!=='ms-damage-number'||n.attrs.visible==='false'));
    assert.equal(arrived.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).children[0].attrs.expression,'hit');
    h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
  }
});

test("a missing viewport sample still opens the map scene", async (t) => {
  const harness = startMapFrame({ viewport: createViewportHarness(null) });
  t.after(() => harness.frame.abort());
  await settle();

  assert.equal(harness.domains.length, 2, "map startup must not abort before the first viewport sample");
  const scene = harness.domain().initialState.roots[0].children[0];
  assert.equal(scene.tag, "ms-scene-view");
  assert.match(scene.attrs["camera-x"], /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/);
  assert.match(scene.attrs["camera-y"], /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/);
  assert.equal(scene.attrs.visible, "true");

  harness.viewportHarness.notify({ width: 800, height: 600 });
  await settle();
  const camera = [...harness.domain().updates]
    .reverse()
    .flatMap((update) => update.nodes ?? [])
    .find((node) => node.key === FIELD_SCENE_ROOT_KEY);
  assert.equal(camera?.attrs?.set?.["camera-x"], "-492");
  assert.equal(camera?.attrs?.set?.["camera-y"], "-107");
});

test('a scene snapshot owns one normal avatar template and accepts padded atlas pages', async t => {
  const harness = startMapFrame();
  t.after(() => harness.frame.abort());
  await waitFor(() => harness.domains.length === 2, 'avatar snapshot');
  const initial = harness.domain().initialState.roots[0].children[0];
  const host = initial.children.find(n => n.key === PLAYER_WORLD_ITEM_KEY);
  const body = host.children[0];
  const presentation = {sceneEpoch: 0, bodyKey: body.key};
  const avatar = {...body, data: {...body.data, presentation}};
  const bound = {...host, data: {...host.data, presentation}, children: [avatar]};
  const root = bindAvatarCatalog({...initial, children: initial.children.map(n => n === host ? bound : n)}, host.key, avatar);
  const snapshot = JSON.parse(JSON.stringify(root));
  const player = snapshot.children.find(n => n.key === host.key);
  assert.deepEqual(validateFieldTree(snapshot).ok, true);
  assert.deepEqual(player.children[0].data, {fromHost: true, presentation});
  for (const child of player.children[0].children) assert.deepEqual(child.data, {fromHost: true});
  const {resources} = MsWorldItem.prototype.getRenderPreparation.call({_data: player.data});
  assert.ok(resources.length > 0 && resources.every(r => r.minSize && !r.exactSize));
  const catalog = player.data.avatarCatalog, actions = player.children[0].children;
  const first = actions[0];
  actions[0] = null;
  assert.equal(validateFieldTree(snapshot).ok, false);
  actions[0] = {...first, data:null};
  assert.equal(validateFieldTree(snapshot).ok, false);
  actions[0] = first;
  catalog.actions.unused = {clip:null};
  assert.equal(validateFieldTree(snapshot).ok, false);
  delete catalog.actions.unused;
  assert.equal(validateFieldTree(snapshot).ok, true);

  const normal = player.children[0];
  player.children[0] = {key:normal.key, tag:'ms-morph', children:[],
    attrs:{action:'stand',facing:'left','frame-index':'0','elapsed-ms':'0'},
    data:{presentation,actions:{stand:{sourceFacing:'left',playback:{mode:'loop'},frames:[{
      durationMs:120,width:1,height:1,origin:[0,0],
      resource:{namespace:'resource.Skill',key:'morph/1001/stand/0',contentVersion:'sha256:'+'a'.repeat(64)},
    }]}}}};
  assert.equal(validateFieldTree(snapshot).ok, true);
  player.data.avatarCatalog = {data:{},actions:{}};
  assert.equal(validateFieldTree(snapshot).ok, false);
  player.data.avatarCatalog = catalog;
  player.children[0] = normal;
  delete player.data.avatarCatalog;
  assert.equal(validateFieldTree(snapshot).ok, false);
});

test("skill preparation is published before the first cast and stays outside moving scene replacements", async (t) => {
  const content = createContentHarness();
  Object.assign(content,contactContent);
  const harness = startMapFrame({ content });
  t.after(() => harness.frame.abort());
  await waitFor(() => harness.domains.length === 2, "skill resource domain");
  const preparation = harness.domains[0];
  assert.equal(preparation.initialState.roots[0].tag, "ms-skill-resources");
  assert.ok(preparation.initialState.roots[0].data.resources.length > 64);
  openContactGate(harness);
  pressDirection(harness, "west", []);
  assert.equal(harness.domain().replacements.length, 0);
  assert.ok(harness.domain().patches.some(p => p.ops.some(op => op.node?.tag === 'ms-morph')), "C changes the scene body");
  assert.equal(preparation.replacements.length, 0);
  assert.equal(preparation.updates.length, 0);
  harness.frame.abort(); await harness.outcome;
  assert.equal(preparation.closed, true);
  assert.equal(harness.domain().closed, true);
});

test("T2: the Map projects the static Field scene and reprojects camera on resize", async (t) => {
  const harness = startMapFrame();
  t.after(() => harness.frame.abort());
  const outcome = harness.outcome;
  await settle();

  assert.equal(harness.domains.length, 2);
  const frameRoot = harness.domain().initialState.roots[0];
  assert.equal(frameRoot.tag, "ms-viewport-frame");
  assert.equal(frameRoot.key, "viewport:frame");
  const root = frameRoot.children[0];
  assert.equal(root.key, FIELD_SCENE_ROOT_KEY);
  assert.equal(root.tag, "ms-scene-view");
  assert.equal(root.attrs["camera-x"], "-492");
  assert.equal(root.attrs["camera-y"], "-107");
  assert.ok(root.children.length > 200, "the Field root carries the full map Paint Unit tree");
  const initialPlayer = root.children.find((child) => child.key === "player:adventure");
  const playerIndex = root.children.findIndex((child) => child.key === "player:adventure");
  assert.ok(initialPlayer);
  assert.equal(initialPlayer.attrs["world-y"], "243", "the first snapshot uses authoritative ground contact");
  assert.equal(playerIndex, 154, "spawn stays between the same paint units");
  assert.equal(initialPlayer.attrs["stack-rank"], "771", "stable rank for that foothold slot");
  assert.equal(harness.eventsHarness.listeners.length, 1, "exactly one Controls consumer listener");
  assert.deepEqual(harness.eventsHarness.listeners[0].channels, ["controls.state", "controls.event"]);

  const attrsOfUpdate = (index) => {
    const update = index === -1 ? harness.domain().updates.at(-1) : harness.domain().updates[index];
    return update?.nodes?.[0]?.attrs?.set ?? {};
  };
  const latestAttrsFor = (key) => [...harness.domain().updates]
    .reverse()
    .flatMap((update) => update.nodes ?? [])
    .find((node) => node.key === key)?.attrs?.set ?? {};

  openContactGate(harness);
  const updatesBeforeInput = harness.domain().updates.length;
  pressDirection(harness, "left");
  assert.equal(
    harness.domain().updates.length,
    updatesBeforeInput,
    "Controls callbacks update intent but never advance the business simulation",
  );
  await waitForBusinessTicks();
  assert.ok(
    harness.domain().updates.length > updatesBeforeInput,
    "the fixed business clock projects locomotion/facing from authoritative Movement",
  );
  const avatarUpdate = harness.domain().updates.flatMap((update) => update.nodes ?? [])
    .find((node) => node.key === "player:adventure:avatar");
  assert.ok(avatarUpdate, "controls input must update the nested ms-avatar node");
  harness.eventsHarness.dispatch("controls.state", "input.state", { down: [] });
  await waitForBusinessTicks();
  pressDirection(harness, "south");
  await waitForBusinessTicks();
  assert.ok(harness.domain().updates.flatMap((update) => update.nodes ?? []).some((node) => (
    node.key === "player:adventure:avatar"
      && node.attrs?.set?.action === "jump"
  )), "south must select the projected jump action");

  harness.eventsHarness.dispatch("controls.state", "input.state", { down: [] });
  await waitForBusinessTicks();
  const latestWorldX = [...harness.domain().updates]
    .reverse()
    .flatMap((update) => update.nodes ?? [])
    .find((node) => node.key === "player:adventure" && node.attrs?.set?.["world-x"] !== undefined)
    ?.attrs.set["world-x"] ?? initialPlayer.attrs["world-x"];
  harness.viewportHarness.notify({ width: 1000, height: 600 });
  const resized = latestAttrsFor(FIELD_SCENE_ROOT_KEY);
  assert.equal(resized["camera-y"], undefined, "logical height stays 600, so the held look point does not change camera-y");
  assert.ok(
    Math.abs(Number(resized["camera-x"]) - (Number(latestWorldX) - 500)) <= 28,
    "camera-x stays within the 28px follow hold of the adapted logical width",
  );
  harness.viewportHarness.notify({ width: 990, height: 600 });
  const widthOnlyAttrs = latestAttrsFor(FIELD_SCENE_ROOT_KEY);
  assert.equal(widthOnlyAttrs["camera-y"], undefined, "width-only resize updates camera-x only");
  assert.ok(Number.isFinite(Number(widthOnlyAttrs["camera-x"])), "width-only resize must still project camera-x");

  const cameraUpdatesBefore = harness.domain().updates.filter((update) => (
    update.nodes?.some((node) => node.key === FIELD_SCENE_ROOT_KEY)
  )).length;
  harness.viewportHarness.notify(null);
  harness.viewportHarness.notify({ width: 0, height: 100 });
  const cameraUpdatesAfter = harness.domain().updates.filter((update) => (
    update.nodes?.some((node) => node.key === FIELD_SCENE_ROOT_KEY)
  )).length;
  assert.equal(cameraUpdatesAfter, cameraUpdatesBefore, "null/zero viewports do not project camera state");
  await settle();

  for (const update of harness.domain().updates.slice(updatesBeforeInput)) {
    for (const node of update.nodes ?? []) {
      const key = node.key;
      const backViewOnly = typeof key === "string"
        && key.startsWith("back:map")
        && node.attrs?.set
        && Object.keys(node.attrs.set).every((name) => name === "view-x" || name === "view-y");
      const backLayoutOnly = typeof key === "string"
        && key.startsWith("back:map")
        && node.data?.set
        && Object.keys(node.data.set).length === 1
        && Object.prototype.hasOwnProperty.call(node.data.set, "layout");
      const objLayoutOnly = typeof key === "string"
        && key.startsWith("obj:")
        && node.data?.set
        && Object.keys(node.data.set).length === 1
        && Object.prototype.hasOwnProperty.call(node.data.set, "layout");
      assert.ok(
        key === FIELD_SCENE_ROOT_KEY
          || key === "player:adventure:avatar"
          || key === "player:adventure"
          || backViewOnly
          || backLayoutOnly
          || objLayoutOnly,
        `updates must target camera, world position, avatar, or bounded layout/view attrs only (saw ${key})`,
      );
      if (node.data?.set) {
        assert.equal(node.data.set.image, undefined, "layout relayout must not resend Content identity");
        assert.equal(node.data.set.frames, undefined, "layout relayout must not resend Obj frames");
      }
    }
  }

  harness.frame.abort();
  assert.deepEqual(await outcome, { type: "cancelled" });
  assert.equal(harness.domain().closed, true);
  assert.equal(harness.viewportHarness.unsubscribeCount, 1);
  assert.equal(harness.eventsHarness.listeners[0].closed, true);
});

test("a 1920x1080 screen adapts inside ms-viewport-frame and follows viewport.resolution", async (t) => {
  const harness = startMapFrame({ viewport: createViewportHarness({ width: 1920, height: 1080 }) });
  t.after(() => harness.frame.abort());
  await settle();

  const frameRoot = harness.domain().initialState.roots[0];
  assert.equal(frameRoot.tag, "ms-viewport-frame");
  const scene = frameRoot.children[0];
  assert.equal(scene.tag, "ms-scene-view");
  assert.equal(scene.attrs["camera-x"], "-732");
  assert.equal(scene.attrs["camera-y"], "-210");

  harness.sessionHarness.dispatch("viewport.resolution", "viewport.resolution", {
    domainId: "field",
    targetKey: "viewport:frame",
    data: { width: 640, height: 480 },
  });
  const camera = [...harness.domain().updates]
    .reverse()
    .flatMap((update) => update.nodes ?? [])
    .find((node) => node.key === FIELD_SCENE_ROOT_KEY)?.attrs?.set ?? {};
  assert.equal(camera["camera-y"], "-47");
  assert.equal(camera["camera-x"], "-412");

  const updatesBefore = harness.domain().updates.length;
  harness.sessionHarness.dispatch("viewport.resolution", "viewport.resolution", {
    domainId: "field",
    targetKey: "viewport:frame",
    data: { width: 640, height: 480 },
  });
  harness.sessionHarness.dispatch("viewport.resolution", "viewport.noise", {
    domainId: "field",
    targetKey: "viewport:frame",
    data: { width: 1280, height: 720 },
  });
  assert.equal(harness.domain().updates.length, updatesBefore, "an unchanged or mistyped resolution does not relayout");

  harness.frame.abort();
  assert.deepEqual(await harness.outcome, { type: "cancelled" });
});

test("M6: state-before-event Up edge performs one atomic cross-map replace", async (t) => {
  const harness = startMapFrame({
    content: createContentHarness({ fieldPlan: fieldPlanAtPortal() }),
  });
  t.after(() => harness.frame.abort());
  await waitFor(() => harness.domain(), "portal source scene");
  openContactGate(harness);

  pressDirection(harness, "up", ["up"]);
  const replacement = await waitFor(
    () => harness.domain().replacements[0],
    "cross-map RenderDomain.replace",
  );
  const root = replacement.roots[0].children[0];
  assert.equal(replacement.roots[0].tag, "ms-viewport-frame");
  assert.equal(root.data.mapId, "222000001");
  assert.match(root.key, /^scene:map222000001:e1$/u);
  const player = root.children.find((child) => child.key === "player:adventure");
  assert.equal(player.attrs["world-x"], "22", "arrival uses the target st00 x coordinate");
  assert.equal(harness.domain().replacements.length, 1, "one Up edge commits exactly once");

  harness.frame.abort();
  assert.deepEqual(await harness.outcome, { type: "cancelled" });
});

test("M7.3: Up while falling onto the shaft rope enters authoritative climb", async (t) => {
  const plan = fieldPlanAtRopeEntry();
  const harness = startMapFrame({
    content: createContentHarness({ fieldPlan: plan, targetFieldPlan: plan }),
  });
  t.after(() => harness.frame.abort());
  await waitFor(() => harness.domain(), "portal source scene");
  openContactGate(harness);

  harness.eventsHarness.dispatch("controls.state", "input.state", { down: ["up", "south"] });
  const avatarUpdate = await waitFor(
    () => harness.domain().updates
      .flatMap((update) => update.nodes ?? [])
      .find((node) => node.key === "player:adventure:avatar" && node.attrs?.set?.action === "rope"),
    "rope locomotion projection",
    5_000,
  );
  assert.equal(avatarUpdate.attrs.set.action, "rope");
  const yUpdates = harness.domain().updates
    .flatMap((update) => update.nodes ?? [])
    .filter((node) => node.key === "player:adventure" && node.attrs?.set?.["world-y"] !== undefined);
  const latestY = Number(yUpdates.at(-1)?.attrs?.set?.["world-y"]);
  assert.ok(latestY <= 474, `the grab keeps a height inside the rope, got ${latestY}`);
  assert.equal(harness.domain().replacements.length, 0, "rope entry updates the player carrier, not the scene tree");

  harness.eventsHarness.dispatch("controls.state", "input.state", { down: [] });
  await waitForBusinessTicks();
  const settledY = Number(harness.domain().updates
    .flatMap((update) => update.nodes ?? [])
    .filter((node) => node.key === "player:adventure" && node.attrs?.set?.["world-y"] !== undefined)
    .at(-1)?.attrs?.set?.["world-y"]);
  pressDirection(harness, "up", ["up"]);
  const climbUpdate = await waitFor(
    () => harness.domain().updates
      .flatMap((update) => update.nodes ?? [])
      .find((node) => node.key === "player:adventure" && Number(node.attrs?.set?.["world-y"]) < settledY),
    "rope upward movement",
  );
  assert.ok(Number(climbUpdate.attrs.set["world-y"]) < settledY);
  assert.equal(harness.domain().replacements.length, 0, "Up climbs until a portal is actually in range");
});

test("M7.3: a fresh Up edge in the out00 rope band commits B to A", async (t) => {
  const source = fieldPlanAtRopeExit();
  const content = createContentHarness({ fieldPlan: source, targetFieldPlan: canonicalFieldPlan });
  const baseRecord = content.record.bind(content);
  let bootstrapReads = 0;
  let villageReads = 0;
  content.record = async (databasePath, namespace, key, options) => {
    if(namespace===FIELD_PLAN_NAMESPACE&&key==='map222000000'){
      villageReads++;return Object.freeze({value:canonicalFieldPlan});
    }
    if (namespace === FIELD_PLAN_NAMESPACE && key === FIELD_PLAN_KEY) {
      bootstrapReads += 1;
      return Object.freeze({ value: bootstrapReads === 1 ? source : canonicalFieldPlan });
    }
    return baseRecord(databasePath, namespace, key, options);
  };
  const harness = startMapFrame({
    content,
  });
  t.after(() => harness.frame.abort());
  await waitFor(() => harness.domain(), "portal source scene");
  openContactGate(harness);

  pressDirection(harness, "up", ["up"]);
  const replacement = await waitFor(
    () => harness.domain().replacements[0],
    "out00 B-to-A scene replacement",
  );
  const root = replacement.roots[0].children[0];
  assert.equal(replacement.roots[0].tag, "ms-viewport-frame");
  assert.equal(root.data.mapId, "222000000");
  const player = root.children.find((child) => child.key === "player:adventure");
  assert.equal(player.attrs["world-x"], "-508");
  assert.equal(player.attrs["world-y"], "234", "arrival is the in00 anchor minus 10");
  assert.equal(harness.domain().replacements.length, 1);
  assert.equal(bootstrapReads, 1, "bootstrap belongs only to the actual initial map");
  assert.equal(villageReads, 1, "the return edge loads the village by its canonical map key");
});

test("M6: failed prepare keeps source movement monotonic instead of rewinding a stale snapshot", async (t) => {
  let rejectTarget;
  const content = createContentHarness({ fieldPlan: fieldPlanAtPortal() });
  const baseRecord = content.record.bind(content);
  content.record = async (databasePath, namespace, key, options) => {
    if (key === fieldPlanContentKey("222000001")) {
      return new Promise((_resolve, reject) => { rejectTarget = reject; });
    }
    return baseRecord(databasePath, namespace, key, options);
  };
  const harness = startMapFrame({ content });
  t.after(() => harness.frame.abort());
  await waitFor(() => harness.domain(), "portal source scene");
  openContactGate(harness);

  pressDirection(harness, "left", ["left"]);
  pressDirection(harness, "up", ["left", "up"]);
  await waitFor(() => rejectTarget, "pending target FieldPlan read");
  await waitForBusinessTicks();
  rejectTarget(Object.assign(new Error("target plan unavailable"), { name: "ContentReadError", code: "CONTENT_UNAVAILABLE" }));
  await settle();
  await waitForBusinessTicks();

  const xs = harness.domain().updates
    .flatMap((update) => update.nodes ?? [])
    .filter((node) => node.key === "player:adventure" && node.attrs?.set?.["world-x"] !== undefined)
    .map((node) => Number(node.attrs.set["world-x"]));
  assert.ok(xs.length >= 2, `movement must continue while prepare is pending and after it fails: ${JSON.stringify(xs)}`);
  for (let index = 1; index < xs.length; index += 1) {
    assert.ok(xs[index] <= xs[index - 1], `source movement rewound at ${xs[index - 1]} -> ${xs[index]}`);
  }
  assert.equal(harness.domain().replacements.length, 0, "failed prepare never replaces the source scene");
});

test("M6: frame cancellation aborts an in-flight target FieldPlan read", async (t) => {
  let targetReadStarted = false;
  let targetReadAborted = false;
  const content = createContentHarness({ fieldPlan: fieldPlanAtPortal() });
  const baseRecord = content.record.bind(content);
  content.record = async (databasePath, namespace, key, options) => {
    if (key === fieldPlanContentKey("222000001")) {
      targetReadStarted = true;
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          targetReadAborted = true;
          reject(contentReadError("CONTENT_CANCELLED"));
        }, { once: true });
      });
    }
    return baseRecord(databasePath, namespace, key, options);
  };
  const harness = startMapFrame({ content });
  t.after(() => harness.frame.abort());
  await waitFor(() => harness.domain(), "portal source scene");
  openContactGate(harness);
  pressDirection(harness, "up", ["up"]);
  await waitFor(() => targetReadStarted, "target FieldPlan read");

  harness.frame.abort();
  assert.deepEqual(await harness.outcome, { type: "cancelled" });
  await waitFor(() => targetReadAborted, "target FieldPlan abort");
  assert.equal(harness.domain().replacements.length, 0);
});

test("M6: replace failure preserves the source scene and reports the stable transaction code", async (t) => {
  const domains = createDomainHarness({ failReplace: true });
  const harness = startMapFrame({
    domains,
    content: createContentHarness({ fieldPlan: fieldPlanAtPortal() }),
  });
  t.after(() => harness.frame.abort());
  await waitFor(() => harness.domain(), "portal source scene");
  openContactGate(harness);
  pressDirection(harness, "up", ["up"]);

  await waitFor(() => harness.domain().closed, "failed target replacement closes the source");
  const failure = await harness.outcome;
  assert.equal(failure.type, "failed");
  assert.equal(failure.error.code, "ADVENTURE_PORTAL_SCENE_REPLACE_FAILED");
  assert.equal(harness.domain().initialState.roots[0].children[0].data.mapId, "222000000");
  assert.equal(harness.domain().replacements.length, 0, "a rejected replace cannot install the target tree");
  assert.equal(harness.domain().closed, true);
});

// ---------------------------------------------------------------------------
// T3 — Adventure Map failure and cancellation paths
// ---------------------------------------------------------------------------

test("T3: missing FieldPlan Content fails with the stable field-unavailable code", async () => {
  const harness = startMapFrame({
    content: createContentHarness({ recordError: contentReadError("CONTENT_NOT_FOUND") }),
  });
  const failure = await harness.outcome;
  assert.equal(failure.type, "failed");
  assert.equal(failure.error.code, "ADVENTURE_FIELD_CONTENT_UNAVAILABLE");
  assert.equal(harness.domains.length, 0);
});

test("T3: cancellation and initialization failures release every resource", async () => {
  const activeHarness = startMapFrame();
  activeHarness.frame.abort();
  assert.deepEqual(await activeHarness.outcome, { type: "cancelled" });

  const createRenderDomain = () => { throw new Error("renderer refused"); };
  const frame = createFrame();
  const scope = Object.freeze({
    signal: new AbortController().signal,
    state: {}, events: {},
    content: createContentHarness(),
    viewport: createViewportHarness().viewport,
    presentationEvents: createPresentationEventsHarness().client,
    createRenderDomain,
  });
  const domainFailure = await mapSubsystem(scope).frame(frame);
  assert.equal(domainFailure.type, "failed");
  assert.equal(domainFailure.error.code, "ADVENTURE_MAP_INIT_FAILED", "mid-initialization throw maps to the init failure code");
});

test("T3: a Viewport projection failure uses its own stable code", async () => {
  const domains = createDomainHarness({ failOnAttr: "camera-y" });
  const harness = startMapFrame({ domains });
  const outcome = harness.outcome;
  await settle();
  harness.viewportHarness.notify({ width: 1280, height: 480 });
  const failure = await outcome;
  assert.equal(failure.type, "failed");
  assert.equal(failure.error.code, "ADVENTURE_VIEWPORT_PROJECTION_FAILED");
  assert.equal(harness.domain().closed, true);
  assert.equal(harness.viewportHarness.unsubscribeCount, 1);
  assert.equal(harness.eventsHarness.listeners[0].closed, true);
});


async function mobTravelPlans() {
  const { buildCanonicalAdventureMapSimulationPlanContent } = await import("../scripts/pwa/read-adventure-map-simulation-plan.mjs");
  const { createMovementStateForMap } = await import("../../../src/simulation/movement/movement-step.mjs");
  const ids = ["222010000", "222010001"], plans = [];
  for (let i = 0; i < ids.length; i++) {
    const { plan: mobPlan } = await buildCanonicalAdventureMapSimulationPlanContent({ mapId: ids[i] });
    const { plan } = await buildCanonicalAdventureFieldPlanContent({ mapId: ids[i], mobPlan });
    const m = createMovementStateForMap({ ...plan.fieldState.player, platform: plan.fieldState.player.zM,
      mapEnvironment: plan.mapEnvironment, segments: plan.footholdCollisionPlan.segments });
    plans.push({ ...plan, portalLogicalIndex: { formatVersion: 1, mapId: ids[i], entries: [{ sourceOrder: 0,
      name: "test", type: 3, x: m.worldX, y: m.worldY + 10, targetMap: Number(ids[1 - i]), targetName: "test", enabled: true }] } });
  }
  return plans;
}

test("M8.2: published bootstrap portal to the original shaft stays active", async (t) => {
  const { buildCanonicalAdventureMapSimulationPlanContent: buildMob } = await import("../scripts/pwa/read-adventure-map-simulation-plan.mjs");
  const plans = [];
  for (const mapId of ["222000000", "222000001"]) {
    const { plan: mobPlan } = await buildMob({ mapId });
    plans.push((await buildCanonicalAdventureFieldPlanContent({ mapId, mobPlan })).plan);
  }
  const h = startMapFrame({ content: createContentHarness({ fieldPlan: fieldPlanAtPortal(plans[0]), targetFieldPlan: plans[1] }) });
  t.after(() => h.frame.abort()); await waitFor(() => h.domain(), "published bootstrap scene");
  openContactGate(h);
  pressDirection(h, "up", ["up"]);
  await waitFor(() => h.domain().closed || h.domain().replacements.length, "original shaft commit");
  if (h.domain().closed) assert.fail(JSON.stringify(await h.outcome));
  await waitForBusinessTicks();
  if (h.domain().closed) assert.fail(JSON.stringify(await h.outcome));
  assert.equal(h.domain().replacements[0].roots[0].children[0].data.mapId, "222000001");
});

test("M8.2: live Subsystem patrols current Mob population and restores A-B-A with fresh render keys", async (t) => {
  const {createMapInstanceAllocator, createMapRuntime, mobPosition} = await import('../systems/adventure-map/map/map-runtime-state.mjs');
  const {stepMobSimulation} = await import('../systems/adventure-map/combat/mob/mob-simulation.mjs');
  const [a, b] = await mobTravelPlans(); let releaseTarget;
  const clock = controlledBusinessClock(t);
  const content = { ...contactContent, record: async (_db, _ns, key) => {
    if (attackContentRecord(_ns,key)) return attackContentRecord(_ns,key);
    if (key === FIELD_PLAN_KEY || key === fieldPlanContentKey(a.mapId)) return { value: a };
    if (key === fieldPlanContentKey(b.mapId)) return new Promise((resolve) => { releaseTarget = () => resolve({ value: b }); });
    throw new Error("unexpected read");
  } };
  const h = startMapFrame({ content, params: { mapStateCache: { maxInactiveMaps: 2, inactiveTtlMs: 10000 } } });
  t.after(() => h.frame.abort()); await waitFor(() => h.domain(), "Mob scene");
  openContactGate(h);
  const first = h.domain().initialState.roots[0].children[0].children.filter((n) => n.children?.[0]?.tag === "ms-mob");
  assert.equal(first.length, a.mobPlan.placements.length);
  clock.advance(60); pressDirection(h, "up"); clock.advance(COVER_MS); await waitFor(() => releaseTarget, "deferred Mob target");
  clock.advance(100);
  assert.equal(h.domain().replacements.length, 0);
  assert.ok(h.domain().updates.flatMap((u) => u.nodes).some((n) => n.key === first[0].key));
  // Only nearby hosts receive patrol frames. Replay the source clock to
  // check every restored mob, including those without a departure patch.
  const reference = createMapRuntime(a.mobPlan, createMapInstanceAllocator());
  // In this fixture the first visible patrol moves on every 20ms wake.
  // Loop timestamps now describe sprite frames, not elapsed simulation time.
  const steps = h.domain().publications.filter(({patch, update}) =>
    (patch?.ops ?? update?.nodes ?? []).some(n => n.key === first[0].key && n.attrs?.set?.['world-x'] !== undefined));
  const elapsed = steps.length * 20;
  assert.ok(elapsed >= 60 && elapsed <= 60 + COVER_MS);
  for (let time = 0; time < elapsed; time += 20) stepMobSimulation(reference);
  const sourceKeys = new Set(first.map(n => n.key));
  releaseTarget(); await waitFor(() => h.domain().replacements.length === 1, "Mob cross-map commit");
  openContactGate(h);
  const readsBeforeReturn = h.domain().updates.length;
  clock.advance(60); pressDirection(h, "up", []); pressDirection(h, "up", ["up"]); clock.advance(COVER_MS);
  await waitFor(() => h.domain().replacements.length === 2, "Mob cached return");
  const returned = h.domain().replacements[1].roots[0].children[0].children.filter((n) => n.children?.[0]?.tag === "ms-mob");
  assert.equal(returned.length, first.length);
  // Bindings are allocated in population order, then sorted by paint depth.
  const serial = node => Number(/:v(\d+):host$/.exec(node.key)[1]);
  returned.sort((a, b) => serial(a) - serial(b));
  for (let i = 0; i < first.length; i++) {
    assert.ok(!sourceKeys.has(returned[i].key));
    const point = mobPosition(reference.plan, reference.mobs[i]);
    assert.equal(Number(returned[i].attrs["world-x"]), point.worldX);
    assert.equal(Number(returned[i].attrs["world-y"]), point.worldY);
  }
  assert.ok(h.domain().updates.slice(readsBeforeReturn).flatMap((u) => u.nodes).every((n) => !sourceKeys.has(n.key)));
  assert.ok(h.domain().updates.flatMap((u) => u.nodes).filter((n) => n.key.startsWith("mob:")).every((n) => !n.data));
  h.frame.abort(); assert.deepEqual(await h.outcome, { type: "cancelled" });
});

test("M8.2: malformed target is rejected while unexpected prepare exceptions terminate the Frame", async (t) => {
  const [a, b] = await mobTravelPlans(); let failure = "invalid", attempts = 0;
  const content = { ...contactContent, record: async (_db, _ns, key) => {
    if (attackContentRecord(_ns,key)) return attackContentRecord(_ns,key);
    if (key === FIELD_PLAN_KEY) return { value: a };
    attempts++;
    if (failure === "invalid") return { value: { ...b, mobPlan: undefined } };
    throw new Error("unexpected programmer failure");
  } };
  const h = startMapFrame({ content }); t.after(() => h.frame.abort());
  await waitFor(() => h.domain(), "Mob scene");
  openContactGate(h);
  pressDirection(h, "up");
  await waitFor(() => attempts === 1, "malformed target read");
  await waitForBusinessTicks();
  assert.equal(h.domain().closed, false); assert.equal(h.domain().replacements.length, 0);
  failure = "fatal"; pressDirection(h, "up", []); pressDirection(h, "up", ["up"]);
  await waitFor(() => h.domain().closed, "exit after unexpected target error");
  assert.equal(attempts, 2);
  const outcome = await h.outcome;
  assert.equal(outcome.type, "failed"); assert.equal(h.domain().closed, true);
});

test("M8.2: a skill body replacement preserves the latest Mob pose and animation phase", async (t) => {
  const a = await stationaryContactPlan();
  a.fieldState.player.worldX = -780;
  const clock = controlledBusinessClock(t);
  const content = createContentHarness({ fieldPlan: a });
  Object.assign(content,contactContent);
  const h = startMapFrame({ content }); t.after(() => h.frame.abort());
  await waitFor(() => h.domains.length === 2, "Mob and skill scene");
  openContactGate(h);
  const mobs = h.domain().initialState.roots[0].children[0].children.filter((n) => n.children?.[0]?.tag === "ms-mob");
  // Sample past the first loop frame; an unchanged frame carries no age patch.
  clock.advance(400);
  pressDirection(h, "west", []);
  assert.equal(h.domain().replacements.length, 0);
  assert.ok(h.domain().patches.some(p => p.ops.some(op => op.node?.tag === 'ms-morph')), "skill swaps the player body");
  const latest = new Map(mobs.flatMap((n) => [n, n.children[0]]).map((n) => [n.key, { ...n.attrs }]));
  for (const n of h.domain().updates.flatMap((u) => u.nodes)) if (latest.has(n.key)) Object.assign(latest.get(n.key), n.attrs?.set);
  const replaced = currentField(h).children.filter((n) => n.children?.[0]?.tag === "ms-mob");
  assert.equal(replaced.length, mobs.length);
  assert.ok(mobs.some((n) => latest.get(n.children[0].key)["elapsed-ms"] !== n.children[0].attrs["elapsed-ms"]), "phase has advanced before replacement");
  for (const n of replaced.flatMap((n) => [n, n.children[0]])) {
    const expected = { ...latest.get(n.key) }, actual = { ...n.attrs };
    delete expected["stack-rank"]; delete actual["stack-rank"];
    assert.deepEqual(actual, expected, n.key);
  }
});

test('water pt3 runtime: ready gate then one automatic cross-map commit without input', async t => {
  const source=(await buildCanonicalAdventureFieldPlanContent({gameRoot:repoRootPath,mapId:'230030100'})).plan;
  const target=(await buildCanonicalAdventureFieldPlanContent({gameRoot:repoRootPath,mapId:'230030101'})).plan;
  const portal=source.portalLogicalIndex.entries.find(p=>p.name==='out00');
  const plan={...source,fieldState:{...source.fieldState,player:{...source.fieldState.player,worldX:portal.x,worldY:portal.y}}};
  const content=createContentHarness({fieldPlan:plan,targetFieldPlan:target});
  const h=startMapFrame({content});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'automatic source');
  await waitForBusinessTicks();
  const targetReads=()=>content.calls.filter(c=>c.key===fieldPlanContentKey(target.mapId)).length;
  assert.equal(targetReads(),0,'loading scene must not start travel');
  openContactGate(h);
  await waitFor(()=>h.domain().replacements.some(r=>r.roots[0].children[0].data.mapId===target.mapId),'automatic target');
  await waitForBusinessTicks();
  assert.equal(targetReads(),1);
  assert.equal(h.domain().replacements.filter(r=>r.roots[0].children[0].data.mapId===target.mapId).length,1);
});

test('water pt3 runtime: failed preparation does not loop or roll back movement; cancellation discards late target', async t => {
  const source=(await buildCanonicalAdventureFieldPlanContent({gameRoot:repoRootPath,mapId:'230030100'})).plan;
  const target=(await buildCanonicalAdventureFieldPlanContent({gameRoot:repoRootPath,mapId:'230030101'})).plan;
  const p=source.portalLogicalIndex.entries.find(p=>p.name==='out00');
  const plan={...source,fieldState:{...source.fieldState,player:{...source.fieldState.player,worldX:p.x,worldY:p.y}}};
  for(const mode of ['failure','cancel']) {
    const content=createContentHarness({fieldPlan:plan,targetFieldPlan:target});
    const original=content.record;let attempts=0,resolve;
    content.record=async(...args)=>{
      if(args[2]!==fieldPlanContentKey(target.mapId))return original(...args);
      attempts++;
      if(mode==='failure')throw contentReadError('CONTENT_NOT_FOUND');
      return new Promise(r=>{resolve=r;});
    };
    const h=startMapFrame({content});t.after(()=>h.frame.abort());
    await waitFor(()=>h.domain(),'automatic source');openContactGate(h);
    await waitFor(()=>attempts===1,'automatic prepare');
    if(mode==='cancel') {h.frame.abort();resolve({value:target});await settle();}
    else {
      const before=h.domain().updates.length;await waitForBusinessTicks();
      assert.ok(h.domain().updates.length>before,'source keeps simulating after read failure');
      assert.equal(attempts,1,'continuous overlap must not retry each tick');
      h.frame.abort();
    }
    assert.equal(h.domain().replacements.length,0);
    assert.deepEqual(await h.outcome,{type:'cancelled'});
  }
});

test('pt3 same-map runtime commits once and suppresses reciprocal arrival overlap', async t => {
  const {createMovementStateForMap}=await import('../../../src/simulation/movement/movement-step.mjs');
  const player=createMovementStateForMap({...canonicalFieldPlan.fieldState.player,
    mapEnvironment:canonicalFieldPlan.mapEnvironment,segments:canonicalFieldPlan.footholdCollisionPlan.segments});
  const entry={sourceOrder:0,name:'auto',type:3,x:player.worldX,y:player.worldY+10,
    targetMap:Number(canonicalFieldPlan.mapId),targetName:'back',enabled:true};
  const plan={...canonicalFieldPlan,portalLogicalIndex:{formatVersion:1,mapId:canonicalFieldPlan.mapId,
    entries:[entry,{...entry,sourceOrder:1,name:'back',x:player.worldX+200,targetName:'auto'}]}};
  const h=startMapFrame({content:createContentHarness({fieldPlan:plan,targetFieldPlan:plan})});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'same map automatic source');openContactGate(h);
  await waitFor(()=>playerX(currentField(h))===entry.x+200,'automatic same map commit');
  await waitForBusinessTicks();assert.equal(h.domain().replacements.length,0);
  const moves=h.domain().publications.flatMap(({patch,update})=>playerMoves(patch?.ops ?? update.nodes));
  assert.deepEqual(moves,[entry.x+200],'no second jump while the reciprocal portal overlaps');
  const root=currentField(h);
  assert.equal(root.data.mapId,plan.mapId);
  assert.equal(Number(root.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).attrs['world-x']),entry.x+200);
});

let m85Sources;
async function m85FormalFixture({cross=false}={}) {
  m85Sources??=Promise.all([
    import('../scripts/pwa/read-mob-ordinary-attack-content.mjs').then(m=>m.buildCanonicalMobOrdinaryAttackContent()),
    import('../scripts/pwa/read-adventure-skill-content.mjs').then(m=>m.buildCanonicalAdventureSkillContent({playerAttackFormat:2})),
  ]);
  const [ordinary,skills]=await m85Sources;
  const player=JSON.parse(skills.entries.find(e=>e.namespace==='struct.AdventurePlayerAttackPlan').bytes);
  const {buildCanonicalAdventureMapSimulationPlanContent:buildMob}=await import('../scripts/pwa/read-adventure-map-simulation-plan.mjs');
  const plans=[];
  for(const mapId of ['200030000',...(cross?['200010000']:[])]){
    const {plan:mobPlan}=await buildMob({mapId,formatVersion:4,ordinaryContent:ordinary});
    plans.push(structuredClone((await buildCanonicalAdventureFieldPlanContent({mapId,mobPlan})).plan));
  }
  const plan=plans[0],target=plans[1]??plan;
  Object.assign(plan.fieldState.player,{worldX:-740,worldY:-265,layer:3,zM:15});
  plan.portalLogicalIndex={formatVersion:1,mapId:plan.mapId,entries:[
    {sourceOrder:0,name:'combat',type:1,x:-740,y:-255,targetMap:Number(target.mapId),targetName:'arrival',enabled:true},
    {sourceOrder:1,name:'arrival',type:3,x:-950,y:-255,targetMap:Number(plan.mapId),targetName:'combat',enabled:false}]};
  if(cross)target.portalLogicalIndex={formatVersion:1,mapId:target.mapId,entries:[
    {sourceOrder:0,name:'arrival',type:3,x:target.fieldState.player.worldX,y:target.fieldState.player.worldY+10,targetMap:Number(plan.mapId),targetName:'combat',enabled:true}]};
  const base=createContentHarness({fieldPlan:plan,targetFieldPlan:target});
  const content={...base,async record(db,ns,key,options){
    if(ns==='struct.AdventureMobOrdinaryAttackPlan'&&key==='m85.mob-ordinary-attack')return {value:ordinary.plan};
    if(ns==='struct.AdventurePlayerAttackPlan'&&key==='m85.player-attack')return {value:player};
    if(ns===FIELD_PLAN_NAMESPACE&&key===fieldPlanContentKey(plan.mapId))return {value:plan};
    return base.record(db,ns,key,options);
  }};return {plan,target,content};
}
const ordinaryNodes=root=>root.children.filter(n=>n.key.startsWith('ordinary:'));

for (const formatVersion of [3, 4]) for (const morph of (formatVersion === 4 ? [false, true] : [true])) {
  for (const [action, x] of [['ladder', -84], ['rope', -102]]) {
    test(`issue #73: v${formatVersion} formal ${morph ? 'morph' : 'avatar'} ${action} advances, holds and resumes its own clip`, async t => {
      const existing = await m85FormalFixture();
      const [ordinary] = await m85Sources;
      const {buildCanonicalAdventureMapSimulationPlanContent:buildMob}=await import('../scripts/pwa/read-adventure-map-simulation-plan.mjs');
      const {plan:mobPlan}=await buildMob({mapId:'200082200',formatVersion,...(formatVersion===4?{ordinaryContent:ordinary}:{})});
      const plan=structuredClone((await buildCanonicalAdventureFieldPlanContent({mapId:'200082200',mobPlan})).plan);
      Object.assign(plan.fieldState.player,{worldX:x,worldY:-1542});
      const content={...existing.content,async record(db,ns,key,options){
        if(ns===FIELD_PLAN_NAMESPACE && (key===FIELD_PLAN_KEY || key===fieldPlanContentKey(plan.mapId)))return {value:plan};
        return existing.content.record(db,ns,key,options);
      }};
      const clock=controlledBusinessClock(t),h=startMapFrame({content});t.after(()=>h.frame.abort());
      await waitFor(()=>h.domain(),'issue #73 scene');openContactGate(h);
      const player=()=>currentField(h).children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY);
      const body=()=>player().children[0];
      if(morph)pressDirection(h,'west',[]);
      assert.equal(body().tag,morph?'ms-morph':'ms-avatar');
      const direction=action==='ladder'?'up':'down';
      if(action==='ladder'){
        pressDirection(h,'south',['up','south']);clock.advance(20);
      }
      pressDirection(h,direction,[direction]);
      for(let i=0;i<150 && body().attrs.action!==action;i++){
        clock.advance(20);
        if(h.domain().closed)assert.fail(JSON.stringify(await h.outcome));
      }
      assert.equal(body().attrs.action,action,'authoritative movement selects the correct climb clip');
      const clip=morph?body().data.actions[action]:body().children.find(n=>n.tag==='ms-action'&&n.attrs.name===action).data.clip;
      const entryY=Number(player().attrs['world-y']);clock.advance(160);
      assert.ok(direction==='up'?Number(player().attrs['world-y'])<entryY:Number(player().attrs['world-y'])>entryY);
      assert.equal(body().attrs.action,action);
      const elapsed=Number(body().attrs['elapsed-ms']);assert.ok(elapsed>0);
      assert.equal(Number(body().attrs['frame-index']),seekClipPresentation(clip,elapsed).frameIndex);
      h.eventsHarness.dispatch('controls.state','input.state',{down:[]});
      const paused={y:player().attrs['world-y'],elapsed:body().attrs['elapsed-ms'],frame:body().attrs['frame-index']};
      clock.advance(400);
      assert.deepEqual({y:player().attrs['world-y'],elapsed:body().attrs['elapsed-ms'],frame:body().attrs['frame-index']},paused);
      pressDirection(h,direction,[direction]);clock.advance(160);
      assert.equal(body().attrs.action,action);
      assert.equal(Number(body().attrs['elapsed-ms']),elapsed+160);
      assert.equal(Number(body().attrs['frame-index']),seekClipPresentation(clip,elapsed+160).frameIndex);
      assert.equal(validateFieldTree(currentField(h)).ok,true);
      h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
    });
  }
}

function startM85PlayerHit(h,clock){
  const gate=openContactGate(h);pressDirection(h,'west',[]);pressDirection(h,'north',[]);clock.advance(280);
  assert.ok(outgoingNumbers(currentField(h)).length>0,'real V positive grants aggro');return gate;
}
function untilM85Source(h,clock){
  for(let i=0;i<150&&!ordinaryNodes(currentField(h)).some(n=>n.key.includes(':effect'));i++){
    clock.advance(20);if(h.domain().closed)break;
  }
  assert.equal(h.domain().closed,false,'formal v4 frame stays active');
  const effect=ordinaryNodes(currentField(h)).find(n=>n.key.includes(':effect'));assert.ok(effect,'ordinary source effect from positive-player aggro');return effect;
}

test('M8.5 formal Controls/clock: positive V grants aggro, loading freezes the ordinary attack and retry resumes it with unified incoming',async t=>{
  contactMissSeed(t);
  const fixture=await m85FormalFixture(),clock=controlledBusinessClock(t),h=startMapFrame({content:fixture.content});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M85 initialized');clock.advance(160);assert.equal(ordinaryNodes(currentField(h)).length,0);
  const gate=startM85PlayerHit(h,clock),source=untilM85Source(h,clock);
  const body=currentField(h).children.find(n=>n.children?.[0]?.tag==='ms-mob'&&n.children[0].attrs.action.startsWith('attack'));
  assert.ok(body);const bodyKey=body.key,age=Number(body.children[0].attrs['elapsed-ms']);
  const before=currentField(h);
  gate();clock.advance(1620,160);
  assert.deepEqual(currentField(h),before,'loading preserves the source effect and suspends release');
  gate.ready();clock.advance(20);
  const continued=currentField(h).children.find(n=>n.key===bodyKey);
  assert.equal(Number(continued.children[0].attrs['elapsed-ms']),age+20);
  assert.ok(ordinaryNodes(currentField(h)).some(n=>n.key===source.key));
  for(let i=0;i<300&&!ordinaryNodes(currentField(h)).some(n=>n.key.includes(':hit:'));i++){clock.advance(20);if(h.domain().closed)break;}
  assert.equal(h.domain().closed,false);const root=currentField(h);assert.ok(ordinaryNodes(root).some(n=>n.key.includes(':hit:')));
  assert.equal(incomingNumbers(root).length,1);assert.equal(validateFieldTree(root).ok,true);
  h.frame.abort();await h.outcome;assert.equal(clock.timers,0);assert.ok(h.domains.every(d=>d.closed));
});

test('M8.5 formal same-map Portal cancels current ordinary visuals and keeps population/body identities',async t=>{
  contactMissSeed(t);
  const fixture=await m85FormalFixture(),clock=controlledBusinessClock(t),h=startMapFrame({content:fixture.content});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M85 teleport');startM85PlayerHit(h,clock);untilM85Source(h,clock);
  const before=currentField(h),ids=before.children.filter(n=>n.children?.[0]?.tag==='ms-mob').map(n=>[n.key,n.children[0].key]);
  pressDirection(h,'up',['up']);const after=currentField(h);
  assert.equal(h.domain().closed,false);assert.equal(ordinaryNodes(after).length,0);
  assert.deepEqual(after.children.filter(n=>n.children?.[0]?.tag==='ms-mob').map(n=>[n.key,n.children[0].key]),ids);
  assert.ok(Math.abs(Number(after.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).attrs['world-x'])+950)<1);
  clock.advance(20);assert.equal(ordinaryNodes(currentField(h)).length,0,'cancelled releases do not sweep the teleport path');
});

test('M8.5 formal cross-map prepare keeps the current source effect; Frame close rejects a late target plan',async t=>{
  contactMissSeed(t);
  const fixture=await m85FormalFixture({cross:true}),clock=controlledBusinessClock(t);
  let resolveTarget,requested=false;const targetGate=new Promise(resolve=>resolveTarget=resolve),baseRecord=fixture.content.record;
  fixture.content.record=async(db,ns,key,options)=>{
    if(key!==fieldPlanContentKey(fixture.target.mapId))return baseRecord(db,ns,key,options);
    requested=true;
    return targetGate;
  };
  const h=startMapFrame({content:fixture.content});t.after(()=>h.frame.abort());await waitFor(()=>h.domain(),'M85 pending portal');
  startM85PlayerHit(h,clock);const effect=untilM85Source(h,clock);pressDirection(h,'up',['up']);clock.advance(20);
  assert.ok(ordinaryNodes(currentField(h)).some(n=>n.key===effect.key),'preparing does not pre-clear source effect');
  clock.advance(160);await waitFor(()=>requested,'deferred v4 target read');
  const publications=h.domain().publications.length;h.frame.abort();await h.outcome;
  resolveTarget({value:fixture.target});await settle();await settle();assert.equal(h.domain().publications.length,publications);
  assert.equal(clock.timers,0);assert.ok(h.domains.every(d=>d.closed));
});

test('M8.5 formal cross-map accepts a new epoch and returns cached population with fresh visuals',async t=>{
  contactMissSeed(t);
  const fixture=await m85FormalFixture({cross:true}),clock=controlledBusinessClock(t),h=startMapFrame({content:fixture.content});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'M85 round trip');startM85PlayerHit(h,clock);untilM85Source(h,clock);
  const ids=currentField(h).children.filter(n=>n.children?.[0]?.tag==='ms-mob').map(n=>n.key);
  pressDirection(h,'up',['up']);clock.advance(180);await waitFor(()=>h.domain().closed||currentField(h).data.mapId===fixture.target.mapId,'v4 target acceptance');
  if(h.domain().closed)assert.fail(JSON.stringify(await h.outcome));assert.equal(ordinaryNodes(currentField(h)).length,0);assert.equal(validateFieldTree(currentField(h)).ok,true);
  openContactGate(h);pressDirection(h,'up',[]);pressDirection(h,'up',['up']);
  clock.advance(180);await waitFor(()=>h.domain().closed||currentField(h).data.mapId===fixture.plan.mapId,'v4 cached return');
  if(h.domain().closed)assert.fail(JSON.stringify(await h.outcome));const back=currentField(h);
  assert.equal(ordinaryNodes(back).length,0);assert.equal(back.children.filter(n=>n.children?.[0]?.tag==='ms-mob').length,ids.length);
  assert.ok(back.children.filter(n=>n.children?.[0]?.tag==='ms-mob').every(n=>!ids.includes(n.key)),'new scene uses fresh visual identities');
  openContactGate(h);clock.advance(20);assert.equal(validateFieldTree(currentField(h)).ok,true);
});

test('M8.5 formal target content failure keeps the source effect and actor identities',async t=>{
  contactMissSeed(t);
  const fixture=await m85FormalFixture({cross:true}),clock=controlledBusinessClock(t),record=fixture.content.record;
  let failed=false;
  fixture.content.record=async(db,ns,key,options)=>{
    if(key===fieldPlanContentKey(fixture.target.mapId)){failed=true;throw contentReadError('CONTENT_NOT_FOUND');}
    return record(db,ns,key,options);
  };
  const h=startMapFrame({content:fixture.content});t.after(()=>h.frame.abort());await waitFor(()=>h.domain(),'M85 failed prepare');
  startM85PlayerHit(h,clock);const source=untilM85Source(h,clock),before=currentField(h);
  pressDirection(h,'up',['up']);clock.advance(180);await waitFor(()=>failed,'failed v4 target read');await settle();assert.equal(h.domain().closed,false);
  assert.equal(currentField(h).data.mapId,fixture.plan.mapId);assert.ok(ordinaryNodes(currentField(h)).some(n=>n.key===source.key));
  assert.deepEqual(currentField(h).children.filter(n=>n.children?.[0]?.tag==='ms-mob').map(n=>n.key),before.children.filter(n=>n.children?.[0]?.tag==='ms-mob').map(n=>n.key));
  clock.advance(20);assert.ok(ordinaryNodes(currentField(h)).some(n=>n.key===source.key));
});

test('M8.5 formal Portal publication rejection preserves source state and permits a fresh retry, for same/cross map',async t=>{
  const handler=observeHandler(t);
  contactMissSeed(t);
  for(const cross of [false,true]){
    const fixture=await m85FormalFixture({cross}),clock=controlledBusinessClock(t),h=startMapFrame({content:fixture.content});t.after(()=>h.frame.abort());
    await waitFor(()=>h.domain(),'M85 rejected publication');startM85PlayerHit(h,clock);const source=untilM85Source(h,clock);
    const before=currentField(h), domain=h.domain(), replace=domain.replace;
    const owner=handler(), snapshot=!cross && sourceSnapshot(h,owner);
    const failure=!cross && rejectArrival(domain,'patch',-950);
    const rejected=cross?[]:failure.rejected;
    if(cross)domain.replace=state=>{
      if(state.roots[0].children[0].data.mapId!==fixture.target.mapId)return replace(state);
      rejected.push(state);throw Error('controlled Portal replace rejection');
    };
    pressDirection(h,'up',['up']);if(cross)clock.advance(180);
    await waitFor(()=>rejected.length>0,cross?'rejected cross-map publication':'rejected same-map publication');
    await settle();assert.equal(rejected.length,1);
    if(!cross){
      assert.deepEqual(currentField(h),before);
      assert.deepEqual(sourceSnapshot(h,owner),snapshot);
    }
    assert.equal(h.domain().closed,false);assert.equal(currentField(h).data.mapId,fixture.plan.mapId);
    assert.ok(ordinaryNodes(currentField(h)).some(n=>n.key===source.key),'rejection leaves the accepted cast/effect present');
    if(cross)domain.replace=replace;else failure.restore();
    pressDirection(h,'up',[]);pressDirection(h,'up',['up']);
    if(cross){clock.advance(180);await waitFor(()=>h.domain().closed||currentField(h).data.mapId===fixture.target.mapId,'successful retry');}
    else {assert.equal(playerX(currentField(h)),-950);assert.deepEqual(domain.patches.at(-1),rejected[0]);}
    assert.equal(h.domain().closed,false);assert.equal(ordinaryNodes(currentField(h)).length,0);
    h.frame.abort();await h.outcome;assert.equal(clock.timers,0);
  }
});

test('M8.5 formal scheduler drain of eight ticks equals eight 20ms wakeups during an accepted ordinary cast',async t=>{
  const handler=observeHandler(t),results=[],clock=controlledBusinessClock(t);
  contactMissSeed(t);
  for(const batch of [20,160]){
    const fixture=await m85FormalFixture();
    const h=startMapFrame({content:fixture.content});t.after(()=>h.frame.abort());await waitFor(()=>h.domain(),'M85 batched clock');
    startM85PlayerHit(h,clock);untilM85Source(h,clock);
    const owner=handler(), start=owner.map.simulationTimeMs;
    clock.advance(160,batch);
    assert.equal(h.domain().closed,false);
    assert.equal(owner.map.simulationTimeMs,start+160);
    const {effects,balls}=owner.combat.ordinary;
    assert.deepEqual(balls.map(b=>b.ageMs),[160]);
    assert.deepEqual(effects.map(e=>e.ageMs).sort((a,b)=>a-b),[40,160,160]);
    const root=withEffectAges(currentField(h),[...effects,...balls]);
    results.push(root.children.filter(n=>n.key===PLAYER_WORLD_ITEM_KEY||n.children?.[0]?.tag==='ms-mob'||n.tag==='ms-effect'||n.tag==='ms-damage-number')
      .map(n=>({key:n.key,attrs:n.attrs,body:n.children?.[0]?.attrs,resources:n.data.glyphs?.map(g=>g.resource.key),clip:n.data.clip})));
    h.frame.abort();await h.outcome;
  }
  assert.deepEqual(results[0],results[1]);
});

for(const method of ['update','patch']){
  test('M8.6 formal Controls retry a rejected '+method+' without advancing actors or feedback twice',async t=>{
    const fixture=await m85FormalFixture(),clock=controlledBusinessClock(t);
    const h=startMapFrame({content:fixture.content});t.after(()=>h.frame.abort());
    await waitFor(()=>h.domain(),'M86 scheduler initialized');openContactGate(h);
    pressDirection(h,'west',[]);pressDirection(h,'north',[]);
    const domain=h.domain(),publish=domain[method];
    // For patch, wait for the real V result so a rejected event also exercises the glyph cache.
    let rejected=null,accepted=null;
    domain[method]=value=>{
      if(!rejected && (method==='update'||outgoingNumbers(replayRenderOps(domain.state,value.ops).roots[0].children[0]).length)){
        rejected=value;throw Error('controlled render rejection');
      }
      if(rejected&&!accepted)accepted=value;
      return publish(value);
    };
    for(let i=0;i<30 && !rejected;i++){
      const count=domain.publications.length;
      clock.advance(40,40);
      if(rejected)assert.equal(domain.publications.length,count,'nothing else published from the rejected batch');
    }
    assert.ok(rejected,'real publication rejected');
    assert.equal(domain.closed,false);
    const count=domain.publications.length;
    clock.advance(4,4); // Wake again before another complete 20 ms has elapsed.
    assert.equal(domain.closed,false);
    assert.equal(domain.publications.length,count+1);
    assert.deepEqual(accepted,rejected,'retry publishes identical poses, event identities, ranks and ages');
    if(method==='patch')assert.ok(outgoingNumbers(currentField(h)).length);
    h.frame.abort();await h.outcome;assert.equal(clock.timers,0);
  });
}

test('M8.6 formal automatic Portal survives rejected source motion and carries the unspent ticks to arrival',async t=>{
  const {plan,content}=await m85FormalFixture();
  plan.portalLogicalIndex.entries[0].type=3;
  plan.portalLogicalIndex.entries[1].enabled=true;
  const clock=controlledBusinessClock(t),h=startMapFrame({content});t.after(()=>h.frame.abort());
  await waitFor(()=>h.domain(),'automatic v4 source');openContactGate(h);
  const domain=h.domain(),update=domain.update,count=domain.publications.length;
  domain.update=()=>{throw Error('reject source tick');};
  clock.advance(160,160);
  assert.equal(domain.closed,false);
  assert.equal(domain.publications.length,count);
  domain.update=update;
  const player=()=>currentField(h).children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY);
  clock.advance(4,4);
  assert.equal(Number(player().attrs['world-x']),plan.portalLogicalIndex.entries[1].x);
  const age=Number(player().children[0].attrs['elapsed-ms']);
  clock.advance(4,4);
  assert.equal(Number(player().children[0].attrs['elapsed-ms'])-age,140);
  assert.equal(Number(player().attrs['world-x']),plan.portalLogicalIndex.entries[1].x,'arrival overlap cannot bounce back');
  assert.equal(domain.closed,false);
});

// Keep only immutable encoded records across Frames. Every read still decodes
// a fresh object, so a fixture edit in one scenario cannot affect another.
function encodedRecords(entries) {
  return Object.freeze(entries.map(({namespace,key,body})=>Object.freeze({namespace,key,body})));
}
let skillRecords;
async function reviewedSkillRecords() {
  if (!skillRecords) {
    const {readFile}=await import('node:fs/promises');
    const archive=JSON.parse(await readFile(process.env.M86_COMPLETE_CANDIDATE,'utf8'));
    skillRecords={entries:encodedRecords(archive.entries),baseline:encodedRecords(archive.inputs.base.baseline.entries)};
  }
  const record=(ns,key,entries=skillRecords.entries)=>JSON.parse(Buffer.from(entries.find(e=>e.namespace===ns && e.key===key).body,'base64'));
  return {record,baseline:skillRecords.baseline};
}

test('DR-07 isolated packaged worker waits for target readiness and rolls back both portal directions', {
  skip: !process.env.M86_HANDOFF_BUNDLE && 'requires the isolated handoff installation package',
},async t=>{
  const {readFile}=await import('node:fs/promises');
  const bundle=JSON.parse(await readFile(process.env.M86_HANDOFF_BUNDLE,'utf8'));
  const worker=bundle.executables.find(e=>e.logicalModule==='subsystems/adventure-map.mjs').source;
  const subsystem=(await import('data:text/javascript;base64,'+Buffer.from(worker).toString('base64'))).default;
  const record=(ns,key)=>JSON.parse(Buffer.from(bundle.content.find(e=>e.namespace===ns && e.key===key).body,'base64'));
  const clock=controlledBusinessClock(t);
  for (const [from,to] of [['211040101','230040200'],['230040200','211040101']]){
    const field=record(FIELD_PLAN_NAMESPACE,fieldPlanContentKey(from));
    const target=record(FIELD_PLAN_NAMESPACE,fieldPlanContentKey(to));
    // Provide a deterministic portal edge and grounded departure for the swim map.
    for(const [map,other] of [[field,target],[target,field]]){
      const p=map.fieldState.player;
      if(map.mapId==='230040200'){
        const clearance=s=>Math.min(...map.mobPlan.placements.map(m=>
          Math.hypot((s.x1+s.x2)/2-m.worldX,s.y1-m.worldY)));
        const floor=map.footholdCollisionPlan.segments.filter(s=>s.x2-s.x1>=30 && s.y1===s.y2)
          .sort((s,t)=>clearance(t)-clearance(s))[0];
        Object.assign(p,{worldX:Math.round((floor.x1+floor.x2)/2),worldY:floor.y1-1,layer:floor.layer,zM:floor.platform});
      }
      map.portalLogicalIndex={formatVersion:1,mapId:map.mapId,entries:[
        {sourceOrder:0,name:'handoff',type:2,x:p.worldX,y:p.worldY+10,targetMap:Number(other.mapId),targetName:'handoff',enabled:true}]};
    }
    const content=createContentHarness({fieldPlan:field,targetFieldPlan:target});
    const original=content.record;
    content.record=async(db,ns,key,opts)=>ns===FIELD_PLAN_NAMESPACE?original(db,ns,key,opts):{value:record(ns,key)};
    const sessionEvents=createSessionEventHarness(),subscribe=sessionEvents.client.subscribe;
    sessionEvents.client={...sessionEvents.client,subscribe(channels,listener){
      const sub=subscribe(channels,listener);
      if(!channels.includes('adventure.skill-handoff'))return sub;
      let finish;
      return {closed:new Promise(resolve=>{finish=resolve;}),close(){sub.close();finish({reason:'closed'});}};
    }};
    const domains=createDomainHarness(),createDomain=domains.createRenderDomain;
    let rejectOpen=false;
    domains.createRenderDomain=state=>{
      if(rejectOpen && state.roots[0].attrs['handoff-from']===from){
        rejectOpen=false;
        throw Error('injected target domain rejection');
      }
      return createDomain(state);
    };
    const h=startMapFrame({content,sessionEvents,subsystem,domains});t.after(()=>h.frame.abort());
    await Promise.race([waitFor(()=>h.domain(),'candidate worker initialization'),h.outcome.then(v=>assert.fail(JSON.stringify(v)))]);
    const source=h.domains.find(d=>d.initialState.roots[0].attrs['handoff-map']===from);
    assert.ok(source);
    openContactGate(h);
    if(from==='230040200')clock.advance(400);
    const replace=h.domain().replace;
    for(const fault of ['open','read','replace','none']){
      rejectOpen=fault==='open';
      pressDirection(h,'up',[]);pressDirection(h,'up',['up']);
      clock.cover();
      if(fault==='open'){
        await waitFor(()=>!rejectOpen,'rejected target resource domain');
        assert.equal(currentField(h).data.mapId,from);assert.equal(source.closed,false);
        continue;
      }
      const arriving=await waitFor(()=>h.domains.find(d=>!d.closed && d.initialState.roots[0].attrs['handoff-from']===from),`pending target manifest ${from} → ${to} (${fault})`);
      assert.equal(currentField(h).data.mapId,from);assert.equal(source.closed,false);
      const node=arriving.initialState.roots[0];
      assert.equal(node.attrs['handoff-map'],to);
      if(fault==='replace')h.domain().replace=()=>{throw Error('injected replace failure');};
      sessionEvents.dispatch('adventure.skill-handoff','skill.handoff',{domainId:'candidate',targetKey:node.key,
        data:{token:node.attrs['handoff-token'],state:fault==='read'?'error':'ready'}});
      await waitFor(()=>fault==='none'?source.closed:arriving.closed,'manifest retirement');
      h.domain().replace=replace;
      assert.equal(currentField(h).data.mapId,fault==='none'?to:from);
      assert.equal(source.closed,fault==='none');assert.equal(arriving.closed,fault!=='none');
    }
    h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});
  }
});

async function startReviewedSkillField(t,field,record,baseline,...targetFields) {
  const legacy=createContentHarness({fieldPlan:field});
  const fields=new Map([field,...targetFields.filter(Boolean)].map(plan=>[fieldPlanRecordKeyForMap(plan.mapId,field.mapId),plan]));
  let bootstrapped=false;
  const content={...legacy,async record(db,ns,key,opts){
    if(ns===FIELD_PLAN_NAMESPACE && !bootstrapped && key===FIELD_PLAN_KEY) {
      bootstrapped=true;return {value:field};
    }
    if(ns===FIELD_PLAN_NAMESPACE && fields.has(key))return {value:fields.get(key)};
    if((ns==='struct.AdventurePlayerAttackPlan'&&key==='m86.player-attack') ||
        (ns==='struct.AdventureMobSkillPlan'&&key==='m86.mob-skill.v2'))return {value:record(ns,key)};
    if(ns==='struct.AdventureMobOrdinaryAttackPlan'||ns==='struct.AdventurePlayerAttackPlan')return {value:record(ns,key,baseline)};
    return legacy.record(db,ns,key,opts);
  }};
  const h=startMapFrame({content});t.after(()=>h.frame.abort());
  await Promise.race([waitFor(()=>h.domain(),'initialized'),h.outcome.then(value=>assert.fail(JSON.stringify(value)))]);
  return h;
}

test('M8.6 formal 126/1 uses a real V hit, projects skill1 and slows held Controls movement', {
  skip: !process.env.M86_COMPLETE_CANDIDATE && 'requires verified DR-02 complete candidate',
},async t=>{
  const {prepareSkillMap,prepareSkillField,loadSkillPlayer}=await import('../systems/adventure-map/combat/mob/mob-skill-content.mjs');
  const {record,baseline}=await reviewedSkillRecords();
  const mapId='222010100',raw=record('struct.AdventureMapSimulationPlan','map.'+mapId);
  const mob5=await prepareSkillMap(raw);
  const forged=structuredClone(raw);forged.templates.at(-1).skillBindings[0].activeMotionScale=0.1;
  await assert.rejects(prepareSkillMap(forged),/payload differs/);
  const badPlayer=record('struct.AdventurePlayerAttackPlan','m86.player-attack');
  badPlayer.skills['5121005'].level=1;
  await assert.rejects(loadSkillPlayer({record:async()=>({value:badPlayer})},undefined,mob5),/payload differs/);
  await assert.rejects(prepareSkillField({mobPlan:mob5,movementConfig:{}}),/physics source mismatch/);
  const badSkill=record('struct.AdventureMobSkillPlan','m86.mob-skill.v2');
  badSkill.templates.find(t=>t.templateId==='5100005').bindings[0].releaseAgeMs=40;
  await assert.rejects(prepareSkillField({mobPlan:mob5,movementConfig:{source:{contentVersion:mob5.motionConfig.physicsVersion}}},
    {record:async()=>({value:badSkill})}),/payload differs/);
  const mob4=record('struct.AdventureMapSimulationPlan','map.'+mapId,baseline);
  const clock=controlledBusinessClock(t);contactMissSeed(t);
  const frames=[],gates=[];
  for(const mobPlan of [mob5,mob4]){
    const field=structuredClone((await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId,mobPlan})).plan);
    const spawn=raw.placements.find(p=>p.templateId==='5100005');
    Object.assign(field.fieldState.player,{worldX:spawn.worldX-90,worldY:spawn.worldY,facing:'right',layer:4,zM:3});
    const h=await startReviewedSkillField(t,field,record,baseline);
    gates.push(clock.controlMobAdmission(h));frames.push(h);
  }
  const [game,base]=frames;
  for(const h of frames){pressDirection(h,'west',[]);pressDirection(h,'north',[]);}
  const player=h=>currentField(h).children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY);
  const status=h=>currentField(h).children.find(n=>n.key.startsWith('m86:slow:'));
  const casting=()=>currentField(game).children.find(n=>n.children?.[0]?.attrs?.action==='skill1');
  clock.advance(280);
  assert.ok(outgoingNumbers(currentField(game)).length,'positive V hit');
  // Defer enemy selection while V runs so its body has finished when the source starts.
  for(const gate of gates)gate();
  clock.advance(760,80);
  assert.equal(casting(),undefined);
  for(const gate of gates)gate.ready();
  clock.advance(20);
  const source=casting();
  assert.ok(source,'skill1 started from the committed aggro');
  assert.equal(source.children[0].attrs['elapsed-ms'],'0');
  assert.equal(status(game),undefined);
  const domain=game.domain(),original=domain.patch;
  let rejected=null;
  domain.patch=value=>{
    if(!rejected && value.ops.some(op=>op.node?.key.startsWith('m86:slow:'))){
      rejected=value;throw Error('reject slow release');
    }
    return original(value);
  };
  clock.advance(20);
  assert.ok(rejected);
  assert.equal(status(game),undefined,'rejected release retains previous body and slot');
  assert.equal(casting().children[0].attrs['elapsed-ms'],'0');
  domain.patch=original;
  clock.advance(4,4);
  assert.equal(casting().children[0].attrs['elapsed-ms'],'20');
  assert.deepEqual(domain.patches.at(-1),rejected,'identical release on retry');
  const birth=status(game);
  assert.equal(birth.attrs['elapsed-ms'],'0');
  assert.equal(birth.data.clip.frames[0].resource.key,'mobSkill/126/1/affected/0');
  const resources=game.domains.find(d=>d.initialState.roots[0].tag==='ms-skill-resources').initialState.roots[0].data.resources;
  for(const f of birth.data.clip.frames)assert.ok(resources.some(r=>r.resource.contentVersion===f.resource.contentVersion && r.resource.key===f.resource.key));
  assert.equal(validateFieldTree(currentField(game)).ok,true);
  const xs=frames.map(h=>Number(player(h).attrs['world-x']));
  for(const h of frames)pressDirection(h,'right',['right']);
  clock.advance(16);
  const [slow,full]=frames.map((h,i)=>Number(player(h).attrs['world-x'])-xs[i]);
  assert.ok(full>0 && Math.abs(slow-full*0.8)<1e-6,[slow,full]);
  assert.equal(status(game).key,birth.key);
  assert.equal(status(base),undefined);
  t.diagnostic(JSON.stringify({releaseMs:20,nextStepDx:slow,baselineDx:full}));
  base.frame.abort();await base.outcome;
  pressDirection(game,'west',[]);
  const rebound=status(game);
  assert.equal(player(game).children[0].tag,'ms-avatar');
  assert.notEqual(rebound.key,birth.key,'restored body gets a new visual binding');
  assert.equal(rebound.attrs['elapsed-ms'],'20','body switch keeps the committed slot age');
  gates[0]();
  game.eventsHarness.dispatch('controls.state','input.state',{down:[]});
  clock.advance(9960,160);
  assert.equal(status(game)?.key,rebound.key,'still active at 9980 ms');
  clock.advance(20);
  assert.equal(status(game),undefined,'expires after 10000 ms of active simulation');
  assert.equal(game.domain().closed,false);
});

const reviewedCandidate = {
  skip: !process.env.M86_COMPLETE_CANDIDATE && 'requires verified DR-02 complete candidate',
};

async function combinationField(record,mapId,nextMap,{templateId,climb,arrival}) {
  const {prepareSkillMap}=await import('../systems/adventure-map/combat/mob/mob-skill-content.mjs');
  const mobPlan=await prepareSkillMap(record('struct.AdventureMapSimulationPlan','map.'+mapId));
  const field=structuredClone((await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId,mobPlan})).plan);
  let x,y;
  if (templateId) {
    const spawn=mobPlan.placements.find(p=>p.templateId===templateId);
    x=spawn.worldX-90; y=spawn.worldY;
    Object.assign(field.fieldState.player,{worldX:x,worldY:y,layer:spawn.depthAnchor.layer,zM:spawn.depthAnchor.platform,facing:'right'});
  } else if (arrival) {
    [x,y]=arrival;
  } else {
    const segment=field.ropeCollisionPlan.segments.find(r=>r.l===Number(climb==='ladder'));
    x=segment.x; y=Math.floor((segment.y1+segment.y2)/2);
  }
  // Put arrival feet at the measurement point. No exit at the climb segment, so Up can grab it.
  field.portalLogicalIndex={formatVersion:1,mapId,entries:[
    {sourceOrder:0,name:'next',type:2,x,y,targetMap:Number(nextMap),targetName:'arrival',enabled:Boolean(templateId)},
    {sourceOrder:1,name:'arrival',type:0,x,y:y+10,targetMap:Number(mapId),targetName:'arrival',enabled:false},
  ]};
  return field;
}

async function startCombinationRoute(t,clock,fields,record,baseline) {
  const h=await startReviewedSkillField(t,fields[0],record,baseline,...fields.slice(1));
  let gate=clock.controlMobAdmission(h);
  const player=()=>currentField(h).children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY);
  const slot=family=>currentField(h).children.find(n=>n.key.startsWith('m86:'+family+':'));
  const x=()=>Number(player().attrs['world-x']);
  function establishAggro() {
    if (player().children[0].tag==='ms-avatar') pressDirection(h,'west',[]);
    pressDirection(h,'north',[]);
    clock.advance(280);
    assert.ok(outgoingNumbers(currentField(h)).length,'positive V on '+currentField(h).data.mapId);
    gate();clock.advance(760,80);gate.ready();
  }
  async function travel(mapId,{advanceCover=true}={}) {
    pressDirection(h,'up',['up']);
    if(advanceCover)clock.cover();
    await waitFor(()=>currentField(h).data.mapId===mapId,'combination travel to '+mapId);
    h.eventsHarness.dispatch('controls.state','input.state',{down:[]});
    gate=clock.controlMobAdmission(h);
  }
  return {h,player,slot,x,establishAggro,travel,closeGate:()=>gate(),readyGate:()=>gate.ready()};
}

test('M8.6 formal combination carries slow and seal into cached stun, rolls back release and expires each slot', reviewedCandidate, async t=>{
  const {record,baseline}=await reviewedSkillRecords();
  const fields=await Promise.all([
    combinationField(record,'200020000','222010100',{templateId:'3000001'}),
    combinationField(record,'222010100','200030000',{templateId:'5100005'}),
    combinationField(record,'200030000','200020000',{templateId:'3000002'}),
  ]);
  const clock=controlledBusinessClock(t);
  contactMissSeed(t,5);
  const handler=observeHandler(t);
  const {h,player,slot,x,establishAggro,travel,closeGate,readyGate}=await startCombinationRoute(t,clock,fields,record,baseline);
  function age(family) {
    const logical=handler().combat[family], node=slot(family);
    const duration=node.data.clip.frames.reduce((ms,f)=>ms+f.durationMs,0);
    assert.equal(logical.elapsedMs+logical.remainingMs,{slow:10000,seal:30000,stun:5000}[family]);
    assertEffectSample(node,logical.elapsedMs % duration,logical.affected);
    return logical.elapsedMs;
  }
  establishAggro();
  await travel('222010100');
  establishAggro();
  clock.advance(40);
  assert.equal(age('slow'),0);
  await travel('200030000');
  assert.equal(age('slow'),0);
  establishAggro();
  clock.advance(40);
  assert.equal(age('seal'),0);
  const slowAtDeparture=age('slow');assert.equal(slowAtDeparture,1080);
  await travel('200020000');
  assert.equal(age('slow'),slowAtDeparture);
  assert.equal(age('seal'),0);
  clock.advance(20);
  const domain=h.domain(),replace=domain.patch;
  let rejected;
  domain.patch=value=>{
    if(value.ops.some(op=>op.node?.key.startsWith('m86:stun:'))){
      rejected=value;throw Error('reject combined stun release');
    }
    return replace(value);
  };
  clock.advance(20);
  assert.ok(rejected,'cached aggro produces stun without a new player attack');
  assert.equal(slot('stun'),undefined);
  assert.equal(age('seal'),20);
  assert.equal(age('slow'),slowAtDeparture+20);
  domain.patch=replace;
  clock.advance(4,4);
  assert.deepEqual(domain.patches.at(-1),rejected);
  const actors=['seal','stun','slow'].map(slot);
  assert.equal(new Set(actors.map(n=>n.key)).size,3);
  assert.deepEqual(actors.map(n=>Number(n.attrs['world-x'])-x()),[-16,0,16]);
  assert.deepEqual(['seal','stun','slow'].map(age),[40,0,slowAtDeparture+40]);
  assert.equal(validateFieldTree(currentField(h)).ok,true);
  closeGate();
  const initialX=x();
  pressDirection(h,'right',['right']);
  clock.advance(4976,160);
  assert.equal(slot('stun').key,actors[1].key,'stun still active at 4980 ms');
  clock.advance(20);
  assert.equal(slot('stun'),undefined);
  assert.equal(x(),initialX,'entry stun blocks held motion on its last tick');
  clock.advance(20);
  assert.ok(Math.abs(x()-initialX-0.224)<1e-6,'held movement resumes at 80% with seal and slow');
  h.eventsHarness.dispatch('controls.state','input.state',{down:[]});
  const slowAge=1080+40+5020; // Seal setup, cached stun release, then one tick beyond stun expiry.
  clock.advance(9980-slowAge,160);
  assert.equal(slot('slow').key,actors[2].key,'slow still active at 9980 ms');
  clock.advance(20);
  assert.equal(slot('slow'),undefined);
  readyGate();
  if(player().children[0].tag==='ms-morph') pressDirection(h,'west',[]);
  pressDirection(h,'west',[]);
  assert.equal(player().children[0].tag,'ms-avatar','seal alone still blocks a fresh morph');
  closeGate();
  clock.advance(29980-(10000-1080),160);
  assert.ok(slot('seal'),'seal still active at 29980 ms');
  clock.advance(20);
  assert.equal(slot('seal'),undefined);
  readyGate();
  pressDirection(h,'west',[]);
  assert.equal(player().children[0].tag,'ms-morph');
});

for (const [family,mapId,templateId] of [['slow','222010100','5100005'],['seal','200030000','3000002']]) {
  test('M8.6 formal combination stun with '+family+' restores only the permitted action',reviewedCandidate,async t=>{
    const {record,baseline}=await reviewedSkillRecords();
    const fields=await Promise.all([
      combinationField(record,'200020000',mapId,{templateId:'3000001'}),
      combinationField(record,mapId,'200020000',{templateId}),
    ]);
    const clock=controlledBusinessClock(t);
    contactMissSeed(t,16);
    const {h,player,slot,x,establishAggro,travel,closeGate,readyGate}=await startCombinationRoute(t,clock,fields,record,baseline);
    establishAggro();
    await travel(mapId);
    establishAggro();clock.advance(40);
    assert.ok(slot(family));
    await travel('200020000');clock.advance(40);
    assert.ok(slot('stun') && slot(family));
    assert.equal(slot(family==='slow'?'seal':'slow'),undefined);
    // Cancel any carried morph, then attempt a fresh cast with both controls active.
    if(player().children[0].tag==='ms-morph') pressDirection(h,'west',[]);
    pressDirection(h,'west',[]);
    assert.equal(player().children[0].tag,'ms-avatar');
    pressDirection(h,'right',['right']);
    closeGate();
    const releaseX=x();
    clock.advance(1000,160);
    const heldX=x();
    if(family==='seal') assert.ok(heldX<releaseX,'passive recoil survives stun despite held Right');
    clock.advance(4000,160);
    assert.equal(x(),heldX);
    assert.equal(slot('stun'),undefined);
    assert.ok(slot(family));
    clock.advance(20);
    assert.ok(Math.abs(x()-heldX-(family==='slow'?0.224:0.280))<1e-6);
    readyGate();pressDirection(h,'west',[]);
    assert.equal(player().children[0].tag,family==='slow'?'ms-morph':'ms-avatar');
  });
}

for (const climb of ['rope','ladder']) {
  test('M8.6 formal combination carried slow scales airborne drive and '+climb+' motion',reviewedCandidate,async t=>{
    const {record,baseline}=await reviewedSkillRecords();
    const fields=await Promise.all([
      combinationField(record,'222010100','211000000',{templateId:'5100005'}),
      combinationField(record,'211000000','222010100',{climb}),
    ]);
    const clock=controlledBusinessClock(t);
    contactMissSeed(t);
    const slow=await startCombinationRoute(t,clock,fields,record,baseline);
    slow.establishAggro();clock.advance(40);
    const base=await startCombinationRoute(t,clock,fields,record,baseline);
    // Both routes share a clock. Depart together so their first airborne tick is identical.
    const arrivals=[slow,base].map(route=>route.travel('211000000',{advanceCover:false}));
    clock.cover();
    await Promise.all(arrivals);
    assert.ok(slow.slot('slow'));
    assert.equal(base.slot('slow'),undefined);
    const pair=[slow,base];
    for (const f of pair) {
      if (f.player().children[0].tag==='ms-morph') pressDirection(f.h,'west',[]);
      f.closeGate();
      pressDirection(f.h,'right',['right']);
    }
    const y=f=>Number(f.player().attrs['world-y']);
    const [originX,originY]=[base.x(),y(base)];
    clock.advance(60);
    assert.ok(base.x()>originX && y(base)>originY,'free fall with steering');
    assert.equal(y(slow),y(base),'unchanged gravity');
    assert.ok(Math.abs(slow.x()-originX-(base.x()-originX)*0.8)<0.002,'scaled air steering');
    for(const f of pair) pressDirection(f.h,'up',['up']);
    clock.advance(20);
    for(const f of pair) assert.equal(f.player().children[0].attrs.action,climb);
    const starts=pair.map(y);
    clock.advance(100);
    assert.ok(Math.abs(y(slow)-starts[0]+12)<1e-6);
    assert.equal(y(base)-starts[1],-15);
    assert.ok(slow.slot('slow'));
  });
}

for (const [templateId,arrival,family] of [
  ['8150101',[410,1749],'slow'],['8150100',[55,821],'dispel'],
]) {
  test('M8.6 formal combination carried 126/1 meets water '+family,reviewedCandidate,async t=>{
    const {record,baseline}=await reviewedSkillRecords();
    const fields=await Promise.all([
      combinationField(record,'222010100','230040400',{templateId:'5100005'}),
      combinationField(record,'230040400','222010100',{arrival}),
    ]);
    const clock=controlledBusinessClock(t);
    contactMissSeed(t);
    const f=await startCombinationRoute(t,clock,fields,record,baseline);
    f.establishAggro();clock.advance(40);
    await f.travel('230040400');
    clock.advance(200);
    f.establishAggro();clock.advance(20);
    const caster=currentField(f.h).children.find(n=>n.children?.[0]?.data.skillTemplate===templateId && n.children[0].attrs.action==='skill1');
    assert.equal(caster?.children[0].attrs['elapsed-ms'],'0','water caster starts its reviewed skill');
    const carriedKey=f.slot('slow').key;
    clock.advance(20);
    if(family==='dispel') {
      assert.ok(f.slot('dispel'));
      assert.equal(f.player().children[0].tag,'ms-avatar');
    } else {
      assert.equal(f.slot('slow').key,carriedKey,'126/2 cannot replace a live 126/1');
    }
    assert.equal(currentField(f.h).children.filter(n=>n.key.startsWith('m86:slow:')).length,1);
    f.closeGate();clock.advance(9980-1280,160);
    assert.ok(f.slot('slow'),'original 10 s slot survives until its last tick');
    clock.advance(20);assert.equal(f.slot('slow'),undefined,'neither release refreshes the original timer');
  });
}

test('M8.6 formal combination banishment carries slow into the authored destination',reviewedCandidate,async t=>{
  const {record,baseline}=await reviewedSkillRecords();
  const {prepareSkillMap}=await import('../systems/adventure-map/combat/mob/mob-skill-content.mjs');
  const targetMap='211000000';
  const mobPlan=await prepareSkillMap(record('struct.AdventureMapSimulationPlan','map.'+targetMap));
  const target=(await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId:targetMap,mobPlan})).plan;
  const fields=await Promise.all([
    combinationField(record,'222010100','211010000',{templateId:'5100005'}),
    combinationField(record,'211010000',targetMap,{arrival:[1285,-206]}),
  ]);
  const clock=controlledBusinessClock(t);
  contactMissSeed(t,0);
  const f=await startCombinationRoute(t,clock,[...fields,target],record,baseline);
  f.establishAggro();clock.advance(40);
  await f.travel('211010000');
  clock.advance(200);
  f.establishAggro();clock.advance(20);
  const before=f.slot('slow');
  clock.advance(20);
  clock.cover();await waitFor(()=>currentField(f.h).data.mapId===targetMap,'129/4 commit with active slow');
  openContactGate(f.h);assert.equal(f.x(),-1297);
  assert.equal(f.player().attrs['world-y'],'-7');
  assert.ok(f.slot('banish'));
  assert.notEqual(f.slot('slow').key,before.key);
  clock.advance(9980-1280,160);
  assert.ok(f.slot('slow'));
  assert.equal(f.slot('banish'),undefined);
  clock.advance(20);assert.equal(f.slot('slow'),undefined);
});

test('M8.6 formal combination stun holds an attached rope and resumes held climb on expiry',reviewedCandidate,async t=>{
  const {record,baseline}=await reviewedSkillRecords();
  const mapId='200020000';
  const {prepareSkillMap}=await import('../systems/adventure-map/combat/mob/mob-skill-content.mjs');
  const mobPlan=await prepareSkillMap(record('struct.AdventureMapSimulationPlan','map.'+mapId));
  const field=structuredClone((await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId,mobPlan})).plan);
  const spawn=mobPlan.placements.find(p=>p.templateId==='3000001');
  const rope=field.ropeCollisionPlan.segments.find(r=>r.x===910);
  const x=spawn.worldX+70;
  Object.assign(field.fieldState.player,{worldX:x,worldY:spawn.worldY,layer:spawn.depthAnchor.layer,zM:spawn.depthAnchor.platform,facing:'left'});
  field.portalLogicalIndex={formatVersion:1,mapId,entries:[
    {sourceOrder:0,name:'toRope',type:2,x,y:spawn.worldY,targetMap:Number(mapId),targetName:'rope',enabled:true},
    {sourceOrder:1,name:'rope',type:0,x:rope.x,y:rope.y1+30,targetMap:Number(mapId),targetName:'rope',enabled:false},
  ]};
  const clock=controlledBusinessClock(t);
  contactMissSeed(t,5);
  const f=await startCombinationRoute(t,clock,[field],record,baseline);
  f.establishAggro();
  pressDirection(f.h,'up',['up']);
  assert.equal(f.x(),rope.x);
  clock.advance(40);
  assert.equal(f.player().children[0].attrs.action,'rope');
  f.h.eventsHarness.dispatch('controls.state','input.state',{down:[]});
  for(let tick=0;tick<120 && !f.slot('stun');tick++)clock.advance(20);
  assert.ok(f.slot('stun'),'the remembered caster reaches the attached player');
  pressDirection(f.h,'up',['up']);
  const y=()=>Number(f.player().attrs['world-y']);
  const releaseY=y();
  f.closeGate();clock.advance(5000,160);
  assert.equal(f.slot('stun'),undefined);
  assert.equal(f.player().children[0].attrs.action,'rope');
  assert.equal(y(),releaseY);
  clock.advance(20);
  assert.equal(y(),releaseY-3);
});

async function startStunCast(t, seed, portalAtRelease=false) {
  const { prepareSkillMap } = await import('../systems/adventure-map/combat/mob/mob-skill-content.mjs');
  const { record, baseline } = await reviewedSkillRecords();
  const mapId = '200020000';
  const mobPlan = await prepareSkillMap(record('struct.AdventureMapSimulationPlan','map.'+mapId));
  const field = structuredClone((await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId,mobPlan})).plan);
  const spawn = mobPlan.placements.find(p => p.templateId === '3000001');
  const x = spawn.worldX - 90, y = spawn.worldY, arrivalX = x-100;
  Object.assign(field.fieldState.player,{worldX:x,worldY:y,layer:3,zM:68,facing:'right'});
  // Two controlled triggers on the actual foothold: Up at rest, automatic during ascent.
  const portal = (sourceOrder,name,type,px,py) => ({sourceOrder,name,type,x:px,y:py,targetMap:Number(mapId),targetName:'arrival',enabled:true});
  field.portalLogicalIndex = {formatVersion:1,mapId,entries:[
    portal(0,'manual',2,x,y), {...portal(1,'air',3,x,portalAtRelease ? y-8 : y-45),hRange:80,vRange:portalAtRelease ? 14 : 24},
    {...portal(2,'arrival',0,arrivalX,y),enabled:false},
  ]};
  const clock = controlledBusinessClock(t);
  contactMissSeed(t,seed);
  const h = await startReviewedSkillField(t,field,record,baseline), gate=clock.controlMobAdmission(h);
  const player = () => currentField(h).children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY);
  const stun = () => currentField(h).children.find(n=>n.key.startsWith('m86:stun:'));
  const pos = axis => Number(player().attrs['world-'+axis]);
  pressDirection(h,'west',[]);pressDirection(h,'north',[]);
  clock.advance(280);
  assert.ok(outgoingNumbers(currentField(h)).length,'V connected');
  gate();clock.advance(760,80);gate.ready();clock.advance(20);
  const body = currentField(h).children.find(n=>n.children?.[0]?.attrs?.action==='skill1');
  assert.equal(body?.children[0].attrs['elapsed-ms'],'0','monster starts stun');
  return { h, gate, clock, player, stun, pos, x, y, arrivalX };
}

test('M8.6 formal 123/1 preserves an accepted X sequence', reviewedCandidate, async t=>{
  const { h, clock, player, stun } = await startStunCast(t,5);
  pressDirection(h,'east',[]);
  assert.equal(player().children[0].attrs.action,'demolition','X admitted before release');
  clock.advance(20);
  assert.ok(stun());
  assert.equal(player().children[0].attrs.action,'demolition','release preserves ongoing attack');
  clock.advance(520,80);
  assert.ok(outgoingNumbers(currentField(h)).length,'accepted X continues to its damage nodes');
});

test('M8.6 formal 123/1 carries stun through an automatic portal accepted on release', reviewedCandidate, async t=>{
  const { h, clock, pos, arrivalX, stun } = await startStunCast(t,4,true);
  pressDirection(h,'south',['south']);clock.advance(20);
  assert.equal(pos('x'),arrivalX,'automatic portal admitted on the release tick completes');
  assert.equal(Number(stun().attrs['world-x']),arrivalX,'same-map arrival retains stun and moves its anchor');
  assert.equal(stun().attrs['elapsed-ms'],'0');
});

test('M8.6 formal 123/1 failed probability leaves motion and automatic travel available', reviewedCandidate, async t=>{
  const { h, clock, pos, y, arrivalX, stun } = await startStunCast(t,0);
  pressDirection(h,'south',['south']);clock.advance(20);
  assert.equal(stun(),undefined,'first word 2812521609 misses the 50% threshold');
  assert.ok(pos('y')<y,'accepted jump takes effect on the release tick');
  clock.advance(160);
  assert.equal(pos('x'),arrivalX,'unstunned ascent enters the automatic portal');
});

test('M8.6 formal 123/1 retries atomically and gates input and portals until expiry', reviewedCandidate, async t=>{
  const { h, gate, clock, player, stun, pos, x, y, arrivalX } = await startStunCast(t,1);
  const domain=h.domain(), replace=domain.patch;
  let rejected;
  domain.patch=payload=>{
    if(payload.ops.some(op=>op.node?.key.startsWith('m86:stun:'))){
      rejected=payload;
      throw Error('reject first stun release');
    }
    return replace(payload);
  };
  pressDirection(h,'south',['south']);clock.advance(20);
  assert.ok(rejected);
  assert.equal(stun(),undefined);
  assert.equal(pos('y'),y,'rejected release also rolls back the jump');
  domain.patch=replace;
  clock.advance(4,4);
  assert.deepEqual(domain.patches.at(-1),rejected,'retry commits the same roll and physics');
  assert.ok(pos('y')<y,'accepted jump takes effect on the release tick');
  assert.equal(stun()?.data.clip.frames[0].resource.key,'mobSkill/123/1/affected/0');
  assert.equal(Number(stun().attrs['world-x']),pos('x'));
  assert.equal(validateFieldTree(currentField(h)).ok,true);
  const releaseY=pos('y');
  pressDirection(h,'left',['left']);
  clock.advance(160);
  assert.ok(pos('y')<releaseY,'existing vertical motion continues through the automatic trigger');
  assert.equal(pos('x'),x,'held left and automatic travel are blocked');
  gate();clock.advance(4820,160);
  assert.ok(stun(),'still active at 4980 ms');
  assert.equal(pos('y'),y,'gravity returns the player to the foothold');
  gate.ready();
  pressDirection(h,'east',[]);pressDirection(h,'north',[]);
  assert.equal(player().children[0].attrs.action,'stand','new grounded X/V are blocked');
  pressDirection(h,'west',[]);
  assert.equal(player().children[0].tag,'ms-avatar','C cancellation remains available');
  pressDirection(h,'west',[]);
  assert.equal(player().children[0].tag,'ms-avatar','new C is blocked');
  pressDirection(h,'up',['up']);pressDirection(h,'south',['south']);
  h.eventsHarness.dispatch('controls.state','input.state',{down:[]});
  gate(); // Keep ordinary contact from adding its own impulse on the expiry tick.
  clock.advance(20);
  assert.equal(stun(),undefined,'expires at exactly 5000 ms');
  assert.equal(pos('x'),x,'stunned Up does not travel');
  clock.advance(20);
  assert.equal(pos('y'),y,'blocked jump is not replayed');
  gate.ready();
  pressDirection(h,'up',['up']);
  assert.equal(pos('x'),arrivalX,'fresh Up after expiry travels');
  pressDirection(h,'west',[]);
  assert.equal(player().children[0].tag,'ms-morph','C admission recovered');
});

async function startSealCast(t, seed, { testExit=false, rejectStart=false }={}) {
  const { prepareSkillMap } = await import('../systems/adventure-map/combat/mob/mob-skill-content.mjs');
  const { record, baseline } = await reviewedSkillRecords();
  const mapId = '200030000';
  const mobPlan = await prepareSkillMap(record('struct.AdventureMapSimulationPlan','map.'+mapId));
  const field = structuredClone((await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId,mobPlan})).plan);
  const spawn = mobPlan.placements.find(p=>p.templateId==='3000002');
  Object.assign(field.fieldState.player,{worldX:spawn.worldX-90,worldY:spawn.worldY,layer:spawn.depthAnchor.layer,
    zM:spawn.depthAnchor.platform,facing:'right'});
  let target;
  if (testExit) {
    const exit=field.portalLogicalIndex.entries.find(p=>p.name==='west00');
    Object.assign(exit,{x:field.fieldState.player.worldX,y:spawn.worldY});
    const mapId=String(exit.targetMap);
    const mobPlan=await prepareSkillMap(record('struct.AdventureMapSimulationPlan','map.'+mapId));
    target=(await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId,mobPlan})).plan;
  }
  const clock = controlledBusinessClock(t);
  contactMissSeed(t,seed);
  const h = await startReviewedSkillField(t,field,record,baseline,target), gate=clock.controlMobAdmission(h);
  const find = predicate => currentField(h).children.find(predicate);
  const player = () => find(n=>n.key===PLAYER_WORLD_ITEM_KEY);
  const caster = () => find(n=>n.key.startsWith('m86:caster:'));
  const seal = () => find(n=>n.key.startsWith('m86:seal:'));
  pressDirection(h,'west',[]);pressDirection(h,'north',[]);
  clock.advance(280);
  assert.ok(outgoingNumbers(currentField(h)).length,'V establishes aggro');
  gate();clock.advance(760,80);gate.ready();
  const domain=h.domain(), replace=domain.patch;
  let rejected;
  if (rejectStart) domain.patch=value=>{
    if (value.ops.some(op=>op.node?.key.startsWith('m86:caster:'))) {
      rejected=value;
      throw Error('reject seal start');
    }
    return replace(value);
  };
  clock.advance(20);
  if (rejectStart) {
    assert.ok(rejected);
    assert.equal(caster(),undefined);
    assert.equal(find(n=>n.children?.[0]?.attrs.action==='skill1'),undefined);
    domain.patch=replace;
    clock.advance(4,4);
    assert.deepEqual(domain.patches.at(-1),rejected,'identical caster key, poses and ranks on retry');
  }
  const source = find(n=>n.children?.[0]?.attrs.action==='skill1');
  assert.ok(source,'3000002 starts its skill body');
  const birth = caster();
  assert.equal(birth.attrs['elapsed-ms'],'0');
  assert.equal(birth.attrs.facing,source.children[0].attrs.facing);
  for (const axis of ['world-x','world-y']) assert.equal(birth.attrs[axis],source.attrs[axis]);
  assert.ok(Number(birth.attrs['stack-rank'])>Number(source.attrs['stack-rank']));
  assert.equal(seal(),undefined);
  const manifest = h.domains.find(d=>d.initialState.roots[0].tag==='ms-skill-resources').initialState.roots[0].data.resources;
  for (const [i,f] of birth.data.clip.frames.entries()) {
    assert.equal(f.resource.key,'mobSkill/120/1/effect/'+i);
    assert.ok(manifest.some(r=>r.resource.key===f.resource.key && r.resource.contentVersion===f.resource.contentVersion));
  }
  assert.equal(birth.data.clip.frames.length,8);
  return {h,clock,gate,player,caster,seal,source:()=>find(n=>n.key===source.key)};
}

test('M8.6 formal 120/1 seal blocks new casts for 30 seconds and permits walking and jumping', reviewedCandidate, async t=>{
  const handler=observeHandler(t);
  const {h,clock,gate,player,caster,seal,source}=await startSealCast(t,0);
  clock.advance(20);
  assert.equal(seal()?.data.clip.frames.length,10);
  assert.equal(seal().data.clip.frames[0].resource.key,'mobSkill/120/1/affected/0');
  assert.equal(Number(seal().attrs['world-x']),Number(player().attrs['world-x'])-16);
  const pos = axis=>Number(player().attrs['world-'+axis]);
  const x=pos('x'), y=pos('y');
  pressDirection(h,'right',['right']);clock.advance(20);
  assert.ok(Math.abs(pos('x')-x-0.280)<1e-6,'full ground acceleration under seal');
  pressDirection(h,'south',['right','south']);clock.advance(20);
  assert.ok(pos('x')>x && pos('y')<y,'jump and horizontal motion are admitted');
  h.eventsHarness.dispatch('controls.state','input.state',{down:[]});
  gate();clock.advance(720,80);
  assert.equal(caster().attrs['frame-index'],'7');
  const casting=handler().map.mobs.filter(m=>m.skill?.cast);
  assert.equal(casting.length,1);
  assert.equal(casting[0].skill.cast.ageMs,780);
  assertEffectSample(caster(),780);
  clock.advance(20);
  assert.equal(caster(),undefined,'800 ms retires the caster clip');
  assert.equal(source().children[0].attrs.action,'skill1','body continues until 900 ms');
  clock.advance(2200,160);gate.ready();
  assert.equal(pos('y'),y);
  pressDirection(h,'east',[]);pressDirection(h,'north',[]);
  assert.equal(player().children[0].attrs.action,'stand','grounded X and V are blocked');
  pressDirection(h,'west',[]);
  assert.equal(player().children[0].tag,'ms-avatar','existing morph can be cancelled');
  pressDirection(h,'west',[]);
  assert.equal(player().children[0].tag,'ms-avatar','fresh C is blocked');
  gate();clock.advance(27000,160);
  assert.ok(seal(),'active at 29980 ms');
  assert.equal(handler().combat.seal.elapsedMs,29980);
  clock.advance(20);
  assert.equal(seal(),undefined,'expires at 30000 ms');
  assert.equal(handler().combat.seal,null);
  gate.ready();pressDirection(h,'west',[]);pressDirection(h,'east',[]);
  assert.equal(player().children[0].attrs.action,'demolition','C and X recover on a new input');
  assert.equal(validateFieldTree(currentField(h)).ok,true);
});

test('M8.6 formal 120/1 probability miss still plays the caster clip', reviewedCandidate, async t=>{
  const {h,clock,caster,seal,player,source}=await startSealCast(t,2,{rejectStart:true});
  clock.advance(20);
  assert.equal(seal(),undefined);
  pressDirection(h,'east',[]);
  assert.equal(player().children[0].attrs.action,'demolition');
  const facing=caster().attrs.facing;
  for (let frame=1; frame<8; frame++) {
    clock.advance(frame===1 ? 80 : 100);
    const {attrs}=caster();
    assert.equal(attrs['frame-index'],String(frame));
    assert.equal(attrs.facing,facing);
    for (const axis of ['world-x','world-y']) assert.equal(attrs[axis],source().attrs[axis]);
  }
  clock.advance(100);
  assert.equal(caster(),undefined);
  assert.equal(seal(),undefined);
});

test('M8.6 formal 120/1 preserves X accepted before the seal release', reviewedCandidate, async t=>{
  const {h,clock,player,seal}=await startSealCast(t,1);
  pressDirection(h,'east',[]);
  clock.advance(20);
  assert.ok(seal());
  assert.equal(player().children[0].attrs.action,'demolition');
  clock.advance(520,80);
  assert.ok(outgoingNumbers(currentField(h)).length,'ongoing X reaches a damage node');
});

test('M8.6 formal 120/1 permits Portal travel and retains seal through return', reviewedCandidate, async t=>{
  const {h,clock,player,seal,caster}=await startSealCast(t,0,{testExit:true});
  clock.advance(120);
  const original=seal();
  assert.equal(original.attrs['elapsed-ms'],'100');
  const resourceDomains=()=>h.domains.filter(d=>d.initialState.roots[0].tag==='ms-skill-resources');
  const departure=resourceDomains()[0];
  const domain=h.domain(), replace=domain.replace;
  let rejected=false;
  domain.replace=value=>{
    if(value.roots[0].children[0].data.mapId==='200020000'){
      rejected=true;
      throw Error('reject sealed travel');
    }
    return replace(value);
  };
  pressDirection(h,'up',['up']);clock.cover();
  await waitFor(()=>rejected,'rejected target scene');
  assert.equal(currentField(h).data.mapId,'200030000');
  assert.equal(seal().key,original.key);
  assert.ok(caster());
  assert.deepEqual(resourceDomains().filter(d=>!d.closed).map(d=>d===departure),[true]);
  domain.replace=replace;
  pressDirection(h,'up',['up']);clock.cover();
  await waitFor(()=>currentField(h).data.mapId==='200020000','sealed travel');
  assert.equal(caster(),undefined);
  assert.notEqual(seal().key,original.key);
  assert.equal(seal().attrs['elapsed-ms'],'100');
  assert.equal(Number(seal().attrs['world-x']),Number(player().attrs['world-x'])-16);
  assert.equal(departure.closed,true);
  const targetGate=clock.controlMobAdmission(h);
  pressDirection(h,'west',[]);
  assert.equal(player().children[0].tag,'ms-avatar','seal still blocks C on target');
  targetGate();clock.advance(60);
  pressDirection(h,'up',['up']);clock.cover();
  await waitFor(()=>currentField(h).data.mapId==='200030000','sealed return');
  assert.equal(seal().attrs['elapsed-ms'],'160','return uses the current player clock');
  assert.equal(caster(),undefined,'interrupted source effect cannot return');
  const resources=resourceDomains().filter(d=>!d.closed);
  assert.equal(resources.length,1);
  assert.ok(resources[0].initialState.roots[0].data.resources.some(r=>r.resource.key==='mobSkill/120/1/effect/7'));
});

async function startControlField(t,clock, mapId, record, baseline, playerStart, destination) {
  const { prepareSkillMap } = await import('../systems/adventure-map/combat/mob/mob-skill-content.mjs');
  const mobPlan = await prepareSkillMap(record('struct.AdventureMapSimulationPlan','map.'+mapId));
  const field = structuredClone((await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId,mobPlan})).plan);
  Object.assign(field.fieldState.player, playerStart, {facing:'right'});
  let target;
  if (destination) {
    const mobPlan=await prepareSkillMap(record('struct.AdventureMapSimulationPlan','map.'+destination));
    target=(await buildCanonicalAdventureFieldPlanContent({...sourceGameRoot(),mapId:destination,mobPlan})).plan;
  }
  const h = await startReviewedSkillField(t,field,record,baseline,target);
  const find = fn => currentField(h).children.find(fn);
  const player = () => find(n=>n.key===PLAYER_WORLD_ITEM_KEY);
  const pos = axis => Number(player().attrs['world-'+axis]);
  const effect = family => find(n=>n.key.startsWith('m86:'+family+':'));
  return {h, gate:clock.controlMobAdmission(h), find, player, pos, effect, mobPlan};
}

async function startWaterCast(t, count) {
  const {record,baseline}=await reviewedSkillRecords(), clock=controlledBusinessClock(t);
  contactMissSeed(t);
  const start={worldX:410,worldY:1749,layer:4,zM:0};
  const pair=[];
  for(let i=0;i<count;i++) pair.push(await startControlField(t,clock,'230040400',record,baseline,start));
  const [slow]=pair;
  const press=(button,down)=>pair.forEach(f=>pressDirection(f.h,button,down));
  const release=()=>pair.forEach(f=>f.h.eventsHarness.dispatch('controls.state','input.state',{down:[]}));
  clock.advance(200);
  press('west',[]);press('north',[]);clock.advance(280);
  assert.ok(outgoingNumbers(currentField(slow.h)).length,'positive V on the sea floor');
  pair.forEach(f=>f.gate());clock.advance(760,80);
  pair.forEach(f=>f.gate.ready());clock.advance(20);
  const source=slow.find(n=>n.children?.[0]?.attrs.action==='skill1');
  assert.equal(source?.children[0].data.skillTemplate,'8150101');
  assert.equal(source.children[0].attrs['elapsed-ms'],'0');
  return {pair,clock,press,release,source};
}

test('M8.6 formal 126/2 starts before attack1, then yields to the ordinary attack on recovery', reviewedCandidate, async t=>{
  const {pair:[field],clock,source}=await startWaterCast(t,1);
  assert.deepEqual(field.mobPlan.templates.map(t=>[t.templateId,t.skillBindings.map(b=>[b.skillId,b.level])]),[
    ['8140555',[[140,4]]],['8150100',[[127,3]]],['8150101',[[126,2]]],
  ]);
  const sourceBody=()=>field.find(n=>n.key===source.key).children[0];
  clock.advance(20);
  assert.ok(field.effect('slow'));
  clock.advance(860,80);assert.equal(sourceBody().attrs.action,'skill1');
  clock.advance(20);assert.notEqual(sourceBody().attrs.action,'skill1');
  clock.advance(980,80);
  assert.notEqual(sourceBody().attrs.action,'attack1','still in shared recovery at cast age 1880');
  clock.advance(20);
  assert.equal(sourceBody().attrs.action,'attack1','ordinary attack follows while the skill is cooling down');
  assert.equal(sourceBody().attrs['elapsed-ms'],'0');
});

test('M8.6 formal 126/2 reduces active swimming and restores the first post-expiry stroke', reviewedCandidate, async t=>{
  const {pair,clock,press,release}=await startWaterCast(t,2);
  const [slow,base]=pair;
  base.gate(); // Same cast, with only its release denied.
  clock.advance(20);slow.gate();
  const releaseTime=performance.now();
  assert.equal(slow.effect('slow')?.data.clip.frames[0].resource.key,'mobSkill/126/2/affected/0');
  assert.equal(base.effect('slow'),undefined);
  const swimStroke=()=>{
    press('south',['south']);clock.advance(20);release();
    assert.equal(slow.player().children[0].attrs.action,'fly','waterborne Morph');
    const xs=pair.map(f=>f.pos('x')), ys=pair.map(f=>f.pos('y'));
    press('right',['right']);clock.advance(20);release();
    const dx=pair.map((f,i)=>f.pos('x')-xs[i]);
    assert.ok(dx.every(v=>v>0));
    assert.ok(Math.abs((slow.pos('y')-ys[0])-(base.pos('y')-ys[1]))<0.001,'passive vertical motion matches');
    return dx;
  };
  const [scaled,full]=swimStroke();
  assert.ok(Math.abs(scaled-0.8*full)<0.001,[scaled,full]);
  const upwardStroke=()=>{
    press('up',['up']);clock.advance(1600,160);
    const ys=pair.map(f=>f.pos('y'));
    clock.advance(20);release();
    return pair.map((f,i)=>ys[i]-f.pos('y'));
  };
  const [scaledUp,fullUp]=upwardStroke();
  assert.ok(fullUp>0 && Math.abs(scaledUp-0.8*fullUp)<0.001,[scaledUp,fullUp]);
  clock.advance(14980-(performance.now()-releaseTime),160);
  assert.ok(slow.effect('slow'),'active at 14980 ms');
  clock.advance(20);
  assert.equal(slow.effect('slow'),undefined);
  const [restored,reference]=swimStroke();
  assert.ok(Math.abs(restored-full)<0.001 && Math.abs(restored-reference)<0.001,[restored,reference]);
  const [restoredUp,referenceUp]=upwardStroke();
  assert.ok(Math.abs(restoredUp-fullUp)<0.001 && Math.abs(restoredUp-referenceUp)<0.001);
  t.diagnostic(JSON.stringify({scaled,full,restored,scaledUp,fullUp,restoredUp}));
});

for (const [seed,applied] of [[2,true],[0,false]]) test('M8.6 formal 123/8 selects skill2 and '+(applied?'stuns for 2000 ms':'misses'),reviewedCandidate,async t=>{
  const {record,baseline}=await reviewedSkillRecords(), clock=controlledBusinessClock(t);
  contactMissSeed(t,seed);
  const f=await startControlField(t,clock,'211040101',record,baseline,{worldX:266,worldY:274,layer:5,zM:0});
  const boss=f.mobPlan.templates.find(t=>t.templateId==='8220001');
  assert.deepEqual(boss.skillBindings.map(b=>[b.sourceIndex,b.skillId,b.level,b.action]),
    [[0,200,77,'skill1'],[1,123,8,'skill2'],[2,131,7,'skill2']]);
  const stun=boss.skillBindings.find(b=>b.family==='stun');
  assert.deepEqual([stun.probabilityPercent,stun.durationMs,stun.cooldownMs],[60,2000,15000]);
  pressDirection(f.h,'west',[]);pressDirection(f.h,'north',[]);
  clock.advance(280);
  assert.ok(outgoingNumbers(currentField(f.h)).length,'positive V');
  f.gate();clock.advance(760,80);f.gate.ready();clock.advance(20);
  assert.equal(f.find(n=>n.children?.[0]?.attrs.action==='skill1')?.children[0].data.skillTemplate,'8220001');
  clock.advance(20);
  if (f.h.domain().closed) assert.fail(JSON.stringify(await f.h.outcome));
  assert.equal(currentField(f.h).children.filter(n=>n.key.startsWith('m86:summon:')).length,2);
  f.gate();clock.advance(2760,120);f.gate.ready();clock.advance(20);
  assert.equal(f.find(n=>n.children?.[0]?.attrs.action==='attack1')?.children[0].data.skillTemplate,'8220001');
  f.gate();clock.advance(4460,120);f.gate.ready();clock.advance(20);
  const source=f.find(n=>n.children?.[0]?.attrs.action==='skill2');
  assert.equal(source?.children[0].data.skillTemplate,'8220001');
  assert.equal(source.children[0].attrs['elapsed-ms'],'0');
  clock.advance(20);
  if (applied) {
    assert.equal(f.effect('stun')?.data.clip.frames[0].resource.key,'mobSkill/123/8/affected/0');
    pressDirection(f.h,'east',[]);pressDirection(f.h,'right',['right']);
    f.gate();clock.advance(680,80);
    const body=()=>f.find(n=>n.key===source.key).children[0];
    assert.equal(body().attrs.action,'skill2');
    clock.advance(20);assert.notEqual(body().attrs.action,'skill2','720 ms body ends before the stun');
    clock.advance(900,100); // Let the previously accepted contact impulse settle.
    const settledX=f.pos('x');
    clock.advance(380,100);assert.equal(f.pos('x'),settledX);assert.ok(f.effect('stun'));
    assert.equal(f.player().children[0].attrs.action,'stand');
    clock.advance(20);assert.equal(f.effect('stun'),undefined);
    assert.equal(f.pos('x'),settledX);
    clock.advance(20);assert.ok(f.pos('x')>settledX,'held direction resumes');
    f.gate.ready();pressDirection(f.h,'east',[]);
    assert.equal(f.player().children[0].attrs.action,'demolition','fresh X after expiry is admitted');
  } else {
    assert.equal(f.effect('stun'),undefined);
    f.gate();clock.advance(1000,100);f.gate.ready();
    pressDirection(f.h,'east',[]);
    assert.equal(f.player().children[0].attrs.action,'demolition');
  }
});

async function startWaterSupportCast(t, templateId, waitAfterHitMs=760) {
  const {record,baseline}=await reviewedSkillRecords(), clock=controlledBusinessClock(t);
  contactMissSeed(t);
  // These two footholds put the authored caster inside V range without moving any monster.
  const start=templateId==='8140555' ? {worldX:180,worldY:30,layer:4,zM:66} : {worldX:55,worldY:821,layer:4,zM:43};
  const f=await startControlField(t,clock,'230040400',record,baseline,start);
  clock.advance(200);
  pressDirection(f.h,'west',[]);pressDirection(f.h,'north',[]);clock.advance(280);
  assert.ok(outgoingNumbers(currentField(f.h)).length,'V establishes positive aggro');
  f.gate();clock.advance(waitAfterHitMs,80);f.gate.ready();clock.advance(20);
  const source=f.find(n=>n.children?.[0]?.data.skillTemplate===templateId && n.children[0].attrs.action==='skill1');
  assert.ok(source,'expected water caster '+templateId);
  assert.equal(source.children[0].attrs['elapsed-ms'],'0');
  return {...f,clock,source:()=>f.find(n=>n.key===source.key)};
}

test('M8.6 formal 140/4 publishes its caster effect and an 8000 ms self immunity',reviewedCandidate,async t=>{
  const {clock,effect,source,gate,h}=await startWaterSupportCast(t,'8140555');
  const cast=effect('caster');
  assert.equal(cast.data.clip.frames.length,10);
  assert.equal(cast.data.clip.frames[0].resource.key,'mobSkill/140/4/effect/0');
  assert.equal(effect('physical'),undefined);
  clock.advance(20);
  const icon=effect('physical');
  assert.equal(icon.data.clip.frames[0].resource.key,'mobSkill/140/4/mob/0');
  assert.equal(icon.attrs['world-x'],source().attrs['world-x']);
  assert.ok(Number(icon.attrs['stack-rank'])>Number(source().attrs['stack-rank']));
  assert.equal(validateFieldTree(currentField(h)).ok,true);
  gate();clock.advance(1480,100);
  assert.equal(effect('caster'),undefined);
  assert.notEqual(source().children[0].attrs.action,'skill1');
  clock.advance(6500,100);
  assert.equal(effect('physical').key,icon.key,'still immune 7980 ms after release');
  clock.advance(20);assert.equal(effect('physical'),undefined);
});

test('M8.6 formal 140/4 preserves X/V numbers, recoil and three-cast retirement',reviewedCandidate,async t=>{
  const {clock,effect,source,h,gate}=await startWaterSupportCast(t,'8140555');
  clock.advance(20);
  const x=source().attrs['world-x'];
  pressDirection(h,'east',[]);gate();clock.advance(540,60);
  assert.ok(outgoingNumbers(currentField(h)).some(n=>n.attrs['elapsed-ms']==='0'),'first X node');
  clock.advance(1260,60);
  assert.ok(effect('physical'),'one multi-node X counts once');
  assert.notEqual(source().attrs['world-x'],x,'positive knockback displaces the immune source');
  clock.advance(1320,120); // X body ends at 3120 ms; its last damage node was at 1800 ms.
  gate.ready();pressDirection(h,'north',[]);gate();clock.advance(280,40);
  assert.equal(source().children[0].attrs.action,'die1','initial V, X, final V settle three casts');
  assert.equal(effect('physical'),undefined);
});

test('M8.6 formal 127/3 dispels C while accepted X completes on the avatar',reviewedCandidate,async t=>{
  const handler=observeHandler(t);
  const {clock,effect,player,h}=await startWaterSupportCast(t,'8150100');
  pressDirection(h,'east',[]);
  assert.equal(player().children[0].attrs.action,'demolition');
  clock.advance(20);
  assert.equal(player().children[0].tag,'ms-avatar');
  const burst=effect('dispel');
  assert.equal(burst.data.clip.frames[0].resource.key,'mobSkill/127/1/affected/0');
  assert.equal(burst.attrs['elapsed-ms'],'0');
  assert.equal(validateFieldTree(currentField(h)).ok,true);
  clock.advance(80);
  const dispel=()=>handler().combat.playerEffects.find(e=>e.family==='dispel');
  assert.equal(dispel().elapsedMs,80);
  assert.equal(dispel().remainingMs,20);
  assertEffectSample(effect('dispel'),80,dispel().affected);
  clock.advance(20);assert.equal(effect('dispel'),undefined);assert.equal(dispel(),undefined);
  clock.advance(420,60);
  assert.ok(outgoingNumbers(currentField(h)).some(n=>n.attrs['elapsed-ms']==='0'),'first accepted X node after dispel');
  clock.advance(1260,60);
  assert.ok(outgoingNumbers(currentField(h)).some(n=>n.attrs['elapsed-ms']==='0'),'last accepted X node');
  pressDirection(h,'north',[]);pressDirection(h,'east',[]);
  assert.equal(player().children[0].tag,'ms-avatar');
  clock.advance(280);
  assert.ok(outgoingNumbers(currentField(h)).every(n=>n.attrs['elapsed-ms']!=='0'),'new V rejected');
  pressDirection(h,'west',[]);assert.equal(player().children[0].tag,'ms-morph','fresh C can transform again');
});

test('M8.6 formal 127/3 retries the body swap and preserves an admitted V',reviewedCandidate,async t=>{
  const {clock,effect,player,h}=await startWaterSupportCast(t,'8150100',1400);
  pressDirection(h,'north',[]);
  assert.equal(player().children[0].attrs.action,'snatch');
  const domain=h.domain(), replace=domain.patch;
  let rejected;
  domain.patch=value=>{
    if (value.ops.some(op=>op.node?.key.startsWith('m86:dispel:'))) {
      rejected=value;
      throw Error('reject dispel publication');
    }
    return replace(value);
  };
  clock.advance(20);assert.ok(rejected);
  assert.equal(player().children[0].tag,'ms-morph');
  assert.equal(effect('dispel'),undefined);
  domain.patch=replace;clock.advance(4,4);
  assert.deepEqual(domain.patches.at(-1),rejected);
  assert.equal(player().children[0].tag,'ms-avatar');
  clock.advance(260,20);
  assert.ok(outgoingNumbers(currentField(h)).some(n=>n.attrs['elapsed-ms']==='0'),'accepted V settles after the swap');
});

async function startRemainingBinding(t,mapId,templateId,[worldX,worldY,layer,zM],seed=0,destination) {
  const {record,baseline}=await reviewedSkillRecords(), clock=controlledBusinessClock(t);
  contactMissSeed(t,seed);
  const f=await startControlField(t,clock,mapId,record,baseline,{worldX,worldY,layer,zM},destination);
  clock.advance(200);
  pressDirection(f.h,'west',[]);pressDirection(f.h,'north',[]);clock.advance(280);
  assert.ok(outgoingNumbers(currentField(f.h)).length,'positive V at '+mapId);
  f.gate();clock.advance(760,80);f.gate.ready();clock.advance(20);
  const mob=f.find(n=>n.children?.[0]?.attrs.action==='skill1' && n.children[0].data.skillTemplate===templateId);
  assert.ok(mob,'actual skill1 by '+templateId);
  return {...f,clock,source:()=>f.find(n=>n.key===mob.key)};
}

test('M8.6 formal remaining 9410051 dispels its own target',reviewedCandidate,async t=>{
  const f=await startRemainingBinding(t,'230030200','9410051',[-98,580,3,48]);
  f.clock.advance(20);
  assert.equal(f.player().children[0].tag,'ms-avatar');
  assert.equal(f.effect('dispel').data.clip.frames[0].resource.key,'mobSkill/127/1/affected/0');
  f.clock.advance(100);assert.equal(f.effect('dispel'),undefined);
});

for (const [level,mapId,id,start,dest,x,y] of [
  [4,'211010000','6090001',[1285,-206,5,0],'211000000',-1297,-7],
  [9,'222010300','6090003',[1756,153,5,1],'222000000',-92,284],
]) test('M8.6 formal remaining 129/'+level+' banishes to first authored spawn',reviewedCandidate,async t=>{
  const f=await startRemainingBinding(t,mapId,id,start,0,dest);
  f.clock.advance(20);
  f.clock.cover();await waitFor(()=>currentField(f.h).data.mapId===dest,'banishment arrival '+dest);
  openContactGate(f.h);assert.equal(f.pos('x'),x);assert.equal(f.pos('y'),y);
  const burst=f.effect('banish');
  assert.ok(burst.data.clip.frames[0].resource.key.startsWith('mobSkill/129/'));
  const ms=burst.data.clip.frames.reduce((sum,a)=>sum+a.durationMs,0);
  assert.equal(ms,level===4?1050:1320);
  f.clock.advance(Math.ceil(ms/20)*20,100);assert.equal(f.effect('banish'),undefined);
});

test('M8.6 formal remaining 140/3 and 141/3 keep distinct cooldowns and exclusive icons',reviewedCandidate,async t=>{
  const f=await startRemainingBinding(t,'230040000','8140600',[-915,330.8,4,32]);
  f.clock.advance(1080,120);assert.equal(f.effect('physical'),undefined);
  f.clock.advance(20);assert.equal(f.effect('physical')?.data.clip.frames[0].resource.key,'mobSkill/140/3/mob/0');
  // Keep the selector closed until the prior immunity expires, preserving the aggro lease.
  f.gate();f.clock.advance(8500,100);f.gate.ready();pressDirection(f.h,'north',[]);f.gate();f.clock.advance(1500,100);
  assert.equal(f.effect('physical'),undefined);
  f.gate.ready();f.clock.advance(20);
  if (f.source().children[0].attrs.action==='attack1') {
    f.gate();f.clock.advance(3480,120);f.gate.ready();f.clock.advance(20);
  }
  assert.equal(f.source().children[0].attrs.action,'skill1');
  f.clock.advance(1100,100);
  assert.equal(f.effect('magic')?.data.clip.frames[0].resource.key,'mobSkill/141/3/mob/0');
  assert.equal(f.effect('physical'),undefined);
});

test('M8.6 formal remaining 131/3 releases its field at 760 ms for five seconds',reviewedCandidate,async t=>{
  const f=await startRemainingBinding(t,'230040300','8141300',[-182,431.7,4,26],1);
  f.clock.advance(740,100);assert.equal(f.effect('tile'),undefined);
  f.clock.advance(20);
  const tiles=currentField(f.h).children.filter(n=>n.key.startsWith('m86:tile:'));
  assert.ok(tiles.length>1);
  assert.ok(f.effect('mist'),'entry emits the affected clip');
  assert.ok(incomingNumbers(currentField(f.h)).length,'entry uses an existing incoming number');
  assert.ok(tiles.every(n=>n.data.clip.frames[0].resource.key.startsWith('mobSkill/131/3/tile/')));
  assert.equal(validateFieldTree(currentField(f.h)).ok,true);
  f.gate();f.clock.advance(4980,120);assert.ok(f.effect('tile'));
  f.clock.advance(20);assert.equal(f.effect('tile'),undefined);
});

test('M8.6 formal remaining 200/77 and 131/7 rotate through summons, stun and mist',reviewedCandidate,async t=>{
  const f=await startRemainingBinding(t,'211040101','8220001',[266,274,5,0],1);
  const mobs=()=>currentField(f.h).children.filter(n=>n.children?.[0]?.tag==='ms-mob');
  const before=new Set(mobs().map(n=>n.key));
  const nextStart=ms=>{f.gate();f.clock.advance(ms-20,120);f.gate.ready();f.clock.advance(20);return f.source().children[0].attrs.action;};
  f.clock.advance(20);
  const children=mobs().filter(n=>!before.has(n.key));
  assert.equal(children.length,2);
  assert.notEqual(children[0].data.actorVisualId,children[1].data.actorVisualId);
  assert.ok(children.every(n=>n.children[0].data.actions.stand.frames[0].resource.key.includes('5100000')));
  const births=currentField(f.h).children.filter(n=>n.key.startsWith('m86:summon:'));
  assert.equal(births.length,2);
  assert.ok(births.every(n=>n.data.clip.frames[0].resource.key==='reference/Summon/1/0'));
  const prepared=f.h.domains.find(d=>d.initialState.roots[0].tag==='ms-skill-resources').initialState.roots[0].data.resources;
  assert.ok(births[0].data.clip.frames.every(frame=>prepared.some(p=>p.resource.key===frame.resource.key
    && p.resource.contentVersion===frame.resource.contentVersion)));
  assert.equal(nextStart(2780),'attack1');
  f.gate();f.clock.advance(1000,100);f.gate.ready();
  // Refresh the source's 12 s aggro lease with a second real V during ordinary occupancy.
  pressDirection(f.h,'north',[]);f.gate();f.clock.advance(280,40);
  assert.ok(outgoingNumbers(currentField(f.h)).some(n=>n.attrs['elapsed-ms']==='0'));
  assert.equal(nextStart(3200),'skill2');f.clock.advance(20);
  assert.equal(f.effect('stun'),undefined,'seed 1 misses the 60 percent stun');
  assert.equal(nextStart(1700),'attack1');
  f.gate();f.clock.advance(1000,100);
  // Walk to the caster so the asymmetric third binding can reach our current body.
  const dx=Number(f.source().attrs['world-x'])-f.pos('x');
  const dir=dx>0?'right':'left';
  pressDirection(f.h,dir,[dir]);
  for(let i=0;i<120 && Math.abs(Number(f.source().attrs['world-x'])-f.pos('x'))>8;i++) f.clock.advance(20);
  f.h.eventsHarness.dispatch('controls.state','input.state',{down:[]});
  let age=Number(f.source().children[0].attrs['elapsed-ms']);
  f.clock.advance(4480-age-20,120);f.gate.ready();f.clock.advance(20);
  assert.equal(f.source().children[0].attrs.action,'skill2','third skill follows the second attack1');
  f.clock.advance(20);
  const tile=f.effect('tile');
  assert.ok(tile?.data.clip.frames[0].resource.key.startsWith('mobSkill/131/7/tile/'),'80 percent mist roll');
  assert.equal(validateFieldTree(currentField(f.h)).ok,true);
  f.gate();f.clock.advance(9980,120);assert.ok(f.effect('tile'));
  f.clock.advance(20);assert.equal(f.effect('tile'),undefined);
});

test('M8.6 formal remaining summoned population retires with its caster on a real V',reviewedCandidate,async t=>{
  const f=await startRemainingBinding(t,'211040101','8220001',[266,274,5,0],1);
  const population=()=>currentField(f.h).children.filter(n=>n.children?.[0]?.tag==='ms-mob').map(n=>n.key);
  const authored=new Set(population());f.clock.advance(20);
  const children=population().filter(k=>!authored.has(k));
  assert.equal(children.length,2);
  for (let count=2;count<=3;count++) {
    f.gate();f.clock.advance(1500,120);f.gate.ready();pressDirection(f.h,'north',[]);f.gate();f.clock.advance(280,40);
    assert.ok(outgoingNumbers(currentField(f.h)).some(n=>n.attrs['elapsed-ms']==='0'),'V '+count+' settled');
  }
  assert.equal(f.source().children[0].attrs.action,'die1');
  assert.ok(children.every(k=>!population().includes(k)),'both independent children removed on parent death');
});


// M87 uses the actual Frame owner and clock; NPC input has no Controls/DOM channel.
import {replaceNpcDisplayBatch,npcFrameDiagnostics,mapFrameSnapshot} from '../systems/adventure-map/subsystem.mjs';
let m87Records;
async function m87FormalContent(){
  if (!m87Records) {
    const {readFile}=await import('node:fs/promises');
    const archive=JSON.parse(await readFile(process.env.M87_DR02_CANDIDATE,'utf8'));
    const base=JSON.parse(archive.inputs.baselineText);
    // Keep the original overlay order, without retaining both full archives.
    m87Records=new Map([...base.content,...archive.entries].map(e=>[e.namespace+'/'+e.key,e.body]));
  }
  const value=(ns,key)=>{
    const body=m87Records.get(ns+'/'+key);
    if(!body)throw Error('missing M87 record '+ns+'/'+key);
    return JSON.parse(Buffer.from(body,'base64'));
  };
  const plan=value(FIELD_PLAN_NAMESPACE,'bootstrap');
  return {plan,content:{...contactContent,record:async(_db,ns,key)=>({value:ns===FIELD_PLAN_NAMESPACE&&key==='bootstrap'?plan:value(ns,key)})}};
}
test('M8.7 formal Frame advances NPC on accepted combat ticks, consumes bounded owner input, and keeps phase through loading/error',{
  skip:!process.env.M87_DR02_CANDIDATE&&'set M87_DR02_CANDIDATE to the reviewed NPC archive'
},async t=>{
  const {content}=await m87FormalContent(),clock=controlledBusinessClock(t),h=startMapFrame({content});t.after(()=>h.frame.abort());
  await Promise.race([waitFor(()=>h.domain(),'M87 formal scene'),h.outcome.then(v=>assert.fail(JSON.stringify(v)))]);
  const state=()=>npcFrameDiagnostics(h.frame).npc,find=()=>state().state.placements.find(p=>p.placementId==='npc:222000000:life:12');
  assert.equal(find().markerSemantic,'available');assert.equal(currentField(h).children.filter(n=>n.children?.[0]?.tag==='ms-npc').length,32);
  const gate=openContactGate(h);clock.advance(6000,160);assert.equal(state().state.demoPhaseMs,6000);assert.equal(find().markerSemantic,'in-progress');
  const input={mapId:'222000000',expectedPlanStamp:state().planStamp,expectedContextRevision:state().contextRevision,revision:1,
    changes:[{placementId:find().placementId,markerCandidates:['available','ready']}]};
  assert.equal(replaceNpcDisplayBatch(h.frame,input).kind,'pending');clock.advance(20);assert.equal(find().markerSemantic,'ready');
  assert.equal(state().state.displayRevision,1);const age=find().bodyPhaseMs;
  gate();gate.error();clock.advance(160,160);assert.equal(find().bodyPhaseMs,age);
  gate();gate.ready();clock.advance(20);assert.notEqual(find().bodyPhaseMs,age);
  const body=currentField(h).children.find(n=>n.children?.[0]?.data.templateId==='2071000').children[0];
  const visual=JSON.parse(body.attrs['visual-state']), logical=find();
  assert.equal(logical.bodyPhaseMs,(age+20)%body.data.bodyClip.durationMs);
  assert.equal(visual.markerSemantic,'ready');
  for (const [part,clip] of [['body',body.data.bodyClip],['marker',body.data.markerClips.ready],['media',body.data.screenPlan?.media]]) {
    const frame=part+'Frame', phase=part+'PhaseMs';
    if (!clip) {assert.equal(visual[frame],null);continue;}
    assert.equal(visual[frame],npcFrameAt(clip,logical[phase]));
    assert.equal(visual[frame],npcFrameAt(clip,visual[phase]));
  }
  assert.throws(()=>replaceNpcDisplayBatch(h.frame,{...input,changes:[{...input.changes[0],markerCandidates:[]}]}));
  h.frame.abort();assert.deepEqual(await h.outcome,{type:'cancelled'});assert.equal(npcFrameDiagnostics(h.frame),null);assert.throws(()=>replaceNpcDisplayBatch(h.frame,input));
});
test('M8.7 formal rejected publication preserves NPC phase/revision/pending batch and retries the identical visual sample',{
  skip:!process.env.M87_DR02_CANDIDATE&&'set M87_DR02_CANDIDATE'
},async t=>{
  const {content}=await m87FormalContent(),clock=controlledBusinessClock(t),h=startMapFrame({content});t.after(()=>h.frame.abort());
  await Promise.race([waitFor(()=>h.domain(),'M87 atomic owner'),h.outcome.then(v=>assert.fail(JSON.stringify(v)))]);openContactGate(h);
  const before=npcFrameDiagnostics(h.frame).npc,input={mapId:'222000000',expectedPlanStamp:before.planStamp,expectedContextRevision:before.contextRevision,revision:1,
    changes:[{placementId:'npc:222000000:life:12',markerCandidates:['ready']}]};
  replaceNpcDisplayBatch(h.frame,input);const d=h.domain(),update=d.update;let rejected;
  d.update=patch=>{rejected=structuredClone(patch);throw Error('reject M87 co-publication');};clock.advance(20);
  assert.ok(rejected);assert.deepEqual(npcFrameDiagnostics(h.frame).npc.state,before.state);assert.equal(npcFrameDiagnostics(h.frame).npc.pending,true);
  let accepted;d.update=patch=>{accepted=structuredClone(patch);return update(patch);};clock.advance(4,4);
  assert.deepEqual(accepted,rejected);assert.equal(npcFrameDiagnostics(h.frame).npc.state.displayRevision,1);assert.equal(npcFrameDiagnostics(h.frame).npc.pending,false);
});

test('M8.7 formal Portal waits for NPC preparation, preserves source on failure, and A-B-A restores the latest phase with fresh visuals',{
 skip:!process.env.M87_DR02_CANDIDATE&&'set M87_DR02_CANDIDATE'
},async t=>{
 const fixture=await m87FormalContent(),{content}=fixture,read=content.record;
 const source=structuredClone(fixture.plan),target=structuredClone((await read('adventure',FIELD_PLAN_NAMESPACE,'map200000000')).value);
 for(const [p,other] of [[source,target],[target,source]]){const a=p.fieldState.player,fh=p.footholdCollisionPlan.segments.find(f=>f.y1===f.y2&&f.x2-f.x1>40);
  Object.assign(a,{worldX:Math.round((fh.x1+fh.x2)/2),worldY:fh.y1,layer:fh.layer,zM:fh.platform});
  p.portalLogicalIndex={formatVersion:1,mapId:p.mapId,entries:[{sourceOrder:0,name:'npc-test',type:2,x:a.worldX,y:a.worldY,targetMap:Number(other.mapId),targetName:'npc-test',enabled:true}]};}
 content.record=async(db,ns,key,opts)=>ns===FIELD_PLAN_NAMESPACE?{value:key==='bootstrap'||key==='map222000000'?source:target}:read(db,ns,key,opts);
 const clock=controlledBusinessClock(t),h=startMapFrame({content});t.after(()=>h.frame.abort());
 await Promise.race([waitFor(()=>h.domain(),'M87 travel'),h.outcome.then(v=>assert.fail(JSON.stringify(v)))]);openContactGate(h);clock.advance(100);
 const originalBody=currentField(h).children.find(n=>n.children?.[0]?.tag==='ms-npc').children[0].key;
 const request=()=>h.domain().updates.flatMap(u=>u.nodes).filter(n=>n.data?.set?.npcPreparation).at(-1)?.data.set.npcPreparation;
 const answer=state=>h.sessionHarness.dispatch('adventure.npc-preparation','npc.preparation',{domainId:'field',targetKey:'viewport:frame',data:{token:request().token,state}});
 pressDirection(h,'up',['up']);clock.cover();await waitFor(request,'NPC target preparation');
 assert.equal(currentField(h).data.mapId,'222000000');const before=npcFrameDiagnostics(h.frame).npc.state.demoPhaseMs;clock.advance(40);
 assert.equal(npcFrameDiagnostics(h.frame).npc.state.demoPhaseMs,before);answer('error');
 await waitFor(()=>h.domain().updates.some(u=>u.nodes.some(n=>n.data?.set?.npcPreparation===null)),'failed NPC preparation cleanup');
 assert.equal(currentField(h).data.mapId,'222000000');
 pressDirection(h,'up',[]);pressDirection(h,'up',['up']);
 clock.cover();const oldToken=request().token;await waitFor(()=>request()?.token!==oldToken,'new NPC target token');answer('ready');
 await waitFor(()=>currentField(h).data.mapId==='200000000','NPC target commit');
 const cached=npcFrameDiagnostics(h.frame).cached.find(e=>e.mapId==='222000000');assert.ok(cached.npc);const frozen=structuredClone(cached.npc);
 openContactGate(h);clock.advance(100);pressDirection(h,'up',[]);pressDirection(h,'up',['up']);
 clock.cover();const token=request().token;await waitFor(()=>request()?.token!==token,'NPC return preparation');answer('ready');
 await waitFor(()=>currentField(h).data.mapId==='222000000','NPC return commit');
 assert.deepEqual(npcFrameDiagnostics(h.frame).npc.state.placements,frozen.placements);
 assert.equal(npcFrameDiagnostics(h.frame).npc.state.demoPhaseMs,frozen.demoPhaseMs);
 assert.notEqual(currentField(h).children.find(n=>n.children?.[0]?.tag==='ms-npc').children[0].key,originalBody);
 assert.equal(npcFrameDiagnostics(h.frame).cached.length,1);
});

test('M8.7 formal same-map Portal retains NPC body identities, phases and display override',{
 skip:!process.env.M87_DR02_CANDIDATE&&'set M87_DR02_CANDIDATE'
},async t=>{
 const {content,plan:original}=await m87FormalContent(),read=content.record,plan=structuredClone(original);
 const player=plan.fieldState.player,fh=plan.footholdCollisionPlan.segments.find(f=>f.y1===f.y2&&f.x2-f.x1>140);
 Object.assign(player,{worldX:Math.round((fh.x1+fh.x2)/2),worldY:fh.y1,layer:fh.layer,zM:fh.platform});
 plan.portalLogicalIndex={formatVersion:1,mapId:plan.mapId,entries:[
  {sourceOrder:0,name:'npc-from',type:2,x:player.worldX,y:player.worldY,targetMap:Number(plan.mapId),targetName:'npc-to',enabled:true},
  {sourceOrder:1,name:'npc-to',type:0,x:player.worldX+60,y:player.worldY,targetMap:999999999,targetName:'',enabled:true},
 ]};
 content.record=async(db,ns,key,options)=>ns===FIELD_PLAN_NAMESPACE?{value:plan}:read(db,ns,key,options);
 const clock=controlledBusinessClock(t),h=startMapFrame({content});t.after(()=>h.frame.abort());
 await waitFor(()=>h.domain(),'M87 same-map');openContactGate(h);clock.advance(100);
 const npc=()=>npcFrameDiagnostics(h.frame).npc;
 replaceNpcDisplayBatch(h.frame,{mapId:plan.mapId,expectedPlanStamp:npc().planStamp,expectedContextRevision:npc().contextRevision,revision:1,
  changes:[{placementId:'npc:222000000:life:12',markerCandidates:['ready']}]});clock.advance(20);
 const before=structuredClone(npc()),bodies=()=>currentField(h).children.filter(n=>n.children?.[0]?.tag==='ms-npc').map(n=>n.children[0].key),ids=bodies();
 pressDirection(h,'up',['up']);
 assert.equal(Number(currentField(h).children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY).attrs['world-x']),player.worldX+60);
 assert.deepEqual(npc().state,before.state);assert.equal(npc().contextRevision,before.contextRevision);assert.deepEqual(bodies(),ids);
 assert.equal(npcFrameDiagnostics(h.frame).cached.length,0);
 clock.advance(20);assert.equal(npc().state.demoPhaseMs,before.state.demoPhaseMs+20);
 assert.equal(npc().state.placements.find(p=>p.placementId==='npc:222000000:life:12').markerSemantic,'ready');
});

test('M8.7 formal 129/4 banishment prepares NPC target before arrival and caches the latest source sidecar',{
 skip:!process.env.M87_DR02_CANDIDATE&&'set M87_DR02_CANDIDATE'
},async t=>{
 const {content}=await m87FormalContent(),read=content.record;
 const source=structuredClone((await read('adventure',FIELD_PLAN_NAMESPACE,'map211010000')).value);
 Object.assign(source.fieldState.player,{worldX:1285,worldY:-206,layer:5,zM:0,facing:'right'});
 content.record=async(db,ns,key,options)=>ns===FIELD_PLAN_NAMESPACE&&key==='bootstrap'?{value:source}:read(db,ns,key,options);
 const clock=controlledBusinessClock(t);contactMissSeed(t,0);const h=startMapFrame({content});t.after(()=>h.frame.abort());
 await waitFor(()=>h.domain(),'M87 banishment');const gate=clock.controlMobAdmission(h);clock.advance(200);
 pressDirection(h,'west',[]);pressDirection(h,'north',[]);clock.advance(280);
 assert.ok(outgoingNumbers(currentField(h)).length);gate();clock.advance(760,80);gate.ready();clock.advance(20);
 assert.ok(currentField(h).children.some(n=>n.children?.[0]?.attrs.action==='skill1'&&n.children[0].data.skillTemplate==='6090001'));
 clock.advance(20);
 const request=()=>h.domain().updates.flatMap(u=>u.nodes).filter(n=>n.data?.set?.npcPreparation).at(-1)?.data.set.npcPreparation;
 clock.cover();await waitFor(request,'banishment NPC target');assert.equal(currentField(h).data.mapId,'211010000');
 const before=structuredClone(npcFrameDiagnostics(h.frame));clock.advance(40);
 assert.equal(npcFrameDiagnostics(h.frame).simulationTimeMs,before.simulationTimeMs);
 const paused=structuredClone(npcFrameDiagnostics(h.frame).npc.state);
 h.sessionHarness.dispatch('adventure.npc-preparation','npc.preparation',{domainId:'field',targetKey:'viewport:frame',data:{token:request().token,state:'ready'}});
 await waitFor(()=>currentField(h).data.mapId==='211000000','NPC banishment arrival');
 const root=currentField(h),actor=root.children.find(n=>n.key===PLAYER_WORLD_ITEM_KEY);
 assert.equal(Number(actor.attrs['world-x']),-1297);assert.equal(Number(actor.attrs['world-y']),-7);
 assert.ok(root.children.some(n=>n.key.startsWith('m86:banish:')));assert.ok(root.children.some(n=>n.children?.[0]?.tag==='ms-npc'));
 assert.deepEqual(npcFrameDiagnostics(h.frame).cached.find(e=>e.mapId==='211010000').npc.placements,paused.placements);
 assert.equal(validateFieldTree(root).ok,true);
});
