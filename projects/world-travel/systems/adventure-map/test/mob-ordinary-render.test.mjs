import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, first, engage, player, rect, reviewed, incoming, preparedInput, context, setAge } from './mob-ordinary-runtime-fixture.mjs';
import { createMobOrdinaryFeedback, stepMobOrdinaryFeedback, clearMobOrdinaryFeedback, effectOwnerOrderKey } from '../combat/mob/mob-ordinary-feedback.mjs';
import { createMobOrdinaryFeedbackProjection, createMobOrdinaryRenderPublisher, ordinaryClipTiming } from '../presentation/combat/mob-ordinary-feedback-projection.mjs';
import { prepareMobIncomingTick } from '../combat/mob/mob-ordinary-attack-runtime.mjs';
import { stepMobSimulation } from '../combat/mob/mob-simulation.mjs';
import { beginMobOrdinaryOccupancy, applyMobCombatReaction, disengageMobCombat } from '../combat/mob/mob-combat-state.mjs';
import { buildMobProjection } from '../presentation/field/mob-render-projection.mjs';
import { createMobVisualAllocator } from '../presentation/field/mob-visual-identity.mjs';
import { validateMobData, collectMobRenderResources, validateMobAttrs } from '../../../../../src/presentation/components/ms-mob/src/validate.mjs';
import { validateEffectData, validateEffectAttrs, validateMorphData } from '../../../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import { validateSkillResources } from '../../../../../src/presentation/components/ms-skill-visual/src/skill-resource-cache.mjs';
import { playerWorldOrderKey, compareWorldOrder, damageNumberWorldOrderKey } from '../../../../../src/content/map/world-order.mjs';
import { mapSessionDynamicKeys } from '../map/map-session.mjs';
import { planWorldRanks, applyWorldRankPlan } from '../presentation/field/world-rank-plan.mjs';
import { createAttackFeedback, advanceAttackFeedback, commitAttackFeedback } from '../combat/player/attack-feedback.mjs';
import { createAttackFeedbackProjection } from '../presentation/combat/attack-feedback-projection.mjs';
import { buildCanonicalAdventureSkillContent } from '../../../scripts/pwa/read-adventure-skill-content.mjs';
import { assertPublishedPlayerAttackContent } from '../../../scripts/pwa/validate-player-attack-content.mjs';

const owner = playerWorldOrderKey({layer:0,zM:0,controllerFlag:false});
const empty = () => ({ starts:[], sourceEffects:[], retiredProjectiles:[], candidates:[] });
function world(options={}) {
  const runtime=fixture({...options,edit:a=>{a.attackAfterMs=0;options.edit?.(a);}});engage(runtime);
  return {runtime, feedback:createMobOrdinaryFeedback(runtime), incoming:incoming([200,200,200]), projection:createMobOrdinaryFeedbackProjection()};
}
function tick(w,p=player(),{firstTick=false,...extra}={}) {
  if(!firstTick)stepMobSimulation(w.runtime);
  const input=preparedInput(w.runtime,w.incoming,p,extra), ticket=prepareMobIncomingTick(w.runtime,w.incoming,input);
  const next=stepMobOrdinaryFeedback(w.feedback,ticket.runtime,{ordinary:ticket.ordinary,outcome:ticket.outcome,player:p,tick:input.tick});
  ticket.commitSources();w.incoming=ticket.state;w.feedback=next;return ticket;
}
function advanceEmpty(w,p=player()) {
  stepMobSimulation(w.runtime);w.feedback=stepMobOrdinaryFeedback(w.feedback,w.runtime,{ordinary:empty(),player:p});
}

