import {advanceFreeze} from '../../../../../../src/simulation/skills/freeze.mjs';
import {resolveSimulationTiming} from '../../../../../../src/simulation/timing/simulation-timing.mjs';
import {mobDefinition} from '../../hosts/logical-definitions.mjs';
import { actionDuration } from "../../../../../../src/simulation/execution/action-state.mjs";
import { mobPlacement } from "./mob-placement.mjs";
import {advanceJump, patrolJump,patrolControl} from './mob-jump.mjs';
import {selectFlightGoal,integrateFlight,limitJumpPursuit} from './mob-flight.mjs';
import { admittedSkillBinding, hasOrdinaryCombat } from "./mob-skill-content.mjs";
import { mapLookups, mobSpeed, resolveMobMedium } from "../../map/map-simulation-plan.mjs";
import { mobActionDuration, validateMapRuntime, spawnRetiredBranches } from "../../map/map-runtime-state.mjs";
import { number, oneOf, record, requireMob, list, uniqueBy } from './mob-contract.mjs';
import { combatMobPosition, sameMobTargetContext, validateMobTargetContext, decideMobCombat, validateMobCombatDecisionInput, finishMobOrdinaryOccupancy, expireTimedMob } from './mob-combat-state.mjs';

// Candidate mode 3. Ground distance runs left to right on a single continuous route.
function stepSpecialMotion(plan,mob,placement,routes,control,deltaMs) {
  const m = mob.motion, position = combatMobPosition(plan,mob);
  let distance = control.dx, finished = true;
  if (control.kind === 'push') {
    distance = Math.sign(control.dx) * Math.min(Math.abs(control.dx), deltaMs);
    control.dx -= distance;
    finished = control.dx === 0;
  }
  if (control.kind === 'pull') {
    const dx = control.x-position.worldX, remaining = Math.max(0,Math.abs(dx)-control.stop);
    const speed = remaining < 40 ? 1/3 : 1;
    distance = Math.sign(dx)*Math.min(remaining,deltaMs*speed);
    finished = Math.abs(distance) >= remaining;
    if (m.kind === 'free') {
      const {top,bottom} = placement.roamingBounds;
      const dy = Math.max(-deltaMs/10,Math.min(deltaMs/10,control.y-m.worldY));
      m.worldY = Math.max(top,Math.min(bottom,m.worldY+dy));
    }
  }
  if (m.kind === 'ground') {
    const length = routes.get(m.routeId).lengthPx;
    m.distancePx = Math.max(0,Math.min(length,m.distancePx+distance));
    if (m.distancePx === 0 || m.distancePx === length) {
      m.direction = m.distancePx === 0 ? 1 : -1;
      finished = true;
    }
  } else if (m.kind === 'free') {
    const {left,right} = placement.roamingBounds;
    m.worldX = Math.max(left,Math.min(right,m.worldX+distance));
    if (m.worldX === left || m.worldX === right) finished = true;
  } else finished = true;
  if (finished) mob.combat.recoil = null;
}

function stepRecoil(plan, mob, placement, routes, deltaMs) {
  const recoil = mob.combat.recoil;
  if (!recoil) return;
  if (recoil.kind) return stepSpecialMotion(plan,mob,placement,routes,recoil,deltaMs);
  const end = Math.min(325, recoil.elapsedMs + deltaMs);
  const distance = (130 - 400 * recoil.elapsedMs / 1000 + 130 - 400 * end / 1000) / 2
    * (end - recoil.elapsedMs) / 1000 * recoil.direction;
  const m = mob.motion;
  let before, low, high;
  if (m.kind === "ground") { before = m.distancePx; low = 0; high = routes.get(m.routeId).lengthPx; }
  else if (m.kind === "free") { before = m.worldX; low = placement.roamingBounds.left; high = placement.roamingBounds.right; }
  else { before = placement.worldX + m.offsetX; low = Math.min(plan.worldBounds.left, placement.worldX); high = Math.max(plan.worldBounds.right, placement.worldX); }
  const next = Math.max(low, Math.min(high, before + distance));
  if (m.kind === "ground") {
    m.distancePx = next;
    if (next === low) m.direction = 1;
    if (next === high) m.direction = -1;
  } else if (m.kind === "free") m.worldX = next;
  else m.offsetX = next - placement.worldX;
  mob.combat.recoil = end === 325 || next === low || next === high ? null : { ...recoil, elapsedMs: end };
}

