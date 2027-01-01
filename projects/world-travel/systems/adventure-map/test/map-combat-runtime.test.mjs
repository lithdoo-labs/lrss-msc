import { avatarExecutionWrites } from '../avatar/avatar-execution-writes.mjs';
import { Handler } from '../../../../../src/simulation/orchestration/handler.mjs';
import { avatarCombatQueries } from '../avatar/avatar-combat-queries.mjs';
import test from 'node:test';
import {recordTest} from '../../../test/record-test.mjs';
import assert from 'node:assert/strict';
import { buildCanonicalMobOrdinaryAttackContent } from '../../../scripts/pwa/read-mob-ordinary-attack-content.mjs';
import { buildCanonicalAdventureMapSimulationPlanContent } from '../../../scripts/pwa/read-adventure-map-simulation-plan.mjs';
import { buildCanonicalAdventureFieldPlanContent } from '../../../scripts/pwa/read-adventure-field-plan.mjs';
import { buildCanonicalAdventureSkillContent } from '../../../scripts/pwa/read-adventure-skill-content.mjs';
import { assertPublishedPlayerAttackContent } from '../../../scripts/pwa/validate-player-attack-content.mjs';
import { buildCanonicalAdventureAvatarContent } from '../../../scripts/pwa/read-adventure-fsdb.mjs';
import { projectAvatarFromPlan } from '../../../../../src/presentation/components/ms-avatar/src/plan-projection.mjs';
import { contactContent } from '../../../test/contact-content-harness.mjs';
import { loadSkillPresentationPlan,createPresentationState,advancePresentation,admitSkill,applyAdmission } from '../presentation/combat/skill-presentation.mjs';
import { createMapSession } from '../map/map-session.mjs';
import { createMapCombatRuntime,nextCombatContext } from '../combat/map-combat-runtime.mjs';
import { createContactRandomSequence,createContactRandom } from '../combat/contact/contact-random.mjs';
import { createAttackRandomSequence } from '../combat/player/player-attack-random.mjs';
import { prepareContactVisuals } from '../combat/contact/contact-runtime.mjs';
import { mobPosition,mobActionDuration,captureSnapshot,validateMapRuntime } from '../map/map-runtime-state.mjs';
import { createMovementState } from '../../../../../src/simulation/movement/movement-sim.mjs';
import { applySceneEpochToRenderRoot } from '../presentation/field/portal-scene-epoch.mjs';
import { beginMobOrdinaryOccupancy } from '../combat/mob/mob-combat-state.mjs';

const ordinary=await buildCanonicalMobOrdinaryAttackContent();
const plans=await Promise.all(['200010000','200030000','222010401','230030100'].map(async mapId=>{
  const {plan:mobPlan}=await buildCanonicalAdventureMapSimulationPlanContent({mapId,formatVersion:4,ordinaryContent:ordinary});
  return (await buildCanonicalAdventureFieldPlanContent({mapId,mobPlan})).plan;
}));
const content=assertPublishedPlayerAttackContent((await buildCanonicalAdventureSkillContent({playerAttackFormat:2})).entries,{formatVersion:2});
const avatarBuilt=await buildCanonicalAdventureAvatarContent();
const avatar=projectAvatarFromPlan(avatarBuilt.plan,{expressionPlans:avatarBuilt.feedbackPlans});
const skillPlan=await loadSkillPresentationPlan(contactContent,null,{includeDamageGlyphs:true}),visuals=prepareContactVisuals(avatar,skillPlan);
const ctx=(edit={})=>({playerId:'player:adventure',playerSessionToken:'combat-test',sceneEpoch:1,contextRevision:0,...edit});
function setup({implementation={createMapSession,createMapCombatRuntime,createContactRandomSequence,createContactRandom},words=Array(20).fill(200),plan=plans[0],contentPlan=content,bindAvatar=false,skillSeed,skillHitCount=0,initMob,controls,cache={maxInactiveMaps:3,inactiveTtlMs:300000}}={}){
  const session=implementation.createMapSession(cache),candidate=session.prepare(plan,applySceneEpochToRenderRoot(plan.root,1),plan.fieldState.player,1,0,undefined,ctx(),skillSeed);
  session.publish(candidate,()=>{});const runtime=session.active.runtime;runtime.attackRngState=createAttackRandomSequence(Array(20).fill(1));
  runtime.mobs.forEach(m=>m.combat.skillHitCount=skillHitCount);
  const mob=runtime.mobs.find(m=>runtime.plan.templates.find(t=>t.templateId===m.templateId).ordinaryAttacks.some(a=>a.sourceType===2))??runtime.mobs[0];
  initMob?.(mob,runtime.plan);
  const owner=implementation.createMapCombatRuntime(session,runtime,{contentPlan,resultRandom:implementation.createContactRandomSequence({id:'result',words}),jitterRandom:implementation.createContactRandom({id:'jitter',seed:7}),controls});
  const point=mobPosition(runtime.plan,mob),movement=createMovementState({worldX:point.worldX-50,worldY:point.worldY,facing:'right',segments:runtime.plan.footholdCollisionPlan.segments});
  const presentation=createPresentationState(1);presentation.activeBody.key=avatar.key;
  const queryOwner=bindAvatar?new Handler({avatarId:'player:adventure'}):null;
  if(queryOwner)queryOwner.prepareArrival(session.active.map,movement).install();
  return {session,runtime,owner,mob,movement,presentation,plan,queryOwner};
}
function args(w,extra={}){const input={ready:true,ordinaryPrepared:true,travelPending:false,previousPlayer:w.movement,movement:w.movement,
  presentation:w.presentation,fieldState:{...w.plan.fieldState,player:{...w.plan.fieldState.player,...w.movement,locomotion:'stand'}},avatar,skillPlan,visuals,...extra};
  return w.queryOwner?{...input,avatarQueries:w.queryOwner.prepareAvatarQueries(w.session.active.map,avatarCombatQueries(input))}:input;}
function tick(w,extra={}){const result=w.owner.step(args(w,extra));advancePresentation(w.presentation,{deltaMs:20});return result;}
function engage(w){w.mob.ai.target={...w.runtime.combatContext};w.mob.ai.aggroRemainingMs=12000;}

test('game session reuses only checked frozen frames, rejecting stale bases and failed publications', () => {
  const w = setup({ implementation: {
    createMapSession: config => createMapSession(config, { reuseCombatFrames: true }),
    createMapCombatRuntime, createContactRandomSequence, createContactRandom,
  } });
  const original = w.runtime.mobs;
  const first = w.owner.prepareTick(args(w));
  assert.throws(() => first.publish(() => { throw Error('reject frame'); }), /reject frame/);
  assert.equal(w.runtime.mobs, original);
  first.commit();
  assert.equal(w.runtime.mobs, first.runtime.mobs);
  assert.equal(w.runtime.combatContext, first.runtime.combatContext);
  assert.ok(Object.isFrozen(w.runtime.mobs[0].motion));
  const frames = [];
  const batch = w.owner.prepareTicks(2, () => args(w), (_, frame) => { frames.push(frame); });
  assert.notEqual(frames[0].mobs, frames[1].mobs);
  assert.notEqual(first.runtime.mobs, frames[0].mobs);
  for (const key of ['mobs','attackRngState','combatContext','simulationTimeMs','instanceGeneration']) {
    const old = w.runtime[key];
    w.runtime[key] = typeof old === 'number' ? old + 1 : structuredClone(old);
    assert.throws(() => batch.publish(() => assert.fail('published stale frame')), /stale/);
    w.runtime[key] = old;
  }
  batch.commit();
  assert.equal(w.runtime.mobs, frames[1].mobs);
  assert.equal(w.runtime.simulationTimeMs, 60);
  const transition = w.owner.prepareTransition({ kind:'teleport' });
  w.owner.publishTransition(transition, () => {});
  assert.notEqual(w.runtime.mobs, frames[1].mobs);
  assert.equal(first.runtime.combatContext.contextRevision, 0);
  assert.equal(w.runtime.combatContext.contextRevision, 1);
  tick(w);
  const last = w.runtime.mobs;
  w.owner.close();
  assert.notEqual(last, w.runtime.mobs);
  assert.equal(w.runtime.combatContext, null);
});

test('bound combat consumes private Avatar queries once and preserves rollback, input checks and residency validity',()=>{
  const w=setup({bindAvatar:true}),other=setup({plan:plans[1]});
  const raw=args(w),before=JSON.stringify(w.runtime),incoming=w.owner.state;
  const attack=avatarCombatQueries(raw).attack();
  assert.deepEqual(Object.keys(attack.player),['worldX','worldY','facing']);
  assert.equal('activeCast' in attack.presentation,false);assert.equal('avatar' in attack,false);
  assert.throws(()=>w.owner.prepareTick({...raw,avatarQueries:undefined}),/requires Avatar queries/);
  const failed=avatarCombatQueries(raw);failed.contact=()=>{throw Error('contact projection failed');};
  assert.throws(()=>w.owner.prepareTick({...args(w),avatarQueries:w.queryOwner.prepareAvatarQueries(w.session.active.map,failed)}),/contact projection failed/);
  assert.equal(JSON.stringify(w.runtime),before);assert.equal(w.owner.state,incoming);
  const ticket=w.owner.prepareTick(raw);
  assert.throws(()=>w.owner.prepareTick(raw),/already consumed/);
  assert.throws(()=>ticket.publish(()=>{throw Error('render rejected');}),/render rejected/);
  assert.equal(JSON.stringify(w.runtime),before);assert.equal(w.owner.state,incoming);
  ticket.commit();assert.equal(w.runtime.simulationTimeMs,20);
  const edited=args(w),staleInput=w.owner.prepareTick(edited);edited.presentation.elapsedMs++;
  assert.throws(()=>staleInput.commit(),/stale combat tick/);
  const pending=w.owner.prepareTick(args(w)),committed=JSON.stringify(w.runtime);
  w.queryOwner.prepareArrival(other.session.active.map,w.movement).install();
  assert.throws(()=>pending.publish(()=>assert.fail('foreign residency publication')),/Inactive Avatar query binding/);
  assert.equal(JSON.stringify(w.runtime),committed);
  w.owner.close();w.queryOwner.close();w.session.close(0);other.owner.close();other.session.close(0);
});

test('one formal candidate advances map motion, AI, ordinary and incoming exactly once; prepare/failure/stale do not install half a tick',()=>{
  const w=setup();engage(w);const before=JSON.stringify(w.runtime),state=w.owner.state;
  const attack=w.owner.attack,ordinaryFeedback=w.owner.ordinary;
  const prepared=w.owner.prepareTick(args(w));assert.equal(JSON.stringify(w.runtime),before);assert.equal(w.owner.state,state);
  assert.equal(prepared.runtime.simulationTimeMs,20);assert.ok(Object.isFrozen(prepared.runtime.mobs));
  assert.throws(()=>w.owner.prepareTick(args(w),()=>{throw Error('feedback preflight');}),/feedback preflight/);
  assert.equal(JSON.stringify(w.runtime),before);assert.equal(w.owner.state,state);
  assert.equal(w.owner.attack,attack);assert.equal(w.owner.ordinary,ordinaryFeedback);
  const second=w.owner.prepareTick(args(w));second.commit();assert.equal(w.runtime.simulationTimeMs,20);assert.equal(w.owner.state.nextTick,1);
  assert.throws(()=>prepared.commit(),/stale/);assert.throws(()=>second.commit(),/stale/);validateMapRuntime(w.runtime);
});

test('travel/load readiness gates only new starts; an accepted ball and cooldown continue on actual ticks',()=>{
  const w=setup();engage(w);const a=w.runtime.plan.templates.find(t=>t.templateId===w.mob.templateId).ordinaryAttacks.find(a=>a.sourceType===2);
  tick(w,{travelPending:true});assert.equal(w.mob.ordinaryAttack,null);
  tick(w,{ordinaryPrepared:false});assert.equal(w.runtime.mobs.find(m=>m.instanceId===w.mob.instanceId).ordinaryAttack,null);
  // Capture a real adopted projectile start; feedback is initialized before it is accepted.
  for(let i=0;i<150&&!w.runtime.mobs.find(m=>m.instanceId===w.mob.instanceId).projectile;i++)tick(w);
  const m=w.runtime.mobs.find(m=>m.instanceId===w.mob.instanceId);assert.ok(m.ordinaryAttack||m.projectile,a.action);
  const age=m.projectile?.ageMs??m.ordinaryAttack.ageMs,cursor=w.owner.state.resultRandom.cursor;
  tick(w,{ready:false,ordinaryPrepared:false,travelPending:true});const n=w.runtime.mobs.find(n=>n.instanceId===m.instanceId);
  assert.ok(!n.projectile||n.projectile.ageMs>=age);assert.equal(w.owner.state.resultRandom.cursor,cursor);
});

test('same-map publication failure preserves target/cast/ball/RNG; success cancels and rebinds without resetting casualties',()=>{
  const w=setup({skillHitCount:2});engage(w);for(let i=0;i<12;i++)tick(w);
  const source=w.runtime.mobs.find(m=>m.instanceId===w.mob.instanceId);
  const before=JSON.stringify(w.runtime),incoming=w.owner.state,change={kind:'teleport',context:nextCombatContext(w.owner.context)};
  const ticket=w.owner.prepareTransition(change);assert.equal(JSON.stringify(w.runtime),before);
  assert.throws(()=>w.owner.publishTransition(ticket,()=>{throw Error('replace failed');}),/replace failed/);
  assert.equal(JSON.stringify(w.runtime),before);assert.equal(w.owner.state,incoming);
  w.owner.publishTransition(ticket,()=>{});const m=w.runtime.mobs.find(m=>m.instanceId===source.instanceId);
  assert.equal(m.combat.skillHitCount,2);assert.equal(m.ordinaryAttack,null);assert.equal(m.projectile,null);
  assert.equal(w.owner.context.contextRevision,1);assert.equal(m.ai.target.contextRevision,1);
  assert.equal(w.owner.state.resultRandom,incoming.resultRandom);assert.equal(w.owner.state.protectionRemainingMs,incoming.protectionRemainingMs);
  assert.equal(w.owner.state.numbers.length,0);assert.throws(()=>w.owner.publishTransition(ticket,()=>assert.fail()),/stale/);
  tick(w);assert.equal(w.runtime.simulationTimeMs,260);
});

