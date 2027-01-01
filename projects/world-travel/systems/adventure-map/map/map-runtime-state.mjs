import {summonTemplates} from '../combat/mob/summon-templates.mjs';
import {mapDefinitions} from '../hosts/logical-definitions.mjs';
import { actionDuration as mobActionDuration } from "../../../../../src/simulation/execution/action-state.mjs";
import { resolveSimulationTiming } from '../../../../../src/simulation/timing/simulation-timing.mjs';
import { authoredSlots, mobPlacement } from "../combat/mob/mob-placement.mjs";
import { hasOrdinaryCombat } from "../combat/mob/mob-skill-content.mjs";
import { findLandingSegment } from '../../../../../src/simulation/movement/movement-sim.mjs';
import { createSkillRandom, validateSkillRandom } from "../combat/mob/mob-skill-random.mjs";
/** Current-map state and pause/resume snapshots; no clocks, resources or simulation scheduler. */
import { MobContractError, contains, freezeDeep, id, list, number, oneOf, record, requireMob, uniqueBy } from "../combat/mob/mob-contract.mjs";
import { groundPosition, mapLookups, mobSpeed, resolveMobMedium, validateMapSimulationPlan, assertSnapshotPlanCompatibility } from "./map-simulation-plan.mjs";
import { createAttackRandom, restoreAttackRandom } from "../combat/player/player-attack-random.mjs";
import { mobActionTiming, createMobAiState, validateMobTargetContext, validateMobCombatState, combatMobFacing,
  leaveMobOrdinaryOccupancy, finishMobSkill, disengageMobCombat } from '../combat/mob/mob-combat-state.mjs';

export { actionDuration as mobActionDuration } from "../../../../../src/simulation/execution/action-state.mjs";
export const activeMobs = runtime => runtime.mobs.filter(m => m.combat.life !== "retired");
export function mobFacing(plan, mob) {
  const template = mapLookups(plan).templates.get(mob.templateId);
  if (hasOrdinaryCombat(plan)) return combatMobFacing(template, mobPlacement(plan,mob), mob);
  if (template.mirroring === "fixed") return "left";
  return mob.combat.reactionFacing ?? (mob.motion.kind === "free" ? mob.motion.facing
    : mob.motion.kind === "ground" ? (mob.motion.direction === -1 ? "left" : "right")
      : mobPlacement(plan,mob).facing);
}

function checkCombat(mob, template, placement) {
  const c = record(mob.combat, ["life", "skillHitCount", "pose", "reactionFacing", "recoil"]);
  oneOf(c.life, ["alive", "dying", "retired"]); number(c.skillHitCount, 0, 3, true);
  requireMob(c.life === "alive" ? c.skillHitCount < 3 : c.skillHitCount === 3, "inconsistent life/count");
  oneOf(c.pose, c.life === "alive" ? ["patrol", "hit"] : c.life === "dying" ? ["die"] : ["none"]);
  if (c.pose === "hit" || c.pose === "die") {
    oneOf(c.reactionFacing, ["left", "right"]);
    requireMob(mob.action === (c.pose === "hit" ? "hit1" : "die1"), "reaction action/count mismatch");
  } else requireMob(c.reactionFacing === null && c.recoil === null, "non-reaction pose retains reaction state");
  if (c.recoil !== null) {
    record(c.recoil, ["direction", "elapsedMs"]); oneOf(c.recoil.direction, [-1, 1]);
    number(c.recoil.elapsedMs, 0, 325); requireMob(c.recoil.elapsedMs < 325, "finished recoil must be cleared");
  }
  number(mob.actionElapsedMs);
  if (c.life === "retired") requireMob(mob.action === null && mob.actionElapsedMs === 0, "retired action must be empty");
  else {
    if (c.pose === "patrol") oneOf(mob.action, placement.kind === "free" ? ["fly"] : placement.kind === "ground" ? ["stand", "move"] : ["stand"]);
    const action = template.actions[mob.action];
    requireMob(action.playback.mode !== "freeze-first" || mob.actionElapsedMs === 0, "frozen action must have zero phase");
    requireMob(action.playback.mode !== "once" || mob.actionElapsedMs < mobActionDuration(action), "action phase outside duration");
  }
}

