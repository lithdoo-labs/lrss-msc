import { forkCombatPopulation } from '../map/map-runtime-state.mjs';
import {attackBusiness} from './player/player-attack-runtime.mjs';
const business=new WeakMap();
const controlBusiness=new WeakMap();
export const combatBusiness=result=>business.get(result);
import { actionDuration } from "../../../../../src/simulation/execution/action-state.mjs";
import { createActorWrites } from '../../../../../src/simulation/actor/actor-writes.mjs';
import { stepPlayerAttackRuntime } from './player/player-attack-runtime.mjs';
/** Original World Travel combat phases and policy, executed on one private map draft. */
import { createActorQueries } from '../../../../../src/simulation/actor/actor-queries.mjs';
import { avatarCombatQueries } from '../avatar/avatar-combat-queries.mjs';
import { createPhaseDriver } from '../../../../../src/simulation/map/phase-driver.mjs';
import { resolveSimulationTiming } from '../../../../../src/simulation/timing/simulation-timing.mjs';
import { requireMob } from './mob/mob-contract.mjs';
import { rollSkillProbability } from './mob/mob-skill-random.mjs';
import { resetIncomingHitContext } from './contact/incoming-hit-state.mjs';
import { contactMobPositions } from './contact/contact-runtime.mjs';
import { stepMapAttackTick } from './map-attack-runtime.mjs';
import { advanceCombatMotion } from './mob/mob-simulation.mjs';
import { sameMobTargetContext } from './mob/mob-combat-state.mjs';
import { advanceMobIncomingDraft } from './mob/mob-ordinary-attack-runtime.mjs';
import { stepMobOrdinaryFeedback } from './mob/mob-ordinary-feedback.mjs';
import { ordinaryPoisonRelease } from './mob/ordinary-poison.mjs';

// Releases are already ordered by placement. A live slot ignores every same-family application.
function tickSlot(slot, stepMs) {
  if (!slot || slot.remainingMs <= stepMs) return null;
  return Object.freeze({ ...slot, remainingMs: slot.remainingMs - stepMs, elapsedMs: slot.elapsedMs + stepMs });
}

export function advanceControls(prior, releases, runtime, outcome, timing) {
  const {fixedStepMs}=resolveSimulationTiming(timing);
  const next = { seal: tickSlot(prior.seal,fixedStepMs), slow: tickSlot(prior.slow,fixedStepMs),
    stun: tickSlot(prior.stun,fixedStepMs), applicationSequence: prior.applicationSequence };
  const facts=[];controlBusiness.set(next,facts);
  next.playerEffects = [];
  for (const slot of prior.playerEffects) {
    const active = tickSlot(slot,fixedStepMs);
    if (active) next.playerEffects.push(active);
  }
  next.dispelReleased = false;
  // Preserve existing cast order. The one accepted ordinary hit follows the
  // active releases and uses the same no-refresh slot and probability stream.
  const attached = ordinaryPoisonRelease(runtime, outcome);
  const applications = attached ? [...(releases ?? []), attached] : releases ?? [];
  for (const { binding, templateId, instanceId, serial } of applications) {
    const { family, skillId, level, durationMs, activeMotionScale, probabilityPercent } = binding;
    const record=status=>facts.push({id:`control:${runtime.plan.mapId}:${runtime.instanceGeneration}:${instanceId}:${serial}:${family}`,
      status,family,skill:{id:skillId,level},source:{mapId:runtime.plan.mapId,generation:runtime.instanceGeneration,templateId,instanceId,serial}});
    if (family === 'poison' || family === 'curse' || family === 'darkness' || family === 'weaken') {
      // Scene ailments. The actor reads weaken before movement, with no HP or EXP event.
      if (next.playerEffects.some(slot => slot.family === family)) { record('noop'); continue; }
      if (!rollSkillProbability(runtime, probabilityPercent)) { record('miss'); continue; }
      requireMob(Number.isSafeInteger(next.applicationSequence + 1), 'status sequence exhausted');
      next.playerEffects.push(Object.freeze({family,affected:binding.clips.affected,
        applicationSequence:++next.applicationSequence,elapsedMs:0,remainingMs:durationMs}));
      record('applied');
      continue;
    }
    if (family === 'banish') {
      if (next.banish) record('noop');
      else if (rollSkillProbability(runtime, probabilityPercent)) {next.banish=binding;record('applied');}
      else record('miss');
      continue;
    }
    if (family === 'dispel') {
      if (!rollSkillProbability(runtime, probabilityPercent)) {record('miss');continue;}
      requireMob(Number.isSafeInteger(next.applicationSequence + 1), 'skill application sequence exhausted');
      next.dispelReleased = true;
      next.playerEffects.push(Object.freeze({ family, affected: binding.clips.affected,
        applicationSequence: ++next.applicationSequence, elapsedMs: 0, remainingMs: binding.clips.affected.frames[0].durationMs }));
      record('applied');
      continue;
    }
    requireMob(family === 'slow' || family === 'stun' || family === 'seal', 'unsupported control release');
    if (next[family]) {record('noop');continue;}
    if (!rollSkillProbability(runtime, probabilityPercent)) {record('miss');continue;}
    requireMob(Number.isSafeInteger(next.applicationSequence + 1), 'control application sequence exhausted');
    const sourceFact = Object.freeze({ mapId: runtime.plan.mapId, generation: runtime.instanceGeneration, templateId, instanceId, serial });
    next[family] = Object.freeze({ family, skillId, level, applicationSequence: ++next.applicationSequence,
      elapsedMs: 0, remainingMs: durationMs, durationMs, activeMotionScale, sourceFact, affected: binding.clips.affected });
    record('applied');
  }
  return next;
}

