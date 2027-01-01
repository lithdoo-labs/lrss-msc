import {GRENADE, launchGrenade, stepGrenade} from '../../../../../../src/simulation/skills/captain.mjs';
import {DEFAULT_SIMULATION_TIMING, resolveSimulationTiming} from '../../../../../../src/simulation/timing/simulation-timing.mjs';
import {HERO,heroFollowUp} from '../../../../../../src/simulation/skills/hero.mjs';
import {areaPlacement, castSnapshot, retainedFieldEffects} from '../../../../../../src/simulation/skills/cast-effects.mjs';
import {playerDefinitions} from '../../hosts/logical-definitions.mjs';
import {stepSummon} from '../../../../../../src/simulation/skills/player-summon.mjs';
import {stepAreas} from '../../../../../../src/simulation/skills/area-status.mjs';
import {planThrow, enqueueThrow, stepThrows} from '../../../../../../src/simulation/skills/throwing.mjs';
import {chargeLimit,PIERCE} from '../../../../../../src/simulation/skills/crossbow.mjs';
import {launchProjectile, launchBlade, advanceProjectile} from '../../../../../../src/simulation/skills/projectile.mjs';
import { targetViews, projectileReceiver, selectAttack, selectMagnet, resolveMagnet, resolveAttackNode, resolveAttackTermination } from './player-attack-resolver.mjs';
import { executionNodeDue,advanceExecution } from '../../../../../../src/simulation/skills/skill-execution.mjs';
/** Pure DR-02 transactions. No Movement, MapSession, DOM, wall clock or scheduler imports.
 * The owner must commit state + map + shared eventSequence + outcomes together.
 * Map is a transaction read/compute view; DR-03 commits it into MapSession's sole live roster.
 */
import { freezeDeep, list, MobContractError, number, oneOf, record, requireMob } from "../mob/mob-contract.mjs";
import { validateMapSimulationPlan } from "../../map/map-simulation-plan.mjs";
import { validatePlayerAttackContentPlan } from "./player-attack-content-plan.mjs";
import { restoreAttackRandom } from "./player-attack-random.mjs";
import { combatTargetSlots } from '../mob/mob-placement.mjs';
import { assertAdoptedValue } from './player-attack-policy.mjs';

export const PLAYER_ATTACK_TICK_MS = DEFAULT_SIMULATION_TIMING.fixedStepMs;
const states = new WeakMap(), maps = new WeakSet();
const ownMap = value => { Object.freeze(value.mobs); Object.freeze(value); maps.add(value); return value; };
const ownState = (value, context) => { Object.freeze(value); states.set(value, context); return value; };
const contextOf = state => { const context = states.get(state); requireMob(context, "expected owned attack state"); return context; };
export const playerAttackTiming = state => contextOf(state).timing;
function clock(value, {fixedStepMs}) {
  number(value, 0, Number.MAX_SAFE_INTEGER - fixedStepMs, true);
  if (value % fixedStepMs !== 0) throw new MobContractError(`attack time must be a ${fixedStepMs}ms boundary`);
}
const instanceIdFor = (plan, generation, placementId) => `mob:${plan.mapId}:${generation}:${placementId}`;