// Private tick output can be read by feedback, projection and publication.
// Only the sealed population is reusable. Header fields (including both RNGs)
// and mutable or restored populations always pass their own checks.
const checkedPopulations = new WeakMap();
export function isSealedCombatPopulation(runtime, plan = runtime.plan) {
  const checked = checkedPopulations.get(runtime.mobs);
  return !!checked && checked.plan === plan && checked.generation === runtime.instanceGeneration &&
    checked.context === runtime.combatContext && checked.time === runtime.simulationTimeMs;
}
// Only admitted, deeply frozen populations have the plain record layout below.
// Keep immutable target contexts, geometry and summon placement. All clocks,
// motion, control and attack state belong to the new candidate.
const forkSources = new WeakMap();
export function forkCombatPopulation(mobs) {
  if (!checkedPopulations.has(mobs)) return structuredClone(mobs);
  return mobs.map(source => {
    const mob = {...source, motion:{...source.motion}, combat:{...source.combat}};
    if (source.combat.recoil) mob.combat.recoil = {...source.combat.recoil};
    if (source.ai) mob.ai = {...source.ai};
    if (source.skill) {
      const skill = mob.skill = {...source.skill};
      if (skill.cast) skill.cast = {...skill.cast};
      if (skill.mist) skill.mist = {...skill.mist};
      if (skill.extraCooldowns) skill.extraCooldowns = skill.extraCooldowns.slice();
    }
    if (source.ordinaryAttack) mob.ordinaryAttack = {...source.ordinaryAttack};
    if (source.projectile) mob.projectile = structuredClone(source.projectile);
    if (source.summon) mob.summon = {...source.summon};
    forkSources.set(mob,source);
    return mob;
  });
}

// Settlement must be discardable even after feedback has inspected the
// candidate. Simple targets have flat clocks, motion, recoil and target context.
// Keep the original sealed source for reconciliation after the incoming phase.
export function forkAttackTarget(mob) {
  const source = forkSources.get(mob);
  if (!source) return structuredClone(mob);
  let next;
  if (mob.summon || mob.ordinaryAttack || mob.projectile || mob.motion.air ||
      mob.skill?.cast || mob.skill?.mist || mob.skill?.buffs || mob.skill?.extraCooldowns) {
    next = structuredClone(mob);
  } else {
    next = {...mob, motion:{...mob.motion}, combat:{...mob.combat}};
    if (mob.combat.recoil) next.combat.recoil = {...mob.combat.recoil};
    if (mob.ai) {
      next.ai = {...mob.ai};
      if (mob.ai.target) next.ai.target = {...mob.ai.target};
    }
    if (mob.skill) next.skill = {...mob.skill};
  }
  forkSources.set(next,source);
  return next;
}

function sameFields(next, previous) {
  if (next === previous) return true;
  if (!next || !previous) return false;
  for (const key in next) {
    if (!Object.hasOwn(previous,key) || !Object.is(next[key],previous[key])) return false;
  }
  return Object.keys(next).length === Object.keys(previous).length;
}

// Reconcile only the final value, after validation and all reducers have run.
// Release the source link even when a live candidate becomes the next base.
function reuseCombatBranches(mobs) {
  for (let i = 0; i < mobs.length; i++) {
    const mob = mobs[i], source = forkSources.get(mob);
    if (!source) continue;
    forkSources.delete(mob);
    for (const key of ['motion','combat','ai','skill','summon']) {
      if (mob[key] && sameFields(mob[key],source[key])) mob[key] = source[key];
    }
    if (sameFields(mob,source)) mobs[i] = source;
  }
}

export function sealCombatFrame(draft) {
  const frame = {...draft};
  validateMapRuntime(frame);
  reuseCombatBranches(frame.mobs);
  freezeDeep(frame.mobs);
  freezeDeep(frame.combatContext);
  checkedPopulations.set(frame.mobs, {
    plan: frame.plan, generation: frame.instanceGeneration,
    context: frame.combatContext, time: frame.simulationTimeMs,
  });
  return Object.freeze(frame);
}