test('cross-map source normalization installs after target acceptance; return restores frozen v4 memory under fresh scene/revision',()=>{
  const w=setup({skillHitCount:2});engage(w);tick(w);const id=w.mob.instanceId;
  let m=w.runtime.mobs.find(m=>m.instanceId===id);
  const oldContext=w.owner.context,ticket=w.owner.prepareTransition({kind:'scene',context:nextCombatContext(oldContext,2)});
  const b=w.session.prepare(plans[1],applySceneEpochToRenderRoot(plans[1].root,2),plans[1].fieldState.player,2,100,ticket.runtime,ticket.context);
  const original=JSON.stringify(w.runtime),state=w.owner.state;
  assert.throws(()=>w.owner.publishTransition(ticket,()=>{throw Error('target rejected');}),/target rejected/);assert.equal(JSON.stringify(w.runtime),original);assert.equal(w.owner.state,state);
  w.owner.publishTransition(ticket,()=>w.session.publish(b,()=>{}));assert.equal(w.owner.state,null);
  const context=nextCombatContext(ticket.context,3),back=w.session.prepare(plans[0],applySceneEpochToRenderRoot(plans[0].root,3),plans[0].fieldState.player,3,200,undefined,context);
  assert.equal(back.cacheResult,'restored');const returned=back.next.runtime;m=returned.mobs.find(m=>m.instanceId===id);
  assert.equal(returned.simulationTimeMs,20);assert.equal(m.combat.skillHitCount,2);assert.equal(m.ordinaryAttack,null);assert.equal(m.projectile,null);
  assert.equal(m.ai.target.sceneEpoch,3);assert.equal(m.ai.target.contextRevision,2);assert.equal(m.ai.target.playerSessionToken,oldContext.playerSessionToken);
  assert.ok(m.ai.cooldownRemainingMs>=1000);assert.notEqual(back.next.bindings[id].bodyKey,w.session.active.bindings[id]?.bodyKey);
});

test('stale departure is rejected before publication; Frame close invalidates pending work and drops targets/balls',()=>{
  const w=setup();engage(w);tick(w);const ticket=w.owner.prepareTransition({kind:'teleport',context:nextCombatContext(w.owner.context)});
  tick(w);assert.throws(()=>w.owner.publishTransition(ticket,()=>assert.fail('must reject first')),/stale/);
  const pending=w.owner.prepareTick(args(w));w.owner.close();assert.equal(w.owner.state,null);assert.equal(w.runtime.combatContext,null);
  assert.ok(w.runtime.mobs.every(m=>m.ai.target===null&&m.ordinaryAttack===null&&m.projectile===null));
  assert.throws(()=>pending.commit(),/closed/);w.session.close(300);assert.equal(w.session.active,null);
});

test('third real V settlement wins over a due ordinary release in the same formal tick, and dying casualties survive return',()=>{
  const w=setup({skillHitCount:2});engage(w);tick(w);
  const id=w.mob.instanceId;while(w.presentation.elapsedMs<600)tick(w,{ready:false,ordinaryPrepared:false});
  const m=w.runtime.mobs.find(m=>m.instanceId===id),position=mobPosition(w.runtime.plan,m);
  assert.equal(m.ordinaryAttack.ageMs,580);
  w.movement=createMovementState({worldX:position.worldX+100,worldY:position.worldY,facing:'left',segments:w.runtime.plan.footholdCollisionPlan.segments});
  applyAdmission(w.presentation,admitSkill(w.presentation,{button:'west',locomotion:'stand',plan:skillPlan,facing:'left'}),skillPlan);
  w.owner.bodyChanged();
  const admission=admitSkill(w.presentation,{button:'north',locomotion:'stand',plan:skillPlan,facing:'left'});assert.equal(admission.accepted,true);
  applyAdmission(w.presentation,admission,skillPlan);w.owner.admit(w.presentation.activeCast,{ready:true,crossMapPreparing:false});
  const rng=w.owner.state.resultRandom;let last;
  while(w.presentation.elapsedMs<880)last=tick(w,{ready:false,ordinaryPrepared:false});
  const dead=w.runtime.mobs.find(m=>m.instanceId===id);assert.equal(dead.combat.life,'dying');assert.equal(dead.combat.skillHitCount,3);
  assert.equal(dead.ordinaryAttack,null);assert.equal(dead.projectile,null);assert.equal(dead.ai.target,null);
  assert.equal(last.source.candidates.some(c=>c.sourceInstanceId===id),false);assert.equal(w.owner.state.resultRandom,rng);
  assert.ok(!w.owner.ordinary.effects.some(e=>e.sourceInstanceId===id));
  const ticket=w.owner.prepareTransition({kind:'scene',context:nextCombatContext(w.owner.context,2)});
  const b=w.session.prepare(plans[1],applySceneEpochToRenderRoot(plans[1].root,2),plans[1].fieldState.player,2,1000,ticket.runtime,ticket.context);
  w.owner.publishTransition(ticket,()=>w.session.publish(b,()=>{}));
  const back=w.session.prepare(plans[0],applySceneEpochToRenderRoot(plans[0].root,3),plans[0].fieldState.player,3,1100,undefined,nextCombatContext(ticket.context,3));
  const restored=back.next.runtime.mobs.find(m=>m.instanceId===id);assert.equal(restored.combat.life,'dying');assert.equal(restored.combat.skillHitCount,3);
});

test('committed pursuit crosses formal candidates; rejected decisions cannot replace it',async()=>{
  const plan=plans[2];
  const w=setup({plan});engage(w);const id=w.mob.instanceId,position=()=>mobPosition(w.runtime.plan,w.runtime.mobs.find(m=>m.instanceId===id));const start=position();
  w.movement=createMovementState({worldX:start.worldX+240,worldY:start.worldY,facing:'left',segments:w.runtime.plan.footholdCollisionPlan.segments});
  tick(w,{ready:false});assert.equal(position().worldX,start.worldX,'initial owner has no uncommitted intent');
  const before=position().worldX,pending=w.owner.prepareTick(args(w,{ready:false}));assert.ok(mobPosition(w.runtime.plan,pending.runtime.mobs.find(m=>m.instanceId===id)).worldX>before);assert.equal(position().worldX,before);
  assert.throws(()=>w.owner.prepareTick(args(w,{ready:false}),()=>{throw Error('reject-pursuit');}),/reject-pursuit/);assert.equal(position().worldX,before);
  pending.commit();assert.ok(position().worldX>before);assert.throws(()=>pending.commit(),/stale/);
  const oldGoal=w.movement;w.movement=createMovementState({worldX:position().worldX-240,worldY:start.worldY,facing:'right',segments:w.runtime.plan.footholdCollisionPlan.segments});
  assert.throws(()=>w.owner.prepareTick(args(w,{ready:false}),()=>{throw Error('reject-opposite');}),/reject-opposite/);w.movement=oldGoal;
  const p=position().worldX;tick(w,{ready:false});assert.ok(position().worldX>p,'rejected opposite goal did not install');
});

test('Portal rejection preserves pursuit; accepted context change clears old intents and redecides',async()=>{
  const plan=plans[2];
  const w=setup({plan});engage(w);const id=w.mob.instanceId,position=()=>mobPosition(w.runtime.plan,w.runtime.mobs.find(m=>m.instanceId===id));const start=position();
  w.movement=createMovementState({worldX:start.worldX+240,worldY:start.worldY,facing:'left',segments:w.runtime.plan.footholdCollisionPlan.segments});tick(w,{ready:false});
  const ticket=w.owner.prepareTransition({kind:'teleport'});assert.throws(()=>w.owner.publishTransition(ticket,()=>{throw Error('portal-reject');}),/portal-reject/);
  const p=position().worldX;tick(w,{ready:false});assert.ok(position().worldX>p,'failed publication retains previous intent');
  const next=w.owner.prepareTransition({kind:'teleport'}),pending=w.owner.prepareTick(args(w,{ready:false}));w.owner.publishTransition(next,()=>{});assert.throws(()=>pending.commit(),/stale/);
  const q=position().worldX;w.movement=createMovementState({worldX:q-240,worldY:start.worldY,facing:'right',segments:w.runtime.plan.footholdCollisionPlan.segments});tick(w,{ready:false});assert.equal(position().worldX,q,'old-context intent cleared');tick(w,{ready:false});assert.ok(position().worldX<q,'new context recomputes goal');
  w.owner.bodyChanged();const z=position().worldX;tick(w,{ready:false});assert.equal(position().worldX,z,'body reset clears pending movement decision');
});

test('formal simultaneous ordinary/contact geometry selects one incoming and preserves exact 75-tick protection',async()=>{
  const {buildContactTickInput,contactMobPositions}=await import('../combat/contact/contact-runtime.mjs');const {contactPairIntersection}=await import('../combat/contact/contact-geometry.mjs');
  const plan=plans[3];const w=setup({plan});engage(w);const id=w.mob.instanceId,def=w.runtime.plan.templates.find(t=>t.templateId===w.mob.templateId).ordinaryAttacks[0],p=mobPosition(w.runtime.plan,w.mob);
  w.movement=createMovementState({worldX:p.worldX+5,worldY:p.worldY,facing:'left',segments:w.runtime.plan.footholdCollisionPlan.segments});
  const near=w.movement;w.movement=createMovementState({worldX:p.worldX+80,worldY:p.worldY,facing:'left',segments:w.runtime.plan.footholdCollisionPlan.segments});tick(w);w.movement=near;const active=w.runtime.mobs.find(m=>m.instanceId===id);assert.ok(active.ordinaryAttack);active.ordinaryAttack.ageMs=def.releaseAgeMs-20;active.actionElapsedMs=Math.min(def.releaseAgeMs-20,def.bodyDurationMs-1);
  const previousMobs=contactMobPositions(w.runtime),prepared=w.owner.prepareTick(args(w));const legacy=buildContactTickInput({...args(w),state:w.owner.state,runtime:prepared.runtime,previousMobs});const same=legacy.candidates.find(c=>c.instanceId===id);
  assert.ok(same.frame.eligible&&contactPairIntersection(legacy.player.frame,legacy.player.motion,same.frame,same.motion),'same source has actual eligible contact geometry');
  assert.ok(prepared.source.candidates.some(c=>c.sourceInstanceId===id));assert.equal(prepared.outcome.sourceKind,'ordinary');assert.equal(prepared.outcome.sourceInstanceId,id);prepared.commit();assert.equal(w.owner.state.protectionRemainingMs,1480);const first=prepared.outcome;
  for(let i=1;i<75;i++){const r=tick(w);assert.equal(r.outcome,null,'protection remains closed on intervening tick '+i);}
  const next=tick(w);assert.ok(next.outcome);assert.equal(next.outcome.tick-first.tick,75);assert.equal(w.owner.state.eventSequence,2);assert.equal(w.owner.state.resultRandom.cursor,2);
});

test('DR-06 rejected eight-tick batch preserves map and render owners, then installs exactly once',()=>{
  const w=setup();engage(w);
  const player=w.plan.fieldState.player, before=JSON.stringify(w.runtime);
  const {ranks,attrs,bindings}=w.session.active;
  const incoming=w.owner.state,attack=w.owner.attack,ordinary=w.owner.ordinary;
  const prepare=()=>w.owner.prepareTicks(8,()=>args(w));
  assert.throws(()=>w.owner.prepareTicks(8,(_,i)=>{
    if(i===7)throw Error('last tick rejected');
    return args(w);
  }),/last tick rejected/);
  const pending=prepare();
  const view=pending.prepareRender(player,[],[]);
  assert.equal(pending.executed,8);
  assert.equal(pending.runtime.simulationTimeMs,160);
  assert.throws(()=>pending.publish(()=>{throw Error('render rejected');}),/render rejected/);
  assert.equal(JSON.stringify(w.runtime),before);
  assert.equal(w.owner.state,incoming);
  assert.equal(w.owner.attack,attack);
  assert.equal(w.owner.ordinary,ordinary);
  assert.equal(w.session.active.ranks,ranks);
  assert.equal(w.session.active.attrs,attrs);
  assert.equal(w.session.active.bindings,bindings);
  const retry=prepare();
  assert.deepEqual(retry.state,pending.state);
  assert.deepEqual(retry.runtime.mobs,pending.runtime.mobs);
  assert.deepEqual(retry.prepareRender(player,[],[]),view);
  retry.publish(()=>assert.equal(w.runtime.simulationTimeMs,0));
  assert.equal(w.runtime.simulationTimeMs,160);
  assert.equal(w.owner.state.nextTick,8);
  assert.equal(w.session.active.ranks.capacity,view.ranks.capacity);
  assert.throws(()=>pending.publish(()=>assert.fail('stale ticket published')),/stale/);
});

test('DR-06 final death frame keeps its binding on rejection and retires with the accepted render',()=>{
  const w=setup({initMob(mob,plan){
    const template=plan.templates.find(t=>t.templateId===mob.templateId);
    Object.assign(mob.combat,{life:'dying',skillHitCount:3,pose:'die',reactionFacing:'right'});
    mob.action='die1';mob.actionElapsedMs=mobActionDuration(template.actions.die1)-20;
  }});
  const mob=w.mob,session=w.session.active,binding=session.bindings[mob.instanceId],player=w.plan.fieldState.player;
  const ticket=w.owner.prepareTick(args(w));
  const view=ticket.prepareRender(player,[],[]);
  assert.deepEqual(view.removeKeys,[binding.hostKey]);
  assert.ok(!view.ranks.orderedKeys.includes(binding.hostKey));
  assert.throws(()=>ticket.publish(()=>{throw Error('reject removal');}),/reject removal/);
  assert.ok(session.scene.isCurrent(mob.instanceId,binding));
  assert.ok(session.attrs.has(binding.bodyKey));
  ticket.publish(()=>assert.equal(w.runtime.mobs.find(m=>m.instanceId===mob.instanceId).combat.life,'dying'));
  assert.equal(w.runtime.mobs.find(m=>m.instanceId===mob.instanceId).combat.life,'retired');
  assert.equal(session.scene.isCurrent(mob.instanceId,binding),false);
  assert.equal(session.attrs.has(binding.bodyKey),false);
  assert.deepEqual(w.session.prepareRender(player).removeKeys,[]);
});

const skillRecordTest = recordTest('M86_COMPLETE_CANDIDATE');

