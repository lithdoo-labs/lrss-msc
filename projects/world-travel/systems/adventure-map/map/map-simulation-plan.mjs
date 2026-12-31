/** Immutable Mob business plan. No renderer, timers, images or Node imports.
 * Like the existing foothold contract, SHA-256 verification is build-time.
 */
import { isReviewedSkillMap, hasOrdinaryCombat } from "../combat/mob/mob-skill-content.mjs";
import { validateMobAttack } from "../combat/mob/mob-attack-plan.mjs";
import { PLAYER_ATTACK_POLICY, M85_PLAYER_ATTACK_POLICY, assertAdoptedValue } from "../combat/player/player-attack-policy.mjs";
import { MOB_ORDINARY_POLICY } from '../combat/mob/mob-ordinary-attack-policy.mjs';
import { validateOrdinaryAttack, ordinaryBodyAppearance } from '../combat/mob/mob-ordinary-attack-plan.mjs';
import { contains, freezeDeep, id, list, number, oneOf, record, rect, requireMob, stamp, uniqueBy } from "../combat/mob/mob-contract.mjs";
import { FOOTHOLD_COLLISION_PLAN_MAX_SEGMENTS, footholdYAtX } from "../../../../../src/simulation/movement/foothold-collision-plan.mjs";
import { validateMobAppearance } from "../../../../../src/presentation/components/ms-mob/src/validate.mjs";
import { MOB_RENDER_LIMITS } from "../../../../../src/presentation/components/ms-mob/src/limits.mjs";
import { CONTACT_POLICY, validateMobContact } from "../combat/contact/contact-plan.mjs";

export const MOB_PLAN_LIMITS = Object.freeze({ maxInstances: 128, maxTemplates: 16,
  maxImages: MOB_RENDER_LIMITS.maxImages, maxDecodedBytes: MOB_RENDER_LIMITS.maxDecodedBytes, maxFramesPerAction: MOB_RENDER_LIMITS.maxFramesPerAction });
export const MOB_POLICY = Object.freeze({ id: "map-patrol-v1", snapshotFormat: 2, inactiveMode: "paused",
  mediumPolicy: "map-swim-v1", boundsPolicy: "mob-world-bounds-v1",
  rngAlgorithm: "xorshift32-v1", depthPolicy: "spawn-anchor-v1", contactPolicy: CONTACT_POLICY });
export const M85_MOB_POLICY = freezeDeep({ ...MOB_POLICY, id: MOB_ORDINARY_POLICY.policyId, snapshotFormat: MOB_ORDINARY_POLICY.snapshotFormat });
const validated = new WeakSet();
/** v4 metadata gate is available before DR-03 adds the complete v4 state validator. */
export function assertSnapshotPlanCompatibility(inputPlan, snapshot) {
  const plan = validateMapSimulationPlan(inputPlan);
  requireMob(snapshot && snapshot.formatVersion === (hasOrdinaryCombat(plan) ? plan.ordinaryPolicy.snapshotFormat : 3)
    && snapshot.mapId === plan.mapId && snapshot.compatibilityStamp === plan.compatibilityStamp, 'incompatible snapshot');
}
export const resolveMobMedium = (environment) => environment.swim === 1 ? "water" : "air";

function validateMotionConfig(config) {
  record(config, ["policy", "physicsVersion", "referenceMass", "groundBaseSpeedPxPerSec", "waterGroundMultiplier", "air", "water"]);
  oneOf(config.policy, ["mob-motion-product-v1"]); stamp(config.physicsVersion);
  number(config.referenceMass, 1, 10000); number(config.groundBaseSpeedPxPerSec, 0, 1000);
  number(config.waterGroundMultiplier, 0, 1);
  for (const medium of ["air", "water"]) {
    const p = config[medium];
    record(p, ["maxSpeedPxPerSec", "maxAccelerationPxPerSec2", "responseTimeSec", "linearDragPerSec", "arrivalRadiusPx", "facingEpsilonPxPerSec", "goalLeaseMs"]);
    number(p.maxSpeedPxPerSec, 0, 1000); number(p.maxAccelerationPxPerSec2, 0, 10000);
    number(p.responseTimeSec, 0.01, 10); number(p.linearDragPerSec, 0, 100);
    number(p.arrivalRadiusPx, 0, 256); number(p.facingEpsilonPxPerSec, 0, 100);
    number(p.goalLeaseMs, 1, 60000, true);
  }
}