function checkOtherPlacements(plan, snapshot) {
  const {templates, supports, routes} = mapLookups(plan);
  const summons=snapshot.mobs.filter(m=>m?.summon);
  const slots=new Set(), ownerCounts=new Map();
  for (const m of summons) {
    record(m.summon,['owner','placement','bornMs','serial','slot']);
    const {owner,placement:p,bornMs,serial,slot}=m.summon;
    record(p,['placementId','templateId','sourceOrder','kind','worldX','worldY','facing','routeId','supportId','depthAnchor']);
    record(p.depthAnchor,['source','layer','platform','footholdId']);oneOf(p.facing,['left','right']);
    const parent=snapshot.mobs.find(x=>x.instanceId===owner);
    const binding=templates.get(parent?.templateId)?.skillBindings?.find(b=>b.family==='summon');
    requireMob(plan.formatVersion===5 && binding && !parent.summon && parent.combat.life==='alive','invalid summon owner');
    const targets=summonTemplates(binding);
    number(slot,0,targets.length-1,true);number(serial,1,parent.skill.nextSerial-1,true);if (bornMs!==null) number(bornMs,0,snapshot.simulationTimeMs,true);
    requireMob(p.placementId===parent.placementId+':summon:'+serial+':'+slot && p.templateId===targets[slot] && templates.get(p.templateId)
      && p.routeId===parent.motion.routeId && p.kind==='ground','invalid summoned placement');
    const support=supports.get(p.supportId);
    const route=routes.get(p.routeId);
    requireMob(route?.segments.some(s=>s.supportId===p.supportId && p.worldX>=s.left && p.worldX<=s.right),
      'invalid summon route');
    requireMob(support && support.layer===p.depthAnchor.layer && support.platform===p.depthAnchor.platform
      && p.supportId===p.depthAnchor.footholdId && p.worldX>=support.x1 && p.worldX<=support.x2,'invalid summon support');
    number(p.sourceOrder,900000,900079,true);
    requireMob(!slots.has(p.sourceOrder),'duplicate summon order');slots.add(p.sourceOrder);
    const count=(ownerCounts.get(owner) ?? 0)+1;ownerCounts.set(owner,count);
    requireMob(count<=binding.sourceFields.limit,'summon quota exceeded');
  }
  if (summons.length) requireMob(snapshot.mobs.filter(m=>m.combat.life==='alive').length<=80,'summon population limit');
  list(snapshot.mobs, plan.placements.length+summons.length);
  requireMob(snapshot.mobs.length === plan.placements.length+summons.length, "snapshot must contain the complete admitted population");
  uniqueBy(snapshot.mobs, "instanceId"); const mobs = uniqueBy(snapshot.mobs, "placementId");
  return {mobs, placements: [...plan.placements, ...summons.map(m=>m.summon.placement)]};
}

// The set of required fields depends only on the format and combat mode.
// Keep active-only fields out of persisted snapshots, including summons.
function populationFields(skills) {
  const header = ['formatVersion', 'mapId', 'compatibilityStamp', 'instanceGeneration', 'simulationTimeMs', 'attackRngState', 'mobs'];
  const mob = ['instanceId', 'placementId', 'templateId', 'motion', 'action', 'actionElapsedMs', 'combat'];
  if (skills) { header.push('skillRandom'); mob.push('skill'); }
  const fields = (snapshot, row) => ({snapshot, row, summon: [...row, 'summon']});
  return {
    passive: fields(header, mob),
    saved: fields(header, [...mob, 'ai']),
    active: fields([...header, 'combatContext'], [...mob, 'ai', 'ordinaryAttack', 'projectile']),
  };
}
const basicFields = populationFields(false), skillFields = populationFields(true);
const stationaryFields = ['kind', 'offsetX'];
const freeFields = ['kind', 'worldX', 'worldY', 'velocityX', 'velocityY', 'goalX', 'goalY', 'goalRemainingMs', 'rngState', 'facing'];