skillRecordTest('M8.6 slow cast cancellation preserves cooldown on departure and terminal hits take priority', async ()=>{
  const {readFile}=await import('node:fs/promises');
  const {prepareSkillMap,loadSkillPlayer}=await import('../combat/mob/mob-skill-content.mjs');
  const {createMapRuntime,createMapInstanceAllocator,restoreSnapshot}=await import('../map/map-runtime-state.mjs');
  const {applyMobCombatReaction}=await import('../combat/mob/mob-combat-state.mjs');
  const {stepMobOrdinaryAttacks}=await import('../combat/mob/mob-ordinary-attack-runtime.mjs');
  const {stepMobSimulation}=await import('../combat/mob/mob-simulation.mjs');
  const candidate=JSON.parse(await readFile(process.env.M86_COMPLETE_CANDIDATE,'utf8'));
  const entry=candidate.entries.find(e=>e.namespace==='struct.AdventureMapSimulationPlan'&&e.key==='map.222010100');
  const plan=await prepareSkillMap(JSON.parse(Buffer.from(entry.body,'base64')));
  const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:ctx(),skillSeed:0});
  const mob=runtime.mobs.find(m=>m.templateId==='5100005');
  const p=mobPosition(plan,mob),point={worldX:p.worldX-20,worldY:p.worldY};
  mob.ai.target=ctx();mob.ai.aggroRemainingMs=12000;
  const input={context:ctx(),tick:0,geometryRevision:0,ready:true,ordinaryPrepared:true,travelPending:false,
    player:{targetId:'player:adventure',frame:{facing:'right',mainRect:{left:-25,right:25,top:-90,bottom:0},contactRects:[]},
      motion:{previous:point,current:point,discontinuous:false},numberAnchor:point}};
  stepMobSimulation(runtime);stepMobOrdinaryAttacks(runtime,input);
  assert.equal(mob.action,'skill1');
  const snapshot=captureSnapshot(runtime),saved=snapshot.mobs.find(m=>m.instanceId===mob.instanceId);
  assert.equal(snapshot.formatVersion,5);assert.equal(saved.skill.cast,null);
  assert.equal(saved.skill.cooldownMs,5000);assert.equal(saved.skill.nextSerial,2);assert.equal(saved.skill.ordinaryFirst,true);
  assert.equal(restoreSnapshot(plan,snapshot,{combatContext:ctx()}).kind,'restored');
  assert.equal(restoreSnapshot(plan,{...snapshot,formatVersion:4},{combatContext:ctx()}).kind,'invalid-snapshot');
  stepMobSimulation(runtime);
  const hit={eventId:'test',targetInstanceId:mob.instanceId,action:'hit1',restart:true,direction:1,recoil:'clear',terminal:false,clearTargetEffects:false};
  applyMobCombatReaction(plan,mob,hit,2,ctx());
  assert.equal(mob.action,'skill1');assert.equal(mob.skill.cast.ageMs,20);
  applyMobCombatReaction(plan,mob,{...hit,terminal:true,action:'die1',clearTargetEffects:true},3,ctx());
  assert.equal(mob.skill.cast,null);assert.equal(mob.action,'die1');
  assert.deepEqual(stepMobOrdinaryAttacks(runtime,{...input,tick:1}).skillReleases,[]);
});

skillRecordTest('M8.6 water support releases recheck dispel range and restore only active immunity time', async ()=>{
  const {readFile}=await import('node:fs/promises');
  const {prepareSkillMap,loadSkillPlayer}=await import('../combat/mob/mob-skill-content.mjs');
  const {createMapRuntime,createMapInstanceAllocator,restoreSnapshot}=await import('../map/map-runtime-state.mjs');
  const {stepMobOrdinaryAttacks}=await import('../combat/mob/mob-ordinary-attack-runtime.mjs');
  const {stepMobSimulation}=await import('../combat/mob/mob-simulation.mjs');
  const archive=JSON.parse(await readFile(process.env.M86_COMPLETE_CANDIDATE,'utf8'));
  const entry=archive.entries.find(e=>e.namespace==='struct.AdventureMapSimulationPlan' && e.key==='map.230040400');
  const plan=await prepareSkillMap(JSON.parse(Buffer.from(entry.body,'base64')));
  for (const templateId of ['8140555','8150100']) {
    const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:ctx(),skillSeed:0});
    const mob=runtime.mobs.find(m=>m.templateId===templateId), origin=mobPosition(plan,mob);
    mob.ai.target=ctx();mob.ai.aggroRemainingMs=12000;
    function step(dx,tick) {
      const point={worldX:origin.worldX+dx,worldY:origin.worldY};
      stepMobSimulation(runtime);
      return stepMobOrdinaryAttacks(runtime,{context:ctx(),tick,geometryRevision:0,ready:true,ordinaryPrepared:true,travelPending:false,
        player:{targetId:'player:adventure',frame:{facing:'right',mainRect:{left:-10,right:10,top:-60,bottom:0},contactRects:[]},
          motion:{previous:point,current:point,discontinuous:false},numberAnchor:point}});
    }
    step(20,0);assert.equal(mob.action,'skill1');
    const release=step(400,1);
    assert.deepEqual(release.skillReleases,[],'no player effect outside the dispel rectangle');
    if (templateId==='8150100') {
      assert.equal(mob.skill.cooldownMs,4980);
      assert.deepEqual(step(20,2).skillReleases,[],'returning inside cannot replay a missed release');
    } else {
      assert.equal(mob.skill.immunityMs,8000,'self buff succeeds at the same distance');
      const snapshot=captureSnapshot(runtime), saved=snapshot.mobs.find(m=>m.instanceId===mob.instanceId);
      assert.equal(saved.skill.cast,null);
      assert.equal(saved.skill.cooldownMs,29980);
      const restored=restoreSnapshot(plan,snapshot,{combatContext:ctx()}).runtime;
      const returned=restored.mobs.find(m=>m.instanceId===mob.instanceId);
      assert.equal(returned.skill.immunityMs,8000);
      stepMobSimulation(restored);assert.equal(returned.skill.immunityMs,7980);
    }
  }
});

skillRecordTest('M8.6 v5 skill probability commits once and resumes from a validated departure cursor', async () => {
  const { readFile } = await import('node:fs/promises');
  const { prepareSkillMap } = await import('../combat/mob/mob-skill-content.mjs');
  const { createMapRuntime, createMapInstanceAllocator, restoreSnapshot } = await import('../map/map-runtime-state.mjs');
  const { prepareMapBusinessCandidate } = await import('../combat/map-attack-runtime.mjs');
  const { deriveSkillSeed, rollSkillProbability } = await import('../combat/mob/mob-skill-random.mjs');
  const archive = JSON.parse(await readFile(process.env.M86_COMPLETE_CANDIDATE,'utf8'));
  const entry = archive.entries.find(e=>e.namespace==='struct.AdventureMapSimulationPlan' && e.key==='map.200020000');
  const plan = await prepareSkillMap(JSON.parse(Buffer.from(entry.body,'base64')));
  const skillSeed = await deriveSkillSeed(1,plan,1);
  assert.equal(skillSeed,3497063302);
  const runtime = createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:ctx(),skillSeed});
  const oldAttackRng = runtime.attackRngState;
  const cast = draft => {
    assert.equal(rollSkillProbability(draft,100),true);
    assert.equal(rollSkillProbability(draft,0),false);
    assert.equal(draft.skillRandom.cursor,0);
    return rollSkillProbability(draft,50);
  };
  const first = prepareMapBusinessCandidate(runtime,cast);
  assert.equal(first.result,true);
  assert.equal(first.runtime.skillRandom.cursor,1);
  assert.throws(()=>first.publish(()=>{throw Error('reject');}),/reject/);
  assert.equal(runtime.skillRandom.cursor,0);
  const retry = prepareMapBusinessCandidate(runtime,cast);
  assert.deepEqual(retry.runtime.skillRandom,first.runtime.skillRandom);
  retry.commit();
  assert.throws(()=>first.commit(),/stale/);
  assert.equal(runtime.attackRngState,oldAttackRng);
  const snapshot = captureSnapshot(runtime);
  const restored = restoreSnapshot(plan,JSON.parse(JSON.stringify(snapshot)),{combatContext:ctx()}).runtime;
  assert.equal(rollSkillProbability(restored,50),rollSkillProbability(runtime,50));
  assert.deepEqual(restored.skillRandom,runtime.skillRandom);
  assert.equal(runtime.skillRandom.cursor,2);
  const bad=structuredClone(snapshot);bad.skillRandom.cursor++;
  assert.equal(restoreSnapshot(plan,bad,{combatContext:ctx()}).kind,'invalid-snapshot');
  delete bad.skillRandom;
  assert.equal(restoreSnapshot(plan,bad,{combatContext:ctx()}).kind,'invalid-snapshot');
});

skillRecordTest('M8.6 remaining boss snapshot restores summons and rotation without replaying entry effects', async ()=>{
  const {readFile}=await import('node:fs/promises');
  const {prepareSkillMap,loadSkillPlayer}=await import('../combat/mob/mob-skill-content.mjs');
  const {createMapRuntime,createMapInstanceAllocator,restoreSnapshot}=await import('../map/map-runtime-state.mjs');
  const {stepMobOrdinaryAttacks}=await import('../combat/mob/mob-ordinary-attack-runtime.mjs');
  const {stepMobSimulation}=await import('../combat/mob/mob-simulation.mjs');
  const {projectCasterEffects}=await import('../presentation/combat/mob-skill-feedback.mjs');
  const archive=JSON.parse(await readFile(process.env.M86_COMPLETE_CANDIDATE,'utf8'));
  const entry=archive.entries.find(e=>e.namespace==='struct.AdventureMapSimulationPlan' && e.key==='map.211040101');
  const plan=await prepareSkillMap(JSON.parse(Buffer.from(entry.body,'base64')));
  const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:ctx(),skillSeed:0});
  const boss=runtime.mobs.find(m=>m.templateId==='8220001'), pos=mobPosition(plan,boss);
  const point={worldX:pos.worldX-20,worldY:pos.worldY};
  boss.ai.target=ctx();boss.ai.aggroRemainingMs=12000;
  for (let tick=0;tick<2;tick++) {
    stepMobSimulation(runtime);
    stepMobOrdinaryAttacks(runtime,{context:ctx(),tick,geometryRevision:0,ready:true,ordinaryPrepared:true,travelPending:false,
      player:{targetId:'player:adventure',frame:{facing:'right',mainRect:{left:-10,right:10,top:-60,bottom:0},contactRects:[]},
        motion:{previous:point,current:point,discontinuous:false},numberAnchor:point}});
  }
  const children=runtime.mobs.filter(m=>m.summon);
  assert.equal(children.length,2);
  assert.equal(projectCasterEffects(runtime).length,2);
  const saved=captureSnapshot(runtime), restored=restoreSnapshot(plan,saved,{combatContext:ctx()}).runtime;
  assert.deepEqual(restored.mobs.filter(m=>m.summon).map(m=>m.instanceId),children.map(m=>m.instanceId));
  const returned=restored.mobs.find(m=>m.instanceId===boss.instanceId);
  assert.equal(returned.skill.cast,null);
  assert.deepEqual([returned.skill.cursor,returned.skill.cooldownMs,...returned.skill.extraCooldowns],[1,9980,0,0]);
  assert.deepEqual(projectCasterEffects(restored),[]);
  const invalid=structuredClone(saved);
  invalid.mobs.find(m=>m.summon).summon.owner='unknown';
  assert.equal(restoreSnapshot(plan,invalid,{combatContext:ctx()}).kind,'invalid-snapshot');
});


test('fixed baseline differential: four original maps, combat ticks, rejected batches and transitions',async()=>{
  const {loadBaselineMapRuntime,baselineCommit,evidenceDirectory}=await import('../../../../../tests/helpers/baseline-map-runtime.mjs');
  const {writeFile}=await import('node:fs/promises');
  const {resolve}=await import('node:path');
  const {createHash}=await import('node:crypto');
  const reference=await loadBaselineMapRuntime(), rows=[];
  const plain=value=>JSON.parse(JSON.stringify(value));
  const state=w=>plain({runtime:w.runtime,incoming:w.owner.state,attack:w.owner.attack,ordinary:w.owner.ordinary,
    eventSequence:w.owner.eventSequence,slow:w.owner.slow,stun:w.owner.stun,seal:w.owner.seal,playerEffects:w.owner.playerEffects,
    diagnostics:w.session.diagnostics(),bindings:w.session.active?.bindings,ranks:w.session.active?.ranks});
  for(const plan of plans){
    const worlds=[setup({plan,implementation:reference,words:Array(1000).fill(200)}),setup({plan,bindAvatar:true,words:Array(1000).fill(200)})];
    worlds.forEach(engage);
    const digest=createHash('sha256');let comparisons=0;
    function compare(label){
      const before=state(worlds[0]),after=state(worlds[1]);
      // The pinned build packed CSS integers. Verify the complete ordering on
      // both sides while keeping exact snapshot equality for rejected commits.
      for(const snapshot of [before,after]) if(snapshot.ranks){
        const {orderedKeys,ranks}=snapshot.ranks;
        assert.equal(Object.keys(ranks).length,orderedKeys.length);
        let last=0;
        for(const key of orderedKeys){
          const rank=Number(ranks[key]);
          assert.ok(Number.isSafeInteger(rank)&&rank>last,plan.mapId+' '+label+' '+key);
          last=rank;
        }
        snapshot.ranks=orderedKeys;
      }
      assert.deepEqual(after,before,plan.mapId+' '+label);
      digest.update(JSON.stringify(after));comparisons++;}
    compare('initial');
    for(let i=0;i<320;i++){
      if(i===30)for(const w of worlds){
        const morph=admitSkill(w.presentation,{button:'west',locomotion:'stand',plan:skillPlan,facing:'right'});
        assert.equal(morph.accepted,true);applyAdmission(w.presentation,morph,skillPlan);w.owner.bodyChanged();
        const attack=admitSkill(w.presentation,{button:'north',locomotion:'stand',plan:skillPlan,facing:'right'});
        assert.equal(attack.accepted,true);applyAdmission(w.presentation,attack,skillPlan);
        w.owner.admit(w.presentation.activeCast,{ready:true,crossMapPreparing:false});
      }
      if(i===75)for(const w of worlds){
        const before=state(w),ticket=w.owner.prepareTicks(8,()=>args(w));
        ticket.prepareRender(w.plan.fieldState.player,[],[]);
        assert.throws(()=>ticket.publish(()=>{throw Error('publication rejected');}),/publication rejected/);
        assert.deepEqual(state(w),before);
        assert.throws(()=>w.owner.prepareTicks(8,(_,index)=>{if(index===7)throw Error('last tick rejected');return args(w);}),/last tick rejected/);
        assert.deepEqual(state(w),before);
      }
      const results=worlds.map(w=>tick(w,{travelPending:i>=200&&i<210,ready:i<250||i>=260}));
      assert.deepEqual(plain(results[1]),plain(results[0]),plan.mapId+' tick result '+i);compare('tick '+i);
    }
    for(const w of worlds){
      const before=state(w),ticket=w.owner.prepareTransition({kind:'teleport',context:nextCombatContext(w.owner.context)});
      assert.throws(()=>w.owner.publishTransition(ticket,()=>{throw Error('teleport rejected');}),/teleport rejected/);
      assert.deepEqual(state(w),before);w.owner.publishTransition(ticket,()=>{});
      assert.throws(()=>w.owner.publishTransition(ticket,()=>assert.fail('replayed transition')),/stale/);
    }
    compare('same-map transition');
    for(const w of worlds){
      const target=plans.find(p=>p.mapId!==plan.mapId),ticket=w.owner.prepareTransition({kind:'scene',context:nextCombatContext(w.owner.context,2)});
      const prepared=w.session.prepare(target,applySceneEpochToRenderRoot(target.root,2),target.fieldState.player,2,7000,ticket.runtime,ticket.context);
      const before=state(w);
      assert.throws(()=>w.owner.publishTransition(ticket,()=>w.session.publish(prepared,()=>{throw Error('target rejected');})),/target rejected/);
      assert.deepEqual(state(w),before);
      const retryTicket=w.owner.prepareTransition({kind:'scene',context:nextCombatContext(w.owner.context,3)});
      const retry=w.session.prepare(target,applySceneEpochToRenderRoot(target.root,3),target.fieldState.player,3,7000,retryTicket.runtime,retryTicket.context);
      w.owner.publishTransition(retryTicket,()=>w.session.publish(retry,()=>{}));
      const back=w.session.prepare(plan,applySceneEpochToRenderRoot(plan.root,4),plan.fieldState.player,4,7100,undefined,nextCombatContext(retryTicket.context,4));
      assert.equal(back.cacheResult,'restored');w.session.publish(back,()=>{});
    }
    compare('cross-map return');
    rows.push({mapId:plan.mapId,ticks:320,comparisons,traceSha256:digest.digest('hex')});
    worlds.forEach(w=>{w.owner.close();w.session.close(7200);w.queryOwner?.close();});
  }
  await writeFile(resolve(evidenceDirectory,'state-comparison.json'),JSON.stringify({status:'passed',baselineCommit,rows,
    scope:'Four original v4 map plans; identical RNG tapes and inputs; full runtime, combat, feedback, bindings and ranks. Includes V, rejection, same-map and cross-map return. Current combat ticks use residency-bound Avatar queries.'},null,2)+'\n');
});


