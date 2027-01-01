/** World Travel host adapter: logical lifecycle and presentation companion commit together. */
import {deferMobPose} from '../../../../../src/presentation/projection/mob-visibility.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';
import {mapLookups} from './map-simulation-plan.mjs';
import {mobLabelAttrs} from '../combat/mob/mob-display.mjs';
import { createMapLifecycle } from './map-lifecycle-policy.mjs';
import { createMapPresentationSession, ranksFor } from '../presentation/field/map-session-presentation.mjs';
export { mapSessionDynamicKeys } from '../presentation/field/map-session-presentation.mjs';
import { deriveSkillSeed } from '../combat/mob/mob-skill-random.mjs';
import { createMapInstanceAllocator, mobPosition, mobActionFrame, mobFacing, activeMobs, mobOpacity } from './map-runtime-state.mjs';
import { createMapAttackState, stepMapAttackTick } from '../combat/map-attack-runtime.mjs';
import { buildMobProjection, mobDecimalAttr } from '../presentation/field/mob-render-projection.mjs';
import { worldRankPatches } from '../presentation/field/world-rank-plan.mjs';
import { validateFieldPlan } from './field-plan-model.mjs';
import { stepMobSimulation } from '../combat/mob/mob-simulation.mjs';
import { npcSessionAttributes } from '../npc/npc-map-session.mjs';

