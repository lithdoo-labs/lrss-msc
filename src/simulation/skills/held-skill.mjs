import {bowSupported} from './bow.mjs';

// A press reserves the cast and its serial. Capacity, visible frames and
// sound each keep their own clock until the real East release.
export const PIERCE = '3221001', MAX_CHARGE_MS = 2000;
const pierce = {id:PIERCE, maxMs:MAX_CHARGE_MS, prepareMs:1200, keydownMs:480, loopMs:700, columnMs:30};
const screw = {maxMs:1000, prepareMs:0, loopMs:1000, columnMs:15};
const holds = {
  [PIERCE]:pierce,
  '5101004':{...screw,id:'5101004',keydownMs:960},
  '15101003':{...screw,id:'15101003',keydownMs:1440},
};
export const isScrew = id => id === '5101004' || id === '15101003';
export const isChargedAttack = id => id === PIERCE || isScrew(id);
export const isPunchMovement = id => id === '5101002' || isScrew(id);
export const chargeTiming = cast => holds[cast.skillId ?? cast.skill?.id ?? PIERCE];
export const isScrewHold = cast => cast?.chargeMs !== undefined && isScrew(chargeTiming(cast).id);
export const punchSupported = movement => movement?.grounded && movement.mode !== 'climb' && !movement.ropeContact;
export const chargeSupported = (cast, movement) =>
  cast?.chargeMs === undefined || (isScrewHold(cast) ? punchSupported(movement) : bowSupported(movement));

export function advanceCharge(cast,delta) {
  if (cast?.chargeMs === undefined) return false;
  cast.chargeAgeMs = (cast.chargeAgeMs ?? cast.chargeMs) + delta;
  cast.chargeMs = Math.min(chargeTiming(cast).maxMs,cast.chargeAgeMs);
  cast.elapsedMs = Math.min(cast.chargeMs,cast.body.durationMs-1);
  return true;
}

export function chargeFrames(cast,player) {
  if (cast?.chargeMs === undefined) return [];
  const {id,prepareMs,keydownMs} = chargeTiming(cast);
  const age = cast.chargeAgeMs ?? cast.chargeMs;
  const preparing = age < prepareMs;
  return [{id,serial:cast.serial,index:0,facing:player.facing ?? cast.facing,phase:preparing?'prepare':'keydown',
    elapsedMs:preparing ? age : (age-prepareMs)%keydownMs,worldX:player.worldX,worldY:player.worldY}];
}

// 007B3C0F / 008044EB. A release-to-cast hold owns the skill button, but
// does not lock walking. A sustained volley or an actual attack still does.
export function mobileCast(state) {
  return !!state?.magnet || state?.activeCast?.chargeMs !== undefined;
}

export function heldAge(state, nowMs) {
  const cast = state?.activeCast;
  if (cast?.chargeMs !== undefined) return cast.chargeAgeMs ?? cast.chargeMs;
  if (state?.magnet) return state.magnet.ageMs ?? state.magnet.elapsedMs;
  const start = state?.grenadeAt ?? state?.chargeStartedAt;
  return start === undefined ? null : Math.max(0,nowMs-start);
}

// The equipped dash redirects to a 1 ms walk frame. After that one-shot,
// allow normal locomotion and the 5 s combat standby timer (007BB368).
export function heldAction(state, nowMs, locomotion, ordinary, aboard) {
  const age = heldAge(state,nowMs);
  if (age === null) return null;
  if (aboard || locomotion !== 'stand') return ordinary;
  // Morph 1100 has native alert/walk but no dash redirection.
  if (age < 1 && state.activeCast?.chargeMs !== undefined && chargeTiming(state.activeCast).id === '5101004') return 'alert';
  if (age < 1) return 'dash';
  return age < 5000 ? 'alert' : ordinary;
}
