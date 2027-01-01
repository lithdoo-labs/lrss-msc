import {groundColumns, drawGroundAreas, intersectsGroundAreas, groundAreaStep} from '../../../../../../src/simulation/contact/ground-areas.mjs';
import {mobAttackOrigin} from '../../../../../../src/simulation/contact/mob-aim.mjs';
import {mobMistTiles} from '../../../../../../src/presentation/projection/mist-layout.mjs';
import {evadesGroundAttack} from './ground-attack.mjs';
import {resolveSimulationTiming} from '../../../../../../src/simulation/timing/simulation-timing.mjs';
import {mobDefinition} from '../../hosts/logical-definitions.mjs';
/** Resolve monster actions, projectile geometry and incoming candidates after player motion. */
import { admittedSkillBinding, isImmunity, hasOrdinaryCombat } from './mob-skill-content.mjs';
import { freezeDeep, list, number, oneOf, record, requireMob } from './mob-contract.mjs';
import { ordinaryPlayerWorldRect, ordinaryRelativeSegmentIntersection, ordinaryPointInside,
  validateContactMotion, validateContactShape, validateContactPoint } from '../contact/contact-geometry.mjs';
import { beginMobOrdinaryOccupancy, blindSources, combatMobPosition, disengageMobCombat, decideMobCombat, outsidePursuit, fixedAttackFacing,
  finishMobOrdinaryOccupancy, finishMobSkill, sameMobTargetContext, validateMobTargetContext, mobOrdinaryGeometryReaches, mobSkillGeometryReaches, projectilePosition } from './mob-combat-state.mjs';
import { validateMapRuntime, sealCombatFrame, spawnSkillMobs } from '../../map/map-runtime-state.mjs';
import { incomingHitContext, incomingMobSources, stepIncomingHitTick, synchronizeIncomingHitSequence, setIncomingHitAdmission } from '../contact/incoming-hit-state.mjs';
import { applyContactOutcomeToMovement } from '../contact/contact-impulse.mjs';
import { selectMobContactFrame } from '../contact/contact-frame-selection.mjs';
import { mapContactCandidates } from '../contact/map-contact-candidates.mjs';

import { drawAreaIndex, drawTileWord, rollSkillProbability } from './mob-skill-random.mjs';

function createMist(runtime, binding, index, cast, point) {
  const {lt,rb,time}=binding.sourceFields, right=cast.facing==='right';
  const box={left:point.worldX+(right ? -rb[0] : lt[0]),right:point.worldX+(right ? -lt[0] : rb[0]),
    top:point.worldY+lt[1],bottom:point.worldY+rb[1]};
  let tiles=[];
  if (runtime.plan.mobPursuit === 2) {
    const frames = Array.from({length:11},(_,i)=>binding.clips['tile/'+i].frames[0]);
    tiles = mobMistTiles(frames,box,drawTileWord(runtime));
  } else {
    for (let x=box.left;x<box.right;x+=35+drawTileWord(runtime)%20) tiles.push({x,variant:drawTileWord(runtime)%11});
  }
  return {box,tiles,index,serial:cast.serial,remainingMs:time*1000,inside:false};
}

const xy = value => ({ worldX: value.worldX, worldY: value.worldY });
const lexical = (a,b) => a < b ? -1 : a > b ? 1 : 0;
export {ordinaryPlayerWorldRect, ordinaryRelativeSegmentIntersection, ordinaryPointInside};
function validateOrdinaryInput(runtime, input) {
  record(input, ['context','tick','geometryRevision','player','ready','ordinaryPrepared','travelPending']);
  validateMobTargetContext(input.context);
  requireMob(sameMobTargetContext(runtime.combatContext,input.context), 'stale ordinary context');
  number(input.tick,0,Number.MAX_SAFE_INTEGER,true); number(input.geometryRevision,0,Number.MAX_SAFE_INTEGER,true);
  for (const flag of ['ready','ordinaryPrepared','travelPending']) oneOf(input[flag],[true,false]);
  record(input.player,['targetId','frame','motion','numberAnchor']);
  requireMob(input.player.targetId === input.context.playerId, 'foreign ordinary target');
  validateContactShape(input.player.frame); validateContactMotion(input.player.motion);
  if (input.player.numberAnchor !== null) validateContactPoint(input.player.numberAnchor);
  requireMob(hasOrdinaryCombat(runtime.plan),'ordinary attacks require a combat-enabled map');
}
const phaseClocks = new WeakMap();