function validateTemplate(t, resources, ordinary) {
  record(t, ["templateId", "contentStamp", "motionKind", "speedPercent", "mirroring", "actions", "contact", "attack", "diagnostics",
    ...(ordinary ? ['artworkId', 'ordinaryAttacks', 'auxiliaryResources'] : [])]);
  id(t.templateId); stamp(t.contentStamp); oneOf(t.motionKind, ["stationary", "ground", "free"]);
  number(t.speedPercent, 0, 1_000_100);
  oneOf(t.mirroring, ["fixed", "directional"]);
  for (const d of list(t.diagnostics, 2)) oneOf(d, ["boss-behavior-disabled", "remove-after-disabled"]);
  const names = [...(t.motionKind === "free" ? ["fly"] : t.motionKind === "ground" ? ["stand", "move"] : ["stand"]), "hit1", "die1"];
  if (ordinary) {
    requireMob(/^[0-9]{7}$/u.test(t.artworkId), 'invalid ordinary artwork');
    list(t.ordinaryAttacks, 8); uniqueBy(t.ordinaryAttacks, 'action');
    for (const attack of t.ordinaryAttacks) {
      validateOrdinaryAttack(attack, t); names.push(attack.action);
      assertAdoptedValue(t.actions[attack.action], ordinaryBodyAppearance(attack.body));
      assertAdoptedValue(t.attack.alpha[attack.action], attack.body.frames.map(f => f.alpha));
    }
    const expectedAux = new Map();
    for (const attack of t.ordinaryAttacks) for (const clip of Object.values(attack.clips)) for (const frame of clip.frames) {
      const ref = { ...frame.resource, width: frame.width, height: frame.height };
      const prior = expectedAux.get(ref.key); if (prior) assertAdoptedValue(prior, ref);
      expectedAux.set(ref.key, ref);
    }
    assertAdoptedValue(t.auxiliaryResources, [...expectedAux.values()].sort((a, b) => a.key.localeCompare(b.key)));
    for (const ref of t.auxiliaryResources) {
      const frame = { width: ref.width, height: ref.height, resource: { namespace: ref.namespace, key: ref.key, contentVersion: ref.contentVersion } };
      const prior = resources.get(ref.key); if (prior) assertAdoptedValue(prior, frame);
      resources.set(ref.key, frame);
    }
  }
  record(t.actions, names);
  validateMobAppearance({ mirroring: t.mirroring, actions: t.actions }, { ordinary });
  validateMobContact(t.contact, t.actions);
  validateMobAttack(t.attack, t);
  for (const action of Object.values(t.actions)) for (const frame of action.frames) {
    const ref = frame.resource, prior = resources.get(ref.key);
    requireMob(!prior || (prior.width === frame.width && prior.height === frame.height
      && prior.resource.contentVersion === ref.contentVersion), "conflicting Mob image declaration");
    resources.set(ref.key, frame);
  }
}

function validateTerrain(terrain) {
  record(terrain, ["formatVersion", "hash", "segments"]); oneOf(terrain.formatVersion, [1]); stamp(terrain.hash);
  for (const s of list(terrain.segments, FOOTHOLD_COLLISION_PLAN_MAX_SEGMENTS)) {
    record(s, ["id", "layer", "platform", "x1", "x2", "y1", "y2", "prev", "next"], ["friction", "force", "forbidFallDown"]);
    for (const key of ["id", "layer", "platform", "prev", "next"]) number(s[key], 0, 1_000_000, true);
    for (const key of ["x1", "x2", "y1", "y2"]) number(s[key], -1_000_000, 1_000_000);
    requireMob(s.x1 !== s.x2 || s.y1 !== s.y2, "zero length foothold");
    if (s.friction !== undefined) number(s.friction, 0, 100);
    if (s.force !== undefined) number(s.force, -1_000_000, 1_000_000);
    if (s.forbidFallDown !== undefined) oneOf(s.forbidFallDown, [true, false]);
  }
  const segments = uniqueBy(terrain.segments, "id");
  for (const s of segments.values()) for (const link of [s.prev, s.next]) {
    requireMob(link === 0 || segments.has(link), "dangling foothold link");
  }
  return segments;
}

function validateRoute(route, segments) {
  record(route, ["routeId", "lengthPx", "segments"]); id(route.routeId); number(route.lengthPx, Number.MIN_VALUE, 2_000_000);
  requireMob(list(route.segments, 512).length > 0, "empty route");
  const seen = new Set(); let previous = null; let distance = 0;
  for (const part of route.segments) {
    record(part, ["supportId", "left", "right", "startDistancePx"]);
    const s = segments.get(part.supportId);
    requireMob(s && s.x1 !== s.x2 && !seen.has(s.id), "invalid or repeated route support"); seen.add(s.id);
    number(part.left, Math.min(s.x1, s.x2), Math.max(s.x1, s.x2));
    number(part.right, part.left, Math.max(s.x1, s.x2));
    requireMob(part.left < part.right && part.startDistancePx === distance, "invalid route interval");
    if (previous) {
      const p = segments.get(previous.supportId);
      requireMob(previous.right === part.left && p.layer === s.layer && p.platform === s.platform
        && footholdYAtX(p, previous.right) === footholdYAtX(s, part.left)
        && [p.prev, p.next].includes(s.id) && [s.prev, s.next].includes(p.id), "discontinuous route");
    }
    distance += part.right - part.left; previous = part;
  }
  requireMob(distance === route.lengthPx, "route length mismatch");
}

