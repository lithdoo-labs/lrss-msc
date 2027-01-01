import {magnetPull} from '../../../../../../src/simulation/skills/paladin.mjs';
import {DAWN,DAWN_STUN_MS} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
import {applyFreeze} from '../../../../../../src/simulation/skills/freeze.mjs';
import {resolveSimulationTiming} from '../../../../../../src/simulation/timing/simulation-timing.mjs';
import { actionDuration } from "../../../../../../src/simulation/execution/action-state.mjs";
import { contactWorldRect } from '../contact/contact-geometry.mjs';
import { mobPlacement } from "./mob-placement.mjs";
/** Combat state, body occupancy and pursuit decisions for active monsters. */
import { admittedSkillBinding, isImmunity, hasOrdinaryCombat } from './mob-skill-content.mjs';
import { number, oneOf, record, requireMob, id, freezeDeep, isDeeplyFrozen } from './mob-contract.mjs';
import { MOB_ORDINARY_POLICY as policy } from './mob-ordinary-attack-policy.mjs';
import { groundPosition, mapLookups, mobSpeed } from '../../map/map-simulation-plan.mjs';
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

export const createMobAiState = () => ({ target: null, aggroRemainingMs: 0, blockedMs: 0, cooldownRemainingMs: 0,
  attackCursor: 0, nextAttackSerial: policy.initialAttackSerial });
export function combatMobPosition(plan, mob) {
  const p = mobPlacement(plan,mob);
  requireMob(p, 'unknown combat placement');
  if (mob.motion.kind === 'ground') return groundPosition(plan, mapLookups(plan).routes.get(mob.motion.routeId), mob.motion.distancePx);
  return mob.motion.kind === 'free' ? { worldX: mob.motion.worldX, worldY: mob.motion.worldY }
    : { worldX: p.worldX + mob.motion.offsetX, worldY: p.worldY };
}
export function combatMobFacing(template, placement, mob) {
  if (template.mirroring === 'fixed') return 'left';
  return mob.skill?.cast?.facing ?? mob.ordinaryAttack?.facing ?? mob.combat.reactionFacing ?? (mob.motion.kind === 'free' ? mob.motion.facing
    : mob.motion.kind === 'ground' ? (mob.motion.direction < 0 ? 'left' : 'right') : placement.facing);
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
export function disengageMobCombat(plan, mob) {
  finishMobSkill(plan,mob);
  mob.ai.target = null; mob.ai.aggroRemainingMs = 0; mob.ai.blockedMs = 0;
  if (mob.ordinaryAttack || mob.projectile) leaveMobOrdinaryOccupancy(plan, mob, { cancelled: true });
  if (mob.motion.kind === 'free') mob.motion.goalRemainingMs = 0;
}
export function finishMobOrdinaryOccupancy(plan, mob) {
  if (!mob.ordinaryAttack) return false;
  const template = plan.templates.find(t => t.templateId === mob.templateId);
  const definition = template.ordinaryAttacks[mob.ordinaryAttack.actionIndex];
  if (mob.ordinaryAttack.ageMs < definition.bodyExitAgeMs) return false;
  leaveMobOrdinaryOccupancy(plan, mob); return true;
}
/** State acceptance only; DR-04 owns ready/travel/geometry admission and actual release. */
export function beginMobOrdinaryOccupancy(plan, mob, actionIndex, facing, areas) {
  requireMob(hasOrdinaryCombat(plan), 'ordinary state requires a combat-enabled map');
  const template = plan.templates.find(t => t.templateId === mob.templateId);
  number(actionIndex, 0, template.ordinaryAttacks.length - 1, true); oneOf(facing, ['left', 'right']);
  const ai = mob.ai;
  requireMob(mob.combat.life === 'alive' && ai.target && ai.aggroRemainingMs > 0 && ai.cooldownRemainingMs === 0
    && mob.combat.pose === 'patrol' && mob.combat.reactionRemainingMs === 0 && !mob.combat.recoil
    && !mob.ordinaryAttack && !mob.projectile, 'ordinary occupancy is closed');
  requireMob(ai.nextAttackSerial < Number.MAX_SAFE_INTEGER, 'ordinary cast serial exhausted');
  validateMobTargetContext(ai.target);
  if (template.ordinaryAttacks[actionIndex].sourceType === 3) {
    requireMob(Array.isArray(areas) && areas.length>0, 'ground attacks require locked areas');
  } else requireMob(areas === undefined, 'unexpected ground areas');
  mob.ordinaryAttack = { ...(areas && {areas}), serial: ai.nextAttackSerial++, actionIndex, target: { ...ai.target }, facing,
    ageMs: 0, releaseResolved: false, effectResolved: false };
  ai.attackCursor = (actionIndex + 1) % template.ordinaryAttacks.length;
  mob.combat.pose = 'attack'; mob.action = template.ordinaryAttacks[actionIndex].action; mob.actionElapsedMs = 0;
  if (mob.motion.kind === 'free') mob.motion.velocityX = mob.motion.velocityY = 0;
  return mob.ordinaryAttack;
}

// Movement and aggro only. Preserve life, hit count and existing stun/freeze timers.
export function applyMagnetControl(plan,mob,attempt,context,timing) {
  resolveSimulationTiming(timing);
  validateMobTargetContext(context);
  requireMob(mob?.combat.life==='alive' && mob.instanceId===attempt.targetInstanceId &&
    ['ground','free'].includes(mob.motion.kind),'invalid magnet receiver');
  const {x,y}=attempt;
  const pos=combatMobPosition(plan,mob);
  finishMobSkill(plan,mob);
  if (mob.ordinaryAttack) leaveMobOrdinaryOccupancy(plan,mob);
  mob.ai.target={...context};
  mob.ai.aggroRemainingMs=policy.aggroLeaseMs;
  mob.ai.blockedMs=0;
  if (magnetPull(x,pos.worldX)) mob.combat.recoil={kind:'pull',x,y,stop:50};
  if (mob.motion.kind==='free') mob.motion.velocityX=mob.motion.velocityY=0;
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
    delete c.stunMs;
    delete c.stunSource;
    delete c.blindMs;
    delete c.freezeMs;
    if (c.recoil?.kind) c.recoil = null;
    if(mob.skill)mob.skill.cast=null;
    if (mob.skill?.selfBuffMs) mob.skill.selfBuffMs=0;
    if (mob.skill?.buffs) delete mob.skill.buffs;
    if (mob.skill?.immunityMs) mob.skill.immunityMs=0;
    if (mob.skill?.mist) delete mob.skill.mist;
    c.life = 'dying'; c.pose = 'die'; c.reactionRemainingMs = 0; c.reactionFacing = terminalFacing;
    mob.ai.target = null; mob.ai.aggroRemainingMs = mob.ai.blockedMs = mob.ai.cooldownRemainingMs = 0;
    mob.ordinaryAttack = mob.projectile = null; mob.action = 'die1'; mob.actionElapsedMs = 0;
  } else {
    c.life = 'alive'; c.reactionRemainingMs = duration(template.actions.hit1); c.reactionFacing = incomingFacing;
    mob.ai.target = { ...context }; mob.ai.aggroRemainingMs = policy.aggroLeaseMs; mob.ai.blockedMs = 0;
    if (!mob.ordinaryAttack && !mob.skill?.cast) { c.pose = 'hit'; mob.action = 'hit1'; mob.actionElapsedMs = 0; }
  }
}