// Verify and decompress the archive once per file. Every consumer gets a fresh
// decoded plan because the host and reference implementation both mutate it.
let baselineRecords;
async function readBaselineRecords() {
  const {readFile} = await import('node:fs/promises');
  const {gunzipSync} = await import('node:zlib');
  const {createHash} = await import('node:crypto');
  const directory = new URL('../../../../../tests/fixtures/', import.meta.url);
  const bytes = await readFile(new URL('original-runtime-records.json.gz', directory));
  const manifest = JSON.parse(await readFile(new URL('original-runtime-records.manifest.json', directory)));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.snapshotSha256);
  const {m86, m87} = JSON.parse(gunzipSync(bytes));
  const plans = m87.entries.filter(e => e.namespace === 'struct.AdventureFieldPlan');
  const decode = entry => JSON.parse(Buffer.from(entry.body, 'base64'));
  return {
    fieldPlan: id => decode(plans.find(e => e.key === 'map' + id)),
    skillContent: {record: async (_domain, namespace, key) => ({
      value: decode(m86.entries.find(e => e.namespace === namespace && e.key === key)),
    })},
  };
}

function originalRecords() {
  return baselineRecords ??= readBaselineRecords();
}

test('v5 population validation keeps live and saved fields separate and rechecks mutable drafts',async()=>{
  const {prepareSkillMap}=await import('../combat/mob/mob-skill-content.mjs');
  const {createMapRuntime,createMapInstanceAllocator,restoreSnapshot}=await import('../map/map-runtime-state.mjs');
  const {fieldPlan}=await originalRecords();
  const plan=await prepareSkillMap(fieldPlan('222010200').mobPlan);
  const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:ctx(),skillSeed:1});
  const snapshot=captureSnapshot(runtime);
  const restore=s=>restoreSnapshot(plan,s,{combatContext:ctx()});
  assert.deepEqual(captureSnapshot(restore(snapshot).runtime),snapshot);
  const unbound=runtime.mobs.find(m=>m.templateId==='5100003');
  unbound.skill.extraCooldowns=[];
  assert.throws(()=>validateMapRuntime(runtime),/unknown field/);
  delete unbound.skill.extraCooldowns;
  validateMapRuntime(runtime);
  for(const corrupt of [s=>{delete s.skillRandom;},s=>{s.mobs[0].ordinaryAttack=null;},
    s=>{s.mobs[0].ai.target=null;},s=>{delete s.mobs[0].skill;}]){
    const copy=structuredClone(snapshot);
    corrupt(copy);
    assert.equal(restore(copy).kind,'invalid-snapshot');
  }
  assert.equal(restore(snapshot).kind,'restored');
});

test('fixed baseline v5 controls: committed slow/stun/seal state, rejected batches, teleport and close',async()=>{
  const {writeFile}=await import('node:fs/promises');
  const {createHash}=await import('node:crypto');
  const {resolve}=await import('node:path');
  const {loadBaselineMapRuntime,root,baselineCommit}=await import('../../../../../tests/helpers/baseline-map-runtime.mjs');
  const {prepareSkillMap,loadSkillPlayer}=await import('../combat/mob/mob-skill-content.mjs');
  const outputDirectory=resolve(root,'.work/lrss-combat-state');
  const reference=await loadBaselineMapRuntime({outputDirectory,extraModules:['mob-skill-content']});
  const {fieldPlan, skillContent} = await originalRecords();
  const current={createMapSession,createMapCombatRuntime,createContactRandomSequence,createContactRandom,prepareSkillMap,loadSkillPlayer};
  const plain=value=>JSON.parse(JSON.stringify(value));
  const state=w=>plain({runtime:w.runtime,incoming:w.owner.state,attack:w.owner.attack,ordinary:w.owner.ordinary,
    eventSequence:w.owner.eventSequence,slow:w.owner.slow,stun:w.owner.stun,seal:w.owner.seal,playerEffects:w.owner.playerEffects});
  const rows=[];
  for(const [mapId,family] of [['222010100','slow'],['200020000','stun'],['200030000','seal']]){
    const worlds=[];
    for(const implementation of [reference,current]){
      const plan=fieldPlan(mapId);plan.mobPlan=await implementation.prepareSkillMap(plan.mobPlan);
      const contentPlan=await implementation.loadSkillPlayer(skillContent,undefined,plan.mobPlan);
      const w=setup({implementation,plan,contentPlan,bindAvatar:implementation===current,words:Array(1000).fill(200),skillSeed:{plan:plan.mobPlan,generation:1,seed:0}});
      w.mob=w.runtime.mobs.find(m=>w.runtime.plan.templates.find(t=>t.templateId===m.templateId).skillBindings?.some(b=>b.family===family));
      assert.ok(w.mob);const point=mobPosition(w.runtime.plan,w.mob);
      w.movement=createMovementState({worldX:point.worldX-20,worldY:point.worldY,facing:'right',segments:w.runtime.plan.footholdCollisionPlan.segments});
      engage(w);worlds.push(w);
    }
    const digest=createHash('sha256');let controlled=false,comparisons=0;
    const compare=label=>{const expected=state(worlds[0]);assert.deepEqual(state(worlds[1]),expected,mapId+' '+label);
      digest.update(JSON.stringify(expected));comparisons++;};
    compare('initial');
    for(let tickIndex=0;tickIndex<640;tickIndex++){
      const results=worlds.map(w=>tick(w));assert.deepEqual(plain(results[1]),plain(results[0]));compare('tick '+tickIndex);
      if(tickIndex===100)for(const w of worlds){
        const before=state(w),ticket=w.owner.prepareTicks(8,()=>args(w));
        assert.throws(()=>ticket.publish(()=>{throw Error('rejected control batch');}),/rejected control batch/);
        assert.deepEqual(state(w),before);
      }
      if(!controlled&&worlds[0].owner[family]){
        controlled=true;
        for(const w of worlds){
          const before=state(w),ticket=w.owner.prepareTransition({kind:'teleport',context:nextCombatContext(w.owner.context)});
          assert.throws(()=>w.owner.publishTransition(ticket,()=>{throw Error('rejected control transition');}),/rejected control transition/);
          assert.deepEqual(state(w),before);w.owner.publishTransition(ticket,()=>{});
        }
        compare('teleport retains committed control');
      }
    }
    assert.ok(controlled,mapId+' must exercise an actual '+family+' application');
    for(const w of worlds)w.owner.close();compare('close');
    rows.push({mapId,family,ticks:640,comparisons,controlled,traceSha256:digest.digest('hex')});
    worlds.forEach(w=>{w.session.close(14000);w.queryOwner?.close();});
  }
  await writeFile(resolve(outputDirectory,'combat-state-comparison.json'),JSON.stringify({status:'passed',baselineCommit,rows,
    scope:'Original M8.7 v5 field and skill definitions, seed 0, identical random tapes; explicitly engaged real caster and fixed player position; state/tick-result equality with current residency-bound queries, not a natural-browser encounter.'},null,2)+'\n');
});


test('fixed baseline execution boundaries: private expiry, dispel continuation and rejected cancellation publication',async()=>{
  const {writeFile}=await import('node:fs/promises');
  const {createHash}=await import('node:crypto');
  const {resolve}=await import('node:path');
  const {loadBaselineMapRuntime,root,baselineCommit}=await import('../../../../../tests/helpers/baseline-map-runtime.mjs');
  const {prepareSkillMap,loadSkillPlayer}=await import('../combat/mob/mob-skill-content.mjs');
  const outputDirectory=resolve(root,'.work/lrss-execution');
  const reference=await loadBaselineMapRuntime({outputDirectory,extraModules:['skill-presentation','mob-skill-content']});
  const current={createMapSession,createMapCombatRuntime,createContactRandomSequence,createContactRandom,prepareSkillMap,loadSkillPlayer};
  const {fieldPlan, skillContent} = await originalRecords();
  const plain=value=>JSON.parse(JSON.stringify(value));
  const snapshot=w=>plain({runtime:w.runtime,presentation:w.presentation,attack:w.owner.attack,incoming:w.owner.state,
    ordinary:w.owner.ordinary,eventSequence:w.owner.eventSequence,playerEffects:w.owner.playerEffects});
  const rows=[];
  for(const name of ['expiry-before-node','expiry-after-node','dispel']){
    const worlds=[];
    for(const implementation of [reference,current]){
      let plan=plans[0],contentPlan=content;
      if(name==='dispel'){
        plan=fieldPlan('230040400');plan.mobPlan=await implementation.prepareSkillMap(plan.mobPlan);
        contentPlan=await implementation.loadSkillPlayer(skillContent,undefined,plan.mobPlan);
      }
      const w=setup({implementation,plan,contentPlan,bindAvatar:implementation===current,words:Array(1000).fill(200),
        ...(name==='dispel'?{skillSeed:{plan:plan.mobPlan,generation:1,seed:0}}:{})});
      if(w.queryOwner)w.queryOwner.maps=w.session;
      if(name==='dispel')w.mob=w.runtime.mobs.find(m=>m.templateId==='8150100');
      const point=mobPosition(w.runtime.plan,w.mob);
      w.movement=createMovementState({worldX:point.worldX-20,worldY:point.worldY,facing:'right',segments:w.runtime.plan.footholdCollisionPlan.segments});
      if(name==='dispel')engage(w);
      for(const button of ['west','east']){
        const admission=admitSkill(w.presentation,{button,locomotion:'stand',plan:skillPlan,facing:'right'});
        assert.ok(admission.accepted);applyAdmission(w.presentation,admission,skillPlan);
        if(button==='west')w.owner.bodyChanged();else w.owner.admit(w.presentation.activeCast,{ready:true,crossMapPreparing:false});
      }
      worlds.push(w);
    }
    let sawDispel=false,sawExpiry=false,continuedNode=false,comparisons=0,rejected=0;
    const digest=createHash('sha256');
    for(let index=0;index<110;index++){
      for(const [side,w] of worlds.entries()){
        if(name==='expiry-after-node'&&index===30){
          assert.ok(w.owner.attack.state.cast.nextNodeIndex>0);
          assert.ok(w.owner.attack.state.cast.targetSummaries.length>0,'expiry must settle an already committed positive');
        }
        if((name==='expiry-before-node'&&index===0)||(name==='expiry-after-node'&&index===30))w.presentation.morphRemainingMs=20;
        const before=snapshot(w),body=w.presentation.activeBody.key;
        let next=structuredClone(w.presentation);
        const expired=next.activeBody.kind==='morph'&&next.morphRemainingMs<=20;
        const field=args(w).fieldState;
        if(side===0){
          const context={plan:skillPlan,locomotion:field.player.locomotion,facing:'right'};
          if(expired)reference.tickMorph(next,20,context);
          reference.advancePresentation(next,{deltaMs:20,climbing:false});
          if(!expired)reference.tickMorph(next,20,context);
        }else w.queryOwner.withAvatarWrites(avatarExecutionWrites(next,skillPlan),writes=>{
          if(expired)writes.write('morph',field);
          writes.write('advance',w.movement,w.movement);
          if(!expired)writes.write('morph',field);
        });
        const ticket=w.owner.prepareTick(args(w,{presentation:next,morphExpired:expired,bodyChanged:body!==next.activeBody.key}));
        if(ticket.dispelMorph){
          sawDispel=true;next=structuredClone(next);
          if(side===0)reference.endMorph(next,{plan:skillPlan,locomotion:field.player.locomotion,facing:'right'});
          else w.queryOwner.withAvatarWrites(avatarExecutionWrites(next,skillPlan),writes=>writes.write('dispel',field));
          assert.ok(ticket.attack.dispelledCast,'body removal retains accepted X execution');
        }
        if(expired||ticket.dispelMorph){
          sawExpiry ||= expired;
          assert.deepEqual(snapshot(w),before,'preparation cannot install body or attack');
          assert.throws(()=>ticket.publish(()=>{throw Error('reject execution change');}),/reject execution change/);
          assert.deepEqual(snapshot(w),before,'rejected publication preserves previous execution');rejected++;
        }
        ticket.commit();w.presentation=next;
        if(name==='dispel'&&sawDispel&&w.owner.attack.state.cast?.nextNodeIndex>0)continuedNode=true;
      }
      const expected=snapshot(worlds[0]);assert.deepEqual(snapshot(worlds[1]),expected,name+' Tick '+index);
      digest.update(JSON.stringify(expected));comparisons++;
    }
    assert.ok(name==='dispel'?sawDispel:sawExpiry);
    if(name==='dispel')assert.ok(continuedNode,'accepted attack node advances after dispel');
    assert.equal(worlds[1].owner.attack.state.cast,null);
    rows.push({name,ticks:110,comparisons,rejectedPublications:rejected,sawDispel,sawExpiry,continuedNode,traceSha256:digest.digest('hex')});
    for(const w of worlds){w.owner.close();if(w.queryOwner)w.queryOwner.close(2200);else w.session.close(2200);}
  }
  await writeFile(resolve(outputDirectory,'execution-comparison.json'),JSON.stringify({status:'passed',baselineCommit,rows,
    scope:'Pinned original policies versus scoped current commands, stationary player inputs; two explicit expiry boundary fixtures and a real v5 dispel caster with seeded target. Does not claim natural browser aggro or all skills.'},null,2)+'\n');
});


