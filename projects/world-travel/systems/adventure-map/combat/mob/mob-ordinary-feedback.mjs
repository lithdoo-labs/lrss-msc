import { mapLookups } from '../../map/map-simulation-plan.mjs';
import {mobProjectileVector} from '../../../../../../src/simulation/contact/mob-aim.mjs';
import { mobPlacement } from "./mob-placement.mjs";
import { hasOrdinaryCombat } from "./mob-skill-content.mjs";
import { resolveSimulationTiming } from '../../../../../../src/simulation/timing/simulation-timing.mjs';
import { freezeDeep, number, record, requireMob } from './mob-contract.mjs';
import { validateMapRuntime, mobPosition } from '../../map/map-runtime-state.mjs';
import { sameMobTargetContext } from './mob-combat-state.mjs';
import { playerCenter, validateContactPoint } from '../contact/contact-geometry.mjs';
import { mobWorldOrderKey, compareWorldOrder, validateWorldOrderKey } from '../../../../../../src/content/map/world-order.mjs';
import { reachableMobOrderKeys } from '../../presentation/field/world-depth-plan.mjs';

const owned = new WeakSet(), depths = new WeakMap();
const own = state => { freezeDeep(state); owned.add(state); return state; };
const mobById = (runtime, id) => runtime.mobs.find(m => m.instanceId === id);
const definition = (runtime, mob, action) => {
  const attack = runtime.plan.templates.find(t => t.templateId === mob.templateId)?.ordinaryAttacks.find(a => a.action === action);
  requireMob(attack, 'ordinary feedback action outside current plan'); return attack;
};
const live = (runtime, mob) => mob?.combat.life === 'alive' && mob.ai.aggroRemainingMs > 0
  && sameMobTargetContext(mob.ai.target, runtime.combatContext);
const keyFor = (state, source, serial, kind) => `ordinary:e${state.context.sceneEpoch}:g${state.mapGeneration}:${source}:c${serial}:${kind}`;
const visualFor = (runtime, mob, action) => {
  const track = runtime.plan.mobAttackVisuals?.[mob.templateId];
  return track?.action === action ? track : undefined;
};
function check(state, runtime) {
  requireMob(owned.has(state), 'expected owned ordinary feedback'); validateMapRuntime(runtime);
  requireMob(hasOrdinaryCombat(runtime.plan) && runtime.plan.compatibilityStamp === state.plan.compatibilityStamp
    && runtime.instanceGeneration === state.mapGeneration && sameMobTargetContext(runtime.combatContext, state.context), 'foreign ordinary feedback context');
}
/** Narrow owner selector; captured ball depth must be one of this source's admitted depths. */
export function effectOwnerOrderKey(runtime, owner, playerOrderKey) {
  if (owner === undefined || owner?.kind === 'player') {
    if (owner) record(owner, ['kind']);
    validateWorldOrderKey(playerOrderKey);
    requireMob(playerOrderKey.stableOwnerId === 'player:adventure' && playerOrderKey.attachmentOrder === 0
      && playerOrderKey.lane === 1 && !(playerOrderKey.partition ?? 0), 'invalid player effect owner');
    return playerOrderKey;
  }
  record(owner, ['kind', 'instanceId'], ['depthKey']); requireMob(owner.kind === 'mob', 'invalid effect owner');
  const mob = mobById(runtime, owner.instanceId); requireMob(mob?.combat.life === 'alive', 'retired effect source');
  const placement = mobPlacement(runtime.plan,mob);
  const anchor = mob.motion.kind === 'ground'
    ? mapLookups(runtime.plan).supports.get(mobPosition(runtime.plan, mob).supportId) : placement.depthAnchor;
  const key = owner.depthKey ?? mobWorldOrderKey(placement, anchor);
  validateWorldOrderKey(key);
  if (mob.summon) {
    if (owner.depthKey) {
      const route=mapLookups(runtime.plan).routes.get(placement.routeId);
      requireMob(placement.kind === 'free' ? compareWorldOrder(key,mobWorldOrderKey(placement,anchor)) === 0 :
        route.segments.some(part=>compareWorldOrder(key,mobWorldOrderKey(placement,
        mapLookups(runtime.plan).supports.get(part.supportId)))===0),'unreachable summon depth');
    }
    return key;
  }
  let reachable = depths.get(runtime.plan);
  if (!reachable) { reachable = reachableMobOrderKeys(runtime.plan); depths.set(runtime.plan, reachable); }
  requireMob(reachable[placement.placementId].some(k => compareWorldOrder(k, key) === 0), 'effect depth outside source reachability');
  return key;
}

export function createMobOrdinaryFeedback(runtime) {
  validateMapRuntime(runtime); requireMob(hasOrdinaryCombat(runtime.plan) && runtime.combatContext, 'ordinary feedback requires active v4 context');
  return own({ plan: runtime.plan, context: { ...runtime.combatContext }, mapGeneration: runtime.instanceGeneration,
    atMs: runtime.simulationTimeMs, processed: false, closed: false, lastEventSequence: 0,
    serials: Object.fromEntries(runtime.mobs.map(m => [m.instanceId, 0])), casts: [], effects: [], balls: [], hit: null });
}