/** Minimal life/count read view; map-attack-runtime owns the motion/reaction commit. */
export function createAttackMapState({ plan: inputPlan, instanceGeneration, attackRngState, mobs = null, simulationTimeMs }) {
  const plan = validateMapSimulationPlan(inputPlan);
  number(instanceGeneration, 1, Number.MAX_SAFE_INTEGER, true);
  const supplied = mobs ?? plan.placements.map(p => ({ instanceId: instanceIdFor(plan, instanceGeneration, p.placementId),
    placementId: p.placementId, templateId: p.templateId, life: "alive", skillHitCount: 0 }));
  const placements=[...plan.placements,...supplied.filter(m=>m.summonPlacement && plan.formatVersion===5).map(m=>m.summonPlacement)];
  requireMob(list(supplied,128).length === placements.length, "attack map requires complete population");
  const byPlacement = new Map();
  for (const mob of supplied) {
    record(mob, ["instanceId", "placementId", "templateId", "life", "skillHitCount"],plan.formatVersion===5 ? ["summonPlacement","retirementReason"] : []);
    requireMob(!byPlacement.has(mob.placementId), "duplicate attack placement"); byPlacement.set(mob.placementId, mob);
    oneOf(mob.life, ["alive", "dying", "retired"]); number(mob.skillHitCount, 0, 3, true);
    if (Object.hasOwn(mob,'retirementReason')) {
      const source = plan.templates.find(t=>t.templateId===mob.templateId);
      number(simulationTimeMs,0,Number.MAX_SAFE_INTEGER,true);
      requireMob(mob.retirementReason==='timeout' && !mob.summonPlacement && source?.removeAfterMs<=simulationTimeMs &&
        mob.life==='retired' && mob.skillHitCount<3,'invalid timed attack retirement');
    } else {
      requireMob(mob.life === "alive" ? mob.skillHitCount < 3 : mob.skillHitCount === 3, "inconsistent attack life/count");
    }
  }
  const copied = placements.map(p => {
    const mob = byPlacement.get(p.placementId);
    requireMob(mob && mob.instanceId === instanceIdFor(plan, instanceGeneration, p.placementId)
      && mob.templateId === p.templateId, "attack population identity mismatch");
    return Object.freeze({ ...mob });
  });
  return ownMap({ plan, instanceGeneration, revision: 0, attackRngState: restoreAttackRandom(attackRngState), mobs: copied });
}

export function createPlayerAttackState({ map, contentPlan, sceneEpoch, atMs = 0, eventSequence = 0, lastCastSerial = 0, timing }) {
  requireMob(maps.has(map), "expected owned attack map");
  const sessionTiming = resolveSimulationTiming(timing);
  number(sceneEpoch, 0, Number.MAX_SAFE_INTEGER, true); clock(atMs, sessionTiming);
  number(eventSequence, 0, Number.MAX_SAFE_INTEGER, true); number(lastCastSerial, 0, Number.MAX_SAFE_INTEGER, true);
  const context = { map, timing: sessionTiming, content: validatePlayerAttackContentPlan(contentPlan), mapPlan: map.plan,
    definitions: new Map(Object.keys(contentPlan.skills).map(id=>[id,playerDefinitions(contentPlan).get(id)])),
    placements: new Map(map.plan.placements.map(p => [p.placementId, p])), templates: new Map(map.plan.templates.map(t => [t.templateId, t])) };
  assertAdoptedValue(context.content.basePolicy ?? context.content.policy, map.plan.attackPolicy);
  return ownState({ sceneEpoch, mapGeneration: map.instanceGeneration, atMs, mapRevision: map.revision,
    eventSequenceFloor: eventSequence, lastCastSerial, cast: null, error: null }, context);
}

// Motion is absent from this read view. Compare every projected field against
// the owned immutable rows, and let the ordinary importer handle any mismatch.
export function reuseAttackMapState(state, runtime) {
  const {map} = contextOf(state);
  if (runtime.plan !== map.plan || runtime.instanceGeneration !== map.instanceGeneration ||
      runtime.attackRngState !== map.attackRngState || runtime.mobs.length !== map.mobs.length) return null;
  for (let i = 0; i < map.mobs.length; i++) {
    const row = map.mobs[i], m = runtime.mobs[i];
    if (m.summon || row.summonPlacement || m.instanceId !== row.instanceId ||
        m.placementId !== row.placementId || m.templateId !== row.templateId ||
        m.combat.life !== row.life || m.combat.skillHitCount !== row.skillHitCount ||
        m.combat.retirementReason !== row.retirementReason) return null;
  }
  // The adapter always starts a fresh transaction at revision zero.
  return map.revision === 0 ? map : ownMap({...map, revision:0});
}

/** Rebase a transaction's read view after MapSession motion/retirement, never its counters or RNG.
 * The view is a disposable input snapshot; MapSession remains the live population owner.
 */
