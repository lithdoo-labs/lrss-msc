import {assaultLanding} from '../../../../../src/simulation/skills/ground-motion.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';
import {teleport} from '../../../../../src/simulation/movement/teleport.mjs';
import {planMapAttack} from '../combat/map-attack-runtime.mjs';
import {combatBusiness} from '../combat/map-combat-phases.mjs';
import {passengerTransfer,tripStillValid} from '../transport/helios-elevator.mjs';
import {prepareActorTicks,earnDrops} from '../avatar/actor-tick.mjs';
import {stepDrops,createDropField} from '../../../../../src/simulation/drops/field-drops.mjs';
import {planCrossMapPortalArrival} from '../portal/logic/portal-logical-transaction.mjs';
import {createLogicalMapSession} from './logical-map-lifecycle.mjs';
import {prepareHandoff} from '../../../../../src/simulation/orchestration/handoff.mjs';
import {carryPortalControls} from '../portal/logic/portal-control-carry.mjs';
import {resolveSkillCommand,canUseFormCommand} from '../avatar/form-skills.mjs';
import {AVATAR_BODY_KEY,prepareBodyArrival,cancelMagnet,cancelCharge} from '../avatar/avatar-body-action.mjs';
/** Independent World Travel host with synchronous publication. No AdventureSubsystem, MapSession,
 * Render domain, paint readiness, wall clock or background loop. Callers supply
 * already admitted original content and a runtime; policy remains in this project.
 */
import {Handler} from '../../../../../src/simulation/orchestration/handler.mjs';
import {createMapCombatRuntime,nextCombatContext} from '../combat/map-combat-runtime.mjs';
import {mapRuntimeFor} from '../map/lrss-map-runtime.mjs';
import {validateMapRuntime} from '../map/map-runtime-state.mjs';
import {createBodyActionState,admitSkill,applyAdmission,advanceBodyAction,tickMorph,endMorph,takeGrenadeCharge} from '../avatar/avatar-body-action.mjs';
import {GRENADE, GRENADE_LIMIT} from '../../../../../src/simulation/skills/captain.mjs';
import {requireContract} from '../../../../../src/simulation/contracts/definitions.mjs';
import {projectAvatarLocomotionAttrs} from '../avatar/avatar-locomotion.mjs';
import {applyMovementToFieldState} from '../avatar/movement-field-projection.mjs';
import {portalExecutionWrites} from '../portal/logic/portal-execution-writes.mjs';
import {createAutomaticPortalGate} from '../portal/logic/portal-automatic.mjs';
import {evaluatePortalOnUpEdge,evaluatePortalCandidate,idlePortalTravelAfterFailedPrepare} from '../portal/logic/portal-decision.mjs';
import {resolvePortalDestination} from '../portal/logic/portal-target-resolve.mjs';

// Compatibility projection is disposable. No visual state can write logical time,
// body, action or geometry; source visual bounds are still used for number anchors.
const contactView=body=>({...body,effects:[],transformEffect:null,bodyFade:null,bodyOpacity:255});
const bodyContext=field=>({locomotion:field.player.locomotion,facing:projectAvatarLocomotionAttrs(field).facing});
// Equipment and skill references need content binding before this product can accept them.
function requireMovementOnly(configuration) {
  requireContract(configuration.equipment === null && configuration.skills === null, 'UNSUPPORTED_CAPABILITY');
}