export function validateMapSimulationPlan(value) {
  if (validated.has(value) || isReviewedSkillMap(value)) return value;
  const ordinary = value?.formatVersion === 4;
  record(value, ["formatVersion", "mapId", "compatibilityStamp", "policy", "attackPolicy", "mapEnvironment", "worldBounds", "boundsSource",
    "footholdCollisionPlan", "motionConfig", "placements", "templates", "routes", "excludedPlacements", "placementSourceVersion",
    ...(ordinary ? ['ordinaryPolicy', 'ordinaryContentStamp'] : [])]);
  oneOf(value.formatVersion, [3, 4]);
  assertAdoptedValue(value.attackPolicy, ordinary ? M85_PLAYER_ATTACK_POLICY : PLAYER_ATTACK_POLICY); requireMob(typeof value.mapId === "string" && /^\d{9}$/u.test(value.mapId), "invalid map id"); stamp(value.compatibilityStamp);
  assertAdoptedValue(value.policy, ordinary ? M85_MOB_POLICY : MOB_POLICY);
  if (ordinary) { assertAdoptedValue(value.ordinaryPolicy, MOB_ORDINARY_POLICY); stamp(value.ordinaryContentStamp); }
  const env = value.mapEnvironment;
  record(env, ["swim", "contentVersion"]); oneOf(env.swim, [0, 1]); stamp(env.contentVersion);
  stamp(value.placementSourceVersion); rect(value.worldBounds); oneOf(value.boundsSource, ["vr", "minimap", "foothold"]);
  validateMotionConfig(value.motionConfig);
  const segments = validateTerrain(value.footholdCollisionPlan);
  const resources = new Map();
  list(value.templates, MOB_PLAN_LIMITS.maxTemplates).forEach((t) => validateTemplate(t, resources, ordinary));
  const templates = uniqueBy(value.templates, "templateId");
  for (const t of templates.values()) for (const medium of ["air", "water"]) {
    number(mobSpeed(value, t, medium), 0, 1000);
  }
  requireMob(resources.size <= MOB_PLAN_LIMITS.maxImages, "too many Mob images");
  requireMob([...resources.values()].reduce((n, f) => n + f.width * f.height * 4, 0)
    <= MOB_PLAN_LIMITS.maxDecodedBytes, "Mob decoded image budget exceeded");
  list(value.routes, MOB_PLAN_LIMITS.maxInstances).forEach((route) => validateRoute(route, segments));
  const routes = uniqueBy(value.routes, "routeId");
  list(value.placements, MOB_PLAN_LIMITS.maxInstances); const usedTemplates = new Set(); const usedRoutes = new Set();
  uniqueBy(value.placements, "placementId"); uniqueBy(value.placements, "sourceOrder");
  for (const p of value.placements) {
    const common = ["placementId", "templateId", "sourceOrder", "kind", "worldX", "worldY", "facing", "depthAnchor"];
    record(p, [...common, ...(p.kind === "ground" ? ["routeId", "supportId"] : p.kind === "free" ? ["roamingBounds", "seed32"] : [])]);
    id(p.placementId); id(p.templateId); number(p.sourceOrder, 0, 1_000_000, true);
    oneOf(p.kind, ["stationary", "ground", "free"]); oneOf(p.facing, ["left", "right"]);
    number(p.worldX, -1_000_000, 1_000_000); number(p.worldY, -1_000_000, 1_000_000);
    requireMob(p.kind === "stationary" || contains(value.worldBounds, p.worldX, p.worldY), "spawn outside world bounds");
    const t = templates.get(p.templateId); requireMob(t, "missing template"); usedTemplates.add(p.templateId);
    requireMob(p.kind === t.motionKind || (p.kind === "stationary" && t.motionKind === "ground"), "motion kind mismatch");
    const anchor = p.depthAnchor;
    record(anchor, ["source", "layer", "platform"], ["footholdId"]);
    oneOf(anchor.source, ["authored", "derived-nearest", "explicit-map-policy"]);
    number(anchor.layer, 0, 1_000_000, true); number(anchor.platform, 0, 1_000_000, true);
    if (anchor.source !== "explicit-map-policy" || anchor.footholdId !== undefined) {
      const s = segments.get(anchor.footholdId);
      requireMob(s && s.x1 !== s.x2 && s.layer === anchor.layer && s.platform === anchor.platform, "invalid depth anchor");
    }
    if (p.kind === "ground") {
      const route = routes.get(p.routeId); requireMob(route, "missing route"); usedRoutes.add(p.routeId);
      requireMob(route.segments.some((s) => s.supportId === p.supportId && p.worldX >= s.left && p.worldX <= s.right), "invalid initial route position");
    } else if (p.kind === "stationary" && anchor.source === "authored") {
      requireMob(p.worldY === footholdYAtX(segments.get(anchor.footholdId), p.worldX),
        "stationary position must match authored support");
    } else if (p.kind === "free") {
      rect(p.roamingBounds); number(p.seed32, 1, 0xffffffff, true);
      requireMob(contains(value.worldBounds, p.roamingBounds.left, p.roamingBounds.top)
        && contains(value.worldBounds, p.roamingBounds.right, p.roamingBounds.bottom)
        && contains(p.roamingBounds, p.worldX, p.worldY), "invalid roaming bounds");
    }
  }
  requireMob(usedTemplates.size === templates.size && usedRoutes.size === routes.size, "unowned template or route");
  const allIds = new Set(value.placements.map((p) => p.placementId));
  const allOrders = new Set(value.placements.map((p) => p.sourceOrder));
  for (const p of list(value.excludedPlacements, MOB_PLAN_LIMITS.maxInstances)) {
    record(p, ["placementId", "sourceOrder", "reason"]); id(p.placementId); number(p.sourceOrder, 0, 1_000_000, true);
    oneOf(p.reason, ["hidden"]);
    requireMob(!allIds.has(p.placementId) && !allOrders.has(p.sourceOrder), "duplicate excluded placement");
    allIds.add(p.placementId); allOrders.add(p.sourceOrder);
  }
  // Own the data: validation must neither freeze nor retain caller-owned mutable inputs.
  const owned = freezeDeep(structuredClone(value)); validated.add(owned); return owned;
}