test('all 35 adopted body actions project once, clamp the last frame, and declare their full bounded auxiliary union',()=>{
  let actions=0;
  for(const t of reviewed.plan.templates)for(const a of t.ordinaryAttacks){
    const r=fixture({family:a.sourceType,templateId:t.templateId,action:a.action});engage(r);beginMobOrdinaryOccupancy(r.plan,first(r),0,'right');
    setAge(r,Math.ceil(a.bodyDurationMs/20)*20); // body may remain occupied past its visible duration
    const scene=createMobVisualAllocator().createScene(1), reservation=scene.prepareBindings([first(r).instanceId]);scene.commitBindings(reservation);
    const projected=buildMobProjection({plan:r.plan,runtime:r,sceneEpoch:1,bindings:reservation.bindings,ranks:{[first(r).instanceId]:1}});
    const body=projected.nodes[0].children[0], data=body.data, declared=collectMobRenderResources(data);
    assert.equal(body.attrs.action,a.action);assert.equal(body.attrs['frame-index'],String(a.body.frames.length-1));
    assert.equal(Number(body.attrs['elapsed-ms']),a.bodyDurationMs-1);validateMobAttrs(body.attrs,data);validateMobData(data);
    assert.ok(declared.length<=256);assert.ok(declared.reduce((n,f)=>n+f.width*f.height*4,0)<=16*1024*1024);
    const keys=new Set(declared.map(f=>f.resource.key));
    for(const c of Object.values(a.clips))for(const f of c.frames)assert.ok(keys.has(f.resource.key));
    assert.ok(data.auxiliaryResources);assert.throws(()=>validateMobData({...data,auxiliaryResources:undefined}));
    actions++;
  }
  assert.equal(actions,35);
});

test('auxiliary declarations are closed, same-artwork only, conflict checked, and share existing body limits',()=>{
  const r=fixture({family:2}),t=r.plan.templates[0];
  const data={presentation:{sceneEpoch:1,bodyKey:'body'},mirroring:t.mirroring,actions:t.actions,auxiliaryResources:t.auxiliaryResources};
  validateMobData(data);
  for(const patch of [{key:'mob/9999999/attack1/hit/0'},{key:'mob/3230200/skill1/hit/0'},{contentVersion:'no'}, {extra:1}, {width:0}])
    assert.throws(()=>validateMobData({...data,auxiliaryResources:[{...t.auxiliaryResources[0],...patch}]}));
  assert.throws(()=>validateMobData({...data,auxiliaryResources:[t.auxiliaryResources[0],t.auxiliaryResources[0]]}));
  const huge=structuredClone(data);huge.auxiliaryResources[0].width=4096;huge.auxiliaryResources[0].height=4096;
  assert.throws(()=>validateMobData(huge),/budget/);
});

test('effect accepts only ordinary Mob auxiliary paths; morph and body/skill/regen paths remain excluded',()=>{
  const clip=reviewed.plan.templates.flatMap(t=>t.ordinaryAttacks).find(a=>a.clips.ball).clips.ball;
  const f=clip.frames[0],clean=({durationMs,width,height,origin,resource})=>({durationMs,width,height,origin,resource});
  const data={clip:{sourceFacing:'left',playback:{mode:'loop'},frames:[clean(f)]}};
  validateEffectData(data);validateSkillResources({resources:[{width:f.width,height:f.height,resource:f.resource}]});
  assert.throws(()=>validateMorphData({actions:{stand:data.clip}}),/namespace/);
  for(const key of ['mob/3230200/attack1/0','mob/3230200/skill1/ball/0','mob/3230200/regen/0','mob/3230200/attack0/ball/0','mob/3230200/attack1/ball/../0']){
    const resource={...f.resource,key};
    assert.throws(()=>validateEffectData({clip:{...data.clip,frames:[{...clean(f),resource}]}}));
    assert.throws(()=>validateSkillResources({resources:[{width:f.width,height:f.height,resource}]}));
  }
  const attrs={'world-x':'0','world-y':'0','stack-rank':'1',visible:'true',facing:'left','frame-index':'0','elapsed-ms':'0'};
  assert.equal(validateEffectAttrs(attrs,data).opacity,255);
  for(const opacity of ['0','128','255'])assert.equal(validateEffectAttrs({...attrs,opacity},data).opacity,Number(opacity));
  for(const opacity of ['', ' ', '01', '-1', '256', '0.5', 'NaN',128])assert.throws(()=>validateEffectAttrs({...attrs,opacity},data));
  assert.throws(()=>validateEffectData({clip:{...data.clip,frames:[{...clean(f),alpha:255}]}}));
});