export function synchronizePlayerAttackMap(state, map) {
  const context = contextOf(state), previous = context.map;
  if (map === previous && state.mapRevision === map.revision) return state;
  requireMob(maps.has(map) && map.plan === previous.plan && map.instanceGeneration === previous.instanceGeneration,
    "cannot rebase attack onto another map generation");
  requireMob(JSON.stringify(map.attackRngState) === JSON.stringify(previous.attackRngState), "attack random state changed outside transaction");
  requireMob(map.mobs.every((mob, i) => {
    const old = previous.mobs[i]?.instanceId===mob.instanceId ? previous.mobs[i] : previous.mobs.find(m=>m.instanceId===mob.instanceId);
    if (!old) return mob.summonPlacement && mob.life==="alive" && mob.skillHitCount===0;
    return mob.instanceId === old.instanceId && mob.skillHitCount === old.skillHitCount
      && (mob.life === old.life || mob.life === "retired" &&
        (old.life === "dying" || old.life === "alive" && mob.retirementReason === 'timeout'));
  }), "attack population changed outside transaction");
  return ownState({ ...state, mapRevision: map.revision }, { ...context, map });
}

/** Owner-side reaction validation failed before committing the transaction. */
export function rejectPlayerAttackTick(state, atMs, eventSequence, error) {
  const context = contextOf(state);
  clock(atMs, context.timing); requireMob(atMs === state.atMs + context.timing.fixedStepMs, "invalid rejected attack tick");
  number(eventSequence, state.eventSequenceFloor, Number.MAX_SAFE_INTEGER, true);
  return finishPlayerAttack(ownState({ ...state, atMs, eventSequenceFloor: eventSequence,
    error: Object.freeze({ code: "ATTACK_SETTLEMENT_INVALID", message: String(error.message) }) }, context), "error");
}

export function planPlayerAttack(state,map,admission,player,targets) {
  const context = contextOf(state);
  requireMob(map.plan === context.mapPlan && map.instanceGeneration === state.mapGeneration,'foreign attack map');
  if (admission.kind === 'releaseMagnet') return selectMagnet(context,map,admission,player,targets);
  const skill = context.content.skills[admission.skillId];
  if (admission.skillId === GRENADE) {
    const {worldX,worldY} = player;
    return {grenade:{worldX,worldY,chargeMs:admission.chargeMs},targets:[]};
  }
  if (skill.throwing) {
    const receivers = [...targetViews(context,map,targets).values()].filter(v=>v.eligible && v.bounds).map(projectileReceiver);
    const spec = admission.skillId === PIERCE
      ? {...skill.throwing,limit:Math.min(skill.throwing.limit,chargeLimit(admission.chargeMs))}
      : skill.throwing;
    const volley = planThrow(admission.skillId,spec,player,admission.facing,receivers,admission.prone,state.throwIndex,admission.partner);
    return freezeDeep({volley,targets:volley.locks.map(l=>l.key)});
  }
  if (skill.prepare) return undefined;
  return selectAttack(context,map,admission.skillId,admission.facing,player,targets,admission.bomb?.centers,admission.dawn ?? admission.paladin ?? admission.hero,admission.originalId);
}

