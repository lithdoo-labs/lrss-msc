/** Product presentation companion: bindings, ranks and independently restored NPC state. */
import { mapLookups } from '../../map/map-simulation-plan.mjs';
import { mobPlacement } from '../../combat/mob/mob-placement.mjs';
import { hasOrdinaryCombat } from '../../combat/mob/mob-skill-content.mjs';
import { captureSnapshot, mobPosition, activeMobs } from '../../map/map-runtime-state.mjs';
import { createMobVisualAllocator } from './mob-visual-identity.mjs';
import { buildMobProjection } from './mob-render-projection.mjs';
import { bindStaticDepthUnits, playerDynamicOrderKey } from './world-depth-plan.mjs';
import { compareWorldOrder, mobWorldOrderKey, projectedEffectOrderKey } from '../../../../../../src/content/map/world-order.mjs';
import { planWorldRanks, applyWorldRankPlan } from './world-rank-plan.mjs';
import { validateFieldTree } from '../../../../../../src/presentation/components/ms-field/src/validate.mjs';
import { effectOwnerOrderKey } from '../../combat/mob/mob-ordinary-feedback.mjs';
import { projectCasterEffects } from '../combat/mob-skill-feedback.mjs';
import { createNpcVisualAllocator } from '../../npc/npc-visual-identity.mjs';
import { advanceNpcRuntime, captureNpcSnapshot } from '../../npc/npc-runtime-state.mjs';
import { prepareNpcSession, npcSessionKeys, npcSessionNodes, stageNpcTicks } from '../../npc/npc-map-session.mjs';

// Moving on the same depth plane does not change a mob's order. Keep just
// the last immutable key per placement, never a binding or a committed rank.
const mobOrderKeys = new WeakMap();
function placementOrder(placement, anchor = placement.depthAnchor) {
  const {layer, platform} = anchor;
  const prior = mobOrderKeys.get(placement);
  if (prior && prior.layer === layer && prior.platform === platform &&
      Object.is(prior.key.sourceOrder, placement.sourceOrder) && prior.key.stableOwnerId === placement.placementId) {
    return prior.key;
  }
  const key = mobWorldOrderKey(placement, anchor);
  if (Number.isSafeInteger(layer) && Number.isSafeInteger(platform)) mobOrderKeys.set(placement, {layer, platform, key});
  return key;
}

