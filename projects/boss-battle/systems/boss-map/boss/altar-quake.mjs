import {targetFooting} from '../../../../../src/simulation/contact/target-footing.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';

// GMS062 005c85bc -> 0042dc18 selects the 2000 - 500 ms branch.
// 008eacd8 = 30, 008e8aa8 = .85, 008e8a78 = 1 (see r8-visual.md).
// Evaluate the elapsed updates from the simulation clock so retries,
// resize, pause and batched publication never advance any gameplay RNG.
export const trembleMs = 1500;

export function evadesArmStrike(state, mob, attack, movement, target) {
  if (mob.action !== 'attack1' || attack.type !== 0 ||
      (mob.templateId !== '8800009' && mob.templateId !== '8800010')) return false;
  // The camera impulse precedes both overlap and the target's footing check.
  if (attack.tremble === 1) state.trembleAt = state.time;
  return attack.jumpAttack === 1 && targetFooting(movement,target?.motion.current) === false;
}

export function trembleCamera(camera,boss,timing) {
  if (boss?.trembleAt == null || boss.phase === 'victory') return camera;
  const {fixedStepMs} = resolveSimulationTiming(timing);
  const age = boss.time - boss.trembleAt;
  if (age <= 0 || age >= trembleMs) return camera;
  const radius = 30 * Math.pow(0.85,Math.ceil(age / fixedStepMs)-1);
  // 00429049..0042909a resets both axes in the update that takes
  // the next amplitude below one, even before the absolute deadline.
  if (radius * 0.85 < 1) return camera;
  const offset = salt => {
    let x = Math.imul(boss.time / fixedStepMs + salt,0x9e3779b1);
    x = Math.imul(x ^ (x >>> 16),0x85ebca6b);
    return (x >>> 0) % Math.trunc(2 * radius) - Math.trunc(radius);
  };
  return {cameraX:camera.cameraX+offset(1), cameraY:camera.cameraY+offset(73)};
}