/** Register a NEW existing activeCast, after M8.1 admission. No independent key/reuse/body gate. */
export function beginPlayerAttack(state, activeCast, { ready, crossMapPreparing, selection = null }) {
  const context = contextOf(state);
  oneOf(ready, [true, false]); oneOf(crossMapPreparing, [true, false]);
  requireMob(activeCast && activeCast.sceneEpoch === state.sceneEpoch, "foreign activeCast scene");
  number(activeCast.serial, 1, Number.MAX_SAFE_INTEGER, true);
  if (activeCast.serial <= state.lastCastSerial) return Object.freeze({ accepted: false, state, reason: "consumed-cast" });
  oneOf(activeCast.skillId, Object.keys(context.content.skills)); oneOf(activeCast.facing, ["left", "right"]);
  requireMob(activeCast.attackSpeed === 6 && activeCast.startedAtMs === state.atMs && activeCast.elapsedMs === 0, "attack must register at existing cast birth");
  const registered = ownState({ ...state, lastCastSerial: activeCast.serial }, context);
  if (!ready || crossMapPreparing || state.error || state.cast) return Object.freeze({ accepted: false, state: registered, reason: "closed-or-busy" });
  if (selection?.grenade) {
    const shot = launchGrenade(selection.grenade,activeCast.facing,selection.grenade.chargeMs,activeCast.serial);
    const grenades = freezeDeep([...(state.grenades ?? []),shot]);
    return Object.freeze({accepted:true,reason:'registered',state:ownState({...registered,grenades},context)});
  }
  if (selection?.volley) {
    const release = context.content.policy.skills[activeCast.skillId].nodeTimesMs[0];
    const volleys = freezeDeep(enqueueThrow(state.volleys,selection.volley,activeCast.serial,release));
    return Object.freeze({accepted:true,reason:'registered',state:ownState({...registered,volleys,throwIndex:(state.throwIndex ?? 0)+1},context)});
  }
  const cast = freezeDeep({ sceneEpoch: state.sceneEpoch, mapGeneration: state.mapGeneration,
    ...(activeCast.hero && {hero:activeCast.hero,bodyDurationMs:activeCast.body.durationMs}),
    ...(activeCast.paladin && {paladin:activeCast.paladin}),
    ...(activeCast.magnet && {magnet:activeCast.magnet}),
    ...(activeCast.dawn && {dawn:activeCast.dawn}),
    castSerial: activeCast.serial, skillId: activeCast.skillId, startedAtMs: activeCast.startedAtMs,
    elapsedMs: 0, facing: activeCast.facing, nextNodeIndex: 0, selection:context.content.skills[activeCast.skillId].prepare ? null : selection, targetSummaries: [] });
  return Object.freeze({ accepted: true, reason: "registered", state: ownState({ ...state, lastCastSerial: activeCast.serial, cast }, context) });
}

// Only same-field teleports retain placed effects and the player's summon.
export function retainFieldEffects(state, previous) {
  const context = contextOf(state);
  requireMob(previous.sceneEpoch === state.sceneEpoch && previous.mapGeneration === state.mapGeneration &&
    contextOf(previous).map.plan === context.map.plan, 'foreign field effects');
  return ownState({...state, ...retainedFieldEffects(previous)}, context);
}

export function cancelPlayerAttack(state) {
  const context = contextOf(state);
  requireMob(!state.cast?.targetSummaries.length, "positive cast requires transactional settlement");
  if (!state.cast && !state.volleys && !state.grenades && !state.projectile && !state.areas && !state.companion) return state;
  const {projectile, volleys, grenades, areas, companion, ...rest} = state;
  return ownState({...rest,cast:null},context);
}

/** Owner acknowledges a repaired error; the consumed serial/old queue is never restored. */
export function clearPlayerAttackError(state) {
  const context = contextOf(state);
  return state.error ? ownState({ ...state, error: null }, context) : state;
}


const result = (kind, state, map, eventSequence, outcomes = [], reactions = [], settlements = []) => Object.freeze({ kind, state, map, eventSequence,
  outcomes: Object.freeze(outcomes), reactions: Object.freeze(reactions), settlements: Object.freeze(settlements) });

/** Complete the cast once, using committed positive summaries, never current geometry or new RNG. */
export function finishPlayerAttack(state, kind = "stepped", preserveOngoing = false) {
  const context = contextOf(state), map = context.map;
  const {replacements,settlements,reactions}=resolveAttackTermination(state,map);
  const nextMap = replacements.size ? ownMap({ ...map, revision: map.revision + 1,
    mobs: map.mobs.map(m => replacements.get(m.instanceId) ?? m) }) : map;
  const {projectile, volleys, grenades, areas, companion, ...rest} = state;
  return result(kind, ownState({ ...rest, ...(preserveOngoing && volleys && {volleys}), ...(preserveOngoing && grenades && {grenades}),
    ...(preserveOngoing && projectile && {projectile}), ...(preserveOngoing && areas && {areas}), ...(preserveOngoing && companion && {companion}), mapRevision: nextMap.revision, cast: null }, { ...context, map: nextMap }),
    nextMap, state.eventSequenceFloor, [], reactions, settlements);
}

