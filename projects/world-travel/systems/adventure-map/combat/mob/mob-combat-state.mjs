import {magnetPull} from '../../../../../../src/simulation/skills/paladin.mjs';
import {DAWN,DAWN_STUN_MS} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
import {applyFreeze} from '../../../../../../src/simulation/skills/freeze.mjs';
import {resolveSimulationTiming} from '../../../../../../src/simulation/timing/simulation-timing.mjs';
import { actionDuration } from "../../../../../../src/simulation/execution/action-state.mjs";
import { contactWorldRect } from '../contact/contact-geometry.mjs';
import {mobAttackReaches,lockMobProjectile,mobProjectileVector,mobProjectilePosition} from '../../../../../../src/simulation/contact/mob-aim.mjs';
import {groundAreaCooldownMs} from '../../../../../../src/simulation/contact/ground-areas.mjs';
import { mobPlacement } from "./mob-placement.mjs";
/** Combat state, body occupancy and pursuit decisions for active monsters. */
import { admittedSkillBinding, isImmunity, hasOrdinaryCombat } from './mob-skill-content.mjs';
import { number, oneOf, record, requireMob, id, freezeDeep, isDeeplyFrozen } from './mob-contract.mjs';
import { MOB_ORDINARY_POLICY as policy, inProactiveRange } from './mob-ordinary-attack-policy.mjs';
import { mapLookups, mobSpeed } from '../../map/map-simulation-plan.mjs';
import { nameDurationMs } from './mob-display.mjs';
import {groundMobPosition, pursuitJump,chaseControl} from './mob-jump.mjs';
import {advanceControl,CONTROL_MS,createGoalWords,validateControlPhase,validateGoalWords,renewPursuit,
  resetFlight,selectFlightGoal,drawControl,resetControl} from './mob-flight.mjs';
import { validateContactRect } from '../contact/contact-plan.mjs';
import { contactRectsIntersect, shrinkMobContactRect } from '../contact/contact-geometry.mjs';


const point = p => { record(p, ['worldX', 'worldY']); number(p.worldX, -2_000_000, 2_000_000); number(p.worldY, -2_000_000, 2_000_000); };
// Persisted combat values follow the admitted policy's time grid.
const boundaryError = `combat clock must be on a ${policy.tickMs}ms boundary`;
const tickValue = (v, max = Number.MAX_SAFE_INTEGER, stepMs = policy.tickMs) => {
  number(v, 0, max, true); requireMob(v % stepMs === 0, boundaryError);
};
import {sameMobTargetContext, validateMobTargetContext} from '../../../../../../src/simulation/contact/target-context.mjs';
export {sameMobTargetContext, validateMobTargetContext};

const durations = new WeakMap();
function duration(action) {
  const cached = durations.get(action);
  if (cached !== undefined) return cached;
  const ms = actionDuration(action);
  if (isDeeplyFrozen(action)) durations.set(action, ms);
  return ms;
}

export const createMobAiState = (plan,placement) => ({ target: null, aggroRemainingMs: 0, blockedMs: 0, cooldownRemainingMs: 0,
  attackCursor: 0, nextAttackSerial: policy.initialAttackSerial,
  ...(plan?.mobPursuit && {releasedSession:null,...(placement.kind!=='free' &&
    {leaseWords:createGoalWords(Number(plan.mapId)^Math.imul(placement.sourceOrder+1,0x9e3779b1),plan.mobPursuit),
      ...(plan.mobPursuit===2 && {controlTicks:0,controlPhaseMs:0,...(placement.kind==='ground' && {heading:0})})})}) });

function acquireTarget(plan,mob,context,timing) {
  const {ai}=mob;
  ai.aggroRemainingMs = plan.mobPursuit ? renewPursuit(mob,!sameMobTargetContext(ai.target,context),timing) : policy.aggroLeaseMs;
  ai.target={...context};
  ai.blockedMs=0;
}

// Only the stationary controller has the separate local target rectangle
// (062 FUN_007f8025). Keep the legacy radial test on unmodified plans.
export function outsidePursuit(plan,mob,source,player) {
  if (!plan.mobPursuit) return Math.hypot(player.worldX-source.worldX,player.worldY-source.worldY)>policy.disengageDistancePx;
  // v2 does the stationary check once, in the controller phase (not again
  // while releasing an attack).
  return plan.mobPursuit===1 && mob.motion.kind==='stationary' && outsideFixedBounds(source,player);
}
function outsideFixedBounds(source,player) {
  const x=Math.trunc(player.worldX)-Math.trunc(source.worldX);
  const y=Math.trunc(player.worldY)-Math.trunc(source.worldY);
  return x < -1000 || x >= 1000 || y < -600 || y >= 600;
}
export function combatMobPosition(plan, mob, timing) {
  const p = mobPlacement(plan,mob);
  requireMob(p, 'unknown combat placement');
  if (mob.motion.kind === 'ground') return groundMobPosition(plan, mob.motion, timing);
  return mob.motion.kind === 'free' ? { worldX: mob.motion.worldX, worldY: mob.motion.worldY }
    : { worldX: p.worldX + mob.motion.offsetX, worldY: p.worldY };
}
export function combatMobFacing(template, placement, mob) {
  if (template.mirroring === 'fixed') return 'left';
  return mob.skill?.cast?.facing ?? mob.ordinaryAttack?.facing ?? mob.combat.reactionFacing ?? (mob.motion.kind === 'free' ? mob.motion.facing
    : mob.motion.kind === 'ground' ? ((mob.motion.air?.direction || mob.motion.direction) < 0 ? 'left' : 'right') : placement.facing);
}
function patrol(plan, mob, template) {
  mob.action = mob.motion.kind === 'free' ? 'fly' : mob.motion.kind === 'ground' && mobSpeed(plan, template) > 0 ? 'move' : 'stand';
  mob.actionElapsedMs = 0; mob.combat.pose = 'patrol';
}
export function finishMobSkill(plan,mob) {
  if(!mob.skill?.cast)return;
  mob.skill.cast=null;
  mob.ai.cooldownRemainingMs=policy.recoveryAfterBodyMs;
  resumeMobBody(plan,mob);
}

function resumeMobBody(plan,mob) {
  const template=plan.templates.find(t=>t.templateId===mob.templateId);
  if(mob.combat.reactionRemainingMs>0){
    mob.combat.pose='hit';mob.action='hit1';
    mob.actionElapsedMs=duration(template.actions.hit1)-mob.combat.reactionRemainingMs;
  } else patrol(plan,mob,template);
}