/** Preflight against the DR-04 candidate runtime, then install alongside that candidate on success.
 * Old records advance first. Retry/paint callbacks must never call this function.
 */
export function stepMobOrdinaryFeedback(state, runtime, input, timing) {
  const {fixedStepMs} = resolveSimulationTiming(timing);
  const {ordinary, outcome = null, player, tick = runtime.simulationTimeMs / fixedStepMs} = input;
  check(state, runtime); playerCenter(player);
  requireMob(!state.closed, 'ordinary feedback is closed'); number(tick, 0, Number.MAX_SAFE_INTEGER / fixedStepMs, true);
  requireMob(player.targetId === state.context.playerId, 'foreign feedback player');
  const atMs = runtime.simulationTimeMs, delta = state.processed ? fixedStepMs : atMs - state.atMs;
  requireMob((state.processed ? atMs === state.atMs + fixedStepMs : delta === 0 || delta === fixedStepMs), 'ordinary feedback requires each executed tick exactly once');
  record(ordinary, ['starts', 'sourceEffects', 'retiredProjectiles', 'candidates', ...(runtime.plan.formatVersion===5 ? ['skillReleases'] : [])]);
  for (const name of ['starts', 'sourceEffects', 'retiredProjectiles', 'candidates'])
    requireMob(Array.isArray(ordinary[name]) && ordinary[name].length <= runtime.mobs.length, 'ordinary feedback event budget exceeded');
  const serials=Object.fromEntries(runtime.mobs.map(m=>[m.instanceId,state.serials[m.instanceId] ?? 0]));
  const casts = new Map(state.casts.filter(c => live(runtime, mobById(runtime, c.sourceInstanceId))).map(c => [c.sourceInstanceId, c]));
  let effects = state.effects.flatMap(e => {
    const source = mobById(runtime, e.sourceInstanceId), ageMs = e.ageMs + delta;
    if (!live(runtime,source) || ageMs >= (e.track?.endMs ?? e.clip.durationMs)) return [];
    // Before the first birth an interrupted attack has nothing to show.
    // Once launched, the scatter has its own lifetime beyond the body exit.
    if (e.track && e.ageMs < e.track.startMs && source.ordinaryAttack?.serial !== e.castSerial) return [];
    return [{...e, ageMs}];
  });
  let hit = state.hit && state.hit.ageMs + delta < state.hit.clip.durationMs ? { ...state.hit, ageMs: state.hit.ageMs + delta } : null;
  if (hit) {
    if (hit.clip.properties.attach === 1) hit.anchor = playerCenter(player, hit.anchor);
    if (hit.clip.properties.attachfacing === 1) hit.facing = player.frame.facing;
  }
  const starts = new Set();
  for (const e of ordinary.starts) {
    record(e, ['sourceInstanceId', 'castSerial', 'action', 'facing', 'ageMs']);
    const mob = mobById(runtime, e.sourceInstanceId); requireMob(live(runtime, mob) && !starts.has(mob.instanceId), 'foreign/duplicate ordinary start');
    definition(runtime, mob, e.action); number(e.castSerial, (serials[mob.instanceId] ?? 0) + 1, Number.MAX_SAFE_INTEGER, true);
    requireMob(e.castSerial === mob.ai.nextAttackSerial - 1 && mob.ordinaryAttack?.serial === e.castSerial
      && mob.ordinaryAttack.facing === e.facing && e.ageMs === 0, 'stale ordinary start');
    starts.add(mob.instanceId); serials[mob.instanceId] = e.castSerial; casts.set(mob.instanceId, { ...e });
  }
  const emitted = new Set();
  for (const e of ordinary.sourceEffects) {
    record(e, ['sourceInstanceId', 'castSerial', 'action', 'facing', 'sourcePoint', 'ageMs']); validateContactPoint(e.sourcePoint);
    const mob = mobById(runtime, e.sourceInstanceId), cast = casts.get(e.sourceInstanceId);
    requireMob(live(runtime, mob) && cast?.castSerial === e.castSerial && cast.action === e.action && cast.facing === e.facing
      && !cast.effectEmitted && !emitted.has(mob.instanceId) && e.ageMs === 0, 'stale/duplicate ordinary source effect');
    const a = definition(runtime, mob, e.action), position = mobPosition(runtime.plan, mob);
    const track = visualFor(runtime,mob,e.action);
    requireMob(a.clips.effect && position.worldX === e.sourcePoint.worldX && position.worldY === e.sourcePoint.worldY, 'invalid source effect birth');
    casts.set(mob.instanceId, { ...cast, effectEmitted: true }); emitted.add(mob.instanceId);
    effects = effects.filter(old => old.sourceInstanceId !== mob.instanceId);
    effects.push({ sourceInstanceId: mob.instanceId, castSerial: e.castSerial, key: keyFor(state, mob.instanceId, e.castSerial, 'effect'),
      clip: a.clips.effect, anchor: { ...e.sourcePoint }, facing: e.facing, ageMs: 0,
      ...(track?.scatter && {track}) });
  }
  const balls = [];
  for (const mob of runtime.mobs) if (mob.projectile && live(runtime, mob)) {
    const b = mob.projectile, cast = casts.get(mob.instanceId), old = state.balls.find(e => e.sourceInstanceId === mob.instanceId && e.castSerial === b.castSerial);
    requireMob(cast?.castSerial === b.castSerial, 'projectile feedback requires its accepted start');
    const a = definition(runtime, mob, cast.action);
    requireMob(a.clips.ball && b.facing === cast.facing, 'invalid ordinary ball clip');
    const track = visualFor(runtime,mob,cast.action);
    const vector = track?.rotatePeriod && runtime.plan.mobPursuit === 2
      ? mobProjectileVector(b,a.projectile.maxDistance) : b.direction;
    const owner = old?.owner ?? { kind: 'mob', instanceId: mob.instanceId,
      depthKey: effectOwnerOrderKey(runtime, { kind: 'mob', instanceId: mob.instanceId }) };
    balls.push({ sourceInstanceId: mob.instanceId, castSerial: b.castSerial, key: keyFor(state, mob.instanceId, b.castSerial, 'ball'),
      clip: a.clips.ball, anchor: { ...b.position }, facing: b.facing, ageMs: b.ageMs, owner,
      ...(track?.rotatePeriod && {track,
        rotateStartTurns:Math.atan2(-vector.y,-vector.x)/(2*Math.PI)}) });
  }
  let sequence = state.lastEventSequence;
  if (outcome) {
    requireMob(outcome.sceneEpoch === state.context.sceneEpoch && outcome.targetId === state.context.playerId
      && outcome.contactAtMs === tick * fixedStepMs && outcome.tick === tick, 'stale incoming feedback');
    const parts = outcome.eventId?.split(':');
    requireMob(parts?.length === 2 && parts[0] === String(state.context.sceneEpoch) && /^[1-9][0-9]*$/u.test(parts[1]), 'invalid incoming feedback event');
    number(Number(parts[1]), sequence + 1, Number.MAX_SAFE_INTEGER, true); sequence = Number(parts[1]);
    requireMob((outcome.kind === 'miss' && outcome.amount === 0) || (outcome.kind === 'damage'
      && Number.isSafeInteger(outcome.amount) && outcome.amount > 0), 'invalid incoming feedback result');
    if (outcome.kind === 'damage') {
      hit = null; // Every actual positive incoming replaces the prior player hit, including contact without a clip.
      if (outcome.sourceKind === 'ordinary') {
        const mob = mobById(runtime, outcome.sourceInstanceId), cast = casts.get(outcome.sourceInstanceId);
        requireMob(live(runtime, mob) && cast?.castSerial === outcome.castSerial && cast.action === outcome.action
          && outcome.contextRevision === state.context.contextRevision && outcome.targetSessionToken === state.context.playerSessionToken, 'foreign ordinary hit');
        const clip = definition(runtime, mob, outcome.action).clips.hit;
        if (clip) {
          const anchor = playerCenter(player); requireMob(anchor, 'positive ordinary hit requires current main box');
          hit = { key: `${keyFor(state, mob.instanceId, cast.castSerial, 'hit')}:${outcome.eventId}`, sourceInstanceId: mob.instanceId,
            castSerial: cast.castSerial, clip, anchor, facing: clip.properties.attachfacing === 1 ? player.frame.facing : cast.facing, ageMs: 0 };
        }
      }
    }
  }
  requireMob(effects.length <= runtime.mobs.length && balls.length <= runtime.mobs.length, 'ordinary feedback capacity exceeded');
  return own({ ...state, atMs, processed: true, lastEventSequence: sequence, serials, casts: [...casts.values()], effects, balls, hit });
}

/** Successful portal/Frame close clears transient presentation without resetting serial/event floors. */
export function clearMobOrdinaryFeedback(state) {
  requireMob(owned.has(state), 'expected owned ordinary feedback');
  return own({ ...state, closed: true, casts: [], effects: [], balls: [], hit: null });
}
export function assertMobOrdinaryFeedback(state, runtime) { check(state, runtime); return state; }

/** Instant outgoing cancellation may kill a source outside a business tick; do not age player hits. */
export function pruneMobOrdinaryFeedback(state, runtime) {
  check(state,runtime);
  const keep=e=>live(runtime,mobById(runtime,e.sourceInstanceId));
  return own({...state,casts:state.casts.filter(keep),effects:state.effects.filter(keep),balls:state.balls.filter(keep)});
}
