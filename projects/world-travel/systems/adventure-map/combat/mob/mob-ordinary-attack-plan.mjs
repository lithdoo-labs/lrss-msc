import { actionDuration } from "../../../../../../src/simulation/execution/action-state.mjs";
/** Browser-safe ordinary content contract. No AI, clock, RNG, WZ or image acquisition. */
import { freezeDeep, list, number, oneOf, record, requireMob, stamp, uniqueBy } from './mob-contract.mjs';
import { assertAdoptedValue } from '../player/player-attack-policy.mjs';
import { MOB_ORDINARY_POLICY } from './mob-ordinary-attack-policy.mjs';
import { contactRectFromPoints } from '../contact/contact-plan.mjs';

export const MOB_ORDINARY_PLAN_NAMESPACE = 'struct.AdventureMobOrdinaryAttackPlan';
export const MOB_ORDINARY_PLAN_KEY = 'm85.mob-ordinary-attack';
export const ordinaryTickCeil = value => Math.ceil(value / MOB_ORDINARY_POLICY.tickMs) * MOB_ORDINARY_POLICY.tickMs;
const checked = new WeakSet();
const actionName = name => requireMob(/^attack[1-9][0-9]*$/u.test(name), 'invalid ordinary action');
const pair = value => {
  requireMob(Array.isArray(value) && value.length === 2, 'ordinary point must be a pair');
  value.forEach(n => number(n, -1_000_000, 1_000_000, true));
};

export const ordinaryBodyAppearance = clip => ({ sourceFacing: clip.sourceFacing, playback: { ...clip.playback },
  frames: clip.frames.map(({ durationMs, width, height, origin, resource }) => ({ durationMs, width, height, origin, resource })) });

export function validateOrdinaryAttack(attack, template) {
  record(attack, ['action', 'sourceType', 'geometry', 'attackAfterMs', 'releaseAgeMs', 'bodyDurationMs', 'bodyExitAgeMs',
    'effectStartAgeMs', 'recoveryMs', 'projectile', 'body', 'clips', 'sourceStamp', 'adoptionStamp']);
  actionName(attack.action); oneOf(attack.sourceType, [0, 1, 2, 3]); stamp(attack.sourceStamp); stamp(attack.adoptionStamp);
  const g = attack.geometry;
  if (attack.sourceType === 3) {
    record(g, ['kind', 'lt', 'rb', 'start', 'areaCount', 'attackCount']);
    pair(g.lt); pair(g.rb); contactRectFromPoints(g.lt, g.rb);
    const timing = {'8143000':[3,520,780,null], '8170000':[5,1080,720,720]}[template.templateId];
    requireMob(timing && attack.action === 'attack1' && g.kind === 'ground-areas' &&
      g.start === -5 && g.areaCount === 9 && g.attackCount === timing[0] &&
      g.lt[0] === -33 && g.lt[1] === -109 && g.rb[0] === 44 && g.rb[1] === 4 &&
      attack.attackAfterMs === timing[1] && attack.clips.areaWarning?.durationMs === timing[2] &&
      attack.effectStartAgeMs === timing[3] && attack.bodyExitAgeMs > Math.max(timing[1], timing[2]),
      'invalid deep attack geometry or timing');
  } else if (attack.sourceType === 0) {
    record(g, ['kind', 'lt', 'rb']); oneOf(g.kind, ['rectangle']); pair(g.lt); pair(g.rb); contactRectFromPoints(g.lt, g.rb);
  } else {
    record(g, ['kind', 'sp', 'radius']); oneOf(g.kind, ['circle-admission']); pair(g.sp); number(g.radius, 1, 1_000_000, true);
  }
  number(attack.attackAfterMs, 0, 60000, true);
  requireMob(attack.releaseAgeMs === Math.max(MOB_ORDINARY_POLICY.tickMs, ordinaryTickCeil(attack.attackAfterMs)), 'ordinary release age mismatch');
  requireMob(attack.recoveryMs === MOB_ORDINARY_POLICY.recoveryAfterBodyMs, 'ordinary recovery mismatch');
  record(attack.clips, [], ['hit', 'effect', 'ball', ...(attack.sourceType === 3 ? ['areaWarning'] : [])]);
  for (const [kind, clip] of [['body', attack.body], ...Object.entries(attack.clips)]) {
    record(clip, ['sourceFacing', 'playback', 'durationMs', 'properties', 'frames']);
    oneOf(clip.sourceFacing, ['left']); record(clip.playback, ['mode']);
    oneOf(clip.playback.mode, [kind === 'body' ? 'once' : kind === 'ball' ? 'loop' : 'hold']);
    record(clip.properties, [], kind === 'body' ? [] : ['attach', 'attachfacing', 'pos', 'z', 'repeat']);
    for (const value of Object.values(clip.properties)) number(value, -1_000_000, 1_000_000, true);
    requireMob(list(clip.frames, 256).length > 0, 'empty ordinary clip');
    let prior = -1;
    for (const frame of clip.frames) {
      record(frame, ['sourceFrame', 'source', 'resolvedSource', 'sourceDelay', 'delayBasis', 'durationMs', 'width', 'height', 'origin', 'alpha', 'resource']);
      requireMob(/^(0|[1-9][0-9]*)$/u.test(frame.sourceFrame) && Number(frame.sourceFrame) > prior, 'ordinary frame order mismatch');
      prior = Number(frame.sourceFrame);
      const prefix = `Mob.wz/${template.artworkId}.img/${attack.action}${kind === 'body' ? '' : `/info/${kind}`}/`;
      requireMob(frame.source === prefix + frame.sourceFrame, 'ordinary frame source mismatch');
      if (kind === 'body') requireMob(frame.resolvedSource === null, 'legacy body source has no resolved UOL field');
      else requireMob(typeof frame.resolvedSource === 'string'
        && new RegExp(`^Mob\\.wz/${template.artworkId}\\.img/attack[1-9][0-9]*/info/(hit|effect|ball|areaWarning)/(0|[1-9][0-9]*)$`, 'u').test(frame.resolvedSource), 'ordinary resolved source escapes whitelist');
      number(frame.durationMs, 1, 60000, true); number(frame.width, 1, 4096, true); number(frame.height, 1, 4096, true); pair(frame.origin);
      if (frame.sourceDelay === null) {
        oneOf(frame.delayBasis, ['PRODUCT-DECISION']); requireMob(frame.durationMs === MOB_ORDINARY_POLICY.missingDelayOverrideMs, 'ordinary adopted delay mismatch');
      } else {
        number(frame.sourceDelay, 1, 60000, true); oneOf(frame.delayBasis, ['source']);
        requireMob(frame.durationMs === frame.sourceDelay, 'source delay was replaced');
      }
      if (frame.alpha !== null) { record(frame.alpha, ['a0', 'a1']); number(frame.alpha.a0, 0, 255, true); number(frame.alpha.a1, 0, 255, true); }
      record(frame.resource, ['namespace', 'key', 'contentVersion']); stamp(frame.resource.contentVersion);
      const key = kind === 'body' ? `mob/${template.artworkId}/${attack.action}/${frame.sourceFrame}`
        : frame.resolvedSource.replace(`Mob.wz/${template.artworkId}.img/`, `mob/${template.artworkId}/`).replace('/info/', '/');
      requireMob(frame.resource.namespace === 'resource.Mob' && frame.resource.key === key, 'ordinary resource identity mismatch');
    }
    requireMob(clip.durationMs === actionDuration(clip), 'ordinary clip duration mismatch');
  }
  requireMob(attack.bodyDurationMs === attack.body.durationMs
    && attack.bodyExitAgeMs === Math.max(ordinaryTickCeil(attack.bodyDurationMs), attack.releaseAgeMs + MOB_ORDINARY_POLICY.bodyExitMinAfterReleaseMs), 'ordinary body timing mismatch');
  if (!attack.clips.effect) requireMob(attack.effectStartAgeMs === null, 'absent effect has a start');
  else { number(attack.effectStartAgeMs, 0, 60000, true); requireMob(attack.effectStartAgeMs % MOB_ORDINARY_POLICY.tickMs === 0, 'effect start is not quantized'); }
  if (attack.sourceType !== 2) requireMob(attack.projectile === null && !attack.clips.ball, 'non-projectile has ball data');
  else {
    requireMob(attack.clips.ball, 'projectile requires ball clip');
    record(attack.projectile, ['speed', 'maxDistance', 'maxAge', 'collision']);
    number(attack.projectile.speed, 1, 1000, true);
    requireMob(attack.projectile.maxDistance === g.radius
      && attack.projectile.maxAge === ordinaryTickCeil(g.radius / attack.projectile.speed * 1000)
      && attack.projectile.collision === 'relative-point-strict-main-rect', 'ordinary projectile contract mismatch');
  }
  return attack;
}