export function createWorldTravelLogicalHost({runtime,fieldPlan,movement,skillPlan,avatar,visuals,contentPlan,configuration,simulation,
  resultRandom,jitterRandom,eventSequence=0,instances,cache,controls,initialDrops,bodyState=createBodyActionState(runtime.combatContext.sceneEpoch)}) {
  const timing=resolveSimulationTiming(simulation);
  const {fixedStepMs}=timing;
  let drops=initialDrops ?? createDropField();
  validateMapRuntime(runtime);
  if(runtime.plan!==fieldPlan.mobPlan)throw new TypeError('foreign logical host field');
  if(bodyState.sceneEpoch!==runtime.combatContext.sceneEpoch||bodyState.activeCast)throw new TypeError('logical host requires an idle body in the current scene');
  if(instances&&instances.nextGeneration<=runtime.instanceGeneration)throw new TypeError('instance allocator predates initial runtime');
  const handler=new Handler({avatarId:runtime.combatContext.playerId,configuration,timing});
  requireMovementOnly(handler.avatar.configuration);
  let map=mapRuntimeFor(runtime),body=structuredClone(bodyState),field=applyMovementToFieldState(fieldPlan.fieldState,movement);
  handler.actor.install(body);
  const session=createLogicalMapSession(runtime,instances,cache,body.sceneEpoch,timing);
  handler.maps=session;handler.prepareArrival(map,movement).install();
  let combat=createMapCombatRuntime(session,runtime,{contentPlan,resultRandom,jitterRandom,eventSequence,atMs:body.elapsedMs,controls,timing});
  handler.combat=combat;
  let portalGate=createAutomaticPortalGate(),revision=0,transportMs=0;
  const decisions=new WeakMap();
  const remember=decision=>{if(decision?.type!=='none'&&decision)decisions.set(decision,revision);return decision;};
  const clearTravel=(token,code)=>{
    if(!handler.closed&&field.portalTravel?.phase==='preparing'&&field.portalTravel.activeToken===token){
      field=idlePortalTravelAfterFailedPrepare(field,code,transportMs);revision++;
    }
  };
  const open=()=>{if(handler.closed)throw new TypeError('logical host closed');};
  const current=stamp=>{open();if(stamp!==revision)throw new TypeError('stale logical host candidate');};
  const use=(state,work)=>handler.withAvatarWrites({
    admit:admission=>applyAdmission(state,admission,skillPlan,bodyContext(field)),
    advance:options=>advanceBodyAction(state,{...options,plan:skillPlan}),
    morph:context=>tickMorph(state,fixedStepMs,{...context,plan:skillPlan}),
    dispel:context=>endMorph(state,{...context,plan:skillPlan}),
  },work);
  const host=Object.freeze({
    get avatar(){return handler.avatar;},
    get movementConfiguration(){return handler.movementConfiguration(fieldPlan.movementConfig);},
    prepareAvatarConfiguration(patch,options){
      const change=handler.prepareAvatarConfiguration(patch,options);
      requireMovementOnly(change.result);
      return change;
    },
    inspectPortalTravel(){open();return structuredClone(field.portalTravel);},
    inspect(){open();return JSON.parse(JSON.stringify({body,movement:handler.movement,runtime,attack:combat.attack,...(skillPlan.pickpocket && {drops}),
      incoming:combat.state,ordinary:combat.ordinary,eventSequence:combat.eventSequence,
      slow:combat.slow,stun:combat.stun,seal:combat.seal,playerEffects:combat.playerEffects}));},
    admit(request,{ready=true,travelPending=field.portalTravel?.phase==='preparing'}={}) {
      open();
      if (request.action === 'cancel' && request.button === 'east') {
        if (body.magnet) cancelMagnet(body);
        else if (!cancelCharge(body)) return false;
        revision++;
        return true;
      }
      const releasing = request.action === 'up' && request.button === 'east' && body.activeCast?.chargeMs !== undefined;
      const denied = () => {
        if (releasing && cancelCharge(body)) revision++;
        return false;
      };
      const command = skillPlan.forms && resolveSkillCommand(skillPlan,body.activeBody,request.button,body.combo ?? body.enchant ?? body.energy ?? body.summon);
      if (request.action === 'up' && !releasing && command?.kind !== 'magnet') {
        if (command?.skillId !== GRENADE || body.grenadeAt === undefined) return false;
        request = {...request,chargeMs:takeGrenadeCharge(body)};
        revision++;
      }
      if (command?.skillId === GRENADE && (combat.attack.state.grenades?.length ?? 0) +
        (combat.attack.feedback.bursts?.length ?? 0) >= GRENADE_LIMIT) return false;
      if (skillPlan.forms && !canUseFormCommand(command,{ready,travelPending,combat,attack:combat.attack})) return denied();
      let attacking = command ? command.kind === 'attack' : request.button!=='west';
      if(!command&&(combat.stun||combat.seal)&&(attacking||body.activeBody.kind!=='morph'))return false;
      if(!command&&attacking&&(!ready||travelPending||combat.attack.state.error||combat.attack.dispelledCast))return false;
      const context = bodyContext(field);
      if ((skillPlan.hero || skillPlan.combo || skillPlan.enchant || skillPlan.energy || skillPlan.forms?.super || skillPlan.attacks?.[command?.skillId]?.throwing || skillPlan.forms?.armed) && request.intent?.facing) context.facing = request.intent.facing;
      const admission=admitSkill(body,{...request,movement:handler.movement,drops,...context,plan:skillPlan,
        selectReveal:attack=>canUseFormCommand(attack,{ready,travelPending,combat,attack:combat.attack})
          ? planMapAttack(runtime,combat.attack.state,attack,field.player) : null,
        fieldLimit:fieldPlan.mapEnvironment?.fieldLimit??0});
      if(!admission.accepted)return denied();
      if(command)attacking=admission.kind==='attack' || admission.kind==='releaseMagnet';
      if (command?.kind === 'teleport') {
        const result = teleport(handler.movement, request.intent ?? {}, command.range, fieldPlan,
          body.teleportReadyAt, body.elapsedMs);
        if (!result) return false;
        field = applyMovementToFieldState(field, result.movement);
        handler.movement = result.movement;
        body.teleportReadyAt = result.readyAt;
        revision++;
        return true;
      }
      const selection=command && attacking ? admission.revealSelection ?? planMapAttack(runtime,combat.attack.state,admission,field.player) : undefined;
      if(selection===null)return denied();
      const range = skillPlan.attacks?.[admission.skillId]?.assaultRange;
      const landing = range && assaultLanding(handler.movement,fieldPlan,range);
      if (range && !landing) return false;
      const old=body.activeBody.key;
      use(body,w=>w.write('admit',selection?.volley ? {...admission,volley:selection.volley} : admission));
      if(attacking)combat.admit(body.activeCast,{selection,ready,crossMapPreparing:travelPending});
      if(admission.bomb)drops=admission.bomb.field;
      if (landing) {
        handler.movement = landing;
        field = applyMovementToFieldState(field,landing);
      }
      if(old!==body.activeBody.key)combat.bodyChanged(skillPlan.forms?.armed && body.activeBody.key);
      revision++;return true;
    },
    prepareTicks(count,{intent={},heldButtons=[],jumpPressed=false,westPressed=false,ready=true,travelPending=field.portalTravel?.phase==='preparing',portals=false}={}) {
      open();const stamp=revision,config=handler.avatar.configuration;
      const assertTickCurrent=()=>{
        current(stamp);
        requireContract(handler.avatar.configuration===config,'STALE_AVATAR_CONFIGURATION');
      };
      let portalDecision=null,published=false;const business=[];
      let nextDrops=drops;
      const gate=portalGate.fork();
      let clock=transportMs;
      const {ticket,body:next,field:nextField,movement:nextMovement}=prepareActorTicks({
        holdingBow:heldButtons.includes('east'),westPressed,handler,combat,count,body,field,segments:fieldPlan.footholdCollisionPlan.segments,mapPlan:fieldPlan,runtime,
        movement:handler.movement,jump:jumpPressed,intent,contactView,
        ready,ordinaryPrepared:ready,travelPending:()=>travelPending,avatar,skillPlan,visuals,
        writes:state=>({
          advance(previous,current){const climbing=current.mode==='climb'&&state.activeCast==null;
            return advanceBodyAction(state,{plan:skillPlan,deltaMs:fixedStepMs,player:current,climbing,climbStepMs:climbing&&previous.mode==='climb'&&previous.worldY!==current.worldY?fixedStepMs:0});},
          morph:field=>tickMorph(state,fixedStepMs,{...bodyContext(field),plan:skillPlan}),
          dispel:field=>endMorph(state,{...bodyContext(field),plan:skillPlan}),
        }),
        stepMovement:(movement,input,pressed,activeMotionScale,sealed,blockClimb)=>handler.stepMovement(movement,input,
          fieldPlan.footholdCollisionPlan,fieldPlan.ropeCollisionPlan,fieldPlan.movementConfig,fieldPlan.mapEnvironment,
          {jumpPressed:pressed&&!input.down,jumpHeld:input.jump===true,dropPressed:pressed&&input.down===true,
            activeMotionScale,sealed,blockClimb,flashJump:skillPlan?.flashJump,
            portalEntries:fieldPlan.portalLogicalIndex?.entries,fieldLimit:fieldPlan.mapEnvironment?.fieldLimit??0}),
        afterTick(result,{body:next,field:nextField,movement:nextMovement,stunned,pickup}){
          business.push(combatBusiness(result));
          if(nextDrops.items.length)nextDrops=stepDrops(nextDrops,fixedStepMs,{player:nextField.player,pickup}).field;
          nextDrops=earnDrops(nextDrops,fieldPlan.footholdCollisionPlan.segments,next,skillPlan,combatBusiness(result)?.outgoing);
          clock+=fixedStepMs;
          if(portals){
            const candidate=gate.poll(fieldPlan.portalLogicalIndex,nextField.player,
              stunned||!ready||next.activeCast!=null||nextField.portalTravel?.phase==='preparing')
              ?? (ready && passengerTransfer(nextField,clock));
            if(candidate){const decision=evaluatePortalCandidate({activePlan:fieldPlan,portalIndex:fieldPlan.portalLogicalIndex,
              fieldState:nextField,movementState:nextMovement,candidate});if(decision.type!=='none')portalDecision=decision;}
            if(!portalDecision&&result.banish){const binding=result.banish,decision=evaluatePortalCandidate({activePlan:fieldPlan,fieldState:nextField,
              candidate:{name:'mobSkill/'+binding.skillId+'/'+binding.level,targetMap:binding.destination.field,targetName:binding.destination.portal}});
              if(decision.type==='cross-map')portalDecision={...decision,banish:binding};}
          }
          return portals?!portalDecision:!result.banish;
        },
      });
      const publish=callback=>{
        assertTickCurrent();
        const result=ticket.publish(()=>{callback();assertTickCurrent();});
        field=nextField;handler.movement=nextMovement;body=next;handler.actor.install(body);
        drops=nextDrops;
        transportMs=clock;
        revision++;if(portals)portalGate=gate;published=true;remember(portalDecision);
        return result;
      };
      return Object.freeze({preparedBusiness:Object.freeze(business),executed:ticket.executed,assertCurrent(){assertTickCurrent();ticket.assertCurrent();},
        get portalDecision(){if(!published)throw new TypeError('portal decision is not committed');return portalDecision;},
        publish,commit:()=>publish(()=>{})});
    },
    preparePortalTicks(count,options={}){return host.prepareTicks(count,{...options,portals:true});},
    portalOnUp(upEdge=true){
      open();if(!upEdge||combat.stun||body.activeCast||body.stunnedUntil>body.elapsedMs)return Object.freeze({type:'none'});
      return remember(evaluatePortalOnUpEdge({activePlan:fieldPlan,portalIndex:fieldPlan.portalLogicalIndex,
        fieldState:field,movementState:handler.movement,transportMs}));
    },
    /** Same-map preparation is synchronous. Cross-map preparation awaits the
     * caller's admitted content port; publication is always explicit/synchronous.
     */
    preparePortal(decision,load,options={}){
      open();if(!decisions.has(decision)||decisions.get(decision)!==revision)throw new TypeError('stale portal decision');
      decisions.delete(decision);
      if(decision.type==='same-map')return host.prepareTeleport(decision.commit);
      if(typeof load!=='function')throw new TypeError('cross-map portal requires an admitted content loader');
      field=decision.fieldState;revision++;
      const token=decision.travelToken,sourcePlan=fieldPlan;
      const clear=code=>clearTravel(token,code);
      return host.loadTransfer(async signal=>{
        const prepared=await load({signal,targetMapId:decision.targetMapId,sourcePortal:decision.sourcePortal,
          travelToken:token,banish:decision.banish});
        if(prepared?.ok===false)throw Object.assign(new Error(prepared.code),{code:prepared.code});
        const targetPlan=prepared.targetPlan;
        if(targetPlan.mapId!==decision.targetMapId)throw Object.assign(new Error('PORTAL_PREPARE_MAP_MISMATCH'),{code:'PORTAL_PREPARE_MAP_MISMATCH'});
        if(sourcePlan.npcCapability!==targetPlan.npcCapability)throw Object.assign(new Error('PORTAL_TARGET_PLAN_INVALID'),{code:'PORTAL_TARGET_PLAN_INVALID'});
        const target=resolvePortalDestination(targetPlan,decision.sourcePortal,decision.banish);
        if(!target.ok)throw Object.assign(new Error(target.code),{code:target.code});
        return {...prepared,sourcePortal:decision.sourcePortal,targetPortal:target.portal,travelToken:token,banish:decision.banish};
      },options).then(ticket=>Object.freeze({cacheResult:ticket.cacheResult,
        publish(callback){
          if (!tripStillValid(decision.sourcePortal,transportMs)) {
            ticket.cancel();clear('HELIOS_DEPARTED');throw new Error('HELIOS_DEPARTED');
          }
          try{return ticket.publish(callback);}catch(error){clear();throw error;}
        },
        cancel(){ticket.cancel();clear();},
      }),error=>{clear(error.code);throw error;});
    },
    /** A caller supplies the original portal commit's movement/field result. */
    prepareTeleport(commit) {
      open();const stamp=revision;let ticket;
      const authority=handler.prepareAvatarWrites(map,portalExecutionWrites(combat,combat.attack,()=>runtime));
      authority.use(map,w=>{ticket=w.write('transition',{kind:'teleport',context:nextCombatContext(combat.context)});});
      return Object.freeze({publish(callback){
        current(stamp);
        authority.assertBinding(map);
        combat.publishTransition(ticket,callback);
        body.grenadeAt=undefined;
        cancelMagnet(body);
        cancelCharge(body);
        field=commit.fieldState;handler.movement=commit.movementState;
        portalGate.arrive(fieldPlan.portalLogicalIndex,field.player);revision++;
      }});
    },
    nextEpoch(){open();return session.nextEpoch();},
    inspectCache(){open();return session.inspectCache();},
    cleanup(now){open();session.cleanup(now);},
    /** The original portal planner supplies destination movement/field facts.
     * Target preparation does not detach the Avatar or mutate source combat/cache.
     */
    prepareTransfer(commit,{now,skillSeed,banish,targetAvatar=avatar,targetVisuals=visuals,assertPrepared=()=>{}}={}) {
      open();assertPrepared();const stamp=revision;
      const target=commit.activePlan;
      if(!commit.crossMap||target.mapId===fieldPlan.mapId||commit.sceneEpoch<=body.sceneEpoch)
        throw new TypeError('cross-map host requires a fresh original portal commit');
      if(target.mobPlan?.formatVersion!==runtime.plan.formatVersion||target.mobPlan.ordinaryContentStamp!==runtime.plan.ordinaryContentStamp)
        throw new TypeError('incompatible target combat plan');
      const sourceCombat=combat,sourceMap=map;
      const authority=handler.prepareAvatarWrites(sourceMap,portalExecutionWrites(sourceCombat,sourceCombat.attack,()=>runtime));
      return authority.use(sourceMap,w=>{
        const context=nextCombatContext(sourceCombat.context,commit.sceneEpoch);
        const departure=w.write('transition',{kind:'scene',context});
        const carried=carryPortalControls(departure.controls,banish);
        const candidate=session.prepare(target,{now,sourceRuntime:departure.runtime,combatContext:context,skillSeed,sceneEpoch:commit.sceneEpoch});
        const nextCombat=createMapCombatRuntime(session,candidate.next.runtime,{contentPlan,timing,
          incomingState:departure.state,eventSequence:sourceCombat.eventSequence,controls:carried});
        const nextBody=createBodyActionState(commit.sceneEpoch);
        nextBody.activeBody.key=body.activeBody.key===targetAvatar.key?targetAvatar.key:`${AVATAR_BODY_KEY}:e${commit.sceneEpoch}:b1`;
        if (skillPlan.forms) prepareBodyArrival(body,nextBody);
        const arrival=handler.prepareArrival(candidate.next.map,commit.movementState);
        let publish;
        const handoff=prepareHandoff({
          assertCurrent(){current(stamp);assertPrepared();authority.assertBinding(sourceMap);arrival.assertCurrent();},
          publish(){sourceCombat.publishTransition(departure,()=>session.publish(candidate,publish));},
          install:[
            ()=>{combat=nextCombat;handler.combat=nextCombat;},
            ()=>{runtime=candidate.next.runtime;map=candidate.next.map;fieldPlan=target;
              drops=createDropField();field=commit.fieldState;arrival.install();body=nextBody;handler.actor.install(body);avatar=targetAvatar;visuals=targetVisuals;},
            ()=>{portalGate.arrive(fieldPlan.portalLogicalIndex,field.player);revision++;},
          ],
        });
        return Object.freeze({cacheResult:candidate.cacheResult,
          publish(callback){publish=callback;handoff.commit();}});
      });
    },
    /** Optional async content port. Source ticks may proceed during loading; the
     * final departure captures their latest committed state. No resource loader,
     * destination selection, clock, or alternate gameplay is introduced here.
     */
    async loadTransfer(load,{signal=new AbortController().signal,...options}={}) {
      open();const operation=handler.transfers.begin(signal),source=map,context={...combat.context};
      const assertPrepared=()=>{
        open();if(signal.aborted||operation.signal.aborted||operation.generation!==handler.transfers.generation||map!==source||['playerSessionToken','sceneEpoch','contextRevision'].some(key=>combat.context[key]!==context[key]))
          throw new TypeError('stale logical transfer preparation');
      };
      try {
        const prepared=await load(operation.signal);assertPrepared();
        // Arrival planning uses the latest committed movement/facing, just as the
        // original product does after finishing asynchronous content preparation.
        const commit=planCrossMapPortalArrival({...prepared,sourcePlan:fieldPlan,fieldState:field,
          movementState:handler.movement,nextSceneEpoch:session.nextEpoch()});
        const candidate=host.prepareTransfer(commit,{...options,...prepared,assertPrepared});
        return Object.freeze({cacheResult:candidate.cacheResult,
          publish(callback){try{candidate.publish(callback);}finally{operation.finish();}},
          cancel(){if(operation.generation===handler.transfers.generation)handler.transfers.cancel();operation.finish();},
        });
      } catch(error){operation.finish();throw error;}
    },
    cancelTransfer(){open();handler.transfers.cancel();clearTravel(field.portalTravel?.activeToken);},
    close(now){handler.close(now);},
  });
  return host;
}