test('source effect is born once without damage, stays at birth feet through recoil, and fixed cast data survives attr updates',()=>{
  const w=world({family:1,edit:a=>{a.effectStartAgeMs=0;}}),r=w.runtime;
  tick(w,player(),{firstTick:true});assert.equal(w.feedback.effects.length,1);assert.equal(w.feedback.hit,null);
  const e=w.feedback.effects[0],birth={...e.anchor},out=w.projection.project(w.feedback,r,owner),data=out.nodes[0].data;
  first(r).motion.offsetX=30;advanceEmpty(w,player(300,100,{facing:'right'}));
  const next=w.projection.project(w.feedback,r,owner);
  assert.deepEqual(w.feedback.effects[0].anchor,birth);assert.equal(w.feedback.effects[0].facing,e.facing);
  assert.equal(next.nodes[0].data,data);assert.equal(next.nodes[0].key,out.nodes[0].key);assert.equal(next.nodes[0].attrs['elapsed-ms'],'20');
  const before=JSON.stringify(r);w.projection.project(w.feedback,r,owner);assert.equal(JSON.stringify(r),before);
  while(w.feedback.effects.length)advanceEmpty(w);
  assert.equal(w.projection.project(w.feedback,r,owner).nodes.length,0);
});

test('ball projects business positions/loop age and captured depth/facing, without rotation or source-following',()=>{
  const w=world({family:2}),a=w.runtime.plan.templates[0].ordinaryAttacks[0],p=player(-100,50+a.geometry.sp[1]+10);
  tick(w,p,{firstTick:true});tick(w,p);assert.equal(w.feedback.balls.length,1);
  const firstBall=w.feedback.balls[0],depth=firstBall.owner.depthKey;
  tick(w,player(100,250));const ball=w.feedback.balls[0];assert.ok(ball);
  assert.equal(ball.owner.depthKey,depth);assert.equal(ball.facing,firstBall.facing);assert.notDeepEqual(ball.anchor,firstBall.anchor);
  assert.deepEqual(ball.anchor,first(w.runtime).projectile.position);
  const projected=w.projection.project(w.feedback,w.runtime,owner),node=projected.nodes.find(n=>n.key===ball.key);
  assert.equal(node.attrs['elapsed-ms'],'20');assert.equal(node.attrs.rotation,undefined);assert.equal(node.data.clip.playback.mode,'loop');
  disengageMobCombat(w.runtime.plan,first(w.runtime));advanceEmpty(w);
  assert.equal(w.feedback.balls.length,0);assert.equal(w.feedback.effects.length,0);
});

test('positive ordinary hit anchors to the current mirrored player main-box center; attach and attachfacing are independent',()=>{
  for(const attach of [0,1])for(const attachfacing of [0,1]){
    const w=world({edit:a=>Object.assign(a.clips.hit.properties,{attach,attachfacing})});
    const p=player(10,50,{mainRect:rect(-2,-20,6,0),facing:'right'});
    tick(w,p,{firstTick:true});const result=tick(w,p);assert.equal(result.outcome.kind,'damage');assert.ok(w.feedback.hit);
    assert.deepEqual(w.feedback.hit.anchor,{worldX:8,worldY:40});const birth=w.feedback.hit,projected=w.projection.project(w.feedback,w.runtime,owner);
    assert.equal(projected.effects.find(e=>e.key===birth.key).owner.kind,'player');
    advanceEmpty(w,player(100,80,{mainRect:rect(-2,-20,6,0),facing:'left'}));
    assert.deepEqual(w.feedback.hit.anchor,attach?{worldX:102,worldY:70}:birth.anchor);
    assert.equal(w.feedback.hit.facing,attachfacing?'left':birth.facing);
    const previous=w.feedback.hit.anchor;advanceEmpty(w,player(300,100,{mainRect:null}));assert.deepEqual(w.feedback.hit.anchor,previous);
  }
});

test('MISS leaves an existing hit; next positive contact replaces it without inventing a hit clip; death preserves committed player feedback',()=>{
  const w=world();tick(w,player(),{firstTick:true});const positive=tick(w);assert.ok(w.feedback.hit);const key=w.feedback.hit.key;
  applyMobCombatReaction(w.runtime.plan,first(w.runtime),{eventId:'1:9',targetInstanceId:first(w.runtime).instanceId,action:'die1',restart:true,direction:1,
    recoil:'clear',terminal:true,clearTargetEffects:true},3,context());
  advanceEmpty(w);assert.equal(w.feedback.hit.key,key);assert.equal(w.feedback.effects.length,0);
  stepMobSimulation(w.runtime);
  const base={...positive.outcome,eventId:'1:2',tick:3,contactAtMs:60,kind:'miss',amount:0,sourceKind:'contact'};
  w.feedback=stepMobOrdinaryFeedback(w.feedback,w.runtime,{ordinary:empty(),outcome:base,player:player()});assert.equal(w.feedback.hit.key,key);
  stepMobSimulation(w.runtime);
  w.feedback=stepMobOrdinaryFeedback(w.feedback,w.runtime,{ordinary:empty(),outcome:{...base,eventId:'1:3',tick:4,contactAtMs:80,kind:'damage',amount:1},player:player()});
  assert.equal(w.feedback.hit,null);
});

