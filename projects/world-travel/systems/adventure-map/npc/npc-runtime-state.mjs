/** Pure display simulation. No timers, wall clock, RNG, task engine or input listeners. */
import { record,number,list,freezeDeep,requireMob as need } from '../combat/mob/mob-contract.mjs';
import { canonicalJson } from '../../../../../src/content/identity/canonical-json.mjs';
import { DEFAULT_SIMULATION_TIMING, resolveSimulationTiming } from '../../../../../src/simulation/timing/simulation-timing.mjs';
import { validateNpcMapPlan,NPC_PRIORITY,NPC_SEMANTICS } from './npc-plan.mjs';

// Keep the session clock off the serialized state and out of display batches.
const clocks=new WeakMap();
const clockOf=state=>clocks.get(state)??DEFAULT_SIMULATION_TIMING;
function own(plan,state,clock) {
  clocks.set(state,clock);
  return freezeDeep(validateNpcRuntime(plan,state));
}

const visible=plan=>plan.placements.filter(p=>!p.hidden);
export function npcConfigSemantic(plan,p,phase) {
  return plan.demo?.placementId===p.placementId ? ['available','in-progress','ready','none'][Math.floor(phase/6000)] : 'none';
}
function override(value) {
  if(value==='use-config')return value;
  list(value,3);need(value.every(v=>NPC_PRIORITY.includes(v))&&new Set(value).size===value.length,'NPC marker candidates');
  return NPC_PRIORITY.filter(v=>value.includes(v));
}
function effective(plan,p,phase,value) {return value==='use-config'?npcConfigSemantic(plan,p,phase):NPC_PRIORITY.find(s=>value.includes(s))??'none';}
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
function template(plan,p) {return plan.templates.find(t=>t.templateId===p.templateId);}