/** Phases 3/4 only, on the owner's PRIVATE draft after motion and committed player attacks. */
export function stepMobOrdinaryAttacks(runtime,input,movement,timing) {
  validateMapRuntime(runtime);
  return advanceOrdinaryAttacks(runtime,input,movement,resolveSimulationTiming(timing));
}

function advanceOrdinaryAttacks(runtime,input,movement,{fixedStepMs}) {
  validateOrdinaryInput(runtime,input);
  requireMob(phaseClocks.get(runtime) !== runtime.simulationTimeMs, 'ordinary phase already executed for this tick');
  const worldRect = ordinaryPlayerWorldRect(input.player), candidates = [], starts = [], sourceEffects = [], retiredProjectiles = [], skillReleases = [];
  const plan = runtime.plan, placements = new Map(plan.placements.map(p=>[p.placementId,p]));
  for (const mob of runtime.mobs) if (mob.summon) placements.set(mob.placementId,mob.summon.placement);
  const mobs = [...runtime.mobs].sort((a,b)=>placements.get(a.placementId).sourceOrder-placements.get(b.placementId).sourceOrder||lexical(a.placementId,b.placementId));
  const candidate = (mob,definition,serial,intersection,sourcePoint) => {
    const p=placements.get(mob.placementId);
    candidates.push({kind:'ordinary',tick:input.tick,geometryRevision:input.geometryRevision,sceneEpoch:input.context.sceneEpoch,
      contextRevision:input.context.contextRevision,targetSessionToken:input.context.playerSessionToken,
      sourceInstanceId:mob.instanceId,sourcePlacementId:mob.placementId,sourceOrder:p.sourceOrder,castSerial:serial,
      action:definition.action,sourceType:definition.sourceType,intersection,sourcePoint:{...sourcePoint},
      numberAnchor:input.player.numberAnchor?{...input.player.numberAnchor}:null});
  };
  for (const mob of mobs) {
    if (mob.combat.life !== 'alive') continue;
    const source = xy(combatMobPosition(plan,mob)), ai=mob.ai;
    if (!sameMobTargetContext(ai.target,input.context) || ai.aggroRemainingMs===0
      || outsidePursuit(plan,mob,source,input.player.motion.current)) {
      if (ai.target || mob.ordinaryAttack || mob.projectile) disengageMobCombat(plan,mob,!!ai.target && ai.aggroRemainingMs===0);
      continue;
    }
    const template=plan.templates.find(t=>t.templateId===mob.templateId), oldBall=mob.projectile;
    const cast=mob.skill?.cast;
    if(cast){
      const binding=admittedSkillBinding(template,cast.bindingIndex);
      if(cast.ageMs===mobDefinition(binding).events[0].atMs && input.ready && !input.travelPending
          && mobSkillGeometryReaches(binding,source,cast.facing,worldRect)){
        if (isImmunity(binding)) {
          if (!mob.skill.immunityMs) {
            mob.skill.immunityMs=binding.sourceFields.time*1000;
            if (template.skillBindings.length>1) {
              mob.skill.immunityIndex=cast.bindingIndex;
              mob.skill.immunitySerial=cast.serial;
            }
          }
        }
        // Follow the existing visual-only buff policy. Shared animation slots
        // still have separate targets, cooldowns, icons and expiry times.
        else if (binding.family==='selfBuff' && template.skillBindings.length===1)
          mob.skill.selfBuffMs=binding.sourceFields.time*1000;
        else if (binding.family==='selfBuff' || binding.family==='areaBuff') {
          const targets = binding.family==='selfBuff' ? [mob] : mobs.filter(other=>{
            if (other.combat.life!=='alive' || other.action==='regen') return false;
            const {worldX,worldY}=combatMobPosition(plan,other);
            const {lt,rb}=binding.sourceFields;
            const dx=worldX-source.worldX,dy=worldY-source.worldY;
            return dx>=lt[0] && dx<=rb[0] && dy>=lt[1] && dy<=rb[1];
          });
          const next = (mob.skill.buffs ?? []).filter(b=>b.index!==cast.bindingIndex);
          next.push({index:cast.bindingIndex,serial:cast.serial,remainingMs:binding.durationMs,
            targets:targets.map(other=>other.instanceId)});
          mob.skill.buffs=next;
        }
        else if (binding.family==='summon') spawnSkillMobs(runtime,mob,binding);
        else if (binding.family==='mist') {
          if (rollSkillProbability(runtime,binding.probabilityPercent)) mob.skill.mist=createMist(runtime,binding,cast.bindingIndex ?? 0,cast,source);
        }
        else skillReleases.push({binding,templateId:mob.templateId,instanceId:mob.instanceId,serial:cast.serial});
      }
      continue;
    }
    if (!mob.ordinaryAttack && !oldBall && !mob.motion.air && mob.action!=='regen' && ai.cooldownRemainingMs===0 && mob.combat.pose==='patrol'
      && !mob.combat.freezeMs && mob.combat.reactionRemainingMs===0 && !mob.combat.recoil && input.ready && !input.travelPending && worldRect!==null) {
      const p=placements.get(mob.placementId), px=input.player.motion.current.worldX;
      const toward=px<source.worldX?'left':px>source.worldX?'right':mob.motion.kind==='free'?mob.motion.facing:p.facing;
      const facing=plan.mobPursuit===2 && mob.motion.kind==='stationary'
        ? fixedAttackFacing(template,source,toward,worldRect) ?? toward : toward;
      const bindings=template.skillBindings ?? [];
      let index=-1;
      for (let offset=0;offset<bindings.length;offset++) {
        const i=((mob.skill.cursor ?? 0)+offset)%bindings.length;
        if (!(i===0 ? mob.skill.cooldownMs : mob.skill.extraCooldowns?.[i-1])
          && mobSkillGeometryReaches(bindings[i],source,facing,worldRect)) {index=i;break;}
      }
      const binding=bindings[index], skillReady=Boolean(binding);
      const directed = plan.mobPursuit === 2;
      const eligible=a=>(a.sourceType!==3 || !mob.combat.groundCooldownMs)
        && mobOrdinaryGeometryReaches(a,source,facing,worldRect,directed);
      if(skillReady && (!mob.skill.ordinaryFirst || !input.ordinaryPrepared || !template.ordinaryAttacks.some(eligible))){
        requireMob(mob.skill.nextSerial<Number.MAX_SAFE_INTEGER,'skill serial exhausted');
        mob.skill.cast={serial:mob.skill.nextSerial++,ageMs:0,facing,target:{...ai.target}};
        mob.skill.ordinaryFirst=true;
        if (bindings.length>1) {
          mob.skill.cast.bindingIndex=index;
          mob.skill.cursor=(index+1)%bindings.length;
          mob.skill.extraCooldowns ??= Array(bindings.length-1).fill(0);
        }
        if (index===0) mob.skill.cooldownMs=binding.cooldownMs;
        else mob.skill.extraCooldowns[index-1]=binding.cooldownMs;
        mob.combat.pose='skill';mob.action=binding.action;mob.actionElapsedMs=0;
        if(mob.motion.kind==='free')mob.motion.velocityX=mob.motion.velocityY=0;
        continue;
      }
      for (let offset=0;input.ordinaryPrepared && offset<template.ordinaryAttacks.length;offset++) {
        const index=(ai.attackCursor+offset)%template.ordinaryAttacks.length, definition=template.ordinaryAttacks[index];
        if (!eligible(definition)) continue;
        let areas;
        if (definition.sourceType===3) {
          const grid=definition.geometry;
          const columns=groundColumns(plan.footholdCollisionPlan.segments,source.worldX,source.worldY,grid,
            facing==='left'?1:-1,plan.mobPursuit===2?'first':'nearest');
          areas=drawGroundAreas(columns,grid.attackCount,n=>drawAreaIndex(runtime,n));
          // A draw containing only holes consumes this decision, without a phantom cast.
          if (!areas.length) break;
        }
        const a=beginMobOrdinaryOccupancy(plan,mob,index,facing,areas,worldRect);
        if(mob.skill)mob.skill.ordinaryFirst=false;
        starts.push({sourceInstanceId:mob.instanceId,castSerial:a.serial,action:definition.action,facing,ageMs:0});break;
      }
    }
    const a=mob.ordinaryAttack;
    if (a) {
      const definition=template.ordinaryAttacks[a.actionIndex];
      if (definition.sourceType===3) {
        // Both authored bodies cover their entire warning and impact windows.
        // Presentation uses the same frozen points even if recoil moves the caster.
        const step=groundAreaStep(a.ageMs,fixedStepMs,definition.releaseAgeMs,
          definition.clips.areaWarning.durationMs);
        if (definition.effectStartAgeMs!==null && a.ageMs>=definition.effectStartAgeMs) a.effectResolved=true;
        if (step.release && !a.releaseResolved) {
          a.releaseResolved=true;
          if (input.ready && !input.travelPending && worldRect &&
              intersectsGroundAreas(a.areas,definition.geometry,a.facing,worldRect)) {
            candidate(mob,definition,a.serial,{kind:'ordinary-ground-areas'},source);
          }
        }
        continue;
      }
      if (!a.effectResolved && definition.effectStartAgeMs!==null && a.ageMs>=definition.effectStartAgeMs) {
        a.effectResolved=true;sourceEffects.push({sourceInstanceId:mob.instanceId,castSerial:a.serial,action:definition.action,
          facing:a.facing,sourcePoint:{...source},ageMs:0});
      }
      if (!a.releaseResolved && a.ageMs>=definition.releaseAgeMs) {
        a.releaseResolved=true;
        if (worldRect!==null || a.launch) {
          if (definition.sourceType<2) {
            const locked = plan.mobPursuit === 2 && definition.sourceType === 1;
            if ((locked || mobOrdinaryGeometryReaches(definition,a.rectOrigin ?? source,a.facing,worldRect)) &&
                !evadesGroundAttack(plan,mob.templateId,definition,movement,input.player.motion.current)) candidate(mob,definition,a.serial,
              {kind:definition.sourceType===0?'ordinary-rectangle':'ordinary-circle'},source);
          } else {
            const origin=a.launch?.origin ?? mobAttackOrigin(source,a.facing,definition.geometry.sp);
            if (ordinaryPointInside(origin,worldRect)) candidate(mob,definition,a.serial,
              {kind:'ordinary-projectile-birth',enter:0,exit:0,point:{...origin}},source);
            else {
              let direction = a.launch?.direction;
              if (!direction) {
                const dx=(worldRect.left+worldRect.right)/2-origin.worldX,dy=(worldRect.top+worldRect.bottom)/2-origin.worldY,length=Math.hypot(dx,dy);
                requireMob(length>0,'invalid projectile aim');
                direction={x:dx/length,y:dy/length};
              }
              mob.projectile={castSerial:a.serial,target:{...a.target},origin,previousPosition:{...origin},position:{...origin},direction,
                speed:definition.projectile.speed,distanceRemaining:definition.projectile.maxDistance,ageMs:0,maxAgeMs:definition.projectile.maxAge,facing:a.facing};
            }
          }
        }
      }
    }
    if (oldBall) {
      const index=(ai.attackCursor+template.ordinaryAttacks.length-1)%template.ordinaryAttacks.length, definition=template.ordinaryAttacks[index];
      requireMob(definition.projectile && definition.projectile.speed===oldBall.speed && definition.projectile.maxAge===oldBall.maxAgeMs,'projectile definition/cursor mismatch');
      const distance=Math.min(oldBall.speed*fixedStepMs/1000,oldBall.distanceRemaining);
      oldBall.previousPosition={...oldBall.position};oldBall.distanceRemaining=Math.max(0,oldBall.distanceRemaining-distance);oldBall.ageMs+=fixedStepMs;
      const travelled=definition.projectile.maxDistance-oldBall.distanceRemaining;
      oldBall.position=projectilePosition(plan,oldBall,definition.projectile.maxDistance,travelled);
      const intersection=ordinaryRelativeSegmentIntersection(oldBall.previousPosition,oldBall.position,input.player);
      if (intersection) candidate(mob,definition,oldBall.castSerial,intersection,source);
      if (intersection || oldBall.distanceRemaining===0 || oldBall.ageMs>=oldBall.maxAgeMs) {
        retiredProjectiles.push({sourceInstanceId:mob.instanceId,castSerial:oldBall.castSerial,reason:intersection?'hit-attempt':'expired'});mob.projectile=null;
      }
    }
  }
  phaseClocks.set(runtime,runtime.simulationTimeMs);
  return freezeDeep({candidates,starts,sourceEffects,retiredProjectiles,...(plan.formatVersion===5 && {skillReleases})});
}