test('independent logical host matches pinned body, movement, sustained execution, cancellation and business state',async()=>{
  const {createWorldTravelLogicalHost}=await import('../hosts/logical-host.mjs');
  const {createBodyActionState}=await import('../avatar/avatar-body-action.mjs');
  const {createMapRuntime,createMapInstanceAllocator}=await import('../map/map-runtime-state.mjs');
  const {applyMovementToFieldState}=await import('../avatar/movement-field-projection.mjs');
  const {projectAvatarLocomotionAttrs}=await import('../avatar/avatar-locomotion.mjs');
  const {movementIntentDuringSkillBody}=await import('../../../../../src/simulation/movement/movement-intent.mjs');
  const {writeFile}=await import('node:fs/promises');
  const {createHash}=await import('node:crypto');
  const {resolve}=await import('node:path');
  const {build}=await import('esbuild');
  const {loadBaselineMapRuntime,root,baselineCommit}=await import('../../../../../tests/helpers/baseline-map-runtime.mjs');
  const outputDirectory=resolve(root,'.work/lrss-mainchain');
  const reference=await loadBaselineMapRuntime({outputDirectory,extraModules:['skill-presentation','mob-skill-content',
    '../../../../lrss/movement/movement-step']});
  const {fieldPlan, skillContent} = await originalRecords();
  const plain=value=>JSON.parse(JSON.stringify(value)),keys=Object.keys(createBodyActionState());
  const logical=p=>Object.fromEntries(keys.map(k=>[k,p[k]]));
  const snapshot=w=>plain({body:logical(w.presentation),movement:w.movement,runtime:w.runtime,attack:w.owner.attack,incoming:w.owner.state,
    ordinary:w.owner.ordinary,eventSequence:w.owner.eventSequence,slow:w.owner.slow,stun:w.owner.stun,seal:w.owner.seal,playerEffects:w.owner.playerEffects});
  const rows=[];
  for(const scenario of ['complete','complete-v','expiry-before-node','expiry-after-node','teleport','dispel']){
    let plan=plans[0],contentPlan=content;
    if(scenario==='dispel'){
      plan=fieldPlan('230040400');
      plan.mobPlan=await reference.prepareSkillMap(plan.mobPlan);
      contentPlan=await reference.loadSkillPlayer(skillContent,undefined,plan.mobPlan);
    }
    const w=setup({implementation:reference,plan,contentPlan,words:Array(2000).fill(200),
      ...(scenario==='dispel'?{skillSeed:{plan:plan.mobPlan,generation:1,seed:0}}:{})});
    if(scenario==='dispel'){w.mob=w.runtime.mobs.find(m=>m.templateId==='8150100');engage(w);}
    const point=mobPosition(w.runtime.plan,w.mob);
    w.movement=createMovementState({worldX:point.worldX-20,worldY:point.worldY,facing:'right',segments:plan.footholdCollisionPlan.segments});
    let field=applyMovementToFieldState(plan.fieldState,w.movement);
    // Explicit original boundary fixtures, supplied before host construction.
    let hostPlan=plan,hostContent=contentPlan;
    if(scenario==='dispel'){
      const current=await import('../combat/mob/mob-skill-content.mjs');
      hostPlan=fieldPlan('230040400');
      hostPlan.mobPlan=await current.prepareSkillMap(hostPlan.mobPlan);
      hostContent=await current.loadSkillPlayer(skillContent,undefined,hostPlan.mobPlan);
    }
    const runtime=createMapRuntime(hostPlan.mobPlan,createMapInstanceAllocator(),{combatContext:ctx(),
      attackRngState:createAttackRandomSequence(Array(20).fill(1)),...(scenario==='dispel'?{skillSeed:0}:{})});
    runtime.mobs=structuredClone(w.runtime.mobs);
    const initial=createBodyActionState(1);initial.activeBody.key=avatar.key;
    for(const button of ['west']){
      reference.applyAdmission(w.presentation,reference.admitSkill(w.presentation,{button,locomotion:'stand',plan:skillPlan,facing:'right'}),skillPlan);
    }
    if(scenario.startsWith('expiry'))w.presentation.morphRemainingMs=scenario==='expiry-before-node'?20:620;
    const host=createWorldTravelLogicalHost({runtime,fieldPlan:hostPlan,movement:w.movement,bodyState:logical(w.presentation),
      skillPlan,avatar,visuals,contentPlan:hostContent,resultRandom:createContactRandomSequence({id:'result',words:Array(2000).fill(200)}),jitterRandom:createContactRandom({id:'jitter',seed:7})});
    const button=scenario==='complete-v'?'north':'east';
    const admission=reference.admitSkill(w.presentation,{button,locomotion:'stand',plan:skillPlan,facing:'right'});
    reference.applyAdmission(w.presentation,admission,skillPlan);w.owner.admit(w.presentation.activeCast,{ready:true,crossMapPreparing:false});
    assert.equal(host.admit({button}),true);
    assert.deepEqual(plain(host.inspect()),snapshot(w));
    let sawDispel=false,sawPositive=false,rejections=0;
    const digest=createHash('sha256');
    for(let index=0;index<150;index++){
      if(scenario==='teleport'&&index===30){
        assert.ok(w.owner.attack.state.cast.targetSummaries.length,'teleport follows committed positive');
        const next=reference.nextCombatContext(w.owner.context),ticket=w.owner.prepareTransition({kind:'teleport',context:next});
        const commit={fieldState:field,movementState:w.movement};
        const pending=host.prepareTeleport(commit),before=host.inspect();
        assert.throws(()=>pending.publish(()=>{throw Error('teleport rejected');}),/teleport rejected/);
        assert.deepEqual(host.inspect(),before);
        w.owner.publishTransition(ticket,()=>{});pending.publish(()=>{});rejections++;
        assert.throws(()=>pending.publish(()=>assert.fail('replayed teleport')),/stale/);
      }
      const input={left:false,right:index>=115,jump:false,up:false,down:false,facing:index>=115?'right':null};
      const pending=host.prepareTicks(1,{intent:input}),before=host.inspect();
      let next=structuredClone(w.presentation);
      const body=next.activeBody.key,expired=next.activeBody.kind==='morph'&&next.morphRemainingMs<=20;
      const context=()=>({plan:skillPlan,locomotion:field.player.locomotion,facing:projectAvatarLocomotionAttrs(field).facing});
      if(expired)reference.tickMorph(next,20,context());
      const locked=next.activeCast!=null||Boolean(w.owner.stun),intent=locked?movementIntentDuringSkillBody(input,next.activeCast?.facing??w.movement.facing):input;
      const moved=reference.stepMovementForMap(w.movement,intent,plan.footholdCollisionPlan,plan.ropeCollisionPlan,
        reference.scaledMovementConfig(plan.movementConfig,next),plan.mapEnvironment,{jumpPressed:false,jumpHeld:false,dropPressed:false,
          activeMotionScale:w.owner.slow?.activeMotionScale??1,fieldLimit:plan.mapEnvironment?.fieldLimit??0});
      const beforeAction=projectAvatarLocomotionAttrs(field).action;field=applyMovementToFieldState(field,moved);
      if(!next.activeCast&&beforeAction!==projectAvatarLocomotionAttrs(field).action)next.locomotionElapsedMs=0;
      const climbing=moved.mode==='climb'&&next.activeCast==null;
      reference.advancePresentation(next,{deltaMs:20,climbing,climbStepMs:climbing&&w.movement.mode==='climb'&&w.movement.worldY!==moved.worldY?20:0});
      if(!expired)reference.tickMorph(next,20,context());
      const ticket=w.owner.prepareTick(args(w,{presentation:next,movement:moved,previousPlayer:w.movement,fieldState:field,morphExpired:expired,bodyChanged:body!==next.activeBody.key}));
      const action=projectAvatarLocomotionAttrs(field).action;field=applyMovementToFieldState(field,ticket.movement);
      if(ticket.dispelMorph){next=structuredClone(next);reference.endMorph(next,context());sawDispel=true;assert.ok(ticket.attack.dispelledCast);}
      if(!next.activeCast&&action!==projectAvatarLocomotionAttrs(field).action)next={...next,locomotionElapsedMs:0};
      assert.deepEqual(host.inspect(),before,'private body and business preparation');
      if(index===0||index===30||ticket.dispelMorph){
        assert.throws(()=>pending.publish(()=>{throw Error('tick rejected');}),/tick rejected/);
        assert.deepEqual(host.inspect(),before);rejections++;
      }
      ticket.commit();w.presentation=next;w.movement=ticket.movement;pending.commit();
      assert.throws(()=>pending.commit(),/stale/);
      const expected=snapshot(w);assert.deepEqual(plain(host.inspect()),expected,scenario+' Tick '+index);
      sawPositive ||= Boolean(w.owner.attack.state.cast?.targetSummaries.length) || w.runtime.mobs.some(m=>m.combat.skillHitCount>0);
      digest.update(JSON.stringify(expected));
    }
    if(scenario!=='expiry-before-node')assert.ok(sawPositive,scenario+': real positive node or completed settlement occurred');
    if(scenario==='dispel')assert.ok(sawDispel);
    assert.equal(host.inspect().attack.state.cast,null);
    // A multi-Tick drain must retain per-Tick fingerprints and publish just once.
    const batch=host.prepareTicks(8),prior=host.inspect();let publications=0;
    assert.deepEqual(host.inspect(),prior);batch.publish(()=>publications++);assert.equal(publications,1);
    assert.equal(host.inspect().runtime.simulationTimeMs,3160);
    const stale=host.prepareTicks(1);host.close();assert.throws(()=>stale.commit(),/closed/);
    assert.throws(()=>host.admit({button:'west'}),/closed/);w.owner.close();w.session.close(3160);
    rows.push({scenario,ticks:150,rejections,sawPositive,sawDispel,traceSha256:digest.digest('hex')});
  }
  const bundled=await build({entryPoints:[resolve(root,'projects/world-travel/systems/adventure-map/hosts/logical-host.mjs')],bundle:true,write:false,metafile:true,platform:'node',format:'esm'});
  const inputs=Object.keys(bundled.metafile.inputs);
  assert.ok(!inputs.some(path=>/subsystem|map-session\.mjs|loom-realm|rejected-lrss-pilot/.test(path)));
  await writeFile(resolve(outputDirectory,'host-comparison.json'),JSON.stringify({status:'passed',baselineCommit,rows,dependencyInputs:inputs,
    scope:'Original content and rules; no Subsystem, MapSession, Render publication or wall clock. Six seeded scenarios; 900 compared Ticks plus eight-Tick publication/close checks. Not a new browser client or universal registry.'},null,2)+'\n');
});