export function validateMobOrdinaryAttackPlan(value) {
  if (checked.has(value)) return value;
  record(value, ['formatVersion', 'compatibilityStamp', 'policy', 'sourceStamp', 'adoptionStamp', 'templates']);
  oneOf(value.formatVersion, [1]); stamp(value.compatibilityStamp); stamp(value.sourceStamp); stamp(value.adoptionStamp);
  assertAdoptedValue(value.policy, MOB_ORDINARY_POLICY);
  requireMob(list(value.templates, 68).length === 68, 'ordinary plan requires the complete 68-template closure');
  uniqueBy(value.templates, 'templateId');
  let previous = '', actions = 0, missing = 0; const families = [0, 0, 0];
  for (const template of value.templates) {
    record(template, ['templateId', 'artworkId', 'sourceStamp', 'ordinaryAttacks']); stamp(template.sourceStamp);
    requireMob(/^[0-9]{7}$/u.test(template.templateId) && /^[0-9]{7}$/u.test(template.artworkId) && template.templateId > previous, 'ordinary template identity/order');
    previous = template.templateId;
    list(template.ordinaryAttacks, 8); uniqueBy(template.ordinaryAttacks, 'action'); let prior = 0;
    for (const attack of template.ordinaryAttacks) {
      validateOrdinaryAttack(attack, template);
      requireMob(attack.adoptionStamp === value.adoptionStamp && Number(attack.action.slice(6)) > prior, 'ordinary adoption/order mismatch');
      prior = Number(attack.action.slice(6)); actions++; families[attack.sourceType]++;
      missing += [attack.body, ...Object.values(attack.clips)].flatMap(c => c.frames).filter(f => f.sourceDelay === null).length;
    }
  }
  requireMob(actions === 35 && missing === 40 && families.join(',') === '12,17,6', 'ordinary audited population mismatch');
  const owned = freezeDeep(structuredClone(value)); checked.add(owned); return owned;
}

export async function loadMobOrdinaryAttackPlan(content, signal) {
  const result = await content.record('adventure', MOB_ORDINARY_PLAN_NAMESPACE, MOB_ORDINARY_PLAN_KEY, { signal });
  return validateMobOrdinaryAttackPlan(result.value);
}