/** Atomic after-motion candidate. Nothing here integrates physics or advances player/outgoing clocks. */
export function prepareMobIncomingTick(runtime,state,input,timing) {
  validateMapRuntime(runtime);
  const base={skillRandom:runtime.skillRandom,mobs:JSON.stringify(runtime.mobs),random:JSON.stringify(runtime.attackRngState),context:{...runtime.combatContext},
    player:JSON.stringify(input.player),movement:JSON.stringify(input.movement),
    time:runtime.simulationTimeMs,plan:runtime.plan,generation:runtime.instanceGeneration};
  const draft={...runtime,mobs:structuredClone(runtime.mobs),combatContext:runtime.combatContext?{...runtime.combatContext}:null};
  const source = advanceMobIncomingDraft(draft,state,input,undefined,timing);
  let consumed=false;
  const assertCurrent=()=>requireMob(!consumed && runtime.plan===base.plan && runtime.instanceGeneration===base.generation
    && runtime.skillRandom===base.skillRandom && runtime.simulationTimeMs===base.time && sameMobTargetContext(runtime.combatContext,base.context)
    && JSON.stringify(input.player)===base.player && JSON.stringify(input.movement)===base.movement
    && JSON.stringify(runtime.mobs)===base.mobs && JSON.stringify(runtime.attackRngState)===base.random,'stale ordinary/incoming source candidate');
  return Object.freeze({...source,assertCurrent,
    commitSources(){assertCurrent();if (draft.skillRandom) runtime.skillRandom=draft.skillRandom;runtime.mobs=structuredClone(draft.mobs);runtime.combatContext={...draft.combatContext};consumed=true;}});
}

