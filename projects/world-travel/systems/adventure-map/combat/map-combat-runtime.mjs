import { mapRuntimeFor } from '../map/lrss-map-runtime.mjs';
import { createMapCombatState } from './map-combat-state.mjs';
import { cleanseAtTick } from './player-cleanse.mjs';
import { reduceMapCombatTick } from './map-combat-phases.mjs';
import { TickDriver } from '../../../../../src/simulation/map/tick-driver.mjs';
import { resolveSimulationTiming } from '../../../../../src/simulation/timing/simulation-timing.mjs';
import { hasOrdinaryCombat } from './mob/mob-skill-content.mjs';
import { MAX_CATCH_UP_TICKS } from '../../../../../src/simulation/movement/simulation-scheduler.mjs';
import { requireMob } from './mob/mob-contract.mjs';
import { contactRandomDefaults } from './contact/contact-random-defaults.mjs';
import { createIncomingHitState, incomingHitContext, resetIncomingHitContext } from './contact/incoming-hit-state.mjs';
import { prepareMapBusinessCandidate } from './map-attack-runtime.mjs';
import { prepareMapRuntimeDeparture } from '../map/map-runtime-state.mjs';
import { disengageMobCombat, sameMobTargetContext, validateMobTargetContext } from './mob/mob-combat-state.mjs';
import { createPlayerAttackRuntime, admitPlayerAttack, cancelPlayerAttackRuntime, resumeFieldAttack } from './player/player-attack-runtime.mjs';
import { createMobOrdinaryFeedback, clearMobOrdinaryFeedback, pruneMobOrdinaryFeedback } from './mob/mob-ordinary-feedback.mjs';

export function nextCombatContext(context,sceneEpoch=context.sceneEpoch) {
  validateMobTargetContext(context);
  const next={...context,sceneEpoch,contextRevision:context.contextRevision+1};validateMobTargetContext(next);return next;
}

