import {rayContact} from './ray.mjs';
import {warriorImpactDelay} from './skill-timing.mjs';

// Only the ID of the active blunt-weapon charge persists between fields.
// CMS079 effect folders are ordered by element, independently of the V cycle.
export const PALADIN = Object.freeze({
  group:'1001005', strong:'1001004', blow:'1211002', blast:'1221009',
  fire:'1211004', ice:'1211006', lightning:'1211008', holy:'1221004',
  advanced:'1220010', magnet:'1221001',
});
const {group, strong, blow, blast, fire, ice, lightning, holy, magnet} = PALADIN;
export const chargeIds = Object.freeze([fire, ice, lightning, holy]);
const branches = new Map([[fire,2], [ice,1], [lightning,3], [holy,5]]);
export const chargeBranch = id => branches.get(id) ?? 0;
export const nextCharge = id => id == null ? fire : chargeIds[chargeIds.indexOf(id)+1] ?? null;
export const paladinOff = Object.freeze({leftBumper:group, rightBumper:strong, north:fire, east:magnet});
export const paladinOn = Object.freeze({leftBumper:blow, rightBumper:blast, north:ice, east:magnet});
export const paladinLimits = Object.freeze({[group]:6, [strong]:1, [blow]:6, [blast]:1});
// Two six-target groups can overlap when the next attack is a faster thrust.
export const PALADIN_NUMBERS = 12;

export function paladinCast(skill, enchant, serial) {
  const {id,variants} = skill;
  const branch = chargeBranch(enchant);
  if (!Object.hasOwn(paladinLimits,id) || (enchant != null && !branch) ||
      Boolean(branch) !== (id === blow || id === blast)) return null;
  // Pick a pose once per cast without drawing from either game's damage stream.
  const index = (Math.imul(serial,0x9e3779b1) >>> 0) / 4294967296;
  const {action,area,atMs} = variants?.[Math.floor(index * variants.length)] ?? skill;
  return {id,serial,action,area,atMs,element:enchant ?? null,branch};
}

export function paladinControl(cast) {
  if (cast?.element === ice) return {freezeMs:2000};
  if (cast?.id === blow) return {stun:{chance:90,durationMs:4000}};
  return {};
}

export function paladinHit(cast, targetIndex) {
  return cast.id === group ? (cast.serial + targetIndex) % 2 : cast.branch;
}
export const paladinDelay = index => warriorImpactDelay(index);
export function paladinTrack(track, cast) {
  return (!track.pose || track.pose === cast?.action) && (!track.element || track.element === cast?.element);
}

// 062: 007a3f65 (charge cap), 007a9287 (start-to-start delay),
// 007bc4e9 (target count and widening search). Full charge waits for key-up.
export const MAGNET_REUSE_MS = 2000;
export const MAGNET_CHANCE = 95;
const fullMs = 1000;
export const startMagnet = serial => ({serial,elapsedMs:0});
export function advanceMagnet(hold, deltaMs) {
  if (!hold) return hold;
  const ageMs = (hold.ageMs ?? hold.elapsedMs) + deltaMs;
  return {...hold,ageMs,elapsedMs:Math.min(fullMs,ageMs)};
}
export function magnetLimit(elapsedMs) {
  return 1 + Math.floor(5 * Math.max(30,Math.min(fullMs,elapsedMs)) / fullMs);
}

// Each product supplies eligible live receivers with their current world rectangles.
// Stable sort keeps authored order within a strip. A resistance consumes its slot.
export function magnetTargets(origin, facing, elapsedMs, candidates) {
  const hits = [];
  for (const target of candidates) {
    const contact = rayContact(origin.worldX,origin.worldY-28,facing,400,target.boxes,50);
    if (contact) hits.push({target,distance:contact.distance});
  }
  const selected = new Map();
  for (const {target} of hits.sort((a,b)=>a.distance-b.distance)) {
    if (!selected.has(target.key)) selected.set(target.key,target);
    if (selected.size === magnetLimit(elapsedMs)) break;
  }
  return [...selected.values()];
}

export function magnetPull(originX, targetX) {
  const distance = originX-targetX;
  return Math.abs(distance) <= 50 ? 0 : Math.sign(distance)*(Math.abs(distance)-50);
}