// The formal tick owns an isolated map draft already. No nested transaction,
// fingerprint or copy-back is needed. A failure discards the outer draft.
export function advanceMobIncomingDraft(draft,state,input,previousMobs,sessionTiming) {
  const timing=resolveSimulationTiming(sessionTiming);
  record(input,['context','tick','geometryRevision','player','candidates','ready','ordinaryPrepared','travelPending','movement','eventSequence'],['stanceMs']);
  list(input.candidates,128);
  requireMob(sameMobTargetContext(incomingHitContext(state),input.context),'stale incoming owner context');
  const baseState=setIncomingHitAdmission(synchronizeIncomingHitSequence(state,input.eventSequence),input.ready?'ready':'loading');
  // Summons appended during ordinary attacks enter contact on the next tick.
  const rosterSize=draft.mobs.length;
  const ai=decideMobCombat(draft,{context:input.context,player:{...input.player.motion.current,facing:input.player.frame.facing,
    mainRect:input.player.frame.mainRect,
    supportId:input.movement?.grounded ? input.movement.contact?.footholdId ?? null : null},
    protectionActive:baseState.protectionRemainingMs>0},
    input.ready && input.ordinaryPrepared && !input.travelPending,timing);
  const ordinary=advanceOrdinaryAttacks(draft,{context:input.context,tick:input.tick,geometryRevision:input.geometryRevision,
    player:input.player,ready:input.ready,ordinaryPrepared:input.ordinaryPrepared,travelPending:input.travelPending},input.movement,timing);
  let contacts=input.candidates;
  if (previousMobs) {
    contacts=mapContactCandidates(draft,rosterSize,previousMobs,input.player,baseState.sceneEpoch);
  } else if (contacts.length) {
    // Standalone callers supply their own candidates. Preserve all validation,
    // including missing instances, stale identities and malformed geometry.
    const byInstance = new Map();
    for (const mob of draft.mobs) byInstance.set(mob.instanceId, mob);
    contacts=contacts.map(c=>{
      const mob=byInstance.get(c.instanceId);if(!mob)return c;
      const current=xy(combatMobPosition(draft.plan,mob));
      return {...c,active:c.active&&mob.combat.life==='alive',frame:selectMobContactFrame(draft.plan,mob),
        motion:{...c.motion,current,previous:c.motion.discontinuous?current:c.motion.previous}};
    });
  }
  const rect=ordinaryPlayerWorldRect(input.player);
  let entry;
  for (const mob of draft.mobs) {
    const area=mob.skill?.mist;
    if (!area) continue;
    const box=area.box, inside=Boolean(rect && rect.left<box.right && rect.right>box.left && rect.top<box.bottom && rect.bottom>box.top);
    if (inside && !area.inside && !entry && input.ready && !input.travelPending) {
      entry={selected:{sourcePlacementId:mob.placementId,instanceId:mob.instanceId,motion:{current:combatMobPosition(draft.plan,mob)}},
        intersection:{left:Math.max(rect.left,box.left),right:Math.min(rect.right,box.right),top:Math.max(rect.top,box.top),bottom:Math.min(rect.bottom,box.bottom)},
        binding:admittedSkillBinding(draft.plan.templates.find(t=>t.templateId===mob.templateId),area.index)};
    }
    area.inside=inside;
  }
  const result=stepIncomingHitTick(baseState,{tick:input.tick,sceneEpoch:input.context.sceneEpoch,geometryRevision:input.geometryRevision,
    stanceMs:input.stanceMs ?? 0,blindSources:blindSources(draft),
    context:input.context,player:input.player,candidates:contacts,ordinaryCandidates:ordinary.candidates,sources:incomingMobSources(draft)},entry);
  const movement=applyContactOutcomeToMovement(input.movement,result.outcome);
  for (const mob of draft.mobs) {
    finishMobOrdinaryOccupancy(draft.plan,mob);
    if(mob.skill?.cast){
      const binding=admittedSkillBinding(draft.plan.templates.find(t=>t.templateId===mob.templateId),mob.skill.cast.bindingIndex);
      if(mob.skill.cast.ageMs===mobDefinition(binding).bodyExitAgeMs)finishMobSkill(draft.plan,mob);
    }
  }
  return Object.freeze({...result,runtime:sealCombatFrame(draft),movement,ordinary,ai,mistHit:result.outcome?.sourceKind==='mob-mist' ? entry.binding : null});
}