test('death clears actual source effect/ball, while player hit expires only at its own clip boundary',()=>{
  const source=world({family:2,edit:a=>{a.effectStartAgeMs=0;}}),r=source.runtime,a=r.plan.templates[0].ordinaryAttacks[0];
  const p=player(-100,50+a.geometry.sp[1]+10);tick(source,p,{firstTick:true});tick(source,p);
  assert.equal(source.feedback.effects.length,1);assert.equal(source.feedback.balls.length,1);
  applyMobCombatReaction(r.plan,first(r),{eventId:'1:9',targetInstanceId:first(r).instanceId,action:'die1',restart:true,direction:1,
    recoil:'clear',terminal:true,clearTargetEffects:true},3,context());advanceEmpty(source,p);
  assert.equal(source.feedback.effects.length,0);assert.equal(source.feedback.balls.length,0);
  const target=world();tick(target,player(),{firstTick:true});tick(target);const duration=target.feedback.hit.clip.durationMs;
  while(target.feedback.hit&&target.feedback.hit.ageMs+20<duration)advanceEmpty(target);
  assert.ok(target.feedback.hit);advanceEmpty(target);assert.equal(target.feedback.hit,null);
});

test('no source clip creates no fallback; ordinary misses and closed preparation create no player hit',()=>{
  for(const damage of [0,200]){
    const w=world({edit:a=>{delete a.clips.hit;}});w.incoming=incoming([damage]);
    tick(w,player(),{firstTick:true});tick(w);assert.equal(w.feedback.hit,null);assert.equal(w.feedback.effects.length,0);
  }
  const w=world();w.incoming=incoming([0]);tick(w,player(),{firstTick:true});tick(w);assert.equal(w.feedback.hit,null);
  const closed=world();tick(closed,player(),{firstTick:true});tick(closed,player(),{ready:false});assert.equal(closed.feedback.hit,null);
});

test('feedback rejects duplicate ticks/events, foreign context/action/depth, and terminal clear prevents replay',()=>{
  const w=world({family:1,edit:a=>{a.effectStartAgeMs=0;}});const firstTick=tick(w,player(),{firstTick:true});
  assert.throws(()=>stepMobOrdinaryFeedback(w.feedback,w.runtime,{ordinary:firstTick.ordinary,player:player()}),/each executed tick/);
  assert.throws(()=>w.projection.project(w.feedback,{...w.runtime,combatContext:context({sceneEpoch:2})},owner));
  stepMobSimulation(w.runtime);
  assert.throws(()=>stepMobOrdinaryFeedback(w.feedback,w.runtime,{ordinary:{...empty(),sourceEffects:[{...firstTick.ordinary.sourceEffects[0],action:'skill1'}]},player:player()}));
  assert.throws(()=>effectOwnerOrderKey(w.runtime,{kind:'mob',instanceId:first(w.runtime).instanceId,depthKey:{...owner}},owner));
  const cleared=clearMobOrdinaryFeedback(w.feedback);assert.equal(w.projection.project(cleared,w.runtime,owner).nodes.length,0);
  assert.throws(()=>stepMobOrdinaryFeedback(cleared,w.runtime,{ordinary:empty(),player:player()}),/closed/);
});

test('source local frame alpha and hold/loop selection use business age, never an image-ready timer',()=>{
  const clip={durationMs:200,playback:{mode:'hold'},frames:[{durationMs:100,alpha:{a0:255,a1:0}},{durationMs:100,alpha:{a0:0,a1:255}}]};
  assert.equal(ordinaryClipTiming(clip,50).opacity,'127');assert.equal(ordinaryClipTiming(clip,100)['frame-index'],'1');
  assert.equal(ordinaryClipTiming(clip,199).opacity,'252');assert.equal(ordinaryClipTiming(clip,300).opacity,'252');
  assert.equal(ordinaryClipTiming({...clip,playback:{mode:'loop'}},250).opacity,'127');
});