export function mapSessionDynamicKeys(active, player, effects, numbers = []) {
  const plan = active.runtime.plan, owner = playerDynamicOrderKey(player, active.depth);
  return [{ key: "player:adventure", orderKey: owner }, ...activeMobs(active.runtime).map((mob) => {
    const placement = mobPlacement(plan,mob);
    const anchor = mob.motion.kind === "ground" ? active.supports.get(mobPosition(plan, mob).supportId) : placement.depthAnchor;
    return { key: active.bindings[mob.instanceId].hostKey, orderKey: placementOrder(placement, anchor) };
  }), ...npcSessionKeys(active.npc), ...effects.map((e) => ({ key: e.key, orderKey: projectedEffectOrderKey(effectOwnerOrderKey(active.runtime, e.owner, owner), e) })), ...numbers];
}
// A plan is owned by the committed session. Cache immutable ordering inputs
// with the plan so a failed tick cannot install a new rank baseline.
const rankInputs = new WeakMap();
export function ranksFor(active, player, effects = [], numbers = []) {
  const dynamics = mapSessionDynamicKeys(active, player, effects, numbers);
  const previous = rankInputs.get(active.ranks);
  if (previous?.staticUnits === active.staticUnits && previous.dynamics.length === dynamics.length &&
      dynamics.every(({key, orderKey}, i) => key === previous.dynamics[i].key &&
        (orderKey === previous.dynamics[i].orderKey || compareWorldOrder(orderKey, previous.dynamics[i].orderKey) === 0))) return active.ranks;
  const plan = planWorldRanks({ staticUnits: active.staticUnits, dynamics, sparse:true, previous: active.ranks });
  rankInputs.set(plan, {staticUnits: active.staticUnits, dynamics});
  return plan;
}
export function createMapPresentationSession(timing, mobSpeech) {
  const visuals=createMobVisualAllocator(),npcVisuals=createNpcVisualAllocator();
  let pending=null;
  return {
    get pending(){return pending;},
    installed(){pending=null;},
    retire(value){value?.scene.retire();value?.npc?.scene.retire();},
    capture(value){const npc=value?.npc;return npc?{npcSidecar:{plan:npc.plan,snapshot:captureNpcSnapshot(npc.plan,npc.state)}}:{};},
    replaceBatch(active,batch,closed){
      if(closed||!active?.npc)throw new TypeError('NPC Frame owner unavailable');
      const n=active.npc,next=advanceNpcRuntime(n.plan,n.state,{ticks:1,batch,contextRevision:n.contextRevision});
      if(next.displayRevision===n.state.displayRevision)return {kind:'idempotent',revision:n.state.displayRevision};
      if(pending){const prior=advanceNpcRuntime(n.plan,n.state,{ticks:1,batch:pending,contextRevision:n.contextRevision});
        if(prior.lastBatch.key!==next.lastBatch.key)throw new TypeError('conflicting pending NPC batch');
        return {kind:'pending',revision:batch.revision};}
      pending=structuredClone(batch);return {kind:'pending',revision:batch.revision};
    },
    stage(npc,ticks){
      const batch=pending,state=stageNpcTicks(npc,ticks,batch);
      return {state,commit(){if(npc){npc.state=state;if(ticks&&pending===batch)pending=null;}}};
    },
    prepare({fieldPlan,baseRoot,player,sceneEpoch,selection,current,carriedEffects}){
      const {runtime}=selection,plan=fieldPlan.mobPlan;
      const scene = visuals.createScene(sceneEpoch), reservation = scene.prepareBindings(activeMobs(runtime).map((m) => m.instanceId));
      // This binding owner is private until publication; no live owner is mutated.
      scene.commitBindings(reservation);
      const depth = fieldPlan.worldDepthPlan;
      const staticUnits = bindStaticDepthUnits(depth, Object.fromEntries(depth.staticUnits.map((u) => [u.planKey, sceneEpoch ? `${u.planKey}:e${sceneEpoch}` : u.planKey])));
      const next = { map: selection.map, runtime, scene, bindings: reservation.bindings, retiredBindings: [], depth, staticUnits, ranks: null, attrs: new Map(),
        supports: mapLookups(plan).supports };
      next.npc=prepareNpcSession(fieldPlan.npcPlan,fieldPlan.npcPlan?npcVisuals.createScene(sceneEpoch):null,null,selection.hit.kind==='hit'?selection.hit.entry:null,
        selection.sameMap&&current?.npc?.plan.compatibilityStamp===fieldPlan.npcPlan?.compatibilityStamp?current.npc:null,timing);
      const entryEffects = [...carriedEffects, ...projectCasterEffects(runtime)];
      next.ranks = ranksFor(next, player, entryEffects.map(entry=>entry.effect));
      const ranks = Object.fromEntries(activeMobs(runtime).map((m) => [m.instanceId, Number(next.ranks.ranks[next.bindings[m.instanceId].hostKey])]));
      const projected = buildMobProjection({ plan, ...(hasOrdinaryCombat(plan) ? {runtime} : {snapshot:captureSnapshot(runtime)}), sceneEpoch, bindings: next.bindings, ranks, mobSpeech });
      const baseChildren = baseRoot.children.map((n) => {
        if (n.key !== "player:adventure") return n;
        const body = n.children[0], presentation = { sceneEpoch, bodyKey: body.key };
        return { ...n, data: { ...n.data, presentation }, children: [{ ...body, data: { ...body.data, presentation } }] };
      });
      const npcNodes=npcSessionNodes(next.npc,next.ranks);
      const renderRoot = { ...baseRoot,data:{...baseRoot.data,...(next.npc?{npcSource:{planStamp:next.npc.plan.compatibilityStamp,sceneEpoch}}:{})}, children: applyWorldRankPlan([...baseChildren, ...projected.nodes,...npcNodes, ...entryEffects.map(entry=>entry.node)], next.ranks) };
      const validation = validateFieldTree(renderRoot);
      if (!validation.ok) { scene.retire();next.npc?.scene.retire(); throw new TypeError(`invalid target scene: ${validation.path}: ${validation.detail}`); }
      for (const node of [...projected.nodes,...npcNodes]) { next.attrs.set(node.key, node.attrs); next.attrs.set(node.children[0].key, node.children[0].attrs); }
      return {renderRoot,next};
    },
  };
}