test('independent logical transfer: pinned original Portal routes, source settlement, cache restore, expiry and stale publication',async()=>{
  const {createWorldTravelLogicalHost}=await import('../hosts/logical-host.mjs');
  const {createBodyActionState}=await import('../avatar/avatar-body-action.mjs');
  const {createMapRuntime,createMapInstanceAllocator}=await import('../map/map-runtime-state.mjs');
  const {applyMovementToFieldState}=await import('../avatar/movement-field-projection.mjs');
  const {projectAvatarLocomotionAttrs}=await import('../avatar/avatar-locomotion.mjs');
  const {loadBaselineMapRuntime,root,baselineCommit}=await import('../../../../../tests/helpers/baseline-map-runtime.mjs');
  const {writeFile}=await import('node:fs/promises');const {resolve}=await import('node:path');const {createHash}=await import('node:crypto');
  const outputDirectory=resolve(root,'.work/lrss-transfer');
  const reference=await loadBaselineMapRuntime({outputDirectory,extraModules:['skill-presentation','portal-transaction',
    '../../../../lrss/movement/movement-step']});
  const routePlans=[plans[0]];
  for(const mapId of ['200000000','200000100']){
    const {plan:mobPlan}=await buildCanonicalAdventureMapSimulationPlanContent({mapId,formatVersion:4,ordinaryContent:ordinary});
    routePlans.push((await buildCanonicalAdventureFieldPlanContent({mapId,mobPlan})).plan);
  }
  const plain=value=>JSON.parse(JSON.stringify(value)),keys=Object.keys(createBodyActionState());
  const body=p=>Object.fromEntries(keys.map(key=>[key,p[key]]));
  const snapshot=w=>plain({body:body(w.presentation),movement:w.movement,runtime:w.runtime,attack:w.owner.attack,incoming:w.owner.state,
    ordinary:w.owner.ordinary,eventSequence:w.owner.eventSequence,slow:w.owner.slow,stun:w.owner.stun,seal:w.owner.seal,playerEffects:w.owner.playerEffects});
  const rows=[];
  for(const [name,cache] of [['retained',{maxInactiveMaps:3,inactiveTtlMs:300000}],['evicted',{maxInactiveMaps:1,inactiveTtlMs:300000}],['expired',{maxInactiveMaps:3,inactiveTtlMs:40}]]){
    const w=setup({implementation:reference,cache,skillHitCount:2,words:Array(2000).fill(200)});
    const point=mobPosition(w.runtime.plan,w.mob);
    w.movement=createMovementState({worldX:point.worldX-20,worldY:point.worldY,facing:'right',segments:w.plan.footholdCollisionPlan.segments});
    w.field=applyMovementToFieldState(w.plan.fieldState,w.movement);
    const instances=createMapInstanceAllocator(),runtime=createMapRuntime(w.plan.mobPlan,instances,{combatContext:ctx(),attackRngState:createAttackRandomSequence(Array(20).fill(1))});
    runtime.mobs=structuredClone(w.runtime.mobs);
    const host=createWorldTravelLogicalHost({runtime,instances,cache,fieldPlan:w.plan,movement:w.movement,skillPlan,avatar,visuals,contentPlan:content,
      resultRandom:createContactRandomSequence({id:'result',words:Array(2000).fill(200)}),jitterRandom:createContactRandom({id:'jitter',seed:7})});
    const identity=host.avatar,firstAccess=identity.residency,trace=[],hash=createHash('sha256');let ticks=0,compares=0;
    const compare=label=>{
      const expected=snapshot(w);assert.deepEqual(plain(host.inspect()),expected,name+' '+label);
      const actualCache=host.inspectCache().entries.map(e=>({mapId:e.mapId,leftAtMs:e.leftAtMs,generation:e.snapshot.instanceGeneration,simulationTimeMs:e.snapshot.simulationTimeMs}));
      assert.deepEqual(actualCache,w.session.diagnostics().cached);
      for(const e of host.inspectCache().entries){assert.equal('avatar' in e.snapshot,false);assert.equal('body' in e.snapshot,false);}
      assert.equal(host.avatar,identity);hash.update(JSON.stringify(expected));compares++;
    };
    const step=()=>{
      const pending=host.prepareTicks(1),next=structuredClone(w.presentation),old=next.activeBody.key;
      const expired=next.activeBody.kind==='morph'&&next.morphRemainingMs<=20;
      const context=()=>({plan:skillPlan,locomotion:w.field.player.locomotion,facing:projectAvatarLocomotionAttrs(w.field).facing});
      if(expired)reference.tickMorph(next,20,context());
      const input=next.activeCast?{left:false,right:false,up:false,down:false,jump:false,facing:next.activeCast.facing}:{};
      const moved=reference.stepMovementForMap(w.movement,input,w.plan.footholdCollisionPlan,w.plan.ropeCollisionPlan,
        reference.scaledMovementConfig(w.plan.movementConfig,next),w.plan.mapEnvironment,{jumpPressed:false,jumpHeld:false,dropPressed:false,
          activeMotionScale:w.owner.slow?.activeMotionScale??1,portalEntries:w.plan.portalLogicalIndex?.entries,fieldLimit:w.plan.mapEnvironment?.fieldLimit??0});
      const before=projectAvatarLocomotionAttrs(w.field).action;w.field=applyMovementToFieldState(w.field,moved);
      if(!next.activeCast&&before!==projectAvatarLocomotionAttrs(w.field).action)next.locomotionElapsedMs=0;
      reference.advancePresentation(next,{deltaMs:20});if(!expired)reference.tickMorph(next,20,context());
      const ticket=w.owner.prepareTick(args(w,{movement:moved,previousPlayer:w.movement,presentation:next,fieldState:w.field,morphExpired:expired,bodyChanged:old!==next.activeBody.key}));
      const beforeContact=projectAvatarLocomotionAttrs(w.field).action;w.field=applyMovementToFieldState(w.field,ticket.movement);
      let installed=next;if(!next.activeCast&&beforeContact!==projectAvatarLocomotionAttrs(w.field).action)installed={...next,locomotionElapsedMs:0};
      ticket.commit();w.presentation=installed;w.movement=ticket.movement;pending.commit();ticks++;compare('tick '+ticks);
    };
    for(const button of ['west','east']){
      const admission=reference.admitSkill(w.presentation,{button,locomotion:'stand',plan:skillPlan,facing:'right'});
      assert.ok(admission.accepted);reference.applyAdmission(w.presentation,admission,skillPlan);
      if(button==='west')w.owner.bodyChanged();else w.owner.admit(w.presentation.activeCast,{ready:true,crossMapPreparing:false});
      assert.equal(host.admit({button}),true);
    }
    for(let i=0;i<30;i++)step();
    assert.ok(w.owner.attack.state.cast.targetSummaries.length,'transfer must settle original committed positives');
    let now=0;
    const prepare=(target)=>{
      now+=100;const sourcePortal=w.plan.portalLogicalIndex.entries.find(e=>e.enabled&&String(e.targetMap)===target.mapId);
      assert.ok(sourcePortal,'route must exist in original content');
      const destinations=target.portalLogicalIndex.entries.filter(e=>e.name===sourcePortal.targetName);assert.equal(destinations.length,1);
      const epoch=w.session.nextEpoch();assert.equal(host.nextEpoch(),epoch);
      const commit=reference.planCrossMapPortalCommit({sourcePlan:w.plan,targetPlan:target,fieldState:w.field,movementState:w.movement,
        sourcePortal,targetPortal:destinations[0],viewport:{width:800,height:600},travelToken:epoch,nextSceneEpoch:epoch});
      const source=w.owner,context=reference.nextCombatContext(source.context,epoch),departure=source.prepareTransition({kind:'scene',context});
      const root=reference.crossMapBodyRoot(commit.renderRoot,w.presentation.activeBody.key,epoch);
      const targetAvatar=root.children.find(c=>c.key==='player:adventure').children[0];
      const candidate=w.session.prepare(target,root,commit.fieldState.player,epoch,now,departure.runtime,context);
      const next=reference.createMapCombatRuntime(w.session,candidate.next.runtime,{contentPlan:content,incomingState:departure.state,eventSequence:source.eventSequence,controls:departure.controls});
      const pending=host.prepareTransfer(commit,{now});assert.equal(pending.cacheResult,candidate.cacheResult);
      const originalPublish=callback=>source.publishTransition(departure,()=>w.session.publish(candidate,callback));
      return {pending,commit,candidate,originalPublish,install(){
        w.owner=next;w.runtime=candidate.next.runtime;w.plan=target;w.field=commit.fieldState;w.movement=commit.movementState;
        w.presentation=reference.createPresentationState(epoch);w.presentation.activeBody.key=targetAvatar.key;
      }};
    };
    const before=snapshot(w),beforeHost=host.inspect();const rejected=prepare(routePlans[1]);
    assert.deepEqual(snapshot(w),before);assert.deepEqual(host.inspect(),beforeHost);assert.equal(firstAccess.active,true);
    assert.throws(()=>rejected.originalPublish(()=>{throw Error('reject map publication');}),/reject map publication/);
    assert.throws(()=>rejected.pending.publish(()=>{throw Error('reject map publication');}),/reject map publication/);
    compare('publication rejected');assert.equal(firstAccess.active,true);
    assert.throws(()=>rejected.pending.publish(()=>assert.fail('discarded target')),/stale/);
    const stale=prepare(routePlans[1]);step();
    assert.throws(()=>stale.originalPublish(()=>assert.fail('stale original')),/stale/);
    assert.throws(()=>stale.pending.publish(()=>assert.fail('stale current')),/stale/);compare('tick invalidates prepared transfer');
    for(const target of [routePlans[1],routePlans[0],routePlans[1],routePlans[2],routePlans[1],routePlans[0]]){
      const beforeAccess=identity.residency,prepared=prepare(target),beforeState=host.inspect();let publications=0;
      prepared.originalPublish(()=>assert.deepEqual(host.inspect(),beforeState));prepared.install();
      prepared.pending.publish(()=>{assert.equal(identity.residency,beforeAccess);assert.deepEqual(host.inspect(),beforeState);publications++;});
      assert.equal(publications,1);assert.equal(beforeAccess.active,false);assert.equal(beforeAccess.movement,null);
      assert.notEqual(identity.residency,beforeAccess);assert.equal(identity.residency.active,true);
      assert.throws(()=>prepared.pending.publish(()=>assert.fail('double handoff')),/already published/);
      compare('arrived '+target.mapId);trace.push({mapId:target.mapId,cacheResult:prepared.candidate.cacheResult,generation:w.runtime.instanceGeneration});
      for(let i=0;i<64;i++)step();
    }
    const returned=trace.at(-1);assert.equal(returned.cacheResult,name==='retained'?'restored':'absent');
    assert.equal(returned.generation===1,name==='retained');
    assert.equal(trace[1].cacheResult,name==='expired'?'expired':'restored');
    if(name==='retained')assert.ok(w.runtime.mobs.some(m=>m.combat.life==='retired'),'original dying state restored and retired');
    now+=300000;host.cleanup(now);w.session.cleanup(now);compare('cache cleanup');
    const late=prepare(routePlans[1]);const access=identity.residency;host.close(now+1);w.owner.close();w.session.close(now+1);
    assert.equal(access.active,false);assert.throws(()=>late.pending.publish(()=>assert.fail('closed publish')),/closed|Inactive/);
    rows.push({name,trace,ticks,compares,traceSha256:hash.digest('hex')});
  }
  await writeFile(resolve(outputDirectory,'transfer-comparison.json'),JSON.stringify({baselineCommit,status:'passed',rows,
    scope:'Three original linked maps, explicit caller-planned Portal commits; no fabricated map edges, placement, spawn or respawn. NPC sidecar excluded from independent host.'},null,2)+'\n');
});


test('independent logical transfer preparation keeps latest source, rejects late loads and releases cancellation scopes',async()=>{
  const {createWorldTravelLogicalHost}=await import('../hosts/logical-host.mjs');
  const {createMapRuntime,createMapInstanceAllocator}=await import('../map/map-runtime-state.mjs');
  const {planCrossMapPortalCommit}=await import('../portal/host/portal-transaction.mjs');
  const {writeFile,mkdir}=await import('node:fs/promises');const {resolve}=await import('node:path');
  const {root}=await import('../../../../../tests/helpers/baseline-map-runtime.mjs');
  const {plan:mobPlan}=await buildCanonicalAdventureMapSimulationPlanContent({mapId:'200000000',formatVersion:4,ordinaryContent:ordinary});
  const targetPlan=(await buildCanonicalAdventureFieldPlanContent({mapId:'200000000',mobPlan})).plan;
  const make=()=>{
    const fieldPlan=plans[0],instances=createMapInstanceAllocator();
    const runtime=createMapRuntime(fieldPlan.mobPlan,instances,{combatContext:ctx(),attackRngState:createAttackRandomSequence(Array(20).fill(1))});
    const point=mobPosition(runtime.plan,runtime.mobs[0]);
    const movement=createMovementState({worldX:point.worldX-20,worldY:point.worldY,facing:'right',segments:fieldPlan.footholdCollisionPlan.segments});
    return createWorldTravelLogicalHost({runtime,instances,fieldPlan,movement,skillPlan,avatar,visuals,contentPlan:content,
      resultRandom:createContactRandomSequence({id:'result',words:Array(2000).fill(200)}),jitterRandom:createContactRandom({id:'jitter',seed:7})});
  };
  const sourcePortal=plans[0].portalLogicalIndex.entries.find(e=>e.enabled&&String(e.targetMap)===targetPlan.mapId);
  const targetPortal=targetPlan.portalLogicalIndex.entries.find(e=>e.name===sourcePortal.targetName);
  const loaded=()=>({targetPlan,sourcePortal,targetPortal,viewport:{width:800,height:600},travelToken:1});
  const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
  const rows=[];
  for(const scenario of ['load-failed','parent-aborted','already-aborted','superseded','ticks-during-load','cancel-before-publish','old-cancel','close-during-load','source-teleported','reject-publication']){
    const host=make(),identity=host.avatar,access=identity.residency,before=host.inspect(),cache=host.inspectCache();
    const deferredLoad=deferred(),parent=new AbortController();let child;
    if(scenario==='already-aborted')parent.abort();
    const loading=host.loadTransfer(signal=>{child=signal;return deferredLoad.promise;},{now:100,signal:parent.signal});
    // Attach rejection observation before resolving any controlled promise.
    const observed=loading.then(value=>({value}),error=>({error}));
    if(scenario==='load-failed')deferredLoad.reject(Error('load failed'));
    else{
      if(scenario==='parent-aborted')parent.abort();
      if(scenario==='close-during-load')host.close(100);
      if(scenario==='ticks-during-load')host.prepareTicks(8,{intent:{left:true,right:false,facing:'left'}}).commit();
      if(scenario==='source-teleported')host.prepareTeleport({fieldState:plans[0].fieldState,movementState:before.movement}).publish(()=>{});
      let newer;
      if(scenario==='superseded')newer=await host.loadTransfer(async()=>loaded(),{now:100});
      deferredLoad.resolve(loaded());
      if(newer){newer.publish(()=>{});assert.equal(host.avatar,identity);assert.equal(access.active,false);}
    }
    const result=await observed;
    if(['load-failed','parent-aborted','already-aborted','superseded','close-during-load','source-teleported'].includes(scenario)){
      assert.ok(result.error,scenario);assert.equal(Boolean(result.value),false);
      if(['load-failed','parent-aborted','already-aborted'].includes(scenario)){
        assert.deepEqual(host.inspect(),before);assert.deepEqual(host.inspectCache(),cache);assert.equal(access.active,true);
      }
      if(['parent-aborted','superseded','close-during-load'].includes(scenario))assert.equal(child.aborted,true);
    }else{
      assert.ifError(result.error);const ticket=result.value;
      if(scenario==='cancel-before-publish'){
        host.cancelTransfer();assert.throws(()=>ticket.publish(()=>assert.fail('cancelled publication')),/stale/);
        assert.deepEqual(host.inspect(),before);assert.equal(access.active,true);
      }else if(scenario==='old-cancel'){
        const newer=await host.loadTransfer(async()=>loaded(),{now:100});ticket.cancel();
        assert.throws(()=>ticket.publish(()=>assert.fail('old publication')),/stale/);newer.publish(()=>{});
        assert.equal(access.active,false);
      }else if(scenario==='reject-publication'){
        assert.throws(()=>ticket.publish(()=>{throw Error('external rejection');}),/external rejection/);
        assert.deepEqual(host.inspect(),before);assert.deepEqual(host.inspectCache(),cache);assert.equal(access.active,true);
        assert.throws(()=>ticket.publish(()=>assert.fail('discarded map candidate')),/stale/);
        const retry=await host.loadTransfer(async()=>loaded(),{now:100});retry.publish(()=>{});assert.equal(access.active,false);
      }else{
        const latest=host.inspect();assert.equal(latest.runtime.simulationTimeMs,160);
        assert.equal(latest.movement.facing,'left');ticket.publish(()=>{});
        assert.equal(host.inspect().movement.facing,'left','arrival uses latest facing, not pre-load snapshot');
        assert.equal(host.inspectCache().entries[0].snapshot.simulationTimeMs,160,'cache captures latest source');
      }
    }
    if(scenario!=='close-during-load')host.close(101);
    assert.equal(identity.residency,null);rows.push({scenario,status:'passed'});
  }
  const dir=resolve(root,'.work/lrss-transfer');await mkdir(dir,{recursive:true});
  await writeFile(resolve(dir,'async-transfer.json'),JSON.stringify({status:'passed',rows,
    scope:'Controlled content promises and publication faults around real original-content maps. No timing hooks or destination gameplay changes.'},null,2)+'\n');
});


