import {businessResult} from '../../../../src/simulation/contracts/business-result.mjs';
import {immutableData} from '../../../../src/simulation/contracts/definitions.mjs';
import {createHost} from '../../../../src/simulation/orchestration/host.mjs';
import {resolveSimulationTiming} from '../../../../src/simulation/timing/simulation-timing.mjs';
import {mapDefinitions,playerDefinitions,playerBodies} from './hosts/logical-definitions.mjs';
import {createWorldTravelLogicalHost} from './hosts/logical-host.mjs';
import {logicalMapInput} from './hosts/logical-map-input.mjs';
import {createMapRuntime,createMapInstanceAllocator} from './map/map-runtime-state.mjs';
import {validateMapSimulationPlan} from './map/map-simulation-plan.mjs';
import {validatePlayerAttackContentPlan} from './combat/player/player-attack-content-plan.mjs';
import {createMovementStateForMap} from '../../../../src/simulation/movement/movement-step.mjs';
import {resolvePortalDestination} from './portal/logic/portal-target-resolve.mjs';
import {deriveSkillSeed} from './combat/mob/mob-skill-random.mjs';
const sources=new WeakMap();

/** Only reviewed product content can acquire a World Travel binding. Pure definitions contain no Plan or resources. */
export function defineWorldTravel({fieldPlan,contentPlan,skillPlan,avatar,visuals}) {
  const plan=validateMapSimulationPlan(fieldPlan.mobPlan),content=validatePlayerAttackContentPlan(contentPlan);
  const registry=playerDefinitions(content),playerSkills=Object.keys(content.skills).map(id=>registry.get(id));
  const mapped=mapDefinitions(plan),player=playerBodies(skillPlan,avatar,content.compatibilityStamp);
  const definition=Object.freeze({version:1,...mapped,actions:Object.freeze([...mapped.actions,...player.actions]),
    bodies:Object.freeze([...mapped.bodies,...player.bodies]),playerSkills:Object.freeze(playerSkills)});
  sources.set(definition,{fieldPlan:logicalMapInput(fieldPlan),contentPlan:content,skillPlan,avatar,visuals});return definition;
}
export function createWorldTravelHost({definition,initial={},loadMap,resultRandom,jitterRandom}) {
  return createHost({definition,initial,adapter:{version:1,create(definition,initial){
    const source=sources.get(definition);if(!source)throw new TypeError('unbound World Travel definition');
    const {fieldPlan}=source,instances=createMapInstanceAllocator();
    const timing=resolveSimulationTiming(initial.simulation);
    const runtime=createMapRuntime(fieldPlan.mobPlan,instances,{timing,attackRngState:initial.attackRandom,skillSeed:initial.skillSeed,
      combatContext:{playerId:initial.playerId??'player:adventure',playerSessionToken:initial.sessionId??'logical-host',sceneEpoch:1,contextRevision:0}});
    const movement=initial.movement??createMovementStateForMap({...fieldPlan.fieldState.player,
      mapEnvironment:fieldPlan.mapEnvironment,segments:fieldPlan.footholdCollisionPlan.segments});
    const host=createWorldTravelLogicalHost({...source,resultRandom,jitterRandom,runtime,instances,movement,
      configuration:initial.configuration,simulation:timing});
    let currentField=fieldPlan,sessionSeed;
    const decisions=new WeakMap(),handles=new WeakMap();
    const expose=decision=>{
      if(!decision)return null;
      let handle=handles.get(decision);if(handle)return handle;
      handle=Object.freeze({type:decision.type,...(decision.targetMapId?{targetMapId:decision.targetMapId}:{}),
        ...(decision.banish?{banish:true}:{})});
      handles.set(decision,handle);decisions.set(handle,decision);return handle;
    };
    const loader=async request=>{
      if(!loadMap)throw new TypeError('map loader required');
      const loaded=await loadMap({signal:request.signal,targetMapId:request.targetMapId,
        travelToken:request.travelToken,sourcePortal:immutableData(request.sourcePortal??null),banish:Boolean(request.banish)}),target=sources.get(loaded.definition);
      if(!target)throw new TypeError('unbound destination definition');
      const plan=target.fieldPlan.mobPlan,generation=instances.nextGeneration;
      let skillSeed;
      if(plan.formatVersion===5){
        sessionSeed??=initial.sessionSeed??crypto.getRandomValues(new Uint32Array(1))[0];
        skillSeed={plan,generation,seed:loaded.skillSeed??await deriveSkillSeed(sessionSeed,plan,generation)};
      }
      return {targetPlan:target.fieldPlan,skillSeed};
    };
    return {
      get avatar(){return host.avatar;},
      prepareAvatarConfiguration:(patch,options)=>host.prepareAvatarConfiguration(patch,options),
      query(){const state=host.inspect(),{runtime,...rest}=state;
        return {...rest,movementConfiguration:{...host.movementConfiguration,activeMotionScale:state.slow?.activeMotionScale??1},
          map:{id:runtime.plan.mapId,instance:runtime.instanceGeneration,timeMs:runtime.simulationTimeMs,
          slots:runtime.plan.placements.map(p=>{const m=runtime.mobs.find(m=>m.placementId===p.placementId);
            return {id:p.placementId,occupant:m?.combat.life==='retired'?null:m?.instanceId};})},actors:runtime.mobs};},
      input(request){return request.kind==='portal-up'?expose(host.portalOnUp(request.pressed)):host.admit(request);},
      prepareTicks(count,options){
        const ticket=host.preparePortalTicks(count,options);
        const records=ticket.preparedBusiness;
        const outcomes=records.flatMap(r=>[...(r.outgoing?.outcomes??[]),...(r.incoming?[r.incoming]:[])]);
        const controls=records.flatMap(r=>r.controls??[]);
        const facts=[...outcomes.map(outcome=>({id:outcome.eventId,payload:outcome})),...controls];
        const statuses=records.map(r=>r.outgoing?.status);
        const status=statuses.includes('error')?'error':outcomes.some(o=>o.kind==='damage')||controls.some(c=>c.status==='applied')?'applied'
          :statuses.includes('cancelled')?'cancelled':outcomes.length||statuses.includes('miss')||controls.some(c=>c.status==='miss')?'miss':'noop';
        const result=businessResult({status,facts,reactions:records.flatMap(r=>r.outgoing?.reactions??[]),
          reason:records.find(r=>r.outgoing?.reason)?.outgoing.reason??null});
        const publish=callback=>{ticket.publish(callback);return result;};
        return Object.freeze({executed:ticket.executed,assertCurrent:ticket.assertCurrent,
          get portalDecision(){return expose(ticket.portalDecision);},publish,commit:()=>publish(()=>{})});
      },
      prepareTransfer(request,{now,signal}={}){
        const options={now,signal};
        const decision=decisions.get(request)??(request.kind==='linked'?Object.freeze({...request}):null);
        if(!decision)throw new TypeError('unknown portal decision');
        if(decision.type==='same-map')return host.preparePortal(decision,loader,options);
        let nextField=currentField;
        const load=async request=>{const loaded=await loader(request);nextField=loaded.targetPlan;return loaded;};
        const prepared=decision.kind==='linked'?host.loadTransfer(async signal=>{
          const loaded=await load({signal,targetMapId:decision.targetMapId});
          const sourcePortal=currentField.portalLogicalIndex.entries.find(p=>p.enabled&&String(p.targetMap)===decision.targetMapId);
          if(!sourcePortal)throw new TypeError('original linked portal missing');
          const destination=resolvePortalDestination(loaded.targetPlan,sourcePortal);
          if(!destination.ok)throw new TypeError(destination.code);
          return {...loaded,sourcePortal,targetPortal:destination.portal,travelToken:decision.travelToken};
        },options):host.preparePortal(decision,load,options);
        return Promise.resolve(prepared).then(ticket=>{
        return Object.freeze({cacheResult:ticket.cacheResult,publish(callback){const result=ticket.publish(callback);currentField=nextField;return result;},
          cancel:()=>ticket.cancel?.()});
        });
      },
      cancel:()=>host.cancelTransfer(),close:()=>host.close(),
    };
  }}});
}