function stepReaction(plan, mob, template, idx, deltaMs) {
  if (!mob.motion.air) stepRecoil(plan, mob, mobPlacement(plan,mob), idx.routes, deltaMs);
  mob.actionElapsedMs += deltaMs;
  if (mob.actionElapsedMs < mobActionDuration(template.actions[mob.action])) return;
  const c = mob.combat;
  if (c.life === "dying") { c.life = "retired"; c.pose = "none"; mob.action = null; }
  else {
    c.pose = "patrol";
    mob.action = mob.motion.kind === "free" ? "fly" : mob.motion.kind === "ground" && mobSpeed(plan, template) > 0 ? "move" : "stand";
  }
  c.reactionFacing = null; c.recoil = null; mob.actionElapsedMs = 0;
}

function random(motion) {
  let x = motion.rngState; x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  motion.rngState = x >>> 0; return motion.rngState / 0x100000000;
}
function capped(x, y, limit) {
  const length = Math.hypot(x, y), scale = length > limit ? limit / length : 1;
  return [x * scale, y * scale];
}

function patrolGround(m, length, speed, dt) {
  const phase = ((m.direction === 1 ? m.distancePx : 2 * length - m.distancePx) + speed * dt) % (2 * length);
  m.distancePx = phase <= length ? phase : 2 * length - phase; m.direction = phase < length ? 1 : -1;
}
function integrateFree(m, bounds, goalX, goalY, speed, config, dt, stopRadius = 0) {
  const dx = goalX - m.worldX, dy = goalY - m.worldY, distance = Math.hypot(dx, dy);
  const desired = distance <= stopRadius ? 0 : Math.min(speed, distance / config.responseTimeSec);
  const [ax, ay] = capped(((distance ? dx / distance * desired : 0) - m.velocityX) / config.responseTimeSec - config.linearDragPerSec * m.velocityX,
    ((distance ? dy / distance * desired : 0) - m.velocityY) / config.responseTimeSec - config.linearDragPerSec * m.velocityY, config.maxAccelerationPxPerSec2);
  [m.velocityX, m.velocityY] = capped(m.velocityX + ax * dt, m.velocityY + ay * dt, speed);
  m.worldX += m.velocityX * dt; m.worldY += m.velocityY * dt;
  if (m.worldX <= bounds.left) { m.worldX = bounds.left; m.velocityX = Math.max(0, m.velocityX); }
  if (m.worldX >= bounds.right) { m.worldX = bounds.right; m.velocityX = Math.min(0, m.velocityX); }
  if (m.worldY <= bounds.top) { m.worldY = bounds.top; m.velocityY = Math.max(0, m.velocityY); }
  if (m.worldY >= bounds.bottom) { m.worldY = bounds.bottom; m.velocityY = Math.min(0, m.velocityY); }
  if (Math.abs(m.velocityX) > config.facingEpsilonPxPerSec) m.facing = m.velocityX < 0 ? 'left' : 'right';
}
function freePatrol(m, bounds, speed, config, dt, deltaMs) {
  if (m.goalRemainingMs <= 0 || Math.hypot(m.goalX - m.worldX, m.goalY - m.worldY) <= config.arrivalRadiusPx) {
    m.goalX = bounds.left + random(m) * (bounds.right - bounds.left);
    m.goalY = bounds.top + random(m) * (bounds.bottom - bounds.top); m.goalRemainingMs = config.goalLeaseMs;
  }
  integrateFree(m, bounds, m.goalX, m.goalY, speed, config, dt);
  m.goalRemainingMs = Math.max(0, m.goalRemainingMs - deltaMs);
}
// The formal driver supplies a fork of an admitted runtime or the prior
// sealed tick. Standalone simulation validates its caller's mutable data.
export function advanceCombatMotion(runtime, intents, timing) {
  const clock = resolveSimulationTiming(timing);
  const {fixedStepMs: deltaMs, fixedStepSeconds: dt} = clock;
  const plan = runtime.plan, idx = mapLookups(plan), config = plan.motionConfig[resolveMobMedium(plan.mapEnvironment)];
  requireMob(runtime.simulationTimeMs <= Number.MAX_SAFE_INTEGER - deltaMs, 'combat simulation clock exhausted');
  list(intents, 128); const byId = uniqueBy(intents, 'instanceId');
  for (const intent of intents) {
    const mob = runtime.mobs.find(m => m.instanceId === intent.instanceId); requireMob(mob, 'foreign pursuit intent');
    record(intent, ['instanceId', 'target', 'kind', 'canApproach', ...(intent.kind === 'ground' ? ['goalDistancePx'] : intent.kind === 'free' ? ['goalX', 'goalY'] : [])],
      intent.kind === 'ground' && idx.templates.get(mob.templateId).actions.jump ? ['jump'] : []);
    if (intent.jump !== undefined) oneOf(intent.jump, [-1, 0, 1]);
    validateMobTargetContext(intent.target); oneOf(intent.kind, [mob.motion.kind]); oneOf(intent.canApproach, [true, false]);
    if (intent.kind === 'ground') number(intent.goalDistancePx, 0, idx.routes.get(mob.motion.routeId).lengthPx);
    if (intent.kind === 'free') {
      const b = mobPlacement(plan,mob).roamingBounds; number(intent.goalX, b.left, b.right); number(intent.goalY, b.top, b.bottom);
    }
  }
  let retired;
  for (const mob of runtime.mobs) {
    // Sample the preceding position once, before advancing the child this tick.
    if (mob.summon?.release?.atMs===runtime.simulationTimeMs+deltaMs) {
      const {worldX,worldY}=combatMobPosition(plan,mob,clock);
      mob.summon.release={atMs:mob.summon.release.atMs,worldX,worldY};
    }
    const c = mob.combat; if (c.life === 'retired') continue;
    const m = mob.motion, t = idx.templates.get(mob.templateId), p = mobPlacement(plan,mob), speed = mobSpeed(plan, t);
    if (!mob.summon && c.life === 'alive' && t.removeAfterMs <= runtime.simulationTimeMs + deltaMs) {
      expireTimedMob(plan,mob);
      continue;
    }
    if (c.nameRemainingMs && (c.nameRemainingMs -= deltaMs) <= 0) delete c.nameRemainingMs;
    if (c.groundCooldownMs && (c.groundCooldownMs -= deltaMs) <= 0) delete c.groundCooldownMs;
    if (mob.skill) mob.skill.cooldownMs = Math.max(0, mob.skill.cooldownMs - deltaMs);
    if (mob.skill?.mist && (mob.skill.mist.remainingMs -= deltaMs) <= 0) delete mob.skill.mist;
    if (mob.skill?.extraCooldowns) mob.skill.extraCooldowns = mob.skill.extraCooldowns.map(ms => Math.max(0, ms - deltaMs));
    if (mob.skill?.selfBuffMs) mob.skill.selfBuffMs -= deltaMs;
    if (mob.skill?.buffs) {
      mob.skill.buffs = mob.skill.buffs.filter(b => b.remainingMs > deltaMs).map(b => ({...b, remainingMs:b.remainingMs - deltaMs}));
      if (!mob.skill.buffs.length) delete mob.skill.buffs;
    }
    if (mob.skill?.immunityMs) mob.skill.immunityMs -= deltaMs;
    mob.ai.aggroRemainingMs = Math.max(0, mob.ai.aggroRemainingMs - deltaMs);
    mob.ai.cooldownRemainingMs = Math.max(0, mob.ai.cooldownRemainingMs - deltaMs);
    if (c.life === 'dying') {
      if (m.air) advanceJump(plan, mob, m.air.direction, clock);
      stepReaction(plan, mob, t, idx, deltaMs);
      if (c.life === 'retired') {
        delete m.air;
        if (!mob.summon && plan.successors?.[mob.templateId]) (retired ??= []).push(mob);
      }
      continue;
    }
    if (mob.action === 'regen') {
      mob.actionElapsedMs += deltaMs;
      if (mob.actionElapsedMs >= actionDuration(t.actions.regen)) {
        mob.action = m.kind === 'free' ? 'fly' : m.kind === 'ground' && speed > 0 ? 'move' : 'stand';
        mob.actionElapsedMs = 0;
      }
      continue;
    }
    if (c.blindMs && (c.blindMs -= deltaMs) <= 0) delete c.blindMs;
    const frozen = advanceFreeze(c,deltaMs);
    const wasHit = c.pose === 'hit'; c.reactionRemainingMs = Math.max(0, c.reactionRemainingMs - deltaMs);
    if (c.stunMs) {
      c.stunMs -= deltaMs;
      if (!c.stunMs) { delete c.stunMs; delete c.stunSource; }
      else c.reactionRemainingMs = Math.max(c.reactionRemainingMs,Math.min(c.stunMs,mobActionDuration(t.actions.hit1)));
    }
    const intent = byId.get(mob.instanceId), currentIntent = intent && sameMobTargetContext(intent.target, mob.ai.target) ? intent : null;
    if (m.air) {
      advanceJump(plan, mob, m.air.direction, clock);
    } else if (c.recoil) {
      stepRecoil(plan, mob, p, idx.routes, deltaMs);
      if (m.kind === 'free') m.velocityX = m.velocityY = 0;
    } else if (!frozen && c.pose === 'patrol') {
      const controlled=plan.mobPursuit===2;
      const jump = m.kind !== 'ground' || !speed ? undefined : mob.ai.target
        ? (controlled || !m.jumped ? currentIntent?.jump : undefined)
        : controlled ? patrolControl(plan,mob,t,clock)
        : t.actions.jump ? patrolJump(plan, mob, p, runtime.simulationTimeMs, clock) : undefined;
      if (jump !== undefined) {
        advanceJump(plan, mob, jump, clock);
      } else if (m.kind === 'ground') {
        const length = idx.routes.get(m.routeId).lengthPx;
        const idle=controlled && !mob.ai.target && !mob.ai.heading;
        if (!mob.ai.target) {
          if (!idle) patrolGround(m, length, speed, dt);
          if (controlled && !idle) mob.ai.heading=m.direction;
        }
        else if (currentIntent) {
          const delta = currentIntent.goalDistancePx - m.distancePx;
          const direction = controlled ? mob.ai.heading : Math.sign(delta);
          let travel = direction * Math.min(speed * dt, Math.max(0, Math.abs(delta) - plan.ordinaryPolicy.chaseStopDistancePx));
          if (controlled && travel && t.actions.jump && plan.mobJump) {
            const at=combatMobPosition(plan,mob,clock);
            travel=limitJumpPursuit(plan,mob.ai,idx.supports.get(p.supportId).platform,
              idx.supports.get(at.supportId).platform,at.worldX,travel,deltaMs);
          }
          m.distancePx = Math.max(0,Math.min(length,m.distancePx+travel));
          if (direction!==mob.ai.heading && controlled) m.direction=mob.ai.heading;
          else if (travel !== 0) m.direction = travel < 0 ? -1 : 1;
          if (m.distancePx === 0) m.direction = 1; if (m.distancePx === length) m.direction = -1;
        }
        const stopped = idle || speed === 0 || (mob.ai.target && (!currentIntent ||
          Math.abs(currentIntent.goalDistancePx - m.distancePx) <= plan.ordinaryPolicy.chaseStopDistancePx));
        const action = stopped ? 'stand' : mob.ai.target && t.actions.chase ? 'chase' : 'move';
        if (action !== mob.action && (controlled || action === 'chase' || mob.action === 'chase')) mob.actionElapsedMs = 0;
        mob.action = action;
      } else if (m.kind === 'free') {
        if (plan.mobPursuit) {
          if (!mob.ai.target && m.steerX===undefined) selectFlightGoal(plan,m,p.roamingBounds);
          // A restored pursuit owns its current goal even before a new
          // intent is published. Arrival uses the 11px box, not the 16px ground stop.
          if (plan.mobPursuit===2) integrateFlight(m,p.roamingBounds,speed,config,plan.flightBrake,
            resolveMobMedium(plan.mapEnvironment)==='water',clock);
          else integrateFree(m,p.roamingBounds,m.goalX,m.goalY,speed,config,dt);
        } else if (!mob.ai.target) freePatrol(m, p.roamingBounds, speed, config, dt, deltaMs);
        else integrateFree(m, p.roamingBounds, currentIntent?.goalX ?? m.worldX, currentIntent?.goalY ?? m.worldY, speed, config, dt, plan.ordinaryPolicy.chaseStopDistancePx);
      }
    }
    if (mob.skill?.cast) {
      const cast=mob.skill.cast,binding=admittedSkillBinding(t,cast.bindingIndex);
      cast.ageMs += deltaMs;
      mob.actionElapsedMs=Math.min(cast.ageMs,mobDefinition(binding).bodyDurationMs-1);
    } else if (mob.ordinaryAttack) {
      const a = mob.ordinaryAttack, definition = t.ordinaryAttacks[a.actionIndex];
      requireMob(a.ageMs < definition.bodyExitAgeMs, 'finish ordinary occupancy before another motion tick');
      a.ageMs += deltaMs; mob.actionElapsedMs = Math.min(a.ageMs, definition.bodyDurationMs - 1);
    } else if (c.reactionRemainingMs > 0) {
      c.pose = 'hit'; mob.action = 'hit1'; mob.actionElapsedMs = mobActionDuration(t.actions.hit1) - c.reactionRemainingMs;
    } else if (wasHit) {
      c.pose = 'patrol'; mob.action = m.air ? 'jump' : m.kind === 'free' ? 'fly' : m.kind === 'ground' && speed > 0 ? 'move' : 'stand'; mob.actionElapsedMs = 0;
    } else {
      const action = t.actions[mob.action]; mob.actionElapsedMs = action.playback.mode === 'freeze-first' ? 0 : (mob.actionElapsedMs + deltaMs) % mobActionDuration(action);
    }
    if (c.reactionRemainingMs === 0) c.reactionFacing = null;
  }
  if (runtime.mobs.some(m=>m.summon && m.summon.kind!=='successor' && m.combat.life==='retired')) {
    runtime.mobs=runtime.mobs.filter(m=>!m.summon || m.summon.kind==='successor' || m.combat.life!=='retired');
  }
  // Newly created children start at age zero and never consume their parent's final tick.
  if (retired) spawnRetiredBranches(runtime, retired);
  runtime.simulationTimeMs += deltaMs;
}