test('mob order reuse tracks mutable placement and depth independently of host rebinding',()=>{
  const placement={placementId:'mob',sourceOrder:2,depthAnchor:{layer:1,platform:3}};
  const mob={instanceId:'a',combat:{life:'alive'},motion:{kind:'free'},summon:{placement}};
  const active={runtime:{mobs:[mob]},bindings:{a:{hostKey:'first'}},depth:{playerOrderKeys:[owner]}};
  const read=()=>mapSessionDynamicKeys(active,{layer:0,zM:0,controllerFlag:false},[])[1];
  const initial=read().orderKey;
  active.bindings.a.hostKey='second';
  placement.depthAnchor={...placement.depthAnchor};
  assert.equal(read().key,'second');
  assert.equal(read().orderKey,initial);
  placement.depthAnchor.platform++;
  const moved=read().orderKey;
  assert.equal(moved.primary,initial.primary-10);
  placement.depthAnchor={layer:2,platform:4};
  assert.notEqual(read().orderKey.primary,moved.primary);
  placement.sourceOrder++;
  assert.equal(read().orderKey.sourceOrder,3);
  placement.placementId='other';
  assert.equal(read().orderKey.stableOwnerId,'other');
  placement.sourceOrder=-1;
  assert.throws(read,/invalid world order/);
});

test('minimal map-session owner descriptors preserve source attachments, player hit and foreground numbers in one rank plan',()=>{
  const w=world({family:2}),r=w.runtime,a=r.plan.templates[0].ordinaryAttacks[0],p=player(-100,50+a.geometry.sp[1]+10);
  tick(w,p,{firstTick:true});tick(w,p);const output=w.projection.project(w.feedback,r,owner);
  const id=first(r).instanceId,active={runtime:r,bindings:{[id]:{hostKey:'body-host'}},placements:new Map(r.plan.placements.map(p=>[p.placementId,p])),
    supports:new Map(r.plan.footholdCollisionPlan.segments.map(s=>[s.id,s])),depth:{playerOrderKeys:[owner]}};
  const number={key:'number',orderKey:damageNumberWorldOrderKey({eventId:'1:1',sceneEpoch:1})};
  const effects=[...output.effects,{key:'player-hit',relation:'after',orderSerial:1,componentIndex:2,owner:{kind:'player'}}];
  const keys=mapSessionDynamicKeys(active,{layer:0,zM:0,controllerFlag:false},effects,[number]);
  const body=keys.find(k=>k.key==='body-host').orderKey;
  for(const e of output.effects){const key=keys.find(k=>k.key===e.key).orderKey;assert.equal(key.stableOwnerId,body.stableOwnerId);assert.equal(key.primary,body.primary);assert.ok(compareWorldOrder(body,key)<0);}
  assert.equal(keys.find(k=>k.key==='player-hit').orderKey.stableOwnerId,'player:adventure');
  const ranks=planWorldRanks({staticUnits:[],dynamics:keys});assert.equal(ranks.orderedKeys.at(-1),'number');
});