export function mobSpeed(plan, template, medium = resolveMobMedium(plan.mapEnvironment)) {
  if (template.motionKind === "stationary") return 0;
  const config = plan.motionConfig;
  const base = template.motionKind === "free" ? config[medium].maxSpeedPxPerSec
    : config.groundBaseSpeedPxPerSec * (medium === "water" ? config.waterGroundMultiplier : 1);
  return base * template.speedPercent / 100;
}

// Only admitted, immutable plans may retain derived data. A working copy
// used by the importer must observe changes to its terrain immediately.
const indices = new WeakMap();
function lookup(records, key) {
  const byId = new Map(records.map(record => [record[key], record]));
  return Object.freeze({get: id => byId.get(id)});
}

export function mapLookups(plan) {
  let index = indices.get(plan);
  if (index) return index;
  index = Object.freeze({
    routes: lookup(plan.routes, 'routeId'),
    templates: lookup(plan.templates, 'templateId'),
    supports: lookup(plan.footholdCollisionPlan.segments, 'id'),
  });
  if (validated.has(plan) || isReviewedSkillMap(plan)) indices.set(plan, index);
  return index;
}

// One position per route, shared by contact, AI, attack and presentation.
// Only the immutable terrain and distance determine the result. Rejected
// drafts can evict an entry but cannot change the committed position.
const positions = new WeakMap();
export function groundPosition(plan, route, distancePx) {
  number(distancePx, 0, route.lengthPx);
  const index = indices.get(plan);
  const cacheable = index && index.routes.get(route.routeId) === route;
  const prior = cacheable && positions.get(route);
  if (prior && prior.plan === plan && prior.distance === distancePx) return prior.position;

  // The segment on the left owns the exact seam, just as in the linear scan.
  const parts = route.segments;
  let lo = 0, hi = parts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const part = parts[mid];
    if (distancePx <= part.startDistancePx + part.right - part.left) hi = mid;
    else lo = mid + 1;
  }
  const part = parts[lo];
  const worldX = part.left + distancePx - part.startDistancePx;
  const support = index ? index.supports.get(part.supportId)
    : plan.footholdCollisionPlan.segments.find(s => s.id === part.supportId);
  const position = {worldX, worldY: footholdYAtX(support, worldX), supportId: support.id};
  if (cacheable) positions.set(route, {plan, distance: distancePx, position: Object.freeze(position)});
  return position;
}