test('independent logical transfer v5 preserves adopted control carry, banish arrival effect and seed rejection',async()=>{
  const {createWorldTravelLogicalHost}=await import('../hosts/logical-host.mjs');
  const {createMapRuntime,createMapInstanceAllocator}=await import('../map/map-runtime-state.mjs');
  const current=await import('../combat/mob/mob-skill-content.mjs');
  const {writeFile}=await import('node:fs/promises');const {resolve}=await import('node:path');
  const {loadBaselineMapRuntime,root,baselineCommit}=await import('../../../../../tests/helpers/baseline-map-runtime.mjs');
  const outputDirectory=resolve(root,'.work/lrss-transfer-v5');
  const reference=await loadBaselineMapRuntime({outputDirectory,extraModules:['skill-presentation','portal-transaction','mob-skill-content']});
  const {fieldPlan: raw, skillContent: contentPort} = await originalRecords();
  const plain=v=>JSON.parse(JSON.stringify(v)),rows=[];
  for(const [mapId,family] of [['222010100','slow'],['200020000','stun'],['200030000','seal'],['211010000','banish']]){
    const source=raw(mapId);source.mobPlan=await reference.prepareSkillMap(source.mobPlan);
    const adopted=source.mobPlan.templates.find(t=>t.skillBindings.some(b=>b.family===family)),binding=adopted.skillBindings.find(b=>b.family===family);
    const placement=source.mobPlan.placements.find(p=>p.templateId===adopted.templateId);
    const controls=family==='banish'?undefined:{[family]:{family,skillId:binding.skillId,level:binding.level,applicationSequence:1,
      elapsedMs:60,remainingMs:binding.durationMs-60,durationMs:binding.durationMs,activeMotionScale:binding.activeMotionScale,
      sourceFact:{mapId,generation:1,templateId:adopted.templateId,instanceId:`mob:${mapId}:1:${placement.placementId}`,serial:1},affected:binding.clips.affected},applicationSequence:1};
    const sourcePortal=family==='banish'?{name:'mobSkill/129/4',targetMap:binding.destination.field,targetName:binding.destination.portal}
      :source.portalLogicalIndex.entries.find(e=>e.enabled&&String(e.targetMap)!==mapId&&raw(String(e.targetMap)).portalLogicalIndex.entries.filter(p=>p.name===e.targetName).length===1);
    assert.ok(sourcePortal);const targetId=String(sourcePortal.targetMap),target=raw(targetId);
    target.mobPlan=await reference.prepareSkillMap(target.mobPlan);
    const targetPortal=target.portalLogicalIndex.entries.find(e=>e.name===sourcePortal.targetName);assert.ok(targetPortal);
    const originalContent=await reference.loadSkillPlayer(contentPort,undefined,source.mobPlan);
    const w=setup({implementation:reference,plan:source,contentPlan:originalContent,controls,words:Array(2000).fill(200),skillSeed:{plan:source.mobPlan,generation:1,seed:0}});
    const hostPlan=raw(mapId);hostPlan.mobPlan=await current.prepareSkillMap(hostPlan.mobPlan);
    const hostTarget=raw(targetId);hostTarget.mobPlan=await current.prepareSkillMap(hostTarget.mobPlan);
    const contentPlan=await current.loadSkillPlayer(contentPort,undefined,hostPlan.mobPlan),instances=createMapInstanceAllocator();
    const runtime=createMapRuntime(hostPlan.mobPlan,instances,{combatContext:ctx(),skillSeed:0,attackRngState:createAttackRandomSequence(Array(20).fill(1))});
    runtime.mobs=structuredClone(w.runtime.mobs);
    const host=createWorldTravelLogicalHost({runtime,instances,fieldPlan:hostPlan,movement:w.movement,skillPlan,avatar,visuals,contentPlan,controls,
      resultRandom:createContactRandomSequence({id:'result',words:Array(2000).fill(200)}),jitterRandom:createContactRandom({id:'jitter',seed:7})});
    const banish=family==='banish'?binding:undefined,epoch=w.session.nextEpoch();assert.equal(host.nextEpoch(),epoch);
    const commit=reference.planCrossMapPortalCommit({sourcePlan:source,targetPlan:target,sourcePortal,targetPortal,
      fieldState:args(w).fieldState,movementState:w.movement,viewport:{width:800,height:600},travelToken:1,nextSceneEpoch:epoch});
    const currentCommit={...commit,activePlan:hostTarget},before=host.inspect(),access=host.avatar.residency;
    assert.throws(()=>host.prepareTransfer(currentCommit,{now:100,banish}),/missing or stale map skill seed/);
    assert.deepEqual(host.inspect(),before);assert.equal(access.active,true);
    const context=reference.nextCombatContext(w.owner.context,epoch),departure=w.owner.prepareTransition({kind:'scene',context});
    assert.throws(()=>w.session.prepare(target,commit.renderRoot,commit.fieldState.player,epoch,100,departure.runtime,context),/missing or stale map skill seed/);
    const carried=banish?{...departure.controls,applicationSequence:departure.controls.applicationSequence+1,
      arrivalEffects:[{family:'banish',affected:binding.clips.affected,elapsedMs:0,applicationSequence:departure.controls.applicationSequence+1,
        remainingMs:binding.clips.affected.frames.reduce((sum,f)=>sum+f.durationMs,0)}]}:departure.controls;
    const candidate=w.session.prepare(target,commit.renderRoot,commit.fieldState.player,epoch,100,departure.runtime,context,{plan:target.mobPlan,generation:2,seed:7});
    const next=reference.createMapCombatRuntime(w.session,candidate.next.runtime,{contentPlan:originalContent,incomingState:departure.state,eventSequence:w.owner.eventSequence,controls:carried});
    const pending=host.prepareTransfer(currentCommit,{now:100,banish,skillSeed:{plan:hostTarget.mobPlan,generation:2,seed:7}});
    assert.deepEqual(host.inspect(),before);w.owner.publishTransition(departure,()=>w.session.publish(candidate,()=>{}));pending.publish(()=>{});
    assert.equal(access.active,false);assert.deepEqual(host.inspect().runtime,plain(candidate.next.runtime));
    const check=()=>{const value=host.inspect();for(const key of ['slow','stun','seal','playerEffects'])assert.deepEqual(value[key],plain(next[key]),family+' '+key);
      assert.deepEqual(value.incoming,plain(next.state));};check();
    assert.equal(host.inspect().body.activeBody.kind,'avatar');assert.equal(host.inspect().body.elapsedMs,0);
    if(banish){assert.equal(host.inspect().playerEffects[0].family,'banish');assert.equal(host.inspect().playerEffects[0].remainingMs,carried.arrivalEffects[0].remainingMs);}
    else assert.equal(host.inspect()[family].remainingMs,binding.durationMs-60);
    // Original controls retain their exact elapsed/remaining clocks after arrival.
    const currentTick=host.prepareTicks(1),baselineTick=next.prepareTick({...args(w),presentation:createPresentationState(epoch),movement:commit.movementState,
      previousPlayer:commit.movementState,fieldState:commit.fieldState});baselineTick.commit();currentTick.commit();
    const value=host.inspect();for(const key of ['slow','stun','seal','playerEffects'])assert.deepEqual(value[key],plain(next[key]),family+' after arrival tick');
    assert.ok(host.inspectCache().entries.every(e=>!('slow' in e.snapshot)&&!('playerEffects' in e.snapshot)));
    rows.push({mapId,targetId,family,seedRejection:true,carried:true,arrivalTickCompared:true});host.close(101);next.close();w.session.close(101);
  }
  await writeFile(resolve(outputDirectory,'control-transfer.json'),JSON.stringify({status:'passed',baselineCommit,rows,
    scope:'Original v5 definitions; explicit already-applied control fixtures and adopted 129/4 banish destination. Does not claim natural acquisition of these slots.'},null,2)+'\n');
});


test('public host uses configured movement for both bodies, queries and subsequent ticks',async t=>{
  const {defineWorldTravel,createWorldTravelHost}=await import('../public-host.mjs');
  const fieldPlan=plans[0],base=fieldPlan.movementConfig;
  const definition=defineWorldTravel({fieldPlan,contentPlan:content,skillPlan,avatar,visuals});
  const start=fieldPlan.fieldState.player;
  const movement=createMovementState({worldX:start.worldX,worldY:start.worldY,facing:'right',
    segments:fieldPlan.footholdCollisionPlan.segments});
  assert.ok(movement.grounded);
  const host=createWorldTravelHost({definition,
    initial:{movement,configuration:{attributes:{speed:120}},attackRandom:createAttackRandomSequence(Array(20).fill(1))},
    async loadMap({targetMapId:mapId}){
      const {plan:mobPlan}=await buildCanonicalAdventureMapSimulationPlanContent({mapId,formatVersion:4,ordinaryContent:ordinary});
      const {plan}=await buildCanonicalAdventureFieldPlanContent({mapId,mobPlan});
      return {definition:defineWorldTravel({fieldPlan:plan,contentPlan:content,skillPlan,avatar,visuals})};
    },
    resultRandom:createContactRandomSequence({id:'result',words:Array(20).fill(200)}),
    jitterRandom:createContactRandom({id:'jitter',seed:7})});
  t.after(()=>host.close());
  const check=(speed,jump)=>{
    assert.deepEqual(host.avatar.configuration.attributes,{speed,jump});
    const config=host.query().movementConfiguration;
    assert.equal(config.walkSpeed,base.walkSpeed*speed/100);
    assert.equal(config.jumpSpeed,base.jumpSpeed*jump/100);
    assert.equal(config.activeMotionScale,1);
  };
  check(120,100);
  assert.equal(host.input({button:'west'}),true);
  assert.equal(host.avatar.body.activeBody.kind,'morph');
  assert.equal(host.avatar.body.morphJumpBonus,20);
  check(120,100);
  const oldTick=host.prepareTicks(1,{jumpPressed:true});
  const pending=await host.prepareAvatarConfiguration({attributes:{jump:110}});
  check(120,100);
  pending.publish();
  assert.throws(()=>oldTick.commit(),{code:'STALE_AVATAR_CONFIGURATION'});
  check(120,110);
  assert.throws(()=>host.prepareAvatarConfiguration({equipment:{id:'unbound',revision:'1'},attributes:{jump:123}}),
    {code:'UNSUPPORTED_CAPABILITY'});
  assert.equal(host.input({button:'west'}),true);
  assert.equal(host.avatar.body.activeBody.kind,'avatar');
  check(120,110);
  assert.equal(host.input({button:'west'}),true);
  host.prepareTicks(1,{jumpPressed:true}).commit();
  assert.equal(host.avatar.movement.velocityY,-base.jumpSpeed*110/100+base.gravityAcc*0.02);
  check(120,110);
  const beforeTravel=await host.prepareAvatarConfiguration({attributes:{speed:140}});
  for(const [travelToken,targetMapId] of [[1,'200000000'],[2,fieldPlan.mapId]]){
    const arrival=await host.prepareTransfer({kind:'linked',targetMapId,travelToken},{now:travelToken*20});
    arrival.publish(()=>{});
    assert.equal(host.query().map.id,targetMapId);
    check(120,110);
  }
  assert.throws(()=>beforeTravel.commit(),{code:'STALE_AVATAR_CONFIGURATION'});
});