function checkSnapshot(plan, snapshot, { active = false } = {}) {
  const combat = hasOrdinaryCombat(plan);
  const schema = plan.formatVersion === 5 ? skillFields : basicFields;
  const fields = !combat ? schema.passive : active ? schema.active : schema.saved;
  record(snapshot, fields.snapshot);
  assertSnapshotPlanCompatibility(plan, snapshot);
  if (plan.formatVersion === 5) validateSkillRandom(snapshot.skillRandom);
  if (combat) {
    number(snapshot.simulationTimeMs, 0, Number.MAX_SAFE_INTEGER, true);
    requireMob(snapshot.simulationTimeMs % plan.ordinaryPolicy.tickMs === 0, 'combat simulation time must be quantized');
    if (active && snapshot.combatContext !== null) validateMobTargetContext(snapshot.combatContext);
  }
  number(snapshot.instanceGeneration, 1, Number.MAX_SAFE_INTEGER, true); number(snapshot.simulationTimeMs);
  restoreAttackRandom(snapshot.attackRngState);
  if (active && isSealedCombatPopulation(snapshot, plan)) return;
  list(snapshot.mobs,128);
  // Match every identity against the unique, immutable placement list. Mutable state still needs full validation.
  const ordered = authoredSlots(plan, snapshot.instanceGeneration, snapshot.mobs);
  const other = ordered ? null : checkOtherPlacements(plan, snapshot);
  const placements = other?.placements ?? plan.placements;
  const {templates, routes} = mapLookups(plan);
  const options = active ? {snapshot:false, context:snapshot.combatContext} : {snapshot:true};
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i], mob = ordered ? snapshot.mobs[i] : other.mobs.get(p.placementId);
    requireMob(mob, "missing snapshot placement");
    record(mob, mob.summon ? fields.summon : fields.row);
    id(mob.instanceId);
    if (!ordered) requireMob(mob.instanceId === instanceId(plan.mapId, snapshot.instanceGeneration, p.placementId), "instance identity mismatch");
    requireMob(mob.templateId === p.templateId && mob.motion?.kind === p.kind, "snapshot motion/template mismatch");
    const t = templates.get(p.templateId), m = mob.motion;
    if (combat) {
      validateMobCombatState(plan, mob, t, p, options);
      if (!active && mob.ai.targetSessionToken !== null) requireMob(mob.ai.aggroRemainingMs > 0 && mob.ai.blockedMs < 2000, 'expired target in snapshot');
    } else checkCombat(mob, t, p);
    if (p.kind === "stationary") {
      record(m, stationaryFields); number(m.offsetX, -2_000_000, 2_000_000);
      number(p.worldX + m.offsetX, Math.min(plan.worldBounds.left, p.worldX), Math.max(plan.worldBounds.right, p.worldX));
    }
    else if (p.kind === "ground") {
      record(m, ["kind", "routeId", "distancePx", "direction"]);
      requireMob(m.routeId === p.routeId, "snapshot route mismatch"); const route = routes.get(m.routeId);
      number(m.distancePx, 0, route.lengthPx); oneOf(m.direction, [-1, 1]);
      requireMob((m.distancePx !== 0 || m.direction === 1)
        && (m.distancePx !== route.lengthPx || m.direction === -1), "endpoint direction must face inward");
    } else {
      record(m, freeFields);
      requireMob(contains(p.roamingBounds, m.worldX, m.worldY)
        && contains(p.roamingBounds, m.goalX, m.goalY), "free state outside roaming bounds");
      number(m.velocityX, -1000, 1000); number(m.velocityY, -1000, 1000);
      requireMob(Math.hypot(m.velocityX, m.velocityY) <= mobSpeed(plan, t) + 1e-9, "free velocity exceeds cap");
      requireMob((mob.combat.pose === "patrol" && (!combat || mob.combat.recoil === null)) || (m.velocityX === 0 && m.velocityY === 0), "reaction/retired free velocity must be zero");
      const config = plan.motionConfig[resolveMobMedium(plan.mapEnvironment)];
      number(m.goalRemainingMs, 0, config.goalLeaseMs); number(m.rngState, 1, 0xffffffff, true);
      oneOf(m.facing, ["left", "right"]);
    }
  }
}

const instanceId = (mapId, generation, placementId) => `mob:${mapId}:${generation}:${placementId}`;

/** Keep one allocator per subsystem lifetime; cancelled allocations are never reclaimed. */
export function createMapInstanceAllocator() {
  let lastGeneration = 0;
  return Object.freeze({ get nextGeneration() { return lastGeneration + 1; }, allocate() {
    requireMob(lastGeneration < Number.MAX_SAFE_INTEGER, "map instance generations exhausted");
    return ++lastGeneration;
  } });
}

