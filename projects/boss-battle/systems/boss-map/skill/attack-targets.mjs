import {dawnDamage} from '../../../../../src/simulation/skills/dawn-warrior.mjs';
import {canHitWithSpell} from '../../../../../src/simulation/skills/heal.mjs';
import {partnerDamage} from '../../../../../src/simulation/skills/shadow-partner.mjs';
import {rayDistance} from '../../../../../src/simulation/skills/ray.mjs';
import {MESO_BOMB,bombDamage} from '../../../../../src/simulation/skills/meso-skills.mjs';

// The map owner supplies immutable receiver snapshots and a pure damage evaluator.
// Selection and requests must not publish damage before the scene update commits.
function overlaps(rect, target) {
  const a = target.body, b = target.previousBody ?? a;
  return rect.left < Math.max(a.right, b.right) && rect.right > Math.min(a.left, b.left) &&
    rect.top < Math.max(a.bottom, b.bottom) && rect.bottom > Math.min(a.top, b.top);
}

function closestHit(request, boxes) {
  const {rect, originX, originY} = request;
  let nearest;
  for (const b of boxes) {
    if (rect.left >= b.right || rect.right <= b.left || rect.top >= b.bottom || rect.bottom <= b.top) continue;
    const distance = Math.max(0, b.left - originX, originX - b.right);
    const vertical = Math.max(0, b.top - originY, originY - b.bottom);
    if (!nearest || distance < nearest.distance || (distance === nearest.distance && vertical < nearest.vertical)) {
      nearest = {distance, vertical};
    }
  }
  return nearest;
}

export function lockTargets(request, receivers) {
  const seen = new Set();
  const selected = [];
  for (const target of receivers) {
    if (!target.active || !target.alive || target.invincible || target.fault || seen.has(target.key)) continue;
    if (!canHitWithSpell(request.id,target.templateId)) continue;
    if (target.allowedSkills?.length && !target.allowedSkills.includes(request.id)) continue;
    const hit = request.ray ? {vertical:0, distance:rayDistance(request.originX, request.rect.top,
      request.facing, request.range, target.hitBoxes ?? [target.body])} : target.hitBoxes ? closestHit(request, target.hitBoxes)
      : overlaps(request.rect, target) && {distance: Math.abs(target.worldX - request.originX), vertical: 0};
    if (!hit || !Number.isFinite(hit.distance)) continue;
    seen.add(target.key);
    selected.push({target, ...hit});
  }
  // Stable sort keeps authored slot order when both distances tie.
  selected.sort((a, b) => a.distance - b.distance || a.vertical - b.vertical);
  return selected.slice(0, request.maxTargets).map(({target, distance}) => ({key: target.key, distance, spawnedAt:target.spawnedAt}));
}

import {PULSE,pulsePush} from '../../../../../src/simulation/skills/bow.mjs';
// Two Zakum summons have the CMS079 boss flag even in the summon roster.
const bossSummons = new Set(['6300004','6400004']);
export const isBossSummon = templateId => bossSummons.has(String(templateId));

export function resolveTargets(request, receivers, evaluate, locked = lockTargets(request, receivers), canDamage) {
  const current = new Map(receivers.map(t => [t.key,t]));
  return locked.flatMap(({key,distance,spawnedAt,mask,lane},targetIndex) => {
    const target = current.get(key);
    if (!target?.active || !canHitWithSpell(request.id,target.templateId) || target.spawnedAt !== spawnedAt || !target.alive || target.invincible || target.fault ||
        (target.allowedSkills?.length && !target.allowedSkills.includes(request.id))) return [];
    const draw = line => dawnDamage(evaluate(request,target,line),request.dawn);
    const damage = request.id === MESO_BOMB ? bombDamage(mask,draw)
      : Array.from({length:request.baseCount ?? request.lines},(_,line)=>draw(line));
    if (request.partnerPercent) {
      for (let line=0;line<request.baseCount;line++) {
        const eligible = canDamage?.(request,target,line+request.baseCount);
        damage.push(partnerDamage(damage[line],request.partnerPercent,eligible));
      }
    }
    if (!damage.length) return [];
    if (!damage.every(value => Number.isSafeInteger(value) && value >= 0)) throw new TypeError('Invalid damage line');
    const hit = damage.some(value => value > 0);
    let pushX = 0;
    if (hit && !target.boss && !target.stationary) {
      if (request.id === '1321003') pushX = (request.facing === 'left' ? -1 : 1) * Math.max(0, request.range - distance);
      if (request.id===PULSE && !request.melee && !isBossSummon(target.templateId))
        pushX = pulsePush(request.originX,request.facing,target.worldX,request.serial,lane ?? targetIndex);
    }
    return [{key: target.key, ...(target.spawnedAt !== undefined && {spawnedAt:target.spawnedAt}), damage, hit, pushX, targetIndex}];
  });
}