export function createMapCombatRuntime(session,runtime,{contentPlan,incomingState,resultRandom,jitterRandom,eventSequence=0,atMs=0,controls,timing:sessionTiming}={}) {
  requireMob(hasOrdinaryCombat(runtime.plan) && runtime.combatContext,'formal combat requires a combat-enabled map and context');
  const timing=resolveSimulationTiming(sessionTiming);
  if(!incomingState) ({resultRandom,jitterRandom}=contactRandomDefaults(resultRandom,jitterRandom));
  const incoming=incomingState??createIncomingHitState({context:runtime.combatContext,resultRandom,jitterRandom,eventSequence,timing});
  requireMob(sameMobTargetContext(incomingHitContext(incoming),runtime.combatContext),'foreign combat incoming context');
  const attack=createPlayerAttackRuntime(runtime,{contentPlan,sceneEpoch:runtime.combatContext.sceneEpoch,atMs,eventSequence,timing});
  const state=createMapCombatState({incoming,attack,ordinary:createMobOrdinaryFeedback(runtime),eventSequence,controls});
  const driver=new TickDriver();
  const transitions=new WeakMap(),open=()=>requireMob(!driver.closed,'combat runtime closed');
  const active=()=>{open();requireMob(session.active?.runtime===runtime,'retired combat map');};
  const owner={
    get state(){return driver.closed?null:state.current.state;},get attack(){return state.current.attack;},
    get ordinary(){return state.current.ordinary;},get eventSequence(){return state.current.eventSequence;},
    get context(){return runtime.combatContext;},get slow(){return state.current.slow;},get stun(){return state.current.stun;},get seal(){return state.current.seal;},
    get playerEffects(){return state.current.playerEffects;},
    prepareAdmission(cast,admission){
      active();
      const attack=admitPlayerAttack(state.current.attack,cast,admission);
      const patch=state.preparePatch({attack});
      return () => {state.install(patch);driver.invalidate();return attack;};
    },
    admit(cast,admission){return owner.prepareAdmission(cast,admission)();},
    bodyChanged(retainBodyKey){
      active();const {state:incoming,attack,ordinary}=state.current,nextIncoming=resetIncomingHitContext(incoming,{kind:'body'});
      // A ship toggle changes the exposed body, not the owner of projectiles already in flight.
      if (retainBodyKey) {
        state.install(state.preparePatch({state:nextIncoming,attack:{...attack,bodyKey:retainBodyKey}}));
        driver.invalidate();
        return;
      }
      if (attack.dispelledCast) {state.install(state.preparePatch({state:nextIncoming}));driver.invalidate();return;}
      const candidate=session.prepareBusiness(draft=>{
        const next=cancelPlayerAttackRuntime(attack,{runtime:draft});next.ticket.commit();
        return {attack:next,ordinary:pruneMobOrdinaryFeedback(ordinary,draft)};
      });
      const nextState=state.preparePatch({state:nextIncoming,attack:candidate.result.attack,ordinary:candidate.result.ordinary,pursuitIntents:[]});
      candidate.commit();state.install(nextState);driver.invalidate();
    },
    prepareTick(args,preflight){
      return owner.prepareTicks(1,()=>args,(result,draft)=>{preflight?.(result,draft);});
    },
    /** One publication per scheduler drain. Each player step sees the previous private tick. */
    prepareTicks(count,playerStep,afterTick,{cleanse=false}={}){
      return driver.prepareTicks(count,playerStep,afterTick,{
        assertActive:active,assert:requireMob,maxTicks:MAX_CATCH_UP_TICKS,
        prepare:work=>session.prepareBusiness(work),
        readState:()=>cleanse ? cleanseAtTick(state.current,timing.fixedStepMs) : {...state.current},
        reduce:(draft,prior,args)=>reduceMapCombatTick(draft,prior,args,mapRuntimeFor(runtime),timing),
        fingerprint:args=>{
          const map=mapRuntimeFor(runtime);
          requireMob(!map.avatar||args.avatarQueries,'bound combat requires Avatar queries');
          args.avatarQueries?.assertBinding(map);
          return JSON.stringify([args.movement,args.presentation,args.fieldState]);
        },
        prepareState:state.prepareTick,install:state.install,
      });
    },
    step(args,preflight){return owner.prepareTick(args,preflight).commit();},
    /** Build source cancellation and incoming context reset without installing either. */
    prepareTransition({kind,context=nextCombatContext(runtime.combatContext)}){
      active();requireMob(kind==='scene'||kind==='teleport','invalid combat transition');
      const {state:incoming,attack,ordinary,eventSequence:sequence,seal,stun,slow,applicationSequence}=state.current;
      const nextIncoming=resetIncomingHitContext(incoming,{kind,context}),stamp=driver.revision;
      const work=draft=>{
        const cancelled=cancelPlayerAttackRuntime(attack,{numbers:true,runtime:draft});cancelled.ticket.commit();
        const normalized=prepareMapRuntimeDeparture(draft);draft.mobs=normalized.runtime.mobs;
        let nextAttack=cancelled,nextOrdinary=clearMobOrdinaryFeedback(ordinary);
        if(kind==='teleport'){
          const old=draft.combatContext;draft.combatContext={...context};
          for(const mob of draft.mobs)if(sameMobTargetContext(mob.ai.target,old))mob.ai.target={...context};
          nextAttack=resumeFieldAttack(createPlayerAttackRuntime(draft,{contentPlan,timing,sceneEpoch:context.sceneEpoch,atMs:attack.state.atMs,
            eventSequence:sequence,lastCastSerial:attack.state.lastCastSerial}),attack);
          nextOrdinary=createMobOrdinaryFeedback(draft);
        }
        return {attack:nextAttack,ordinary:nextOrdinary};
      };
      // Cross-map publication replaces the active session before source normalization installs.
      const candidate=kind==='scene'?prepareMapBusinessCandidate(runtime,work):session.prepareBusiness(work);
      const playerEffects=kind==='scene' ? [] : state.current.playerEffects.filter(s=>
        ['poison','curse','darkness','weaken'].includes(s.family));
      const ticket=Object.freeze({kind,context:Object.freeze({...context}),state:nextIncoming,runtime:candidate.runtime,
        attack:candidate.result.attack,ordinary:candidate.result.ordinary,playerEffects,
        controls:Object.freeze({seal,stun,slow,applicationSequence})});
      const nextState=state.preparePatch({state:nextIncoming,attack:ticket.attack,ordinary:ticket.ordinary,pursuitIntents:[],playerEffects});
      transitions.set(ticket,{candidate,stamp,nextState});return ticket;
    },
    assertTransition(ticket){active();const value=transitions.get(ticket);requireMob(value?.stamp===driver.revision,'stale combat transition');value.candidate.assertCurrent();},
    publishTransition(ticket,publish){
      owner.assertTransition(ticket);const {candidate,nextState}=transitions.get(ticket);
      candidate.publish(()=>publish(ticket.state));state.install(nextState);driver.invalidate();transitions.delete(ticket);if(ticket.kind==='scene')driver.close();
    },
    close(){
      if(driver.closed)return;const controlsCleared=state.preparePatch({slow:null,stun:null,seal:null,playerEffects:[]});driver.close();state.install(controlsCleared);
      if (Object.isFrozen(runtime.mobs)) runtime.mobs = structuredClone(runtime.mobs);
      for(const mob of runtime.mobs)disengageMobCombat(runtime.plan,mob);
      runtime.combatContext=null;state.install(state.preparePatch({ordinary:clearMobOrdinaryFeedback(state.current.ordinary),state:null,attack:null,pursuitIntents:[]}));
    },
  };
  return Object.freeze(owner);
}