// Combat plans and their snapshots share the same authored time grid.
function sessionPlan(inputPlan, timing) {
  const {fixedStepMs} = resolveSimulationTiming(timing);
  const plan = validateMapSimulationPlan(inputPlan);
  if (hasOrdinaryCombat(plan)) requireMob(plan.ordinaryPolicy.tickMs === fixedStepMs, 'combat plan does not match simulation.fixedStepMs');
  return plan;
}

export function createMapRuntime(inputPlan, allocator, { attackRngState, combatContext, skillSeed, timing } = {}) {
  const plan = sessionPlan(inputPlan, timing);
  mapDefinitions(plan);
  if (hasOrdinaryCombat(plan)) {
    requireMob(combatContext !== undefined && combatContext !== null, 'M8.5 runtime is not enabled without an explicit combat context');
    validateMobTargetContext(combatContext);
  }
  const generation = allocator.allocate();
  number(generation, 1, Number.MAX_SAFE_INTEGER, true);
  const mobs = plan.placements.map(p=>createPlacedMob(plan,generation,p));
  return { plan, instanceGeneration: generation, simulationTimeMs: 0,
    ...(plan.formatVersion === 5 ? { skillRandom: createSkillRandom(skillSeed) } : {}),
    ...(hasOrdinaryCombat(plan) ? { combatContext: { ...combatContext } } : {}),
    attackRngState: attackRngState ? restoreAttackRandom(attackRngState)
      : createAttackRandom((Number(plan.mapId) ^ Math.imul(generation, 0x9e3779b1) ^ 0x84a77ac) >>> 0), mobs };
}

function createPlacedMob(plan,generation,p) {
  let motion, action;
  if (p.kind === "free") {
    motion = { kind: "free", worldX: p.worldX, worldY: p.worldY, velocityX: 0, velocityY: 0,
      goalX: p.worldX, goalY: p.worldY, goalRemainingMs: 0, rngState: p.seed32, facing: p.facing }; action = "fly";
  } else if (p.kind === "ground") {
    const route = mapLookups(plan).routes.get(p.routeId), part = route.segments.find((s) => p.worldX >= s.left && p.worldX <= s.right);
    const distancePx = part.startDistancePx + p.worldX - part.left;
    motion = { kind: "ground", routeId: route.routeId, distancePx,
      direction: distancePx === 0 ? 1 : distancePx === route.lengthPx ? -1 : p.facing === "left" ? -1 : 1 };
    action = mobSpeed(plan, plan.templates.find(t=>t.templateId===p.templateId)) === 0 ? "stand" : "move";
  } else { motion = { kind: "stationary", offsetX: 0 }; action = "stand"; }
  return { instanceId: instanceId(plan.mapId, generation, p.placementId), placementId: p.placementId,
    templateId: p.templateId, motion, action, actionElapsedMs: 0,
    combat: { life: "alive", skillHitCount: 0, pose: "patrol", reactionFacing: null, recoil: null,
      ...(hasOrdinaryCombat(plan) ? { reactionRemainingMs: 0 } : {}) },
    ...(plan.formatVersion===5 ? {skill:{cooldownMs:0,nextSerial:1,ordinaryFirst:false,cast:null}} : {}),
    ...(hasOrdinaryCombat(plan) ? { ai: createMobAiState(), ordinaryAttack: null, projectile: null } : {}) };
}

export function spawnSkillMobs(runtime,parent,binding) {
  const {plan}=runtime, position=mobPosition(plan,parent);
  const hit=findLandingSegment(position.worldX,position.worldY-1,plan.worldBounds.bottom,plan.footholdCollisionPlan.segments);
  const route=mapLookups(plan).routes.get(parent.motion.routeId);
  if (!hit || !route?.segments.some(s=>s.supportId===hit.footholdId && position.worldX>=s.left && position.worldX<=s.right)) return;
  const support=plan.footholdCollisionPlan.segments.find(s=>s.id===hit.footholdId);
  const live=runtime.mobs.filter(m=>m.combat.life==='alive');
  const targets=summonTemplates(binding);
  requireMob(targets.every(id=>plan.templates.some(t=>t.templateId===id && t.motionKind==='ground')),
    'missing ground summon template');
  const available=Math.min(targets.length,80-live.length,binding.sourceFields.limit-runtime.mobs.filter(m=>m.summon?.owner===parent.instanceId).length);
  const serial=parent.skill.cast.serial, orders=new Set(runtime.mobs.map(m=>m.summon?.placement.sourceOrder));
  if (runtime.mobs.some(m=>m.summon?.owner===parent.instanceId && m.summon.serial===serial)) return;
  for (let slot=0;slot<available;slot++) {
    let sourceOrder=900000;while(orders.has(sourceOrder)) sourceOrder++;
    if (sourceOrder>900079) break;
    orders.add(sourceOrder);
    const placement={placementId:parent.placementId+':summon:'+serial+':'+slot,templateId:targets[slot],
      sourceOrder,kind:'ground',worldX:position.worldX,worldY:hit.surfaceY,facing:parent.skill.cast.facing,
      routeId:route.routeId,supportId:support.id,depthAnchor:{source:'authored',layer:support.layer,platform:support.platform,footholdId:support.id}};
    const child=createPlacedMob(plan,runtime.instanceGeneration,placement);
    child.summon={owner:parent.instanceId,serial,slot,placement,bornMs:runtime.simulationTimeMs};
    runtime.mobs.push(child);
  }
}

