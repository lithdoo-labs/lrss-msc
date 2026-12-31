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
import { requireMob } from './mob/mob-contract.mjs';
import { rollSkillProbability } from './mob/mob-skill-random.mjs';
import { resetIncomingHitContext } from './contact/incoming-hit-state.mjs';
import { buildMapContactTickInput, contactMobPositions } from './contact/contact-runtime.mjs';
import { stepMapAttackTick } from './map-attack-runtime.mjs';
import { advanceCombatMotion } from './mob/mob-simulation.mjs';
import { sameMobTargetContext } from './mob/mob-combat-state.mjs';
import { advanceMobIncomingDraft } from './mob/mob-ordinary-attack-runtime.mjs';
import { stepMobOrdinaryFeedback } from './mob/mob-ordinary-feedback.mjs';

// Releases are already ordered by placement. A live slot ignores every same-family application.
function tickSlot(slot) {
  if (!slot || slot.remainingMs <= 20) return null;
  return Object.freeze({ ...slot, remainingMs: slot.remainingMs - 20, elapsedMs: slot.elapsedMs + 20 });
}

export function advanceControls(prior, releases, runtime) {
  const next = { seal: tickSlot(prior.seal), slow: tickSlot(prior.slow), stun: tickSlot(prior.stun), applicationSequence: prior.applicationSequence };
  const facts=[];controlBusiness.set(next,facts);
  next.playerEffects = prior.playerEffects.map(tickSlot).filter(Boolean);
  next.dispelReleased = false;
  for (const { binding, templateId, instanceId, serial } of releases ?? []) {
    const { family, skillId, level, durationMs, activeMotionScale, probabilityPercent } = binding;
    const record=status=>facts.push({id:`control:${runtime.plan.mapId}:${runtime.instanceGeneration}:${instanceId}:${serial}:${family}`,
      status,family,skill:{id:skillId,level},source:{mapId:runtime.plan.mapId,generation:runtime.instanceGeneration,templateId,instanceId,serial}});
    if (family === 'poison' || family === 'curse' || family === 'darkness' || family === 'weaken') {
      // Presentation slots, scoped to this scene. No periodic hit, HP or EXP event.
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
  begin(draft, prior, {args,avatar,execution}) {
    const baseIncoming=args.bodyChanged ? resetIncomingHitContext(prior.state,{kind:'body'}) : prior.state;
    // A catch-up step must not mutate the prior frame exposed to afterTick.
    if (Object.isFrozen(draft.mobs)) {
      draft.mobs = forkCombatPopulation(draft.mobs);
      draft.combatContext = {...draft.combatContext};
    }
    const previousMobs=contactMobPositions(draft);
    return {draft,prior,args,avatar,execution,baseIncoming,previousMobs};
  },
  phases: [
    function movement({draft,prior}) {
      advanceCombatMotion(draft, prior.pursuitIntents.filter(i=>sameMobTargetContext(i.target,draft.combatContext)));
    },
    function outgoing(frame) {
      const {args,avatar}=frame;
      const attackInput=avatar.read('attack');
      frame.outgoing=frame.execution.write('attack',attackInput,args.morphExpired);
    },
    function incoming(frame) {
      const {draft,args,avatar,baseIncoming,previousMobs,outgoing}=frame;
      const legacy=frame.legacy=buildMapContactTickInput({state:baseIncoming,runtime:draft,previousMobs,player:avatar.read('contact',baseIncoming)});
      frame.source=advanceMobIncomingDraft(draft,baseIncoming,{context:draft.combatContext,tick:legacy.tick,geometryRevision:legacy.geometryRevision,
        stanceMs:args.stanceMs,player:legacy.player,candidates:args.hidden ? [] : legacy.candidates,ready:args.ready,ordinaryPrepared:args.ordinaryPrepared,
        travelPending:args.travelPending??false,movement:avatar.read('movement'),eventSequence:outgoing.eventSequence});
    },
    function controls(frame) {
      const {draft,prior,source}=frame;
      const control=frame.control=advanceControls(prior,source.ordinary.skillReleases,draft);
      if (source.mistHit) {
        const affected=source.mistHit.clips.affected;
        control.playerEffects.push({family:'mist',affected,applicationSequence:++control.applicationSequence,elapsedMs:0,
          remainingMs:actionDuration(affected)});
      }
    },
    function feedback(frame) {
      const {prior,source,legacy}=frame;
      frame.nextOrdinary=stepMobOrdinaryFeedback(prior.ordinary,source.runtime,{ordinary:source.ordinary,outcome:source.outcome,player:legacy.player,tick:legacy.tick});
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
export function reduceMapCombatTick(draft,prior,args,map) {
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
      {...input,eventSequence:prior.eventSequence,atMs:prior.attack.state.atMs+20,morphExpired}),
    dispel:()=>outgoing.owner.state.cast ? {...outgoing.owner,dispelledCast:true} : outgoing.owner,
  },()=>queries.assertBinding(map));
  return queries.use(map,avatar=>writes.use(map,execution=>driveCombatTick(draft,prior,{args:gates,avatar,execution})));
}