/** One synchronous node transaction. A malformed current tick cancels the queue; prior commits survive. */
export function stepPlayerAttackTick(state, map, input, darkness = false) {
  const context = contextOf(state);
  requireMob(maps.has(map), "expected owned attack map");
  let placement, released;
  const tick = advanceExecution(state,map,input,{context,own:ownState,result,finish:finishPlayerAttack,
    errorCode:'ATTACK_SETTLEMENT_INVALID',definition:context.definitions,
    stale:()=>input?.sceneEpoch !== state.sceneEpoch || input?.mapGeneration !== state.mapGeneration
      || map !== context.map || input?.atMs <= state.atMs,
    validate(progress){
      record(input, ["sceneEpoch", "mapGeneration", "atMs", "player", "targets", "cancel", "eventSequence", "numberSlots"], ["summon","castFacing","bowSerial"]);
      clock(input.atMs, context.timing);
      if (input.atMs !== state.atMs + context.timing.fixedStepMs)
        throw new MobContractError(`attack requires every executed ${context.timing.fixedStepMs}ms tick`);
      progress(input.atMs,state.eventSequenceFloor);
      requireMob(map.revision === state.mapRevision, "attack map transaction revision mismatch");
      number(input.eventSequence, state.eventSequenceFloor, Number.MAX_SAFE_INTEGER, true);progress(input.atMs,input.eventSequence);
      number(input.numberSlots, 0, 8, true); oneOf(input.cancel, [null, "morph-expired", "teleport", "scene-committed", "closed", "no-finisher"]);
    },
    resolve({base,cast,nextCast,age,atMs,definition}){
      if (cast.magnet) {
        const {catches,random}=resolveMagnet(context,map,cast,input.targets);
        const nextMap=catches.length ? ownMap({...map,revision:map.revision+1,attackRngState:random}) : map;
        const next=ownState({...base,mapRevision:nextMap.revision,cast:null},{...context,map:nextMap});
        return Object.freeze({...result('stepped',next,nextMap,input.eventSequence),catches});
      }
      const {prepare} = context.content.skills[cast.skillId];
      const snapshot = castSnapshot(prepare,cast.elapsedMs,age,input.player);
      if (snapshot) {
        const facing = input.castFacing ?? cast.facing;
        oneOf(facing,['left','right']);
        const selection = selectAttack(context,map,cast.skillId,facing,snapshot.origin,input.targets);
        nextCast = {...nextCast,selection,facing};
        cast = {...cast,selection,facing};
      }
      const melee=cast.dawn ?? cast.paladin ?? cast.hero;
      const schedule=melee ? [melee.atMs] : definition.get(cast.skillId).nodes.map(n=>n.atMs);
      if (!executionNodeDue(cast,schedule,age,requireMob)) return result("stepped", ownState({ ...base, cast: freezeDeep(nextCast) }, context), map, input.eventSequence);
      const {projectile:spec, zone} = context.content.skills[cast.skillId];
      if (zone) {
        const origin = cast.selection ? {worldX:cast.selection.originX,worldY:cast.selection.originY} : input.player;
        placement = areaPlacement(cast.skillId, cast.castSerial, cast.facing, origin, zone);
        return result('stepped', ownState({...base,cast:null},context), map, input.eventSequence);
      }
      if (spec?.mode==='blade') {
        const live=[...targetViews(context,map,input.targets).values()].filter(v=>v.eligible).map(projectileReceiver);
        const origin={worldX:cast.selection.originX,worldY:cast.selection.originY};
        const shot=launchBlade(spec,cast.dawn,origin,cast.facing,cast.selection.locks,live);
        released={cast:cast.dawn,count:shot.locks.length};
        const flight=ownState({...base,cast:null,projectile:freezeDeep(shot)},context);
        return advanceFlight(result('stepped',flight,map,input.eventSequence),input,darkness,age-schedule[0]);
      }
      if (spec) {
        const lock = cast.selection?.targets[0];
        const origin = cast.selection ? {worldX:cast.selection.originX,worldY:cast.selection.originY} : input.player;
        const views = (lock || spec.mode==='chain') && targetViews(context,map,input.targets);
        const target = lock && views.get(lock);
        const receivers = spec.mode==='chain'
          ? [...views.values()].filter(v=>v.eligible).map(projectileReceiver)
          : target?.eligible ? [projectileReceiver(target)] : [];
        // Travel instance IDs include the map generation. A new incarnation gets a new key.
        const projectile = launchProjectile(spec, cast.skillId, cast.castSerial, cast.facing, origin,
          cast.selection?.projectileLock,receivers);
        const launched = result('stepped', ownState({...base, cast:null, projectile:freezeDeep(projectile)}, context), map, input.eventSequence);
        return spec.mode==='chain' ? advanceFlight(launched,input,darkness,age-schedule[0]) : launched;
      }
      const resolved=resolveAttackNode(context,map,input,state,cast,nextCast,atMs,darkness);
      nextCast=resolved.nextCast;
      const {selected,random,sequence,outcomes,reactions}=resolved;
      if (cast.dawn) released={cast:cast.dawn,count:selected.length};
      const nextMap = selected.length ? ownMap({ ...map, revision: map.revision + 1, attackRngState: random, mobs: map.mobs }) : map;
      const nextState = ownState({ ...base, mapRevision: nextMap.revision, eventSequenceFloor: sequence,
        cast: freezeDeep(nextCast) }, { ...context, map: nextMap });
      // A third successful cast kills at the opening batch, before an optional stride.
      const stop = context.content.skills[cast.skillId].finisher &&
        (!selected.length || (selected[0].mob.skillHitCount === 2 && nextCast.targetSummaries.length));
      if (stop || nextCast.nextNodeIndex === schedule.length) {
        const finished = finishPlayerAttack(nextState,"stepped",true);
        let committed=finished.state;
        if (cast.hero && cast.skillId!==HERO.final) {
          const targets=outcomes.filter(row=>row.amount>0).map(row=>row.targetInstanceId);
          const hit=targets.length>0;
          const follow=hit && heroFollowUp(cast.hero,context.content.skills[HERO.final]);
          released={hero:cast.hero,hit,...(follow && {follow})};
          if (follow) {
            // Settle the first swing independently. The second keeps its birth
            // clock and positive locks, never taking new targets or re-rolling.
            const serial=cast.castSerial+1;
            const pending=freezeDeep({...cast,skillId:HERO.final,castSerial:serial,
              hero:{...follow,atMs:cast.bodyDurationMs+follow.atMs},selection:{...nextCast.selection,targets},elapsedMs:age});
            committed=ownState({...committed,cast:pending,lastCastSerial:serial},contextOf(committed));
          }
        }
        return result("stepped", committed, finished.map, sequence, outcomes, [...reactions, ...finished.reactions], finished.settlements);
      }
      return result("stepped", nextState, nextMap, sequence, outcomes, reactions);
    },
  });
  if (tick.kind !== 'stepped' || input.cancel || tick.state.error) return tick;
  try {
    // A summon has its own clock even while a volley is travelling. Commit
    // shots first so a summon sees their updated counts and surviving bodies.
    const direct = (state.volleys || state.grenades) ? advanceShots(tick,input,darkness) :
      state.projectile ? advanceFlight(tick, input, darkness, context.timing.fixedStepMs) : tick;
    if (released) return Object.freeze({...direct,released:Object.freeze(released)});
    if (!input.summon && !state.companion && !state.areas && !placement && !context.content.skills[state.projectile?.id]?.poison) return direct;
    return advanceOngoingAttacks(direct, input, darkness, placement, state.projectile);
  } catch (error) {
    return rejectPlayerAttackTick(state, input.atMs, input.eventSequence, error);
  }
}