test('delivery public host: original input acquires targets and executes adopted controls and banishment without AI writes',async()=>{
  const {defineWorldTravel,createWorldTravelHost}=await import('../public-host.mjs');
  const {writeFile,mkdir}=await import('node:fs/promises');
  const current=await import('../combat/mob/mob-skill-content.mjs');
  const {fieldPlan, skillContent: port} = await originalRecords();
  const rows=[];
  for(const [mapId,family] of [['200030000','ordinary'],['222010100','slow'],['211010000','banish']]){
    const plan=family==='ordinary'?plans[1]:fieldPlan(mapId);
    if(family!=='ordinary')plan.mobPlan=await current.prepareSkillMap(plan.mobPlan);
    const contentPlan=family==='ordinary'?content:await current.loadSkillPlayer(port,undefined,plan.mobPlan);
    const template=plan.mobPlan.templates.find(t=>family==='ordinary'?t.ordinaryAttacks.some(a=>a.sourceType===2):t.skillBindings.some(b=>b.family===family));
    const placement=plan.mobPlan.placements.find(p=>p.templateId===template.templateId);
    const movement=createMovementState({worldX:placement.worldX-8,worldY:placement.worldY,facing:'right',segments:plan.footholdCollisionPlan.segments});
    const host=createWorldTravelHost({definition:defineWorldTravel({fieldPlan:plan,contentPlan,skillPlan,avatar,visuals}),
      initial:{movement,skillSeed:0,attackRandom:createAttackRandomSequence(Array(100).fill(1))},
      async loadMap({targetMapId,signal}){
        const target=fieldPlan(targetMapId);
        target.mobPlan=await current.prepareSkillMap(target.mobPlan);signal.throwIfAborted();
        const targetContent=await current.loadSkillPlayer(port,undefined,target.mobPlan);
        return {definition:defineWorldTravel({fieldPlan:target,contentPlan:targetContent,skillPlan,avatar,visuals}),skillSeed:0};
      },
      resultRandom:createContactRandomSequence({id:'result',words:Array(2000).fill(0)}),jitterRandom:createContactRandom({id:'jitter',seed:7})});
    assert.equal(host.avatar.residency,undefined);assert.ok(host.query().actors.every(m=>!m.ai.target));
    assert.equal(host.input({button:'west'}),true);assert.equal(host.input({button:'east'}),true);
    let targeted=false,ordinary=false,applied=false,reported=false,decision=null,ticks=0;const factIds=new Set();
    for(;ticks<1000&&!applied;ticks++){
      const ticket=host.prepareTicks(1);
      if(ticks===0){const before=host.query();assert.throws(()=>ticket.publish(()=>{throw Error('external rejected');}),/external rejected/);assert.deepEqual(host.query(),before);}
      const result=ticket.commit();for(const fact of result.facts){assert.ok(!factIds.has(fact.id));factIds.add(fact.id);
        if(fact.family===family&&fact.status==='applied'){reported=true;assert.equal(result.status,'applied');}}
      const state=host.query();assert.deepEqual(host.avatar.body,state.body);
      targeted ||= state.actors.some(m=>m.ai.target);ordinary ||= state.actors.some(m=>m.ordinaryAttack||m.projectile);
      decision=ticket.portalDecision;applied=family==='ordinary'?ordinary:family==='banish'?Boolean(decision?.banish):Boolean(state[family]);
    }
    rows.push({mapId,family,ticks,targeted,ordinary,applied,diagnostic:{movement:host.query().movement,actors:host.query().actors.filter(m=>m.templateId===template.templateId).map(m=>({id:m.instanceId,ai:m.ai,skill:m.skill,combat:m.combat,point:mobPosition(plan.mobPlan,m)}))},decision:decision?{type:decision.type,targetMapId:decision.targetMapId}:null,
      facts:factIds.size,scope:'Explicit placement beside an original admitted Mob and deterministic original RNG tapes; subsequent acquisition and execution use public input/ticks, without AI target writes.'});
    if(family==='banish'&&decision){
      assert.deepEqual(Object.keys(decision).sort(),['banish','targetMapId','type']);assert.ok(Object.isFrozen(decision));
      assert.throws(()=>host.prepareTransfer({...decision}),/unknown portal decision/);
      const resident=host.avatar,candidate=await host.prepareTransfer(decision,{now:ticks*20});
      candidate.publish(()=>{});assert.equal(host.avatar,resident);assert.equal(host.query().map.id,decision.targetMapId);
    }
    host.close();assert.ok(targeted,JSON.stringify(rows.at(-1)));assert.ok(applied,JSON.stringify(rows.at(-1)));
    if(family!=='ordinary')assert.equal(reported,true,'public control business result');
  }
  const directory=new URL('../../../../../.work/delivery/',import.meta.url);await mkdir(directory,{recursive:true});
  await writeFile(new URL('natural-public-host.json',directory),JSON.stringify(rows,null,2)+'\n');
});

async function createAilmentFixture({withLowerFloor=false}={}) {
  const {findDropTarget}=await import('../../../../../src/simulation/movement/movement-sim.mjs');
  const {createWorldTravelLogicalHost}=await import('../hosts/logical-host.mjs');
  const {createMapRuntime,createMapInstanceAllocator}=await import('../map/map-runtime-state.mjs');
  const {createDropField,spawnDrops}=await import('../../../../../src/simulation/drops/field-drops.mjs');
  const fieldPlan=plans[0],segments=fieldPlan.footholdCollisionPlan.segments;
  const floor=segments.find(s=>s.x2-s.x1>=50 && s.y1===s.y2 && (!withLowerFloor ||
    (!s.forbidFallDown && findDropTarget(Math.trunc((s.x1+s.x2)/2),s.y1,segments,s.id))));
  assert.ok(floor);
  const ground={x:Math.trunc((floor.x1+floor.x2)/2),y:floor.y1,layer:0,platform:0,footholdId:floor.id};
  const initialDrops=spawnDrops(createDropField(),segments,{source:ground,
    items:Array(2).fill({art:'09000000',mode:2,ground})});
  return function create(controls,airborne=false) {
    const runtime=createMapRuntime(fieldPlan.mobPlan,createMapInstanceAllocator(),{combatContext:ctx()});
    const movement=createMovementState({worldX:ground.x,worldY:ground.y-(airborne?35:0),facing:'right',segments});
    return createWorldTravelLogicalHost({runtime,fieldPlan,movement,controls,initialDrops,
      skillPlan:{...skillPlan,pickpocket:{}},avatar,visuals,contentPlan:content,
      resultRandom:createContactRandomSequence({id:'result',words:Array(20).fill(200)}),jitterRandom:createContactRandom({id:'jitter',seed:7})});
  };
}

test('WT weakness gates jump, drop and held input without stopping flight or extending expiry',async()=>{
  const create=await createAilmentFixture({withLowerFloor:true});
  const weakened=(remainingMs=29020)=>({applicationSequence:1,arrivalEffects:[
    {family:'weaken',remainingMs,elapsedMs:30000-remainingMs,applicationSequence:1}]});
  const jump={intent:{jump:true},jumpPressed:true};
  const host=create(weakened()),control=create();
  const drop={...jump,intent:{jump:true,down:true}};
  control.prepareTicks(1,drop).commit();
  assert.ok(!control.inspect().movement.grounded && control.inspect().movement.ignoredFootholdId!=null);
  for (const input of [drop,jump,{intent:{jump:true}}]) {
    host.prepareTicks(1,input).commit();
    assert.ok(host.inspect().movement.grounded);
  }
  host.prepareTicks(1,{...jump,westPressed:true}).commit();
  assert.equal(host.inspect().movement.grounded,false);
  assert.deepEqual(host.inspect().playerEffects,[]);
  const expires=create(weakened(20));
  expires.prepareTicks(1,jump).commit();
  assert.equal(expires.inspect().movement.grounded,false);
  const airborne=create(weakened(),true),normal=create(undefined,true);
  assert.equal(airborne.inspect().movement.grounded,false);
  for (const world of [airborne,normal]) world.prepareTicks(3,{intent:{right:true}}).commit();
  assert.deepEqual(airborne.inspect().movement,normal.inspect().movement);
  for (const world of [host,expires,airborne,normal,control]) world.close(200);
});

test('West cleanse on the exact tick precedes movement and pickup, retries atomically and spares fresh slots',async()=>{
  const create=await createAilmentFixture();
  const {canCleanse}=await import('../combat/player-cleanse.mjs');
  let sequence=0;
  const slot=(family,elapsedMs=980,remainingMs=2000)=>({family,elapsedMs,remainingMs,applicationSequence:++sequence});
  const host=create({slow:{...slot('slow'),activeMotionScale:0.5},stun:slot('stun'),seal:slot('seal'),
    arrivalEffects:[slot('poison'),slot('darkness'),slot('weaken'),slot('curse',960),
      slot('mist'),slot('banish'),slot('dispel')],applicationSequence:sequence});
  const before=host.inspect(),input={westPressed:true,intent:{right:true}};
  assert.equal(canCleanse(before),false);
  assert.throws(()=>host.prepareTicks(2,input).publish(()=>{throw Error('rejected');}),/rejected/);
  assert.deepEqual(host.inspect(),before);
  host.prepareTicks(2,input).commit();
  const after=host.inspect();
  assert.deepEqual([after.stun,after.seal,after.slow],[null,null,null]);
  assert.deepEqual(after.playerEffects.map(row=>row.family),['curse','mist','banish','dispel']);
  assert.equal(after.playerEffects[0].elapsedMs,1000);
  assert.ok(canCleanse(after));
  assert.ok(after.drops.items.every(item=>item.picked===null));
  const baseline=create();
  baseline.prepareTicks(2,{intent:input.intent}).commit();
  assert.deepEqual(after.movement,baseline.inspect().movement);
  assert.ok(after.movement.worldX>before.movement.worldX);
  host.prepareTicks(1,{heldButtons:['west']}).commit();
  assert.ok(canCleanse(host.inspect()));
  host.prepareTicks(1,{westPressed:true}).commit();
  assert.deepEqual(host.inspect().playerEffects.map(row=>row.family),['mist','banish','dispel']);
  assert.equal(canCleanse(host.inspect()),false);
  host.prepareTicks(2,{westPressed:true}).commit();
  assert.equal(host.inspect().drops.items.filter(item=>item.picked!==null).length,1);
  host.close(200);baseline.close(200);

  for (const [elapsedMs,remainingMs] of [[960,2000],[1200,20]]) {
    const early=create({stun:slot('stun',elapsedMs,remainingMs),applicationSequence:sequence});
    early.prepareTicks(2,{westPressed:true,heldButtons:['west']}).commit();
    const snapshot=early.inspect();
    assert.equal(canCleanse(snapshot),remainingMs>20);
    assert.equal(snapshot.drops.items.filter(item=>item.picked!==null).length,1);
    early.close(100);
  }
});

test('visual poison leaves player movement, incoming outcomes and random streams unchanged across a body change',()=>{
  const poison={family:'poison',remainingMs:60000,elapsedMs:0,applicationSequence:1};
  const w=setup({controls:{arrivalEffects:[poison],applicationSequence:1}}),baseline=setup();
  for (const world of [w,baseline]) engage(world);
  for(let i=0;i<65;i++) {
    if(i===25) for (const world of [w,baseline]) {
      applyAdmission(world.presentation,admitSkill(world.presentation,{button:'west',locomotion:'stand',plan:skillPlan,facing:'left'}),skillPlan);
      world.owner.bodyChanged();
    }
    const active=tick(w),plain=tick(baseline);
    assert.deepEqual(active.movement,plain.movement);
    assert.deepEqual(active.outcome,plain.outcome);
    assert.deepEqual(active.state,plain.state);
    assert.deepEqual(w.runtime.attackRngState,baseline.runtime.attackRngState);
    assert.equal(w.owner.playerEffects[0].remainingMs,60000-20*(i+1));
  }
  for (const world of [w,baseline]) {world.owner.close();world.session.close(0);}
  assert.deepEqual(w.owner.playerEffects,[]);
});

test('visual statuses and weakness survive teleport and failed travel, then clear on scene commit',()=>{
  const slots=['poison','curse','darkness','weaken'].map((family,i)=>({family,elapsedMs:500,remainingMs:29500,applicationSequence:i+1}));
  const w=setup({controls:{arrivalEffects:slots,applicationSequence:slots.length}});
  const same=w.owner.prepareTransition({kind:'teleport'});
  w.owner.publishTransition(same,()=>{});
  assert.deepEqual(w.owner.playerEffects,slots);
  const ticket=w.owner.prepareTransition({kind:'scene',context:nextCombatContext(w.owner.context,2)});
  const next=w.session.prepare(plans[1],applySceneEpochToRenderRoot(plans[1].root,2),plans[1].fieldState.player,2,100,ticket.runtime,ticket.context);
  assert.throws(()=>w.owner.publishTransition(ticket,()=>{throw Error('rejected');}),/rejected/);
  assert.deepEqual(w.owner.playerEffects,slots);
  w.owner.publishTransition(ticket,()=>w.session.publish(next,()=>{}));
  assert.deepEqual(w.owner.playerEffects,[]);
  w.session.close(100);
});

test('sealed combat populations are isolated across catch-up steps and never authorize changed headers or mutable copies', () => {
  const w = setup(), frames = [];
  engage(w);
  const pending = w.owner.prepareTicks(2, () => args(w), (_, frame) => { frames.push(frame); });
  const [first, last] = frames;
  assert.equal(first.simulationTimeMs, 20);
  assert.equal(last.simulationTimeMs, 40);
  assert.notEqual(first.mobs, last.mobs);
  assert.equal(pending.runtime.mobs, last.mobs);
  assert.ok(Object.isFrozen(first.mobs[0].ai) && Object.isFrozen(last.combatContext));
  validateMapRuntime(last);
  assert.throws(() => validateMapRuntime({...last, instanceGeneration: last.instanceGeneration + 1}), /identity/);
  assert.throws(() => validateMapRuntime({...last, combatContext: nextCombatContext(last.combatContext)}), /target context/);
  assert.throws(() => validateMapRuntime({...last, attackRngState: {}}));
  pending.commit();
  validateMapRuntime(w.runtime);
  w.runtime.mobs[0].ai.cooldownRemainingMs = -1;
  assert.throws(() => w.owner.prepareTick(args(w)));
  w.owner.close();
  w.session.close(0);
});

test('Ice Strike refreshes only freeze and preserves a separate stun deadline and death',async()=>{
  const {applyMobCombatReaction}=await import('../combat/mob/mob-combat-state.mjs');
  const {advanceCombatMotion}=await import('../combat/mob/mob-simulation.mjs');
  const {runtime,mob,owner}=setup();
  const hit={eventId:'freeze',targetInstanceId:mob.instanceId,action:'hit1',restart:true,direction:1,
    recoil:'preserve',terminal:false,clearTargetEffects:false};
  const apply=extra=>applyMobCombatReaction(runtime.plan,mob,{...hit,...extra},extra.terminal?3:1,ctx());
  const step=count=>{for(let i=0;i<count;i++)advanceCombatMotion(runtime,[]);};
  const start=mobPosition(runtime.plan,mob);
  apply({stunMs:1000});
  apply({freezeMs:2000});
  step(25);
  assert.equal(mob.combat.freezeMs,1500);
  const snapshot = captureSnapshot(runtime);
  assert.ok(snapshot.mobs.every(m=>!m.combat.freezeMs));
  assert.equal(mob.combat.freezeMs,1500);
  apply({freezeMs:2000});
  assert.equal(mob.combat.stunMs,500);
  step(99);
  assert.equal(mob.combat.freezeMs,20);
  assert.equal(mob.combat.stunMs,undefined);
  assert.deepEqual(mobPosition(runtime.plan,mob),start);
  step(1);
  assert.equal(mob.combat.freezeMs,undefined);
  apply({freezeMs:3000});
  step(10);
  apply({freezeMs:2000});
  assert.equal(mob.combat.freezeMs,2800);
  assert.throws(()=>apply({freezeMs:3020}),/number outside contract range/);
  apply({action:'die1',terminal:true,clearTargetEffects:true});
  assert.equal(mob.combat.freezeMs,undefined);
  assert.equal(mob.combat.life,'dying');
  owner.close();
});