export function captureSnapshot(active) {
  const plan = validateMapSimulationPlan(active.plan);
  if (hasOrdinaryCombat(plan)) return prepareMapRuntimeDeparture(active).snapshot;
  const snapshot = { formatVersion: 3, mapId: plan.mapId, compatibilityStamp: plan.compatibilityStamp,
    instanceGeneration: active.instanceGeneration, simulationTimeMs: active.simulationTimeMs, attackRngState: active.attackRngState, mobs: active.mobs };
  return copyMapRuntimeSnapshot(plan, snapshot);
}

/** Validate active transient fields as well as the persistent population. Does not normalize it. */
export function validateMapRuntime(runtime) {
  const plan = validateMapSimulationPlan(runtime.plan);
  checkSnapshot(plan, { formatVersion: plan.formatVersion, mapId: plan.mapId,
    compatibilityStamp: plan.compatibilityStamp, instanceGeneration: runtime.instanceGeneration,
    simulationTimeMs: runtime.simulationTimeMs, attackRngState: runtime.attackRngState, mobs: runtime.mobs,
    ...(plan.formatVersion === 5 ? { skillRandom: runtime.skillRandom } : {}),
    ...(hasOrdinaryCombat(plan) ? { combatContext: runtime.combatContext } : {}) }, { active: true });
  return runtime;
}

/** Private source candidate only. DR-06 must settle the player cast first and install only on success. */
export function prepareMapRuntimeDeparture(runtime) {
  const plan = validateMapSimulationPlan(runtime.plan); requireMob(hasOrdinaryCombat(plan), 'departure requires an ordinary combat map');
  validateMapRuntime(runtime);
  const draft = { ...runtime, combatContext: runtime.combatContext ? { ...runtime.combatContext } : null, mobs: structuredClone(runtime.mobs) };
  for (const mob of draft.mobs) {
    delete mob.combat.freezeMs;
    finishMobSkill(plan,mob);
    if (mob.skill?.mist) delete mob.skill.mist;
    if (mob.skill?.buffs) delete mob.skill.buffs;
    if (mob.summon) mob.summon.bornMs=null;
    if (mob.ordinaryAttack || mob.projectile) leaveMobOrdinaryOccupancy(plan, mob, { cancelled: true });
    if (mob.ai.target && mob.ai.aggroRemainingMs === 0) disengageMobCombat(plan, mob);
  }
  validateMapRuntime(draft);
  const mobs = draft.mobs.map(({ ordinaryAttack, projectile, ai, ...mob }) => {
    const { target, ...memory } = ai;
    return { ...mob, ai: { targetSessionToken: target?.playerSessionToken ?? null, ...memory } };
  });
  const snapshot = copyMapRuntimeSnapshot(plan, { formatVersion: plan.formatVersion, mapId: plan.mapId, compatibilityStamp: plan.compatibilityStamp,
    ...(plan.formatVersion === 5 ? { skillRandom: draft.skillRandom } : {}),
    instanceGeneration: draft.instanceGeneration, simulationTimeMs: draft.simulationTimeMs, attackRngState: draft.attackRngState, mobs });
  return { runtime: draft, snapshot };
}