// Ordering remains a product decision. Each phase sees only this tick's frame.
const driveCombatTick = createPhaseDriver({
  begin(draft, prior, {args,avatar,execution,timing}) {
    const baseIncoming=args.bodyChanged ? resetIncomingHitContext(prior.state,{kind:'body'}) : prior.state;
    // A catch-up step must not mutate the prior frame exposed to afterTick.
    if (Object.isFrozen(draft.mobs)) {
      draft.mobs = forkCombatPopulation(draft.mobs);
      draft.combatContext = {...draft.combatContext};
    }
    const previousMobs=args.hidden || baseIncoming.protectionRemainingMs>0 ? null : contactMobPositions(draft);
    return {draft,prior,args,avatar,execution,baseIncoming,previousMobs,timing};
  },
  phases: [
    function movement({draft,prior,timing}) {
      advanceCombatMotion(draft, prior.pursuitIntents.filter(i=>sameMobTargetContext(i.target,draft.combatContext)),timing);
    },
    function outgoing(frame) {
      const {args,avatar}=frame;
      const attackInput=avatar.read('attack');
      frame.outgoing=frame.execution.write('attack',attackInput,args.morphExpired);
    },
    function incoming(frame) {
      const {draft,args,avatar,baseIncoming,previousMobs,outgoing}=frame;
      const player=frame.contactPlayer=avatar.read('contact',baseIncoming);
      frame.source=advanceMobIncomingDraft(draft,baseIncoming,{context:draft.combatContext,tick:baseIncoming.nextTick,geometryRevision:baseIncoming.geometryRevision,
        stanceMs:args.stanceMs,player,candidates:[],ready:args.ready,ordinaryPrepared:args.ordinaryPrepared,
        travelPending:args.travelPending??false,movement:avatar.read('movement'),eventSequence:outgoing.eventSequence},previousMobs,frame.timing);
    },
    function controls(frame) {
      const {draft,prior,source}=frame;
      const control=frame.control=advanceControls(prior,source.ordinary.skillReleases,draft,source.outcome,frame.timing);
      if (source.mistHit) {
        const affected=source.mistHit.clips.affected;
        control.playerEffects.push({family:'mist',affected,applicationSequence:++control.applicationSequence,elapsedMs:0,
          remainingMs:actionDuration(affected)});
      }
    },
    function feedback(frame) {
      const {prior,source,contactPlayer,baseIncoming}=frame;
      frame.nextOrdinary=stepMobOrdinaryFeedback(prior.ordinary,source.runtime,{ordinary:source.ordinary,outcome:source.outcome,player:contactPlayer,tick:baseIncoming.nextTick},frame.timing);
    },
  ],
  finish({draft,avatar,execution,source,control,outgoing,nextOrdinary}) {
    const dispelMorph=control.dispelReleased && avatar.read('bodyKind')==='morph' && avatar.read('attack').presentation.morphRemainingMs !== null;
    const nextAttack=dispelMorph ? execution.write('dispel') : outgoing.owner;
    const result={...control,dispelMorph,state:dispelMorph ? resetIncomingHitContext(source.state,{kind:'body'}) : source.state,
      ...(source.resisted && {resisted:true}),movement:source.movement,outcome:source.outcome,reason:source.reason,ordinary:nextOrdinary,
      source:source.ordinary,attack:nextAttack,eventSequence:source.state.eventSequence,error:outgoing.error,
      pursuitIntents:source.ai.intents};
    business.set(result,Object.freeze({outgoing:attackBusiness(outgoing),incoming:source.outcome,controls:controlBusiness.get(control)}));
    return {result:Object.freeze(result), runtime:source.runtime.skillRandom === draft.skillRandom
      ? source.runtime : Object.freeze({...source.runtime,skillRandom:draft.skillRandom})};
  },
});

/** Formal hosts grant residency-bound queries. Standalone legacy adapters retain
 * the same projections without claiming a Handler residency they do not own. */
export function reduceMapCombatTick(draft,prior,args,map,sessionTiming) {
  const timing=resolveSimulationTiming(sessionTiming);
  const queries=args.avatarQueries ?? createActorQueries(map,avatarCombatQueries(args),()=>{});
  const gates={stanceMs:args.presentation?.stanceMs ?? 0,hidden:args.presentation?.darkSightMs > 0,bodyChanged:args.bodyChanged,morphExpired:args.morphExpired,ready:args.ready,
    ordinaryPrepared:args.ordinaryPrepared,travelPending:args.travelPending};
  // Combat owns the attack execution, not the Avatar body. Capture this private
  // draft/owner so commands cannot redirect the write to another execution.
  let outgoing;
  const writes=createActorWrites(map,{
    attack:(input,morphExpired)=>outgoing=stepPlayerAttackRuntime({active:{runtime:draft},
      settleAttack:(state,input,feedback)=>stepMapAttackTick(draft,state,input,feedback,
        prior.playerEffects.some(slot=>slot.family==='darkness'))},prior.attack,
      {...input,eventSequence:prior.eventSequence,atMs:prior.attack.state.atMs+timing.fixedStepMs,morphExpired}),
    dispel:()=>outgoing.owner.state.cast ? {...outgoing.owner,dispelledCast:true} : outgoing.owner,
  },()=>queries.assertBinding(map));
  return queries.use(map,avatar=>writes.use(map,execution=>driveCombatTick(draft,prior,{args:gates,avatar,execution,timing})));
}