/** A legacy delta can only confirm the session step. */
export function stepMobSimulation(runtime, requestedMs, { combatIntents = [], timing } = {}) {
  const clock = resolveSimulationTiming(timing);
  const {fixedStepMs: deltaMs, fixedStepSeconds: dt} = clock;
  if (requestedMs !== undefined && requestedMs !== deltaMs) throw new TypeError(`Mob simulation requires a ${deltaMs}ms business tick`);
  if (hasOrdinaryCombat(runtime.plan)) { validateMapRuntime(runtime); advanceCombatMotion(runtime, combatIntents, clock); return; }
  const plan = runtime.plan, idx = mapLookups(plan);
  const config = plan.motionConfig[resolveMobMedium(plan.mapEnvironment)];
  for (const mob of runtime.mobs) {
    if (mob.combat.life === "retired") continue;
    const m = mob.motion, template = idx.templates.get(mob.templateId), speed = mobSpeed(plan, template);
    if (mob.combat.pose !== "patrol") { stepReaction(plan, mob, template, idx, deltaMs); continue; }
    if (m.kind === "ground") {
      const length = idx.routes.get(m.routeId).lengthPx;
      // Unfold into a triangle wave: multiple endpoint crossings consume all distance.
      patrolGround(m, length, speed, dt);
      mob.action = speed === 0 ? "stand" : "move";
    } else if (m.kind === "free") {
      const bounds = mobPlacement(plan,mob).roamingBounds;
      freePatrol(m, bounds, speed, config, dt, deltaMs);
    }
    const action = template.actions[mob.action];
    mob.actionElapsedMs = action.playback.mode === "freeze-first" ? 0
      : (mob.actionElapsedMs + deltaMs) % actionDuration(action);
  }
  runtime.simulationTimeMs += deltaMs;
}