// Private schemas are read only by record/oneOf. Never cache a validation
// result: mutable drafts must still be checked on every pass.
const aiTimers = ['aggroRemainingMs', 'blockedMs', 'cooldownRemainingMs', 'attackCursor', 'nextAttackSerial'];
const activeAiFields = ['target', ...aiTimers];
const snapshotAiFields = ['targetSessionToken', ...aiTimers];
const combatFields = ['life', 'skillHitCount', 'pose', 'reactionFacing', 'recoil', 'reactionRemainingMs'];
const combatOptionalFields = ['stunMs', 'stunSource', 'freezeMs', 'blindMs'];
const unboundSkillFields = ['cooldownMs', 'nextSerial', 'ordinaryFirst', 'cast'];
const lifeStates = ['alive', 'dying', 'retired'];
const snapshotPoses = ['patrol', 'hit'];
const activePoses = [...snapshotPoses, 'attack'];
const skillPoses = [...activePoses, 'skill'];
const freeActions = ['fly'], groundActions = ['stand', 'move'], stationaryActions = ['stand'];

export function validateMobAiState(ai, template, { snapshot = false } = {}) {
  const targetKey = snapshot ? 'targetSessionToken' : 'target';
  record(ai, snapshot ? snapshotAiFields : activeAiFields);
  tickValue(ai.aggroRemainingMs, policy.aggroLeaseMs); tickValue(ai.blockedMs, policy.blockedTimeoutMs);
  tickValue(ai.cooldownRemainingMs, policy.recoveryAfterBodyMs);
  number(ai.attackCursor, 0, Math.max(0, template.ordinaryAttacks.length - 1), true);
  number(ai.nextAttackSerial, 1, Number.MAX_SAFE_INTEGER, true);
  if (ai[targetKey] === null) requireMob(ai.aggroRemainingMs === 0 && ai.blockedMs === 0, 'targetless AI retains aggro');
  else { if (snapshot) id(ai.targetSessionToken); else validateMobTargetContext(ai.target); }
}