/** Validate and own a snapshot without constructing a second active runtime. */
export function copyMapRuntimeSnapshot(inputPlan, snapshot) {
  const plan = validateMapSimulationPlan(inputPlan);
  checkSnapshot(plan, snapshot);
  return freezeDeep(structuredClone(snapshot));
}

export function restoreSnapshot(inputPlan, snapshot, { combatContext, timing } = {}) {
  // Invalid plans and unexpected programming exceptions are not cache misses.
  const plan = sessionPlan(inputPlan, timing);
  try {
    // Before all three boss bindings were admitted its only clock belonged to 123/8.
    if (plan.formatVersion===5 && plan.mapId==='211040101' && snapshot?.mobs?.some?.(m=>
      m?.templateId==='8220001' && m.skill?.nextSerial>1 && m.skill.cursor===undefined)) {
      snapshot=structuredClone(snapshot);
      for (const m of snapshot.mobs.filter(m=>m.templateId==='8220001' && m.skill?.nextSerial>1 && m.skill.cursor===undefined)) {
        m.skill.extraCooldowns=[m.skill.cooldownMs,0];m.skill.cooldownMs=0;m.skill.cursor=2;
      }
    }
    checkSnapshot(plan, snapshot);
  }
  catch (error) {
    if (error instanceof MobContractError) return { kind: "invalid-snapshot", reason: error.message };
    throw error;
  }
  const mobs = structuredClone(snapshot.mobs);
  if (hasOrdinaryCombat(plan)) {
    validateMobTargetContext(combatContext);
    for (const mob of mobs) {
      const { targetSessionToken, ...memory } = mob.ai;
      const remembered = targetSessionToken === combatContext.playerSessionToken && mob.combat.life === 'alive' && memory.aggroRemainingMs > 0;
      mob.ai = { target: remembered ? { ...combatContext } : null, ...memory };
      mob.ordinaryAttack = mob.projectile = null;
      if (!remembered) {
        mob.ai.aggroRemainingMs = mob.ai.blockedMs = 0;
        if (targetSessionToken !== null && mob.motion.kind === 'free') mob.motion.goalRemainingMs = 0;
      }
    }
  }
  const runtime = { plan, instanceGeneration: snapshot.instanceGeneration, simulationTimeMs: snapshot.simulationTimeMs,
    ...(plan.formatVersion === 5 ? { skillRandom: Object.freeze({ ...snapshot.skillRandom }) } : {}),
    attackRngState: restoreAttackRandom(snapshot.attackRngState), mobs,
    ...(hasOrdinaryCombat(plan) ? { combatContext: { ...combatContext } } : {}) };
  validateMapRuntime(runtime); return { kind: "restored", runtime };
}

/** Recompute derived positions; snapshots do not carry a second ground position authority. */
export function mobPosition(plan, mob) {
  const p = mobPlacement(plan,mob);
  requireMob(p, "missing placement");
  if (mob.motion.kind === "ground") return groundPosition(plan,
    mapLookups(plan).routes.get(mob.motion.routeId), mob.motion.distancePx);
  return mob.motion.kind === "free" ? { worldX: mob.motion.worldX, worldY: mob.motion.worldY }
    : { worldX: p.worldX + mob.motion.offsetX, worldY: p.worldY };
}

export function mobActionFrame(plan, mob) {
  if (mob.combat.life === "retired") return null;
  const action = mapLookups(plan).templates.get(mob.templateId).actions[mob.action];
  return mobActionTiming(action, mob.actionElapsedMs);
}

/** Source alpha is sampled at the business frame age, never a renderer clock. */
export function mobOpacity(plan, mob, timing = mobActionFrame(plan, mob)) {
  if (!timing) return 0;
  const template = mapLookups(plan).templates.get(mob.templateId), action = template.actions[mob.action];
  const alpha = template.attack.alpha[mob.action][timing.frameIndex];
  if (!alpha) return 255;
  const phase = action.playback.mode === "freeze-first" ? 0 : action.playback.mode === "loop"
    ? mob.actionElapsedMs % mobActionDuration(action) : mob.actionElapsedMs;
  const local = phase - action.frames.slice(0, timing.frameIndex).reduce((n, f) => n + f.durationMs, 0);
  return Math.floor(alpha.a0 + (alpha.a1 - alpha.a0) * Math.max(0, Math.min(1, local / action.frames[timing.frameIndex].durationMs)));
}
