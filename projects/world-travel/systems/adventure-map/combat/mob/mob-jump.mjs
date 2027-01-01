import {traceMobJump} from '../../../../../../src/simulation/movement/mob-jump.mjs';
import {resolveSimulationTiming} from '../../../../../../src/simulation/timing/simulation-timing.mjs';
import {groundPosition, mapLookups} from '../../map/map-simulation-plan.mjs';
import {list, number, oneOf, record, requireMob} from './mob-contract.mjs';
import {aboveOtherGroup,advanceControl,CONTROL_MS,drawControl,drawWalkPatrol} from './mob-flight.mjs';

// Airborne snapshots contain the takeoff route/distance, heading and tick.
// Coordinates and landing are always derived from the reviewed terrain.
const arcs = new WeakMap();
function trajectory(plan, motion, direction, timing) {
  const clock = resolveSimulationTiming(timing);
  let cache = arcs.get(plan);
  if (!cache) arcs.set(plan, cache = new Map());
  const key = clock.fixedStepMs + '/' + motion.routeId + '/' + motion.distancePx + '/' + direction;
  if (!cache.has(key)) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(key, predict(plan, motion, direction, clock));
  }
  return cache.get(key);
}

function predict(plan, motion, direction, timing) {
  const index = mapLookups(plan), from = index.routes.get(motion.routeId);
  const start = groundPosition(plan, from, motion.distancePx);
  const support = index.supports.get(start.supportId);
  const arc = traceMobJump({...plan.mobJump, timing, x: start.worldX, y: start.worldY,
    vx: direction * plan.mobJump.walkSpeed, bounds: plan.worldBounds,
    segments: plan.footholdCollisionPlan.segments.filter(s => s.layer === support.layer)});
  if (!arc) return null;
  const floor = index.supports.get(arc.supportId);
  // The map's pre-split depth intervals admit the original order key only.
  if (floor.platform !== support.platform) return null;
  const {x} = arc.path.at(-1);
  for (const route of [from, ...plan.routes]) {
    const part = route.segments.find(s => s.supportId === arc.supportId && x >= s.left && x <= s.right);
    if (!part) continue;
    // Never use an overlapping patrol interval as a shortcut around the
    // authored boundary on the same continuous stretch of ground.
    if (route !== from && (from.segments.some(s => s.supportId === arc.supportId) ||
        route.segments.some(s => {
          const seg = index.supports.get(s.supportId);
          return seg.layer !== support.layer || seg.platform !== support.platform;
        }))) continue;
    const distancePx = part.startDistancePx + (x - part.left);
    if (groundPosition(plan,route,distancePx).supportId !== arc.supportId) continue;
    return {path:arc.path, routeId:route.routeId, distancePx};
  }
  return null;
}

// Retain only the cross-route takeoffs since the authored route, erasing
// loops. Replaying these with the same terrain proves the destination can
// be reached even after the target lease and its jump latch have expired.
function validateCrossings(plan, placement, m) {
  const index = mapLookups(plan);
  let routeId = placement.routeId;
  const seen = new Set([routeId]);
  for (const step of list(m.crossings, plan.routes.length - 1)) {
    record(step, ['routeId', 'distancePx', 'direction']);
    requireMob(step.routeId === routeId, 'disconnected jump route');
    number(step.distancePx, 0, index.routes.get(routeId).lengthPx);
    oneOf(step.direction, [-1, 0, 1]);
    const landing = trajectory(plan, step, step.direction);
    requireMob(landing && !seen.has(landing.routeId), 'unreachable jump landing');
    routeId = landing.routeId;
    seen.add(routeId);
  }
  requireMob(routeId === m.routeId, 'snapshot route mismatch');
}

export function validateGroundMotion(plan, placement, template, m, mob) {
  const enabled = plan.mobJump && template.actions.jump;
  record(m, ['kind','routeId','distancePx','direction'], enabled ? ['air','jumped','crossings'] : []);
  const index = mapLookups(plan), route = index.routes.get(m.routeId);
  if (m.routeId !== placement.routeId) {
    requireMob(enabled && route, 'snapshot route mismatch');
    const anchor = index.supports.get(route.segments[0].supportId);
    requireMob(anchor.layer === placement.depthAnchor.layer && anchor.platform === placement.depthAnchor.platform,
      'foreign jump landing depth');
    validateCrossings(plan, placement, m);
  } else requireMob(!Object.hasOwn(m, 'crossings'), 'redundant jump route');
  number(m.distancePx, 0, route.lengthPx);
  oneOf(m.direction, [-1, 1]);
  requireMob((m.distancePx !== 0 || m.direction === 1) &&
    (m.distancePx !== route.lengthPx || m.direction === -1), 'endpoint direction must face inward');
  if (Object.hasOwn(m, 'jumped')) requireMob(m.jumped === true, 'invalid jump latch');
  if (Object.hasOwn(m, 'air')) {
    record(m.air, ['tick','direction']);
    oneOf(m.air.direction, [-1, 0, 1]);
    const arc = trajectory(plan, m, m.air.direction);
    requireMob(arc && !mob.ordinaryAttack && !mob.skill?.cast && mob.combat.life !== 'retired', 'invalid airborne state');
    number(m.air.tick, 1, arc.path.length - 2, true);
  }
}