export function validateMobCombatState(plan, mob, template, placement, { snapshot = false, context } = {}) {
  const c = mob.combat;
  record(c, combatFields, combatOptionalFields);
  validateMobAiState(mob.ai, template, { snapshot });
  oneOf(c.life, lifeStates); number(c.skillHitCount, 0, 3, true);
  requireMob(c.life === 'alive' ? c.skillHitCount < 3 : c.skillHitCount === 3, 'inconsistent life/count');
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
      tickValue(mob.skill.immunityMs, c.life === 'alive' ? admittedSkillBinding(template,mob.skill.immunityIndex).sourceFields.time * 1000 : 0);
      requireMob(!mob.skill.immunityMs || mob.skill.nextSerial > 1, 'immunity requires an accepted cast');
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
      oneOf(mob.action, placement.kind === 'free' ? freeActions : placement.kind === 'ground' ? groundActions : stationaryActions);
    }
  }
  if (!snapshot) {
    const a = mob.ordinaryAttack;
    requireMob((c.pose === 'attack') === (a !== null), 'ordinary occupancy/pose mismatch');
    if (a) {
      record(a, ['serial', 'actionIndex', 'target', 'facing', 'ageMs', 'releaseResolved', 'effectResolved'], ['areas']);
      number(a.serial, 1, mob.ai.nextAttackSerial - 1, true); number(a.actionIndex, 0, template.ordinaryAttacks.length - 1, true);
      validateMobTargetContext(a.target); requireMob(sameMobTargetContext(a.target, mob.ai.target), 'ordinary target mismatch');
      oneOf(a.facing, ['left', 'right']); oneOf(a.releaseResolved, [true, false]); oneOf(a.effectResolved, [true, false]);
      const definition = template.ordinaryAttacks[a.actionIndex]; tickValue(a.ageMs, definition.bodyExitAgeMs);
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
      const travel = def.projectile.maxDistance - p.distanceRemaining;
      requireMob(Math.abs(travel - Math.min(p.speed * p.ageMs / 1000, def.projectile.maxDistance)) < 1e-7, 'projectile age/distance mismatch');
      for (const axis of ['x', 'y']) {
        const key = axis === 'x' ? 'worldX' : 'worldY';
        requireMob(Math.abs(p.position[key] - p.origin[key] - p.direction[axis] * travel) < 1e-7, 'projectile position mismatch');
        requireMob(Math.abs(p.previousPosition[key] - p.origin[key] - p.direction[axis] * Math.min(p.speed * Math.max(0, p.ageMs - policy.tickMs) / 1000, def.projectile.maxDistance)) < 1e-7, 'projectile previous position mismatch');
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
export function mobOrdinaryGeometryReaches(definition, source, facing, playerWorldRect) {
  if (playerWorldRect === null) return false;
  const g = definition.geometry;
  if (g.kind === 'ground-areas') {
    const width = g.rb[0] - g.lt[0];
    const first = width * (g.start + 0.5), last = first + (g.areaCount-1)*width;
    return contactRectsIntersect(contactWorldRect({
      left:first+g.lt[0],right:last+g.rb[0],top:g.lt[1]-100,bottom:g.rb[1]+100
    },facing,source),playerWorldRect);
  }
  if (g.kind === 'rectangle') return contactRectsIntersect(contactWorldRect({ left: g.lt[0], top: g.lt[1], right: g.rb[0], bottom: g.rb[1] }, facing, source), playerWorldRect);
  const x = source.worldX + g.sp[0] * (facing === 'right' ? -1 : 1), y = source.worldY + g.sp[1];
  const dx = x - Math.max(playerWorldRect.left, Math.min(playerWorldRect.right, x));
  const dy = y - Math.max(playerWorldRect.top, Math.min(playerWorldRect.bottom, y));
  return dx * dx + dy * dy < g.radius * g.radius;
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
function pursuit(plan, mob, placement, player) {
  const m = mob.motion, template = plan.templates.find(t => t.templateId === mob.templateId);
  if (m.kind === 'ground') {
    const route = mapLookups(plan).routes.get(m.routeId);
    const x = Math.max(route.segments[0].left, Math.min(route.segments.at(-1).right, player.worldX));
    const part = route.segments.find(part => x >= part.left && x <= part.right);
    const goalDistancePx = part.startDistancePx + x - part.left;
    return { kind: 'ground', goalDistancePx, canApproach: mobSpeed(plan, template) > 0 && Math.abs(goalDistancePx - m.distancePx) > policy.chaseStopDistancePx };
  }
  if (m.kind === 'free') {
    const b = placement.roamingBounds, goalX = Math.max(b.left, Math.min(b.right, player.worldX)), goalY = Math.max(b.top, Math.min(b.bottom, player.worldY));
    return { kind: 'free', goalX, goalY, canApproach: mobSpeed(plan, template) > 0 && Math.hypot(goalX - m.worldX, goalY - m.worldY) > policy.chaseStopDistancePx };
  }
  return { kind: 'stationary', canApproach: false };
}
export function validateMobCombatDecisionInput(input) {
  record(input, ['context', 'player', 'protectionActive']); oneOf(input.protectionActive, [true, false]);
  if (input.context !== null) validateMobTargetContext(input.context);
  if (input.player !== null) {
    record(input.player, ['worldX', 'worldY', 'facing', 'mainRect']);
    point({ worldX: input.player.worldX, worldY: input.player.worldY }); oneOf(input.player.facing, ['left', 'right']);
    if (input.player.mainRect !== null) validateContactRect(input.player.mainRect);
  }
  requireMob(!input.context || input.player, 'live target context requires player facts');
}
/** Phase 3: call once after the committed player nodes; it never integrates motion. */
const decisionClocks = new WeakMap();
export function decideMobCombat(runtime, input, timing) {
  const clock = resolveSimulationTiming(timing);
  validateMobCombatDecisionInput(input); requireMob(hasOrdinaryCombat(runtime.plan), 'combat decisions require a combat-enabled map');
  tickValue(runtime.simulationTimeMs, Number.MAX_SAFE_INTEGER, clock.fixedStepMs);
  requireMob(decisionClocks.get(runtime) !== runtime.simulationTimeMs, 'combat decision already taken for this tick');
  runtime.combatContext = input.context ? { ...input.context } : null;
  const plan = runtime.plan, intents = [], reasons = [];
  for (const mob of runtime.mobs) {
    const ai = mob.ai;
    if (mob.combat.life !== 'alive' || !ai.target) continue;
    const placement = mobPlacement(plan,mob), source = combatMobPosition(plan, mob);
    let reason = !sameMobTargetContext(ai.target, input.context) ? 'target-context' : ai.aggroRemainingMs === 0 ? 'lease-expired'
      : Math.hypot(input.player.worldX - source.worldX, input.player.worldY - source.worldY) > policy.disengageDistancePx ? 'distance' : null;
    if (reason) { disengageMobCombat(plan, mob); reasons.push({ instanceId: mob.instanceId, reason }); continue; }
    const template = plan.templates.find(t => t.templateId === mob.templateId), playerRect = contactWorldRect(input.player.mainRect, input.player.facing, input.player);
    const facing = input.player.worldX < source.worldX ? 'left' : input.player.worldX > source.worldX ? 'right'
      : mob.motion.kind === 'free' ? mob.motion.facing : placement.facing;
    const bindings = template.skillBindings ?? [];
    const reachable = template.ordinaryAttacks.some(a => mobOrdinaryGeometryReaches(a, source, facing, playerRect))
      || bindings.some(b=>mobSkillGeometryReaches(b,source,facing,playerRect))
      || contactReach(template, placement, mob, source, playerRect);
    const intent = pursuit(plan, mob, placement, input.player);
    const paused = ai.cooldownRemainingMs > 0 || input.protectionActive || playerRect === null
      || mob.combat.pose !== 'patrol' || !!mob.combat.recoil;
    if (reachable) ai.blockedMs = 0;
    else if (!paused) ai.blockedMs = intent.canApproach ? 0 : Math.min(policy.blockedTimeoutMs, ai.blockedMs + clock.fixedStepMs);
    if (ai.blockedMs === policy.blockedTimeoutMs) { disengageMobCombat(plan, mob); reasons.push({ instanceId: mob.instanceId, reason: 'blocked' }); continue; }
    if (mob.combat.pose === 'patrol' && !mob.combat.recoil) intents.push({ instanceId: mob.instanceId, target: { ...ai.target }, ...intent });
  }
  decisionClocks.set(runtime, runtime.simulationTimeMs); return freezeDeep({ intents, disengaged: reasons });
}

// Blind follows the mob instance, independently of its current pose.
export const blindSources = runtime => (runtime?.mobs ?? [])
  .filter(m=>m.combat.blindMs>0).map(m=>m.instanceId);
