import {openCombo} from './dawn-warrior.mjs';
import {warriorImpactDelay} from './skill-timing.mjs';

// The passive Final Attack has its own activation, distinct from the follow-up.
// Both attacks use their product's ordinary per-target evaluator.
export const HERO = Object.freeze({
  group:'1001005', strong:'1001004', combo:'1111002', advanced:'1120003',
  coma:'1111006', panic:'1111004', final:'1100003', stance:'1121002',
});
const {group,strong,combo,coma,panic,final,stance} = HERO;
export const heroOff = Object.freeze({leftBumper:group,rightBumper:strong,north:combo,east:final});
export const heroOn = Object.freeze({leftBumper:coma,rightBumper:panic,north:combo,east:stance});
export const heroLimits = Object.freeze({[group]:6,[strong]:1,[coma]:6,[panic]:1});
// One late group can overlap a follow-up and the next early sweep.
export const HERO_NUMBERS = 18;
export const HERO_MARKERS = 36;
export const HERO_MS_PER_ORB = 5000;

// Sampling by cast serial makes admission retries idempotent. Poses, proc and
// double-orb rolls never advance either product's damage or control streams.
function roll(serial, salt, size) {
  let value = Math.imul(serial ^ salt,0x45d9f3b);
  value = Math.imul(value ^ value >>> 16,0x45d9f3b);
  return Math.floor(((value ^ value >>> 16) >>> 0) / 4294967296 * size);
}

export function heroToggle(kind, state, spec, serial) {
  const active = state.combo;
  if (kind === 'heroCombo' && !active) {
    return {skill:spec.combo,patch:{combo:openCombo(serial,spec.combo),finalAttack:false}};
  }
  if (kind === 'endCombo' && active) return {skill:null,patch:{combo:null}};
  if (kind === 'heroFinal' && !active) {
    return {skill:state.finalAttack ? null : spec.final,patch:{finalAttack:!state.finalAttack}};
  }
  if (kind === 'heroStance' && active?.orbs > 0) {
    const stanceMs = HERO_MS_PER_ORB * active.orbs;
    if (stanceMs <= (state.stanceMs ?? 0)) return null;
    return {skill:spec.stance,patch:{stanceMs,combo:{...active,orbs:0,last:serial}}};
  }
  return null;
}

export function heroCast(skill, state, serial) {
  const {id,variants} = skill;
  const active = state.combo;
  if (!Object.hasOwn(heroLimits,id) || Boolean(active) !== (id===coma || id===panic)) return null;
  const variant = variants[roll(serial,0x4845524f,variants.length)];
  const orbs = active?.orbs ?? 0;
  return {id,...variant,serial,orbs,comboSerial:active?.serial ?? 0,
    finish:active ? Math.max(1,orbs) : 0,
    proc:!active && !!state.finalAttack && roll(serial,0x46494e41,100)<60};
}

// Only called after a positive hit. The second swing inherits the original
// lock, so dead or replaced enemies can drop out but cannot be substituted.
export function heroFollowUp(cast, spec) {
  if (!cast?.proc || (cast.id!==strong && cast.id!==group)) return null;
  const action = cast.action.startsWith('stab') ? 'stabOF' : 'swingTF';
  const variant = spec.variants.find(v=>v.action===action);
  return {...variant,id:final,serial:cast.serial,group:cast.id===group,proc:false,finish:0,orbs:0,comboSerial:0};
}

export function releaseHero(active, cast, hit) {
  if (!hit || !active || !cast || (cast.id!==panic && cast.id!==coma) ||
      cast.comboSerial!==active.serial || cast.serial<=active.last) return active;
  const add = roll(cast.serial,0x4f524253,100)<active.chance ? 2 : 1;
  return {...active,orbs:Math.min(active.limit,active.orbs+add),last:cast.serial};
}

export function heroControl(cast) {
  if (cast?.id===coma) return {stun:{chance:90,durationMs:4000}};
  if (cast?.id===panic) return {blind:{chance:90,durationMs:9000}};
  return {};
}
export function heroHit(cast, targetIndex) {
  return cast.id===strong || cast.id===final ? 0 : roll(cast.serial,0x484954+targetIndex,2);
}
export const heroDelay = index => warriorImpactDelay(index);
export function heroTrack(track, cast) {
  if (track.id===final && track.branch==='effect') return !cast?.action;
  return (!track.pose || track.pose===cast?.action) && (!track.finish || track.finish===cast?.finish);
}