// An impact uses the existing hit/darkness RNG, count settlement and reaction
// transaction. Never substitute the body cast (which may already be another spell).
function advanceShots(tick,input,darkness) {
  const {state,map} = tick, context = contextOf(state);
  const {volleys,grenades,...base} = state;
  let impacts = [];
  if (volleys) {
    // Fixed trajectories use the release locks. The impact below still checks
    // current targets through settleIndependent, including deaths in flight.
    const needsLive = volleys.channel || volleys.pending.some(row=>row.follow && row.locks.length);
    const live = needsLive
      ? [...targetViews(context,map,input.targets).values()].filter(v=>v.eligible).map(projectileReceiver)
      : [];
    const step = stepThrows(volleys,context.timing.fixedStepMs,live,{player:input.player,held:input.bowSerial});
    if (step.next) base.volleys = freezeDeep(step.next);
    impacts = step.impacts;
  }
  const bursts = [];
  if (grenades) {
    const flying = [], {footholdCollisionPlan,mapEnvironment} = context.mapPlan;
    for (const shot of grenades) {
      const {next,impact} = stepGrenade(shot,context.timing.fixedStepMs,footholdCollisionPlan.segments,mapEnvironment.swim===1);
      if (next) flying.push(next);
      if (impact) bursts.push(impact);
    }
    if (flying.length) base.grenades = freezeDeep(flying);
  }
  // A direct hit, an older volley and a terrain contact may all settle on this tick.
  let current = {...tick,state:ownState(base,context)};
  const batches = [];
  if (tick.outcomes.length || tick.settlements.length) batches.push(Object.freeze(current));
  for (const {row,locks} of impacts) {
    const cast = {castSerial:row.serial,skillId:row.id,facing:row.facing,nextNodeIndex:0,targetSummaries:[],
      selection:{originX:row.originX,originY:row.originY,targets:locks.map(l=>l.key),locks,
        throwLines:row.count,baseCount:row.baseCount,partnerPercent:row.partnerPercent,melee:Boolean(row.melee)}};
    current = settleIndependent(current,current.state,cast,input,darkness);
    batches.push(current);
  }
  for (const impact of bursts) {
    const {id,facing,serial} = impact;
    const selection = selectAttack(context,current.map,id,facing,impact,input.targets);
    const cast = {castSerial:serial,skillId:id,facing,nextNodeIndex:0,targetSummaries:[],selection};
    current = Object.freeze({...settleIndependent(current,current.state,cast,input,darkness),burst:impact});
    batches.push(current);
  }
  if (!batches.length) return Object.freeze(current);
  return batches.length < 2 ? current : combineBatches(current,batches);
}