export function leaveMobOrdinaryOccupancy(plan, mob, { cancelled = false } = {}) {
  const hadBody = mob.ordinaryAttack !== null, hadProjectile = mob.projectile !== null;
  mob.ordinaryAttack = null;
  if (cancelled) mob.projectile = null;
  if (hadBody || (cancelled && hadProjectile)) mob.ai.cooldownRemainingMs = policy.recoveryAfterBodyMs;
  if (mob.combat.life !== 'alive') return;
  if (!hadBody && mob.combat.pose !== 'attack') return;
  resumeMobBody(plan,mob);
}
export function disengageMobCombat(plan, mob, released=false) {
  finishMobSkill(plan,mob);
  delete mob.motion.jumped;
  if (mob.action === 'chase') { mob.action = 'move'; mob.actionElapsedMs = 0; }
  if (plan.mobPursuit) mob.ai.releasedSession=released ? mob.ai.target.playerSessionToken : null;
  resetControl(mob.ai);
  mob.ai.target = null; mob.ai.aggroRemainingMs = 0; mob.ai.blockedMs = 0;
  if (mob.ordinaryAttack || mob.projectile) leaveMobOrdinaryOccupancy(plan, mob, { cancelled: true });
  if (mob.motion.kind === 'free') {
    if (plan.mobPursuit) {
      resetFlight(mob.motion,released);
      if (released) selectFlightGoal(plan,mob.motion,mobPlacement(plan,mob).roamingBounds);
    } else mob.motion.goalRemainingMs = 0;
  }
}
export function finishMobOrdinaryOccupancy(plan, mob) {
  if (!mob.ordinaryAttack) return false;
  const template = plan.templates.find(t => t.templateId === mob.templateId);
  const definition = template.ordinaryAttacks[mob.ordinaryAttack.actionIndex];
  if (mob.ordinaryAttack.ageMs < definition.bodyExitAgeMs) return false;
  leaveMobOrdinaryOccupancy(plan, mob); return true;
}
/** State acceptance only; DR-04 owns ready/travel/geometry admission and actual release. */
export function beginMobOrdinaryOccupancy(plan, mob, actionIndex, facing, areas, playerRect) {
  requireMob(hasOrdinaryCombat(plan), 'ordinary state requires a combat-enabled map');
  const template = plan.templates.find(t => t.templateId === mob.templateId);
  number(actionIndex, 0, template.ordinaryAttacks.length - 1, true); oneOf(facing, ['left', 'right']);
  const ai = mob.ai;
  requireMob(mob.combat.life === 'alive' && ai.target && ai.aggroRemainingMs > 0 && ai.cooldownRemainingMs === 0
    && mob.combat.pose === 'patrol' && mob.combat.reactionRemainingMs === 0 && !mob.combat.recoil
    && !mob.ordinaryAttack && !mob.projectile && !mob.motion.air && mob.action !== 'regen', 'ordinary occupancy is closed');
  requireMob(ai.nextAttackSerial < Number.MAX_SAFE_INTEGER, 'ordinary cast serial exhausted');
  validateMobTargetContext(ai.target);
  const definition=template.ordinaryAttacks[actionIndex];
  if (definition.sourceType === 3) {
    requireMob(Array.isArray(areas) && areas.length>0, 'ground attacks require locked areas');
    requireMob(!mob.combat.groundCooldownMs, 'ground attack still cooling down');
    mob.combat.groundCooldownMs = groundAreaCooldownMs;
  } else requireMob(areas === undefined, 'unexpected ground areas');
  // 005ce409 stores the mirrored, translated rectangle at cast start.
  // Player motion still matters at release, caster recoil does not.
  let rectOrigin, launch;
  if (plan.mobPursuit===2 && definition.sourceType===0) {
    const {worldX,worldY}=combatMobPosition(plan,mob);
    rectOrigin={worldX,worldY};
  }
  if (plan.mobPursuit===2 && definition.sourceType===2) {
    requireMob(playerRect,'projectile requires target frame at cast start');
    const priorFacing=combatMobFacing(template,mobPlacement(plan,mob),mob);
    launch=lockMobProjectile(combatMobPosition(plan,mob),facing,definition.geometry.sp,playerRect,priorFacing);
  }
  mob.ordinaryAttack = { ...(areas && {areas}), ...(rectOrigin && {rectOrigin}), ...(launch && {launch}),
    serial: ai.nextAttackSerial++, actionIndex, target: { ...ai.target }, facing,
    ageMs: 0, releaseResolved: false, effectResolved: false };
  ai.attackCursor = (actionIndex + 1) % template.ordinaryAttacks.length;
  mob.combat.pose = 'attack'; mob.action = definition.action; mob.actionElapsedMs = 0;
  if (mob.motion.kind === 'free') mob.motion.velocityX = mob.motion.velocityY = 0;
  return mob.ordinaryAttack;
}

// Movement and aggro only. Preserve life, hit count and existing stun/freeze timers.
export function applyMagnetControl(plan,mob,attempt,context,timing) {
  const clock = resolveSimulationTiming(timing);
  validateMobTargetContext(context);
  requireMob(mob?.combat.life==='alive' && mob.instanceId===attempt.targetInstanceId &&
    ['ground','free'].includes(mob.motion.kind),'invalid magnet receiver');
  const {x,y}=attempt;
  const pos=combatMobPosition(plan,mob,clock);
  finishMobSkill(plan,mob);
  if (mob.ordinaryAttack) leaveMobOrdinaryOccupancy(plan,mob);
  acquireTarget(plan,mob,context,clock);
  if (magnetPull(x,pos.worldX)) mob.combat.recoil={kind:'pull',x,y,stop:50};
  if (mob.motion.kind==='free') mob.motion.velocityX=mob.motion.velocityY=0;
}

// A timed removal clears the same occupancy as death, without a third hit,
// a death clip, recoil, landing or successor generation.
export function expireTimedMob(plan,mob) {
  endEngagement(plan,mob);
  delete mob.motion.air;
  if (mob.motion.kind==='free') mob.motion.velocityX=mob.motion.velocityY=0;
  Object.assign(mob.combat,{life:'retired',retirementReason:'timeout',pose:'none',recoil:null,reactionFacing:null});
  mob.action=null;
}

