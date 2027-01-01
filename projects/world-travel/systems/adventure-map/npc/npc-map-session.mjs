/** NPC sidecar candidates; cache lifetime and publication belong to the existing map session. */
import { createNpcRuntime,advanceNpcRuntime,restoreNpcSnapshot } from './npc-runtime-state.mjs';
import { buildNpcProjection } from './npc-projection.mjs';
import { buildNpcRenderNodes } from './npc-render-tree.mjs';
import { npcFrameAt,npcWorldOrderKey } from './npc-plan.mjs';
export function prepareNpcSession(plan,scene,state,cacheEntry,same,timing){
  if(!plan)return null;
  const restored=cacheEntry?.npcSidecar?restoreNpcSnapshot(plan,cacheEntry.npcSidecar.snapshot,timing):null;
  const runtime=same?.state??restored?.state??createNpcRuntime(plan,timing);
  const c=scene.prepareBindings(runtime.placements.map(p=>p.placementId));scene.commitBindings(c);
  return {plan,state:runtime,scene,bindings:c.bindings,contextRevision:scene.sceneEpoch,sequence:0,
    cacheResult:same?'same-map':restored?.kind==='hit'?'restored':restored?.reason??'absent'};
}
export function npcSessionKeys(npc){return npc?npc.plan.placements.filter(p=>!p.hidden).map(p=>({key:npc.bindings[p.placementId].hostKey,orderKey:npcWorldOrderKey(p)})):[];}
export function npcSessionNodes(npc,ranks){if(!npc)return [];
  return buildNpcRenderNodes(buildNpcProjection({plan:npc.plan,state:npc.state,bindings:npc.bindings,sceneEpoch:npc.scene.sceneEpoch,sequence:npc.sequence}),
    Object.fromEntries(npc.state.placements.map(p=>[p.placementId,Number(ranks.ranks[npc.bindings[p.placementId].hostKey])])));
}
export function npcSessionAttributes(npc,state,sequence){
  if(!Number.isSafeInteger(sequence))throw new TypeError('NPC sequence exhausted');
  return state.placements.map(p=>{const placement=npc.plan.placements.find(x=>x.placementId===p.placementId),t=npc.plan.templates.find(t=>t.templateId===placement.templateId);
    return {key:npc.bindings[p.placementId].bodyKey,attrs:{'visual-state':JSON.stringify({sequence,bodyPhaseMs:p.bodyPhaseMs,bodyFrame:npcFrameAt(t.bodyClip,p.bodyPhaseMs),
      markerSemantic:p.markerSemantic,markerPhaseMs:p.markerPhaseMs,markerFrame:p.markerSemantic==='none'?null:npcFrameAt(npc.plan.markerClips[p.markerSemantic],p.markerPhaseMs),
      mediaPhaseMs:p.mediaPhaseMs,mediaFrame:t.screenPlan?npcFrameAt(t.screenPlan.media,p.mediaPhaseMs):null})}};
  });
}
export function stageNpcTicks(npc,ticks,batch){return npc&&ticks?advanceNpcRuntime(npc.plan,npc.state,{ticks,batch,contextRevision:npc.contextRevision}):npc?.state;}