function advanceFlight(tick, input, darkness, delta) {
  const {state, map} = tick, context = contextOf(state), shot = state.projectile;
  const receivers = [];
  for (const view of targetViews(context, map, input.targets).values()) {
    if (view.eligible) receivers.push(projectileReceiver(view));
  }
  const {next, impacts} = advanceProjectile(shot, delta, receivers);
  const {projectile, ...base} = state;
  if (next) base.projectile = freezeDeep(next);
  if (!impacts.length) return result('stepped', ownState(base,context),map,tick.eventSequence,
    tick.outcomes,tick.reactions,tick.settlements);
  const cast = {...(shot.dawn && {dawn:shot.dawn}),castSerial:shot.serial, skillId:shot.id, facing:shot.facing, nextNodeIndex:0, targetSummaries:[],
    selection:{originX:shot.originX, originY:shot.originY, targets:impacts.map(t=>t.key)}};
  const flight = settleIndependent(tick,base,cast,input,darkness);
  // A zero-node heal can land on the same tick as the preceding arrow.
  return tick.outcomes.length ? combineBatches(flight,[tick,flight]) : flight;
}

function settleIndependent(tick,base,cast,input,darkness) {
  const {state,map} = tick, context = contextOf(state);
  const slots = combatTargetSlots(map);
  const hit = resolveAttackNode(context,map,{...input,eventSequence:tick.eventSequence},state,cast,{...cast},input.atMs,darkness,slots);
  const {replacements,settlements,reactions} = resolveAttackTermination({cast:hit.nextCast},map,slots);
  const updated = ownMap({...map,revision:map.revision+1,attackRngState:hit.random,
    mobs:replacements.size ? map.mobs.map(m=>replacements.get(m.instanceId) ?? m) : map.mobs});
  const committed = ownState({...base,mapRevision:updated.revision,eventSequenceFloor:hit.sequence},{...context,map:updated});
  return result('stepped',committed,updated,hit.sequence,hit.outcomes,[...hit.reactions,...reactions],settlements);
}