function endEngagement(plan,mob) {
  const c=mob.combat;
  delete c.nameRemainingMs;
  delete c.stunMs;
  delete c.stunSource;
  delete c.blindMs;
  delete c.freezeMs;
  if (c.recoil?.kind) c.recoil = null;
  if (mob.skill) {
    mob.skill.cast=null;
    if (mob.skill.selfBuffMs) mob.skill.selfBuffMs=0;
    if (mob.skill.immunityMs) mob.skill.immunityMs=0;
    delete mob.skill.buffs;
    delete mob.skill.mist;
  }
  c.reactionRemainingMs=0;
  delete mob.motion.jumped;
  if (plan.mobPursuit) {
    mob.ai.releasedSession=null;
    resetControl(mob.ai);
    if (mob.motion.kind==='free') resetFlight(mob.motion);
  }
  mob.ai.target=null;
  mob.ai.aggroRemainingMs=mob.ai.blockedMs=mob.ai.cooldownRemainingMs=0;
  delete c.groundCooldownMs;
  mob.ordinaryAttack=mob.projectile=null;
  mob.actionElapsedMs=0;
}

/** Apply only a committed player node/terminal reaction to the owner's PRIVATE candidate. */
export function applyMobCombatReaction(plan, mob, reaction, count, context, timing) {
  const clock = resolveSimulationTiming(timing);
  validateMobTargetContext(context);
  requireMob(hasOrdinaryCombat(plan) && mob?.combat.life === 'alive', 'reaction requires a living source on a combat-enabled map');
  record(reaction, ['eventId', 'targetInstanceId', 'action', 'restart', 'direction', 'recoil', 'terminal', 'clearTargetEffects'], ['stunMs','stunSource','motion','freezeMs','blindMs']);
  id(reaction.eventId); oneOf(reaction.restart, [true]); oneOf(reaction.terminal, [true, false]);
  oneOf(reaction.direction, [-1, 1]); oneOf(reaction.recoil, ['replace', 'preserve', 'clear']);
  oneOf(reaction.clearTargetEffects, [reaction.terminal]);
  requireMob(reaction.targetInstanceId === mob.instanceId && reaction.action === (reaction.terminal ? 'die1' : 'hit1'), 'reaction identity/action mismatch');
  const template = mapLookups(plan).templates.get(mob.templateId), c = mob.combat;
  const incomingFacing = reaction.direction === 1 ? 'left' : 'right';
  const terminalFacing = reaction.terminal && c.reactionRemainingMs > 0 ? c.reactionFacing : incomingFacing;
  c.skillHitCount = count;
  c.recoil = reaction.recoil === 'replace' ? { direction: reaction.direction, elapsedMs: 0 } : reaction.recoil === 'clear' ? null : c.recoil;
  if (mob.motion.kind === 'free') mob.motion.velocityX = mob.motion.velocityY = 0;
  if (reaction.motion) c.recoil = ['ground','free'].includes(mob.motion.kind) ? {...reaction.motion} : null;
  if (reaction.blindMs) {
    tickValue(reaction.blindMs,9000,clock.fixedStepMs);
    if (!template.diagnostics?.includes('boss-behavior-disabled')) c.blindMs=reaction.blindMs;
  }
  if (reaction.freezeMs) {
    tickValue(reaction.freezeMs,3000,clock.fixedStepMs);
    // A two-second phoenix pulse must not shorten a recent three-second Ice Arrow.
    applyFreeze(c,Math.max(c.freezeMs ?? 0,reaction.freezeMs),template.diagnostics?.includes('boss-behavior-disabled'),mob.templateId);
  }
  if (reaction.stunSource!==undefined)
    requireMob(reaction.stunSource===DAWN.shout && reaction.stunMs===DAWN_STUN_MS,'invalid shout stun');
  if (reaction.stunMs) {
    tickValue(reaction.stunMs,reaction.stunSource===DAWN.shout ? DAWN_STUN_MS : 4000,clock.fixedStepMs);
    if (reaction.stunSource) c.stunSource=reaction.stunSource;
    else delete c.stunSource;
    c.stunMs = reaction.stunMs;
    mob.ordinaryAttack = null;
    if (mob.skill) mob.skill.cast = null;
  }
  if (reaction.terminal) {
    endEngagement(plan,mob);
    c.life = 'dying'; c.pose = 'die'; c.reactionFacing = terminalFacing;
    mob.action = 'die1';
  } else {
    // GMS062 005c9e1f. Only 5121007 emits the punch motion.
    // Count, impulse, control and target renewal remain independent of pose.
    if (plan.mobPursuit !== 2 || !c.reactionRemainingMs || reaction.motion?.kind === 'punch') {
      c.reactionRemainingMs = duration(template.actions.hit1);
      c.reactionFacing = incomingFacing;
    }
    acquireTarget(plan,mob,context,clock);
    if (!mob.ordinaryAttack && !mob.skill?.cast) resumeMobBody(plan,mob);
  }
}

// Private schemas are read only by record/oneOf. Never cache a validation
// result: mutable drafts must still be checked on every pass.
const aiTimers = ['aggroRemainingMs', 'blockedMs', 'cooldownRemainingMs', 'attackCursor', 'nextAttackSerial'];
const activeAiFields = ['target', ...aiTimers];
const snapshotAiFields = ['targetSessionToken', ...aiTimers];
const pursuitFields = ['releasedSession','leaseWords'], flightFields = ['releasedSession'];
const fixedControlFields=[...pursuitFields,'controlTicks','controlPhaseMs'],groundControlFields=[...fixedControlFields,'heading'];
const combatFields = ['life', 'skillHitCount', 'pose', 'reactionFacing', 'recoil', 'reactionRemainingMs'];
const combatOptionalFields = ['stunMs', 'stunSource', 'freezeMs', 'blindMs', 'nameRemainingMs','retirementReason','groundCooldownMs'];
const unboundSkillFields = ['cooldownMs', 'nextSerial', 'ordinaryFirst', 'cast'];
const lifeStates = ['alive', 'dying', 'retired'];
const snapshotPoses = ['patrol', 'hit'];
const activePoses = [...snapshotPoses, 'attack'];
const skillPoses = [...activePoses, 'skill'];
const freeActions = ['fly'], groundActions = ['stand', 'move'], stationaryActions = ['stand'];