test('isolated ordinary publisher stages failure/retry, patches a live cast without replacing body data, and removes cleared keys',()=>{
  const w=world({family:1,edit:a=>{a.effectStartAgeMs=0;}}),r=w.runtime,m=first(r);
  const scene=createMobVisualAllocator().createScene(1),b=scene.prepareBindings([m.instanceId]);scene.commitBindings(b);
  const bodyNodes=()=>buildMobProjection({plan:r.plan,runtime:r,sceneEpoch:1,bindings:b.bindings,ranks:{[m.instanceId]:1}}).nodes;
  const active={runtime:r,scene,bindings:b.bindings,placements:new Map(r.plan.placements.map(p=>[p.placementId,p])),
    supports:new Map(r.plan.footholdCollisionPlan.segments.map(s=>[s.id,s])),depth:{playerOrderKeys:[owner]}};
  // Synthetic player rank holder; actual Avatar/C/X/V feedback is covered by the inherited browser suites.
  const source=bodyNodes()[0],playerNode={...source,key:'player:adventure',data:{...source.data,actorVisualId:'player-holder',presentation:{sceneEpoch:1,bodyKey:'player-holder:body'}},
    children:[{...source.children[0],key:'player-holder:body',data:{...source.children[0].data,presentation:{sceneEpoch:1,bodyKey:'player-holder:body'}}}]};
  let ranks=planWorldRanks({staticUnits:[],dynamics:mapSessionDynamicKeys(active,{layer:0,zM:0,controllerFlag:false},[])}),revision=0;
  let root={key:'scene',tag:'ms-scene-view',attrs:{'camera-x':'0','camera-y':'0',visible:'true'},data:{mapId:r.plan.mapId,pixelSnap:'round'},
    children:applyWorldRankPlan([source,playerNode],ranks)};
  const session={active,prepareRender(player,effects,numbers){
    const stamp=revision,next=planWorldRanks({staticUnits:[],dynamics:mapSessionDynamicKeys(active,player,effects,numbers),previous:ranks});
    const nodes=bodyNodes().flatMap(n=>[{key:n.key,attrs:{set:n.attrs}},{key:n.children[0].key,attrs:{set:n.children[0].attrs}}]);
    const time=r.simulationTimeMs,assertCurrent=()=>assert.ok(stamp===revision&&time===r.simulationTimeMs,'stale');
    return {nodes,ranks:next,removeKeys:[],assertCurrent,commit(){assertCurrent();ranks=next;revision++;}};
  }};
  const publisher=createMobOrdinaryRenderPublisher(),prepare=()=>publisher.prepare({session,root,player:{layer:0,zM:0,controllerFlag:false},feedback:w.feedback});
  tick(w,player(),{firstTick:true});const pending=prepare();assert.equal(pending.structural,true);
  assert.throws(()=>pending.publish(()=>{throw new Error('controlled publish failure');}));
  assert.equal(root.children.some(n=>n.tag==='ms-effect'),false);prepare().publish(next=>root=next);
  const body=root.children.find(n=>n.key===source.key),data=body.children[0].data,effectData=root.children.find(n=>n.tag==='ms-effect').data;
  advanceEmpty(w);const patch=prepare();assert.equal(patch.structural,false);assert.ok(patch.patches.some(p=>p.attrs.set['elapsed-ms']==='20'));
  patch.publish(next=>root=next);assert.equal(root.children.find(n=>n.key===source.key).children[0].data,data);
  assert.equal(root.children.find(n=>n.tag==='ms-effect').data,effectData);
  const stale=prepare();advanceEmpty(w);assert.throws(()=>stale.publish(()=>assert.fail('must reject before publication')),/stale/);
  w.feedback=clearMobOrdinaryFeedback(w.feedback);publisher.clear();const cleared=prepare();assert.equal(cleared.removeKeys.length,1);
  cleared.publish(next=>root=next);assert.equal(root.children.some(n=>n.tag==='ms-effect'),false);
});

test('M8.5 player Hit/mob feedback remains active during ordinary occupancy; marker expires on reaction time independently',async()=>{
  const content=assertPublishedPlayerAttackContent((await buildCanonicalAdventureSkillContent({playerAttackFormat:2})).entries,{formatVersion:2});
  const r=fixture(),m=engage(r);beginMobOrdinaryOccupancy(r.plan,m,0,'right');
  const request={eventId:'1:1',targetInstanceId:m.instanceId,action:'hit1',restart:true,direction:1,recoil:'preserve',terminal:false,clearTargetEffects:false};
  applyMobCombatReaction(r.plan,m,request,0,context());assert.equal(m.combat.pose,'attack');
  let state=createAttackFeedback({contentPlan:content,runtime:r,sceneEpoch:1});
  const outcome={eventId:'1:1',sceneEpoch:1,mapGeneration:r.instanceGeneration,committedAtMs:0,castSerial:1,skillId:'5121005',targetInstanceId:m.instanceId,
    kind:'damage',amount:1,numberAnchor:{worldX:10,worldY:0},jitter:[0]};
  state=commitAttackFeedback(state,r,{outcomes:[outcome],reactions:[request]});assert.equal(state.markers.length,1);
  const projection=createAttackFeedbackProjection(content);assert.equal(projection.project(state,r).nodes.filter(n=>n.tag==='ms-effect').length,2);
  stepMobSimulation(r);state=advanceAttackFeedback(state,r,20);assert.equal(state.markers.length,1);
  while(m.combat.reactionRemainingMs>0){stepMobSimulation(r);state=advanceAttackFeedback(state,r,state.atMs+20);}
  assert.equal(state.markers.length,0);assert.equal(m.combat.pose,'attack');
});