function advanceOngoingAttacks(direct, input, darkness, placement, shot) {
  const {state,map} = direct, context = contextOf(state);
  const receivers = [];
  for (const view of targetViews(context,map,input.targets).values()) {
    if (view.eligible) receivers.push(projectileReceiver(view));
  }
  const spec = context.content.skills[shot?.id]?.poison;
  const impacts = spec ? direct.outcomes.filter(o => o.amount > 0 && o.castSerial === shot.serial)
    .map(o => ({key:o.targetInstanceId,id:shot.id,serial:shot.serial,spec,facing:shot.facing,
      origin:{worldX:shot.originX,worldY:shot.originY}})) : [];
  const {areas, companion, ...base} = state;
  let strike;
  if (input.summon || companion) {
    const {toggle,support} = input.summon ?? {};
    const summon = context.content.skills[toggle?.id ?? companion.id].summon;
    requireMob(summon && (!toggle || (Number.isSafeInteger(toggle.serial) && toggle.serial > 0)), 'invalid player summon');
    const step = stepSummon(companion,{toggle,spec:summon,player:{...input.player,...support},
      segments:map.plan.footholdCollisionPlan.segments,mapId:map.plan.mapId,receivers,timing:context.timing});
    if (step.entity) base.companion = freezeDeep(step.entity);
    strike = step.strike;
  }
  const next = stepAreas(areas,{receivers,placement,impacts,timing:context.timing});
  if (next.state) base.areas = freezeDeep(next.state);
  let current = Object.freeze({...direct,state:ownState(base,context)});
  if (strike) next.pulses.unshift(strike);
  if (!next.pulses.length && !direct.batches) return current;
  const batches = direct.batches ? [...direct.batches.slice(0,-1),
    Object.freeze({...direct.batches.at(-1),state:current.state})] : [current];
  for (const {id,serial,facing,origin,targets} of next.pulses) {
    const cast = {castSerial:serial,skillId:id,facing,nextNodeIndex:0,targetSummaries:[],
      selection:{originX:origin.worldX,originY:origin.worldY,targets:targets.map(t=>t.key),locks:targets}};
    current = settleIndependent(current,current.state,cast,input,darkness);
    batches.push(Object.freeze({...current,periodic:true}));
  }
  return combineBatches(current,batches);
}

function combineBatches(current,batches) {
  return Object.freeze({...result('stepped',current.state,current.map,current.eventSequence,
    batches.flatMap(b=>b.outcomes),batches.flatMap(b=>b.reactions),batches.flatMap(b=>b.settlements)),
    batches:Object.freeze(batches)});
}

/** Bounded replay of actual per-tick world snapshots, never an end-position shortcut. */
export function stepPlayerAttackTicks(state, map, inputs) {
  list(inputs, 16);
  const outcomes = [], reactions = [], settlements = [];
  let current = result("stepped", state, map, state.eventSequenceFloor);
  for (const input of inputs) {
    current = stepPlayerAttackTick(current.state, current.map, { ...input,
      eventSequence: Number.isSafeInteger(input.eventSequence) && input.eventSequence >= 0 ? Math.max(input.eventSequence, current.eventSequence) : input.eventSequence,
      // Each snapshot gives free slots from feedback predating this batch. New numbers cannot expire within 16 ticks.
      numberSlots: Number.isSafeInteger(input.numberSlots) && input.numberSlots >= 0 && input.numberSlots <= 8 ? input.numberSlots - outcomes.length : input.numberSlots });
    outcomes.push(...current.outcomes); reactions.push(...current.reactions); settlements.push(...current.settlements);
    if (current.kind !== "stepped") break;
  }
  return result(current.kind, current.state, current.map, current.eventSequence, outcomes, reactions, settlements);
}