export function validateMobAiState(ai, template, { snapshot = false, pursuit = false } = {}) {
  const targetKey = snapshot ? 'targetSessionToken' : 'target';
  const flight=template.motionKind==='free';
  const ground=template.motionKind==='ground';
  const fields=flight ? flightFields : pursuit!==2 ? pursuitFields : ground ? groundControlFields : fixedControlFields;
  record(ai, snapshot ? snapshotAiFields : activeAiFields,pursuit ? fields : undefined);
  if (pursuit) {
    if (!flight) validateGoalWords(ai.leaseWords,pursuit===2 ? 2 : 1);
    if (pursuit===2 && !flight) {
      validateControlPhase(ai);
      number(ai.controlTicks,0,ground ? (ai[targetKey]===null ? 32 : 12) : (ai[targetKey]===null ? 0 : 13),true);
      if (ground) oneOf(ai.heading,[-1,0,1]);
    }
    if (ai.releasedSession!==null) {
      id(ai.releasedSession);
      requireMob(ai[targetKey]===null,'released pursuit still owns a target');
    }
  }
  tickValue(ai.aggroRemainingMs, pursuit ? 240000 : policy.aggroLeaseMs);
  tickValue(ai.blockedMs, (pursuit && flight) || (pursuit===2 && !ground) ? 0 : policy.blockedTimeoutMs);
  tickValue(ai.cooldownRemainingMs, policy.recoveryAfterBodyMs);
  number(ai.attackCursor, 0, Math.max(0, template.ordinaryAttacks.length - 1), true);
  number(ai.nextAttackSerial, 1, Number.MAX_SAFE_INTEGER, true);
  if (ai[targetKey] === null) requireMob(ai.aggroRemainingMs === 0 && ai.blockedMs === 0, 'targetless AI retains aggro');
  else { if (snapshot) id(ai.targetSessionToken); else validateMobTargetContext(ai.target); }
}