export function validateNpcRuntime(inputPlan,s) {
  const plan=validateNpcMapPlan(inputPlan);
  record(s,['mapId','planStamp','displayRevision','demoPhaseMs','lastBatch','placements']);
  need(s.mapId===plan.mapId&&s.planStamp===plan.compatibilityStamp,'NPC runtime plan');
  number(s.displayRevision,0,Number.MAX_SAFE_INTEGER,true);number(s.demoPhaseMs,0,23999,true);
  need(s.demoPhaseMs%clockOf(s).fixedStepMs===0&&Boolean(plan.demo||s.demoPhaseMs===0),'NPC demo phase');
  const placements=visible(plan);list(s.placements,64);need(s.placements.length===placements.length,'NPC runtime count');
  for(let i=0;i<placements.length;i++) {
    const p=placements[i],v=s.placements[i],t=template(plan,p);
    record(v,['placementId','bodyPhaseMs','markerSemantic','markerPhaseMs','mediaPhaseMs','markerOverride']);
    need(v.placementId===p.placementId,'NPC runtime placement order');
    number(v.bodyPhaseMs,0,t.bodyClip.durationMs-1,true);override(v.markerOverride);
    need(NPC_SEMANTICS.includes(v.markerSemantic)&&v.markerSemantic===effective(plan,p,s.demoPhaseMs,v.markerOverride),'NPC semantic state');
    if(v.markerSemantic==='none')need(v.markerPhaseMs===0,'NPC none phase');
    else number(v.markerPhaseMs,0,plan.markerClips[v.markerSemantic].durationMs-1,true);
    if(t.screenPlan)number(v.mediaPhaseMs,0,t.screenPlan.media.durationMs-1,true);else need(v.mediaPhaseMs===null,'NPC non-TV phase');
  }
  if(s.lastBatch===null)need(s.displayRevision===0,'NPC missing idempotence summary');
  else {
    record(s.lastBatch,['revision','key']);need(s.lastBatch.revision===s.displayRevision&&s.displayRevision>0,'NPC last batch revision');
    need(typeof s.lastBatch.key==='string'&&new TextEncoder().encode(s.lastBatch.key).length<=16384,'NPC summary bound');
    const batch=JSON.parse(s.lastBatch.key);
    const normalized=normalizeBatch(plan,batch,batch.expectedContextRevision);
    need(canonicalJson(normalized)===s.lastBatch.key&&batch.revision===s.displayRevision,'NPC invalid summary');
    for(const change of batch.changes)need(same(s.placements.find(p=>p.placementId===change.placementId).markerOverride,change.markerCandidates),'NPC summary override mismatch');
  }
  return s;
}
export function createNpcRuntime(inputPlan,timing) {
  const clock=resolveSimulationTiming(timing);
  const plan=validateNpcMapPlan(inputPlan);
  return own(plan,{mapId:plan.mapId,planStamp:plan.compatibilityStamp,displayRevision:0,demoPhaseMs:0,lastBatch:null,
    placements:visible(plan).map(p=>({placementId:p.placementId,bodyPhaseMs:0,markerSemantic:npcConfigSemantic(plan,p,0),markerPhaseMs:0,
      mediaPhaseMs:template(plan,p).screenPlan?0:null,markerOverride:'use-config'}))},clock);
}
function normalizeBatch(plan,batch,contextRevision) {
  record(batch,['mapId','expectedPlanStamp','expectedContextRevision','revision','changes']);
  need(batch.mapId===plan.mapId&&batch.expectedPlanStamp===plan.compatibilityStamp,'NPC batch map/stamp');
  number(contextRevision,0,Number.MAX_SAFE_INTEGER,true);number(batch.expectedContextRevision,0,Number.MAX_SAFE_INTEGER,true);
  need(batch.expectedContextRevision===contextRevision,'NPC stale context');number(batch.revision,1,Number.MAX_SAFE_INTEGER,true);
  const ids=new Set(visible(plan).map(p=>p.placementId));list(batch.changes,ids.size);need(batch.changes.length>0,'NPC empty batch');
  const changes=batch.changes.map(c=>{record(c,['placementId','markerCandidates']);need(ids.has(c.placementId),'NPC unknown/hidden placement');
    ids.delete(c.placementId);return {placementId:c.placementId,markerCandidates:override(c.markerCandidates)};});
  changes.sort((a,b)=>a.placementId<b.placementId?-1:a.placementId>b.placementId?1:0);
  return {...batch,changes};
}
/** A display batch and actual ticks form one private candidate. Input objects remain untouched. */
export function advanceNpcRuntime(inputPlan,inputState,{ticks=1,batch=null,contextRevision=0}={}) {
  const plan=validateNpcMapPlan(inputPlan),state=validateNpcRuntime(plan,inputState);
  const clock=clockOf(state),{fixedStepMs}=clock;
  number(ticks,0,1500,true);const next=structuredClone(state);
  if(batch!==null) {
    const normalized=normalizeBatch(plan,batch,contextRevision),key=canonicalJson(normalized);
    need(new TextEncoder().encode(key).length<=16384,'NPC input digest bound');
    if(normalized.revision===state.displayRevision)need(state.lastBatch?.key===key,'NPC conflicting idempotent batch');
    else {
      need(state.displayRevision<Number.MAX_SAFE_INTEGER&&normalized.revision===state.displayRevision+1,'NPC display revision');
      next.displayRevision=normalized.revision;next.lastBatch={revision:normalized.revision,key};
      for(const c of normalized.changes)next.placements.find(p=>p.placementId===c.placementId).markerOverride=c.markerCandidates;
    }
  }
  const placements=visible(plan);
  // A zero-tick candidate is initial/Retry only; input is consumed with an accepted business tick.
  need(batch===null||ticks>0,'NPC display batch requires a business tick');
  for(let tick=0;tick<ticks;tick++) {
    next.demoPhaseMs=plan.demo?(next.demoPhaseMs+fixedStepMs)%24000:0;
    for(let i=0;i<next.placements.length;i++) {
      const v=next.placements[i],p=placements[i],t=template(plan,p);
      v.bodyPhaseMs=(v.bodyPhaseMs+fixedStepMs)%t.bodyClip.durationMs;
      if(t.screenPlan)v.mediaPhaseMs=(v.mediaPhaseMs+fixedStepMs)%t.screenPlan.media.durationMs;
      const semantic=effective(plan,p,next.demoPhaseMs,v.markerOverride);
      v.markerPhaseMs=semantic==='none'||semantic!==v.markerSemantic?0:(v.markerPhaseMs+fixedStepMs)%plan.markerClips[semantic].durationMs;
      v.markerSemantic=semantic;
    }
  }
  return own(plan,next,clock);
}
export function captureNpcSnapshot(plan,state) {
  validateNpcRuntime(plan,state);
  return freezeDeep({formatVersion:1,policyStamp:plan.policyStamp,displayConfigStamp:plan.displayConfigStamp,...structuredClone(state)});
}
export function restoreNpcSnapshot(inputPlan,snapshot,timing) {
  const clock=resolveSimulationTiming(timing);
  const plan=validateNpcMapPlan(inputPlan);
  try {
    record(snapshot,['formatVersion','policyStamp','displayConfigStamp','mapId','planStamp','displayRevision','demoPhaseMs','lastBatch','placements']);
    if(snapshot.formatVersion!==1)return {kind:'miss',reason:'version',state:createNpcRuntime(plan,clock)};
    if(snapshot.mapId!==plan.mapId||snapshot.planStamp!==plan.compatibilityStamp||snapshot.policyStamp!==plan.policyStamp||snapshot.displayConfigStamp!==plan.displayConfigStamp)
      return {kind:'miss',reason:'incompatible',state:createNpcRuntime(plan,clock)};
    const {formatVersion,policyStamp,displayConfigStamp,...state}=structuredClone(snapshot);
    return {kind:'hit',state:own(plan,state,clock)};
  } catch {return {kind:'miss',reason:'invalid-state',state:createNpcRuntime(plan,clock)};}
}
/** Publication runs against a private candidate; failure/staleness consumes nothing. */
export function createNpcDisplayOwner(inputPlan,{contextRevision=0,snapshot=null,timing}={}) {
  const plan=validateNpcMapPlan(inputPlan);number(contextRevision,0,Number.MAX_SAFE_INTEGER,true);
  let state=snapshot?restoreNpcSnapshot(plan,snapshot,timing).state:createNpcRuntime(plan,timing),generation=0,closed=false,publishing=false;
  const pending=new WeakMap();
  const open=()=>need(!closed,'NPC owner closed');
  return Object.freeze({
    get state(){open();return state;},
    prepare({ticks=1,batch=null}={}) {open();const candidate=advanceNpcRuntime(plan,state,{ticks,batch,contextRevision});pending.set(candidate,generation);return candidate;},
    commit(candidate,publish) {open();need(!publishing,'NPC reentrant publication');need(pending.has(candidate)&&pending.get(candidate)===generation,'NPC stale/cancelled candidate');
      need(generation<Number.MAX_SAFE_INTEGER,'NPC generation exhausted');need(typeof publish==='function','NPC requires publication preflight');
      // Preflight/publish must be synchronous, as with the existing map candidate contract.
      let result;publishing=true;try {result=publish(candidate);}finally {publishing=false;}
      need(!closed&&result!==false&&!(result&&typeof result.then==='function'),'NPC publication rejected');
      state=candidate;generation++;pending.delete(candidate);return state;},
    cancel(candidate){pending.delete(candidate);},
    snapshot(){open();return captureNpcSnapshot(plan,state);},
    close(){closed=true;state=null;generation++;},
  });
}