export function groundMobPosition(plan, m, timing) {
  const origin = groundPosition(plan, mapLookups(plan).routes.get(m.routeId), m.distancePx);
  if (!m.air) return origin;
  const point = trajectory(plan, m, m.air.direction, timing).path[m.air.tick];
  return {worldX:point.x, worldY:point.y, supportId:origin.supportId};
}

// Patrol draws use only the map clock and authored placement. Pausing, reloading
// or changing roster order cannot consume the combat RNG or shift another mob.
export function patrolJump(plan, mob, p, timeMs, timing) {
  const clock = resolveSimulationTiming(timing);
  const cfg = plan.mobJump;
  if (!cfg?.patrolPeriodTicks || mob.summon || mob.ai.target || mob.combat.pose !== 'patrol' ||
      mob.combat.recoil || mob.combat.freezeMs || mob.combat.stunMs || mob.motion.air) return;
  const template = mapLookups(plan).templates.get(mob.templateId);
  if (!template.actions.jump || template.diagnostics?.includes('boss-behavior-disabled')) return;
  const seed = (Number(plan.mapId) ^ Math.imul(p.sourceOrder + 1, 0x9e3779b1)) >>> 0;
  const tick = timeMs / clock.fixedStepMs - 50 - seed % cfg.patrolPeriodTicks;
  if (tick < 0 || tick % cfg.patrolPeriodTicks !== 0) return;
  // v62's untargeted type-2 branch has a one-in-five draw. The independent
  // phase, interval and route restriction are WT choices.
  const turn = tick / cfg.patrolPeriodTicks;
  let value = seed ^ Math.imul(turn + 1, 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  if (((value ^ (value >>> 15)) >>> 0) % cfg.patrolDrawCount) return;
  const m = mob.motion;
  const landing = trajectory(plan, m, m.direction, clock);
  if (landing?.routeId === m.routeId) return m.direction;
}

// The call drawing a direction also consumes the first count (062 7f81c8/835e).
export function patrolControl(plan,mob,template,timing) {
  const {ai,motion:m}=mob;
  if (!advanceControl(ai,resolveSimulationTiming(timing).fixedStepMs)) return;
  if (ai.controlTicks>0) { ai.controlTicks--; return; }
  if (plan.mobJump && template.actions.jump && !mob.summon &&
      !template.diagnostics?.includes('boss-behavior-disabled') && drawControl(ai,5)===0) {
    // 007f1bb0 retains the support velocity with neutral input. WT has
    // no residual ground speed after a stop. Facing is not a walk input.
    const direction=mob.action==='stand' && !ai.heading ? 0 : m.direction;
    const arc=trajectory(plan,m,direction,timing);
    // 007f87ad exits after the request. A rejected WT trajectory must
    // not also draw a new duration and direction on the same sample.
    return arc?.routeId===m.routeId ? direction : undefined;
  }
  const roll=template.actions.jump ? drawControl : drawWalkPatrol;
  ai.controlTicks=Math.floor((1000+roll(ai,2000))/CONTROL_MS)-1;
  ai.heading=roll(ai,3)-1;
  if (ai.heading) {
    const length=mapLookups(plan).routes.get(m.routeId).lengthPx;
    m.direction=m.distancePx===0 ? 1 : m.distancePx===length ? -1 : ai.heading;
    ai.heading=m.direction;
  }
}

export function chaseControl(plan,mob,player,template,timing) {
  const {ai,motion:m,combat:c}=mob;
  if (m.air || c.pose!=='patrol' || c.recoil || c.freezeMs || c.stunMs) return;
  const due=advanceControl(ai,resolveSimulationTiming(timing).fixedStepMs);
  if (!due) return;
  const origin=groundMobPosition(plan,m,timing);
  if (ai.controlTicks>0) {
    ai.controlTicks--;
    if (template.actions.jump && plan.mobJump && player.supportId!=null) {
      const supports=mapLookups(plan).supports, target=supports.get(player.supportId);
      if (target && aboveOtherGroup(plan,origin,supports.get(origin.supportId).platform,player,target.platform) &&
          drawControl(ai,3)===0) {
        const direction=ai.heading || m.direction, arc=trajectory(plan,m,direction,timing);
        // 007f865c clears the heading and count before requesting lift.
        // Decide physical feasibility separately, without a second request.
        ai.controlTicks=0;
        ai.heading=0;
        return arc && (arc.routeId===m.routeId || !mob.summon) ? direction : undefined;
      }
    }
  } else {
    ai.controlTicks=Math.floor((800+drawControl(ai,400))/CONTROL_MS)-1;
    const dx=player.worldX-origin.worldX;
    if (!ai.heading || Math.abs(dx)>=100) ai.heading=dx<0 ? -1 : 1;
    else if (m.distancePx===0 || m.distancePx===mapLookups(plan).routes.get(m.routeId).lengthPx) ai.heading=m.direction;
  }
  // The separate, physically checked gap branch cannot short-circuit the
  // higher-group draw by treating any raised player as a reachable platform.
  if (template.actions.jump) return pursuitJump(plan,mob,player,timing);
}

// Legacy point-only decisions retain the raised-target heuristic. Near a
// ledge only launch if a different, reachable patrol route was found.
export function pursuitJump(plan, mob, player, timing) {
  const m = mob.motion;
  if (m.air || m.jumped || !plan.mobJump || mob.combat.pose !== 'patrol' || mob.combat.recoil ||
      mob.combat.freezeMs || mob.combat.stunMs || !mapLookups(plan).templates.get(mob.templateId).actions.jump) return;
  const origin = groundMobPosition(plan, m, timing), dx = player.worldX - origin.worldX;
  const {jumpSpeed, walkSpeed, gravityAcc} = plan.mobJump;
  const reach = walkSpeed * (2 * jumpSpeed / gravityAcc);
  const gap = dx > 0 ? mapLookups(plan).routes.get(m.routeId).lengthPx - m.distancePx : m.distancePx;
  const rise = origin.worldY - player.worldY;
  const elevated = (plan.mobPursuit!==2 || !Object.hasOwn(player,'supportId')) && rise > plan.ordinaryPolicy.chaseStopDistancePx &&
    rise <= jumpSpeed * jumpSpeed / (2 * gravityAcc) && Math.abs(dx) <= reach;
  const across = gap < reach && Math.abs(dx) > gap;
  if (!elevated && !across) return;
  const direction = Math.abs(dx) < reach / 2 && elevated ? 0 : Math.sign(dx);
  const arc = trajectory(plan, m, direction, timing);
  if (!arc) return;
  if (arc.routeId !== m.routeId) {
    if (mob.summon) return;
    const end = arc.path.at(-1);
    if (Math.hypot(end.x-player.worldX,end.y-player.worldY) < Math.hypot(dx,rise)) return direction;
  } else if (elevated) return direction;
}

export function advanceJump(plan, mob, direction, timing) {
  const m = mob.motion;
  const arc = trajectory(plan, m, direction, timing);
  requireMob(arc, 'jump has no admitted landing');
  // Takeoff already sampled the controller. In flight 007f8379 skips
  // steering and random draws but still reaches the decrement at 007f881d.
  if (m.air && plan.mobPursuit===2 && mob.combat.life==='alive' && mob.combat.pose==='patrol' &&
      !mob.combat.freezeMs && !mob.combat.stunMs && !mob.combat.recoil &&
      advanceControl(mob.ai,resolveSimulationTiming(timing).fixedStepMs) && mob.ai.controlTicks>0) {
    mob.ai.controlTicks--;
  }
  const tick = (m.air?.tick ?? 0) + 1;
  if (!m.air) {
    if (mob.ai?.target) m.jumped = true;
    mob.action = 'jump';
    mob.actionElapsedMs = 0;
  }
  if (tick < arc.path.length - 1) {
    m.air = {tick, direction};
    return;
  }
  delete m.air;
  if (m.routeId !== arc.routeId) {
    const steps = m.crossings ?? [];
    const back = steps.findIndex(step => step.routeId === arc.routeId);
    if (back === 0) delete m.crossings;
    else if (back > 0) m.crossings = steps.slice(0, back);
    else m.crossings = [...steps, {routeId:m.routeId, distancePx:m.distancePx, direction}];
  }
  m.routeId = arc.routeId;
  m.distancePx = arc.distancePx;
  const length = mapLookups(plan).routes.get(m.routeId).lengthPx;
  m.direction = m.distancePx === 0 ? 1 : m.distancePx === length ? -1 : direction || m.direction;
  if (mob.action === 'jump') {
    mob.action = 'stand';
    mob.actionElapsedMs = 0;
  }
}