export function validateMobCombatState(plan, mob, template, placement, { snapshot = false, context, simulationTimeMs } = {}) {
  const c = mob.combat;
  record(c, combatFields, combatOptionalFields);
  if (c.groundCooldownMs !== undefined) {
    tickValue(c.groundCooldownMs,groundAreaCooldownMs);
    requireMob(c.groundCooldownMs>0 && c.life==='alive' && template.ordinaryAttacks?.some(a=>a.sourceType===3),
      'invalid ground attack cooldown');
  }
  if (c.nameRemainingMs !== undefined) {
    tickValue(c.nameRemainingMs,nameDurationMs);
    requireMob(template.displayName && c.nameRemainingMs > 0 && c.life === 'alive', 'invalid mob name lifetime');
  }
  validateMobAiState(mob.ai, template, { snapshot, pursuit:plan.mobPursuit });
  oneOf(c.life, lifeStates); number(c.skillHitCount, 0, 3, true);
  const expired = !mob.summon && template.removeAfterMs <= simulationTimeMs;
  if (Object.hasOwn(c,'retirementReason')) {
    requireMob(c.retirementReason==='timeout' && expired && c.life==='retired' && c.skillHitCount<3,
      'invalid timed retirement');
  } else {
    requireMob(c.life === 'alive' ? !expired && c.skillHitCount < 3 : c.skillHitCount === 3, 'inconsistent life/count');
  }
  number(c.reactionRemainingMs, 0, duration(template.actions.hit1), true);
  if (c.blindMs !== undefined) {
    tickValue(c.blindMs,9000);
    requireMob(c.blindMs > 0 && c.life === 'alive','invalid blind');
  }
  if (c.freezeMs !== undefined) {
    tickValue(c.freezeMs,3000);
    requireMob(c.freezeMs > 0 && c.life === 'alive','invalid freeze');
  }
  if (c.stunSource!==undefined) requireMob(c.stunSource===DAWN.shout && c.stunMs>0,'invalid shout source');
  if (c.stunMs !== undefined) {
    tickValue(c.stunMs,c.stunSource===DAWN.shout ? DAWN_STUN_MS : 4000);
    requireMob(c.stunMs > 0 && c.life === 'alive' && c.pose === 'hit','invalid stun occupancy');
  }
  if (c.recoil?.kind === 'pull') {
    record(c.recoil,['kind','x','y','stop']);
    point({worldX:c.recoil.x,worldY:c.recoil.y});
    number(c.recoil.stop,45,2000000);
  } else if (c.recoil?.kind === 'push') {
    record(c.recoil,['kind','dx']); number(c.recoil.dx,-450,450);
  } else if (c.recoil?.kind === 'punch') {
    record(c.recoil,['kind','dx']); number(c.recoil.dx,-27,27,true);
  } else if (c.recoil !== null) { record(c.recoil, ['direction', 'elapsedMs']); oneOf(c.recoil.direction, [-1, 1]); tickValue(c.recoil.elapsedMs, 320); }
  number(mob.actionElapsedMs, 0, Number.MAX_SAFE_INTEGER, true);
  if (snapshot) requireMob(c.pose !== 'attack', 'snapshot retains ordinary occupancy');
  else {
    requireMob(mob.ordinaryAttack === null || c.life === 'alive', 'dead source retains ordinary attack');
    requireMob(mob.projectile === null || c.life === 'alive', 'dead source retains projectile');
    if (mob.ai.target && context !== undefined) requireMob(sameMobTargetContext(mob.ai.target, context), 'foreign active target context');
  }
  if (plan.formatVersion === 5 && template.skillBindings.length === 0) {
    // No binding can own a clock, rotation, preference or occupied body.
    record(mob.skill, unboundSkillFields);
    tickValue(mob.skill.cooldownMs,0);
    number(mob.skill.nextSerial,1,1,true);
    requireMob(mob.skill.ordinaryFirst === false, 'unbound source retains skill preference');
    requireMob(mob.skill.cast === null && c.pose !== 'skill', 'skill occupancy/pose mismatch');
  } else if (plan.formatVersion===5) {
    const binding=admittedSkillBinding(template,mob.skill.cast?.bindingIndex);
    const bindings=template.skillBindings;
    const hasSelfBuff = bindings.length===1 && binding.family==='selfBuff';
    const hasImmunityClock = bindings.some(isImmunity) && Object.hasOwn(mob.skill,'immunityMs');
    record(mob.skill,['cooldownMs','nextSerial','ordinaryFirst','cast',...(hasImmunityClock ? ['immunityMs'] : []),
      ...(hasSelfBuff && Object.hasOwn(mob.skill,'selfBuffMs') ? ['selfBuffMs'] : [])],
      [...(bindings.length>1 ? ['cursor','extraCooldowns',...(bindings.some(isImmunity) ? ['immunityIndex','immunitySerial'] : [])] : []), ...(bindings.some(b=>b.family==='mist') && !snapshot ? ['mist'] : []),
        ...(!snapshot && bindings.length>1 && bindings.some(b=>['areaBuff','selfBuff'].includes(b.family)) ? ['buffs'] : [])]);
    if (mob.skill.buffs) {
      const seen=new Set();
      requireMob(Array.isArray(mob.skill.buffs) && c.life==='alive','invalid buff owner');
      for (const buff of mob.skill.buffs) {
        record(buff,['index','serial','remainingMs','targets']);
        number(buff.index,0,bindings.length-1,true);
        const b=bindings[buff.index];
        requireMob(!seen.has(buff.index) && ['areaBuff','selfBuff'].includes(b.family),'invalid buff slot');
        seen.add(buff.index);
        number(buff.serial,1,mob.skill.nextSerial-1,true);
        tickValue(buff.remainingMs,b.durationMs);
        requireMob(Array.isArray(buff.targets) && buff.targets.length<=128 &&
          new Set(buff.targets).size===buff.targets.length && buff.targets.every(id=>typeof id==='string'),'invalid buff targets');
      }
    }
    requireMob((mob.skill.cursor!==undefined)===(mob.skill.extraCooldowns!==undefined),'incomplete skill rotation');
    requireMob((mob.skill.immunityIndex!==undefined)===(mob.skill.immunitySerial!==undefined),'incomplete immunity source');
    if (mob.skill.immunityIndex!==undefined) {
      number(mob.skill.immunityIndex,0,bindings.length-1,true);
      requireMob(isImmunity(bindings[mob.skill.immunityIndex]),'invalid immunity binding');
      number(mob.skill.immunitySerial,1,mob.skill.nextSerial-1,true);
    }
    if (mob.skill.cursor!==undefined) {
      number(mob.skill.cursor,0,bindings.length-1,true);
      requireMob(mob.skill.extraCooldowns?.length===bindings.length-1,'invalid skill cooldowns');
      mob.skill.extraCooldowns.forEach((ms,i)=>tickValue(ms,bindings[i+1].cooldownMs));
    }
    if (hasSelfBuff && Object.hasOwn(mob.skill,'selfBuffMs')) {
      tickValue(mob.skill.selfBuffMs, c.life === 'alive' ? binding.sourceFields.time*1000 : 0);
      requireMob(!mob.skill.selfBuffMs || (mob.skill.nextSerial>1 &&
        mob.skill.cooldownMs-mob.skill.selfBuffMs===binding.cooldownMs-binding.releaseAgeMs-binding.sourceFields.time*1000),
        'self buff requires a released cast');
    }
    if (hasImmunityClock) {
      // Both shields on 8140600 share skill1. A later, mutually excluded
      // cast can move the rotation while the original shield still owns the icon.
      const {immunityMs,immunityIndex,immunitySerial,cursor,nextSerial}=mob.skill;
      const shield=admittedSkillBinding(template,immunityIndex);
      requireMob(isImmunity(shield),'invalid immunity source');
      const durationMs=shield.sourceFields.time*1000;
      tickValue(immunityMs,c.life==='alive' ? durationMs : 0);
      if (immunityMs) {
        const cooldown=immunityIndex ? mob.skill.extraCooldowns?.[immunityIndex-1] : mob.skill.cooldownMs;
        requireMob(nextSerial>1 && cooldown===shield.cooldownMs-shield.releaseAgeMs-durationMs+immunityMs,
          'immunity requires its released skill clock');
        if (bindings.length>1) {
          requireMob(immunityIndex!==undefined && cursor!==undefined,'missing immunity slot');
          // Each of these two cooldowns outlasts the shield, so only the
          // other slot can have been accepted since the active cast.
          if (bindings.length===2 && bindings.every(b=>isImmunity(b) && b.cooldownMs>durationMs+shield.releaseAgeMs))
            requireMob(immunitySerial===nextSerial-(cursor===immunityIndex ? 2 : 1),'invalid immunity serial');
        }
      }
    }
    tickValue(mob.skill.cooldownMs,bindings[0]?.cooldownMs ?? 0);
    number(mob.skill.nextSerial,1,binding ? Number.MAX_SAFE_INTEGER : 1,true);oneOf(mob.skill.ordinaryFirst,[true,false]);
    const mist=mob.skill.mist;
    if (mist) {
      const b=bindings[mist.index];
      requireMob(b?.family==='mist' && c.life==='alive','invalid mist owner');
      tickValue(mist.remainingMs,b.sourceFields.time*1000);number(mist.serial,1,mob.skill.nextSerial-1,true);
      oneOf(mist.inside,[true,false]);
    }
    const cast=mob.skill.cast;
    requireMob(binding || !mob.skill.ordinaryFirst,'unbound source retains skill preference');
    requireMob((cast!==null)===(c.pose==='skill'),'skill occupancy/pose mismatch');
    if(cast){
      requireMob(c.life==='alive' && binding && !snapshot && !mob.ordinaryAttack && !mob.projectile && sameMobTargetContext(cast.target,mob.ai.target),'invalid skill occupancy');
      record(cast,['serial','ageMs','facing','target'],bindings.length>1 ? ['bindingIndex'] : []);oneOf(cast.facing,['left','right']);
      number(cast.serial,1,mob.skill.nextSerial-1,true);tickValue(cast.ageMs,binding.bodyExitAgeMs);
      requireMob(mob.action===binding.action && mob.actionElapsedMs===Math.min(cast.ageMs,binding.bodyDurationMs-1),'invalid skill phase');
    }
  }
  if (c.life !== 'alive') {
    requireMob((snapshot ? mob.ai.targetSessionToken : mob.ai.target) === null && mob.ai.cooldownRemainingMs === 0
      && c.reactionRemainingMs === 0, 'dead AI/reaction must be empty');
    requireMob(c.pose === (c.life === 'dying' ? 'die' : 'none'), 'dead pose mismatch');
    if (c.life === 'retired') requireMob(mob.action === null && mob.actionElapsedMs === 0 && c.recoil === null && c.reactionFacing === null, 'retired source retains state');
    else { requireMob(mob.action === 'die1', 'dying action mismatch'); oneOf(c.reactionFacing, ['left', 'right']); }
  } else {
    oneOf(c.pose, snapshot ? snapshotPoses : template.skillBindings?.length ? skillPoses : activePoses);
    if (c.reactionRemainingMs > 0) oneOf(c.reactionFacing, ['left', 'right']);
    else requireMob(c.reactionFacing === null, 'expired reaction facing');
    if (c.pose === 'hit') requireMob(c.reactionRemainingMs > 0 && mob.action === 'hit1'
      && mob.actionElapsedMs === duration(template.actions.hit1) - c.reactionRemainingMs, 'hit phase/reaction mismatch');
    if (c.pose === 'patrol') {
      requireMob(c.reactionRemainingMs === 0, 'patrol retains hit timer');
      const engaged = snapshot ? mob.ai.targetSessionToken !== null : mob.ai.target !== null;
      if (mob.motion.air) {
        requireMob(placement.kind === 'ground' && mob.action === 'jump' && template.actions.jump, 'invalid Mob jump');
      } else if (mob.action === 'regen') {
        requireMob(template.actions.regen && !engaged && !c.recoil && !c.skillHitCount, 'invalid Mob emergence');
      } else if (mob.action === 'chase') {
        requireMob(placement.kind === 'ground' && engaged && template.actions.chase, 'invalid Mob chase');
      } else oneOf(mob.action, placement.kind === 'free' ? freeActions : placement.kind === 'ground' ? groundActions : stationaryActions);
    }
  }
  if (!snapshot) {
    const a = mob.ordinaryAttack;
    requireMob((c.pose === 'attack') === (a !== null), 'ordinary occupancy/pose mismatch');
    if (a) {
      record(a, ['serial', 'actionIndex', 'target', 'facing', 'ageMs', 'releaseResolved', 'effectResolved'], ['areas','launch','rectOrigin']);
      number(a.serial, 1, mob.ai.nextAttackSerial - 1, true); number(a.actionIndex, 0, template.ordinaryAttacks.length - 1, true);
      validateMobTargetContext(a.target); requireMob(sameMobTargetContext(a.target, mob.ai.target), 'ordinary target mismatch');
      oneOf(a.facing, ['left', 'right']); oneOf(a.releaseResolved, [true, false]); oneOf(a.effectResolved, [true, false]);
      const definition = template.ordinaryAttacks[a.actionIndex]; tickValue(a.ageMs, definition.bodyExitAgeMs);
      if (plan.mobPursuit === 2 && definition.sourceType === 0) point(a.rectOrigin);
      else requireMob(!Object.hasOwn(a,'rectOrigin'),'unexpected locked rectangle');
      if (plan.mobPursuit === 2 && definition.sourceType === 2) {
        record(a.launch,['origin','direction']);
        point(a.launch.origin);
        const {direction} = a.launch;
        record(direction,['x','y']); number(direction.x,-1,1); number(direction.y,-1,1);
        requireMob((a.facing === 'left' ? -direction.x : direction.x) > 0 &&
          Math.abs(Math.hypot(direction.x,direction.y)-1) < 1e-9,'invalid locked projectile direction');
      } else requireMob(!Object.hasOwn(a,'launch'),'unexpected locked projectile');
      if (definition.sourceType === 3) {
        requireMob(Array.isArray(a.areas) && a.areas.length > 0 && a.areas.length <= definition.geometry.attackCount, 'invalid ground attack');
        for (const area of a.areas) point(area);
      } else requireMob(!Object.hasOwn(a,'areas'), 'unexpected ground attack');
      requireMob(mob.action === definition.action && mob.actionElapsedMs === Math.min(a.ageMs, definition.bodyDurationMs - 1), 'ordinary body phase mismatch');
      requireMob(!a.releaseResolved || a.ageMs >= definition.releaseAgeMs, 'ordinary release resolved early');
      requireMob(!a.effectResolved || (definition.effectStartAgeMs !== null && a.ageMs >= definition.effectStartAgeMs), 'ordinary effect resolved early');
    }
    const p = mob.projectile;
    if (p) {
      record(p, ['castSerial', 'target', 'origin', 'previousPosition', 'position', 'direction', 'speed', 'distanceRemaining', 'ageMs', 'maxAgeMs', 'facing']);
      number(p.castSerial, 1, mob.ai.nextAttackSerial - 1, true); validateMobTargetContext(p.target);
      requireMob(sameMobTargetContext(p.target, mob.ai.target), 'projectile target mismatch');
      oneOf(p.facing, ['left', 'right']); [p.origin, p.previousPosition, p.position].forEach(point);
      record(p.direction, ['x', 'y']); number(p.direction.x, -1, 1); number(p.direction.y, -1, 1);
      requireMob(Math.abs(Math.hypot(p.direction.x, p.direction.y) - 1) < 1e-9, 'projectile direction must be unit length');
      const definitions = template.ordinaryAttacks.filter(a => a.projectile && a.projectile.speed === p.speed && a.projectile.maxAge === p.maxAgeMs);
      requireMob(definitions.length > 0, 'unadopted projectile'); tickValue(p.ageMs, p.maxAgeMs - 1);
      const def = definitions.find(a => p.distanceRemaining >= 0 && p.distanceRemaining <= a.projectile.maxDistance);
      requireMob(def, 'projectile distance outside source range');
      const radius = def.projectile.maxDistance, travel = radius - p.distanceRemaining;
      requireMob(Math.abs(travel - Math.min(p.speed * p.ageMs / 1000, radius)) < 1e-7, 'projectile age/distance mismatch');
      const position = projectilePosition(plan,p,radius,travel);
      const previous = projectilePosition(plan,p,radius,Math.min(p.speed * Math.max(0,p.ageMs-policy.tickMs)/1000,radius));
      for (const key of ['worldX', 'worldY']) {
        requireMob(Math.abs(p.position[key] - position[key]) < 1e-7, 'projectile position mismatch');
        requireMob(Math.abs(p.previousPosition[key] - previous[key]) < 1e-7, 'projectile previous position mismatch');
      }
      if (a) requireMob(p.castSerial === a.serial && p.facing === a.facing, 'projectile belongs to another active cast');
    }
  }
  if (c.life !== 'retired') {
    const action = template.actions[mob.action]; requireMob(action, 'unknown combat action');
    requireMob(action.playback.mode !== 'freeze-first' || mob.actionElapsedMs === 0, 'frozen phase must be zero');
    requireMob(action.playback.mode !== 'once' || mob.actionElapsedMs < duration(action), 'once phase outside duration');
  }
}