export const MAP_SESSION_DEFAULT_CONFIG = Object.freeze({ maxInactiveMaps: 3, inactiveTtlMs: 300000 });
export function createMapSession(config, { reuseCombatFrames = false, timing, mobSpeech } = {}) {
  let lastEpoch = -1;
  const clock = resolveSimulationTiming(timing);
  const motionOptions = Object.freeze({timing: clock});
  const instances = createMapInstanceAllocator(), presentation = createMapPresentationSession(clock, mobSpeech);
  const lifecycle = createMapLifecycle(config, instances, presentation, clock);
  let sessionSkillSeed;
  function prepareRender(player, effects = [], numbers = [], runtime = lifecycle.presentation.runtime, view, retired = lifecycle.presentation.retiredBindings, bindings=lifecycle.presentation.bindings,npcState=lifecycle.presentation.npc?.state) {
    const owner = lifecycle.presentation, stamp = lifecycle.revision, baseRanks = owner.ranks, baseAttrs = owner.attrs, attrsCache = new Map(owner.attrs);
    const nodes = [], plan = runtime.plan, {templates} = mapLookups(plan);
    function changed(key, attrs) {
      const previous = attrsCache.get(key);
      let set;
      for (const name in attrs) {
        if (previous?.[name] !== attrs[name]) (set ??= {})[name] = attrs[name];
      }
      if (!set) return;
      nodes.push({key, attrs: {set}});
      attrsCache.set(key, {...previous, ...set});
    }
    for (const mob of activeMobs(runtime)) {
      const binding = bindings[mob.instanceId], position = mobPosition(plan, mob);
      const template = templates.get(mob.templateId), previous = baseAttrs.get(binding.bodyKey);
      if (view && deferMobPose(view, template, mob.action, position, baseAttrs.get(binding.hostKey), previous)) continue;
      const timing = mobActionFrame(plan, mob);
      changed(binding.hostKey, { "world-x": mobDecimalAttr(position.worldX), "world-y": mobDecimalAttr(position.worldY) });
      const facing = mobFacing(plan, mob), frame = String(timing.frameIndex);
      const opacity = String(mobOpacity(plan, mob, timing));
      // A loop is sampled by frame. Publish the frame start so a batched
      // drain and individual ticks yield the same pose. Opacity still uses
      // exact logical time, and one-shot actions require the full clock.
      const action = template.actions[mob.action];
      let elapsed = timing.elapsedMs;
      if (view && action.playback.mode === 'loop') {
        elapsed = 0;
        for (let i = 0; i < timing.frameIndex; i++) elapsed += action.frames[i].durationMs;
      }
      changed(binding.bodyKey, {action: mob.action, facing, 'frame-index': frame,
        'elapsed-ms': mobDecimalAttr(elapsed), opacity,...mobLabelAttrs(template,mob,plan,runtime.simulationTimeMs,owner.scene.sceneEpoch,mobSpeech)});
    }
    const npcSequence=owner.npc?owner.npc.sequence+1:null;
    if(owner.npc)for(const patch of npcSessionAttributes(owner.npc,npcState,npcSequence))changed(patch.key,patch.attrs);
    const ranks = ranksFor({ ...owner, runtime, bindings }, player, effects, numbers);
    let births=[];
    if (Object.keys(bindings).some(id=>!owner.bindings[id])) {
      const byId=Object.fromEntries(Object.entries(bindings).map(([id,b])=>[id,Number(ranks.ranks[b.hostKey])]));
      const tree=buildMobProjection({plan,runtime,sceneEpoch:owner.scene.sceneEpoch,bindings,ranks:byId,mobSpeech});
      births=tree.nodes.filter(n=>!baseAttrs.has(n.key));
    }
    if (ranks !== owner.ranks) nodes.push(...worldRankPatches(owner.ranks.ranks, ranks));
    const removeKeys = Object.freeze(retired.map(b => b.hostKey));
    for (const b of retired) { attrsCache.delete(b.hostKey); attrsCache.delete(b.bodyKey); }
    function assertCurrent() {
      if (lifecycle.closed || lifecycle.presentation !== owner || lifecycle.revision !== stamp || owner.ranks !== baseRanks || owner.attrs !== baseAttrs) throw new Error("stale render candidate");
    }
    return {nodes,ranks,births,removeKeys,assertCurrent,commit() {
      assertCurrent();
      owner.ranks=ranks;owner.attrs=attrsCache;owner.retiredBindings=[];
      if(owner.npc)owner.npc.sequence=npcSequence;
    }};
  }
  return {
    get active() { return lifecycle.presentation; },
    replaceNpcDisplayBatch(batch){return presentation.replaceBatch(lifecycle.presentation,batch,lifecycle.closed);},
    nextEpoch() { return ++lastEpoch; },
    async prepareSkillSeed(plan) {
      sessionSkillSeed ??= crypto.getRandomValues(new Uint32Array(1))[0];
      const generation = instances.nextGeneration;
      return { plan, generation, seed: await deriveSkillSeed(sessionSkillSeed, plan, generation) };
    },
    prepare(fieldPlan, baseRoot, player, sceneEpoch, now, sourceRuntime = lifecycle.presentation?.runtime, combatContext, skillSeed, carriedEffects = []) {
      if (lifecycle.closed) throw new Error("map session is closed");
      lastEpoch = Math.max(lastEpoch, sceneEpoch);
      validateFieldPlan(fieldPlan);
      const plan = fieldPlan.mobPlan;
      if (!plan || !fieldPlan.worldDepthPlan) throw new TypeError("target is missing Mob/depth plans");
      const selection=lifecycle.prepare(plan,{now,sourceRuntime,combatContext,skillSeed});
      const {renderRoot,next}=presentation.prepare({fieldPlan,baseRoot,player,sceneEpoch,selection,current:lifecycle.presentation,carriedEffects});
      const candidate={renderRoot,next,nextCache:selection.nextCache,cacheResult:selection.cacheResult};
      return lifecycle.stage(candidate,selection,next);
    },
    publish(candidate, publish) { lifecycle.publish(candidate,()=>publish(candidate.renderRoot)); },
    tick() { if (!lifecycle.closed && lifecycle.presentation) {
      const active=lifecycle.presentation;
      const npcTick=presentation.stage(active.npc,1);
      stepMobSimulation(active.runtime, clock.fixedStepMs, motionOptions);
      npcTick.commit();
      const live = activeMobs(active.runtime).map(m => m.instanceId), liveIds = new Set(live);
      const retired = Object.entries(active.bindings).filter(([id]) => !liveIds.has(id)).map(([, binding]) => binding);
      if (retired.length) {
        const reservation = active.scene.prepareBindings(live);
        active.scene.commitBindings(reservation); // Reject late ready/error immediately, even before the next render commit.
        active.bindings = reservation.bindings; active.retiredBindings = [...active.retiredBindings, ...retired];
      }
      lifecycle.invalidate();
    } },
    /** Motion, outgoing, AI/ordinary/incoming and feedback preflight share one private candidate. */
    prepareBusiness(work) {
      if(lifecycle.closed || !lifecycle.presentation)throw new Error('map session is not active');
      const owner=lifecycle.presentation,stamp=lifecycle.revision,ticket=owner.map.prepare(work, { reuseCombatFrames });
      const npcTicks=(ticket.runtime.simulationTimeMs-owner.runtime.simulationTimeMs)/clock.fixedStepMs;
      const npcTicket=presentation.stage(owner.npc,npcTicks),npcState=npcTicket.state;
      const live=activeMobs(ticket.runtime).map(m=>m.instanceId),ids=new Set(live);
      const retired=Object.entries(owner.bindings).filter(([id])=>!ids.has(id)).map(([,b])=>b);
      const reservation=retired.length || live.some(id=>!owner.bindings[id]) ? owner.scene.prepareBindings(live):null;
      const retiredBindings=[...owner.retiredBindings,...retired];
      const assertOwner=()=>{if(lifecycle.closed||lifecycle.presentation!==owner||lifecycle.revision!==stamp)throw new Error('stale session business candidate');};
      const assertCurrent=()=>{assertOwner();ticket.assertCurrent();};
      let render=null;
      const publish=callback=>{
        assertOwner();
        render?.assertCurrent();
        if(reservation)owner.scene.assertCandidate(reservation);
        ticket.publish(callback);
        render?.commit();
        if(reservation)owner.scene.commitBindings(reservation);
        npcTicket.commit();
        owner.bindings=reservation?.bindings ?? owner.bindings;
        owner.retiredBindings=render ? [] : retiredBindings;
        lifecycle.invalidate();
      };
      return {runtime:ticket.runtime,result:ticket.result,assertCurrent,publish,commit:()=>publish(()=>{}),
        prepareRender(player,effects,numbers,_runtime,view){
          assertCurrent();render=prepareRender(player,effects,numbers,ticket.runtime,view,retiredBindings,reservation?.bindings ?? owner.bindings,npcState);
          return {nodes:render.nodes,births:render.births,ranks:render.ranks,removeKeys:render.removeKeys};
        }};
    },
    createAttackState(options) {
      if (lifecycle.closed || !lifecycle.presentation) throw new Error("map session is not active");
      if (options.sceneEpoch !== lifecycle.presentation.scene.sceneEpoch) throw new Error("foreign attack scene");
      return createMapAttackState(lifecycle.presentation.runtime, {...options, timing: clock});
    },
    settleAttack(state, input, prepareFeedback) {
      if (lifecycle.closed || !lifecycle.presentation) throw new Error("map session is not active");
      if (input.sceneEpoch !== lifecycle.presentation.scene.sceneEpoch) return Object.freeze({ kind: "stale", state,
        eventSequence: state.eventSequenceFloor, outcomes: Object.freeze([]), reactions: Object.freeze([]) });
      const result = stepMapAttackTick(lifecycle.presentation.runtime, state, input, prepareFeedback);
      if (result.kind !== "stale") lifecycle.invalidate();
      return result;
    },
    cleanup(now) { lifecycle.cleanup(now); },
    rank(children, player, effects, numbers = []) {
      lifecycle.presentation.ranks = ranksFor(lifecycle.presentation, player, effects, numbers);
      return Object.assign(lifecycle.presentation.ranks.orderedKeys.map((key) => ({ key, rank: lifecycle.presentation.ranks.ranks[key] })), { capacity: lifecycle.presentation.ranks.capacity });
    },
    prepareRender,
    project(player, effects = [], numbers = []) {
      const candidate=this.prepareRender(player,effects,numbers);
      if (candidate.removeKeys.length) throw new Error("retirement requires prepareRender removeKeys publication");
      candidate.commit();return candidate.nodes;
    },
    diagnostics() { const active=lifecycle.presentation; return { activeMapId: active?.runtime.plan.mapId ?? null, population: active?.runtime.mobs.length ?? 0,
      generation: active?.runtime.instanceGeneration ?? null, simulationTimeMs: active?.runtime.simulationTimeMs ?? null,
      npc:active?.npc?{planStamp:active.npc.plan.compatibilityStamp,contextRevision:active.npc.contextRevision,state:active.npc.state,cacheResult:active.npc.cacheResult,pending:Boolean(presentation.pending)}:null,
      cached: lifecycle.cache.entries.map((e) => ({ mapId: e.mapId, leftAtMs: e.leftAtMs, generation: e.snapshot.instanceGeneration, simulationTimeMs: e.snapshot.simulationTimeMs,...(e.npcSidecar?{npc:e.npcSidecar.snapshot}: {}) })), config: lifecycle.cache.config }; },
    close(now) { lifecycle.close(now); },
  };
}
