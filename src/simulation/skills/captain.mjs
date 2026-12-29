import {directedTrace} from '../movement/directed-trace.mjs';
import {stepAirVelocity} from '../movement/movement-dynamics.mjs';
import {integrateSwim} from '../movement/movement-water.mjs';

export const GRENADE = '5201002';
export const BATTLESHIP = '5221006';
export const GRENADE_LIMIT = 8;
export const CHARGE_MS = 1000;

// The search begins at hitStart, independent of where the drawing starts.
// No melee poses or damage coefficients are supplied by this preset.
function gun(action, range, count, pierce = false) {
  return Object.freeze({weapon:'gun', actions:Object.freeze([action]), melee:Object.freeze([]),
    mode:pierce ? 'pierce' : 'single', range, count, limit:pierce ? 6 : 1,
    y:-28, start:30, hitStart:pierce ? 10 : 0, top:pierce ? -80 : -28, bottom:pierce ? 20 : -28});
}

export const CAPTAIN_SHOTS = Object.freeze({
  '5210000':gun('triplefire',350,3),
  '5221007':gun('cannon',400,4),
  '5221008':gun('torpedo',400,1,true),
});

// CMS079 Map/Physics.img. The holder's speed, shoes and attack stats never
// change a grenade's flight. The reference flight clock is independent of
// the 20 ms business clock. See docs/architecture/captain-research.md.
const PHYSICS = Object.freeze({fallSpeed:670, gravityAcc:2000, swimForce:120000,
  swimSpeed:140, floatDrag1:100000});
const STEP = 30;
const SECONDS = STEP / 1000;
const MAX_FLIGHT_MS = 6000;

export function launchGrenade(origin, facing, heldMs, serial) {
  const age = Math.max(STEP, Math.min(CHARGE_MS, Math.trunc(heldMs)));
  const impulse = Math.trunc(age * 0.001 * 600);
  const direction = facing === 'left' ? -1 : 1;
  const x = origin.worldX + direction, y = origin.worldY - 20;
  return {id:GRENADE, serial, facing, worldX:x, worldY:y, x, y,
    vx:direction*impulse, vy:-impulse, elapsedMs:0, remainderMs:0};
}

// Inputs are immutable so that a failed render publication can retry the tick.
// Only the product can select targets at the actual contact point.
export function stepGrenade(shot, deltaMs, segments, water = false) {
  let {x,y,vx,vy} = shot;
  const elapsedMs = shot.elapsedMs + deltaMs;
  let remainderMs = shot.remainderMs + Math.min(deltaMs, MAX_FLIGHT_MS-shot.elapsedMs);
  while (remainderMs >= STEP) {
    remainderMs -= STEP;
    const submerged = typeof water === 'function' ? water(x,y) : water;
    const {velocityX,velocityY} = submerged
      ? integrateSwim(vx,vy,0,0,PHYSICS,SECONDS)
      : stepAirVelocity(vx,vy,0,PHYSICS,SECONDS);
    const end = {x:x+(vx+velocityX)*SECONDS/2, y:y+(vy+velocityY)*SECONDS/2};
    const trace = directedTrace({x,y},end,segments);
    if (trace.clipped) {
      return {next:null,impact:{id:shot.id, serial:shot.serial, facing:shot.facing,
        worldX:Math.round(trace.end.x), worldY:Math.round(trace.end.y)}};
    }
    x = end.x;
    y = end.y;
    vx = velocityX;
    vy = velocityY;
  }
  // A map's lower bound is not a floor. Expire lost shots without damage.
  const next = elapsedMs >= MAX_FLIGHT_MS ? null : {...shot,x,y,vx,vy,elapsedMs,remainderMs,
    worldX:Math.round(x), worldY:Math.round(y)};
  return {next, impact:null};
}