/** Admission reach only. DR-04 reuses this geometry when it implements release/settlement. */
export function mobSkillGeometryReaches(binding,source,facing,playerRect) {
  if (isImmunity(binding) || binding.family==='selfBuff' || binding.family==='summon') return true; // Self-targeted on an existing positive aggro lease.
  const {lt,rb}=binding.geometry ?? binding.sourceFields;
  const local={left:lt[0],top:lt[1],right:rb[0],bottom:rb[1]};
  return playerRect!==null && contactRectsIntersect(contactWorldRect(local,facing,source),playerRect);
}
export function projectilePosition(plan,ball,radius,travel) {
  if (plan.mobPursuit === 2)
    return mobProjectilePosition(ball.origin,mobProjectileVector(ball,radius),travel/radius);
  return mobProjectilePosition(ball.origin,ball.direction,travel);
}

export function mobOrdinaryGeometryReaches(definition, source, facing, playerWorldRect, directed = false) {
  if (playerWorldRect === null) return false;
  const g = definition.geometry;
  if (g.kind === 'ground-areas') {
    const width = g.rb[0] - g.lt[0];
    // 005cb531 tests the entire grid before looking for support. The ±100
    // search applies to footholds at the selected centers, not to the target.
    return contactRectsIntersect(contactWorldRect({
      left:width*g.start,right:width*(g.start+g.areaCount),top:g.lt[1],bottom:g.rb[1]
    },facing,source),playerWorldRect);
  }
  if (g.kind === 'rectangle') return contactRectsIntersect(contactWorldRect({ left: g.lt[0], top: g.lt[1], right: g.rb[0], bottom: g.rb[1] }, facing, source), playerWorldRect);
  if (directed) return mobAttackReaches(definition.sourceType,source,facing,g.sp,g.radius,playerWorldRect);
  const x = source.worldX + g.sp[0] * (facing === 'right' ? -1 : 1), y = source.worldY + g.sp[1];
  const dx = x - Math.max(playerWorldRect.left, Math.min(playerWorldRect.right, x));
  const dy = y - Math.max(playerWorldRect.top, Math.min(playerWorldRect.bottom, y));
  return dx * dx + dy * dy < g.radius * g.radius;
}
// 005cb531 reads 005c5474 before visiting the candidates. A turn belongs
// to one candidate, not to the whole template. WT keeps noFlip's logical
// targeting independent of the locked body artwork.
export function ordinaryStartHeading(plan,template,placement,mob,toward) {
  return plan.mobPursuit===2 && template.mirroring!=='fixed'
    ? combatMobFacing(template,placement,mob) : toward;
}