const decisions = new WeakMap();
/** Isolated DR-03 tick, not the formal incoming/attack loop. Each tick is an atomic private draft. */
export function stepMobCombatTick(runtime, input, timing) {
  const clock = resolveSimulationTiming(timing);
  const {fixedStepMs} = clock;
  record(input, ['atMs', 'context', 'player', 'protectionActive']);
  number(input.atMs, fixedStepMs, Number.MAX_SAFE_INTEGER - fixedStepMs, true);
  requireMob(input.atMs === runtime.simulationTimeMs + fixedStepMs, `combat tick must advance exactly ${fixedStepMs}ms`);
  const { atMs, ...decisionInput } = input; validateMobCombatDecisionInput(decisionInput);
  requireMob(runtime.plan.formatVersion === 4, 'combat tick requires v4'); validateMapRuntime(runtime);
  const previous = decisions.get(runtime);
  const intents = previous?.atMs === runtime.simulationTimeMs ? previous.intents.filter(i => sameMobTargetContext(i.target, input.context)) : [];
  const draft = { ...runtime, combatContext: runtime.combatContext ? { ...runtime.combatContext } : null, mobs: structuredClone(runtime.mobs) };
  stepMobSimulation(draft, fixedStepMs, { combatIntents: intents, timing: clock });
  const result = decideMobCombat(draft, decisionInput, true, clock);
  for (const mob of draft.mobs) finishMobOrdinaryOccupancy(draft.plan, mob);
  validateMapRuntime(draft);
  runtime.mobs = draft.mobs; runtime.combatContext = draft.combatContext; runtime.simulationTimeMs = draft.simulationTimeMs;
  decisions.set(runtime, { atMs, intents: result.intents }); return result;
}
export function stepMobCombatTicks(runtime, inputs, timing) {
  const clock = resolveSimulationTiming(timing);
  list(inputs, 16); return inputs.map(input => stepMobCombatTick(runtime, input, clock));
}