export function ordinaryAttackFacing(definition,source,heading,rect,directed) {
  if (mobOrdinaryGeometryReaches(definition,source,heading,rect,directed)) return heading;
  // Type 3 checks and draws only the grid of the current heading.
  if (!directed || definition.sourceType===3) return null;
  const other=heading==='left'?'right':'left';
  return mobOrdinaryGeometryReaches(definition,source,other,rect,true) ? other : null;
}

// Contact geometry and rendering must sample the same frame. A frozen WZ
// action has no frame delays, so it never enters the timed playback loop.
export function mobActionTiming(action, elapsedMs) {
  if (action.playback.mode === 'freeze-first') return {frameIndex:0, elapsedMs:0};
  const total = duration(action);
  let phase = action.playback.mode === 'once' ? elapsedMs : elapsedMs % total;
  requireMob(phase >= 0 && phase < total, 'action frame outside duration');
  for (const [frameIndex, frame] of action.frames.entries()) {
    if (phase < frame.durationMs) return {frameIndex, elapsedMs};
    phase -= frame.durationMs;
  }
  throw new RangeError('Unresolved mob action frame');
}

function contactReach(template, placement, mob, source, playerWorldRect) {
  if (!template.contact.eligible || playerWorldRect === null) return false;
  const {frameIndex:index} = mobActionTiming(template.actions[mob.action], mob.actionElapsedMs);
  const frame = template.contact.actions[mob.action][index], facing = combatMobFacing(template, placement, mob);
  return frame.contactRects.some(({ index: ignored, ...r }) => contactRectsIntersect(playerWorldRect, contactWorldRect(r, facing, source)))
    || contactRectsIntersect(playerWorldRect, shrinkMobContactRect(contactWorldRect(frame.mainRect, facing, source)));
}
function pursuit(plan, mob, placement, player, timing) {
  const m = mob.motion, template = plan.templates.find(t => t.templateId === mob.templateId);
  if (m.kind === 'ground') {
    const route = mapLookups(plan).routes.get(m.routeId);
    const x = Math.max(route.segments[0].left, Math.min(route.segments.at(-1).right, player.worldX));
    const part = route.segments.find(part => x >= part.left && x <= part.right);
    const goalDistancePx = part.startDistancePx + x - part.left;
    const jump = plan.mobPursuit===2 ? chaseControl(plan,mob,player,template,timing)
      : template.actions.jump ? pursuitJump(plan, mob, player, timing) : undefined;
    return { kind: 'ground', goalDistancePx, ...(jump !== undefined && {jump}),
      canApproach: jump !== undefined || !!m.air || (mobSpeed(plan, template) > 0 && Math.abs(goalDistancePx - m.distancePx) > policy.chaseStopDistancePx) };
  }
  if (m.kind === 'free') {
    if (plan.mobPursuit) {
      if (mob.combat.pose==='patrol' && !mob.combat.recoil && !mob.combat.freezeMs &&
          !selectFlightGoal(plan,m,placement.roamingBounds,player)) return null;
      return {kind:'free',goalX:m.goalX,goalY:m.goalY,canApproach:mobSpeed(plan,template)>0};
    }
    const b = placement.roamingBounds, goalX = Math.max(b.left, Math.min(b.right, player.worldX)), goalY = Math.max(b.top, Math.min(b.bottom, player.worldY));
    return { kind: 'free', goalX, goalY, canApproach: mobSpeed(plan, template) > 0 && Math.hypot(goalX - m.worldX, goalY - m.worldY) > policy.chaseStopDistancePx };
  }
  return { kind: 'stationary', canApproach: false };
}
export function validateMobCombatDecisionInput(input) {
  record(input, ['context', 'player', 'protectionActive']); oneOf(input.protectionActive, [true, false]);
  if (input.context !== null) validateMobTargetContext(input.context);
  if (input.player !== null) {
    record(input.player, ['worldX', 'worldY', 'facing', 'mainRect'],['supportId']);
    if (input.player.supportId!=null) number(input.player.supportId,0,Number.MAX_SAFE_INTEGER,true);
    point({ worldX: input.player.worldX, worldY: input.player.worldY }); oneOf(input.player.facing, ['left', 'right']);
    if (input.player.mainRect !== null) validateContactRect(input.player.mainRect);
  }
  requireMob(!input.context || input.player, 'live target context requires player facts');
}
/** Phase 3: call once after the committed player nodes; it never integrates motion. */
const decisionClocks = new WeakMap();
export function decideMobCombat(runtime, input, allowAcquisition = true, timing) {
  const clock = resolveSimulationTiming(timing);
  validateMobCombatDecisionInput(input); requireMob(hasOrdinaryCombat(runtime.plan), 'combat decisions require a combat-enabled map');
  tickValue(runtime.simulationTimeMs, Number.MAX_SAFE_INTEGER, clock.fixedStepMs);
  requireMob(decisionClocks.get(runtime) !== runtime.simulationTimeMs, 'combat decision already taken for this tick');
  runtime.combatContext = input.context ? { ...input.context } : null;
  const plan = runtime.plan, intents = [], reasons = [];
  for (const mob of runtime.mobs) {
    const ai = mob.ai;
    if (mob.combat.life !== 'alive' || mob.action === 'regen') continue;
    const acquiring = !ai.target;
    if (acquiring && (!plan.ordinaryPolicy.firstAttackEnabled || !allowAcquisition || !input.context ||
        !input.player?.mainRect || input.protectionActive || mob.combat.pose !== 'patrol' || mob.combat.freezeMs ||
        mob.combat.recoil || ai.cooldownRemainingMs)) continue;
    const template = mapLookups(plan).templates.get(mob.templateId);
    if (acquiring && !template.firstAttack) continue;
    const placement = mobPlacement(plan,mob), source = combatMobPosition(plan, mob, clock);
    const reason = !acquiring && !sameMobTargetContext(ai.target, input.context) ? 'target-context'
      : !acquiring && ai.aggroRemainingMs === 0 ? 'lease-expired'
      : outsidePursuit(plan,mob,source,input.player) ? 'distance' : null;
    if (reason) {
      if (!acquiring) { disengageMobCombat(plan, mob,reason==='lease-expired'); reasons.push({ instanceId: mob.instanceId, reason }); }
      else if (plan.mobPursuit) ai.releasedSession=null;
      continue;
    }
    const playerRect = contactWorldRect(input.player.mainRect, input.player.facing, input.player);
    const facing = input.player.worldX < source.worldX ? 'left' : input.player.worldX > source.worldX ? 'right'
      : mob.motion.kind === 'free' ? mob.motion.facing : placement.facing;
    const fixed=plan.mobPursuit===2 && mob.motion.kind==='stationary';
    const heading=ordinaryStartHeading(plan,template,placement,mob,facing);
    const ordinaryReach=template.ordinaryAttacks.some(a=>ordinaryAttackFacing(a,source,heading,playerRect,plan.mobPursuit===2));
    if (acquiring) {
      // Proximity admits a target for pursuit, never a hit, cast or projectile.
      if (!ordinaryReach && !inProactiveRange(plan.ordinaryPolicy.proactiveRange, source, input.player)) {
        if (plan.mobPursuit) ai.releasedSession=null;
        continue;
      }
      // A fresh hit can always re-engage. Proximity alone must leave its
      // acquisition zone first. A previously unreachable ground/fixed target
      // entering the real attack geometry can be engaged again in place.
      if (ai.releasedSession===input.context.playerSessionToken &&
          (mob.motion.kind==='free' || !ordinaryReach)) continue;
      acquireTarget(plan,mob,input.context,clock);
    }
    const bindings = template.skillBindings ?? [];
    const reachable = ordinaryReach
      || bindings.some(b=>mobSkillGeometryReaches(b,source,facing,playerRect))
      || contactReach(template, placement, mob, source, playerRect);
    const intent = pursuit(plan, mob, placement, input.player, clock);
    if (!intent) {
      disengageMobCombat(plan,mob,true);
      reasons.push({instanceId:mob.instanceId,reason:'flight-visits'});
      continue;
    }
    const paused = ai.cooldownRemainingMs > 0 || input.protectionActive || playerRect === null
      || mob.combat.pose !== 'patrol' || !!mob.combat.recoil;
    if (fixed && !acquiring && !paused && !mob.combat.freezeMs && !mob.projectile && advanceControl(ai,clock.fixedStepMs)) {
      if (ai.controlTicks>0) ai.controlTicks--;
      else {
        ai.controlTicks=Math.floor((800+drawControl(ai,400))/CONTROL_MS);
        // 062 7f8025 tests both directions if the template has attacks.
        const attacks=template.ordinaryAttacks.length>0;
        if (attacks ? !ordinaryReach : outsideFixedBounds(source,input.player)) {
          disengageMobCombat(plan,mob,true);
          reasons.push({instanceId:mob.instanceId,reason:attacks ? 'fixed-geometry' : 'distance'});
          continue;
        }
      }
    }
    if (reachable || fixed || (plan.mobPursuit && mob.motion.kind==='free')) ai.blockedMs = 0;
    else if (!paused) ai.blockedMs = intent.canApproach ? 0 : Math.min(policy.blockedTimeoutMs, ai.blockedMs + clock.fixedStepMs);
    if (ai.blockedMs === policy.blockedTimeoutMs) { disengageMobCombat(plan, mob,true); reasons.push({ instanceId: mob.instanceId, reason: 'blocked' }); continue; }
    if (mob.combat.pose === 'patrol' && !mob.combat.recoil) intents.push({ instanceId: mob.instanceId, target: { ...ai.target }, ...intent });
  }
  decisionClocks.set(runtime, runtime.simulationTimeMs); return freezeDeep({ intents, disengaged: reasons });
}

// Blind follows the mob instance, independently of its current pose.
export const blindSources = runtime => (runtime?.mobs ?? [])
  .filter(m=>m.combat.blindMs>0).map(m=>m.instanceId);
