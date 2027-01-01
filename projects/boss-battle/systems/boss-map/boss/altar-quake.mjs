import {targetFooting} from '../../../../../src/simulation/contact/target-footing.mjs';

// GMS062 005c85bc -> 0042dc18 selects the 2000 - 500 ms branch.
// 008eacd8 = 30, 008e8aa8 = .85, 008e8a78 = 1 (see r8-visual.md).
// Evaluate the elapsed updates from the simulation clock so retries,
// resize, pause and batched publication never advance any gameplay RNG.
export const trembleMs = 1500;
// 00827a6b..00827a72 calls the scene, then advances its clock by 30.
// 00428eef skips the triggering update. Hold each sample for one source tick.
const trembleStepMs = 30;

export function evadesArmStrike(state, mob, attack, movement, target) {
  if (mob.action !== 'attack1' || attack.type !== 0 ||
      (mob.templateId !== '8800009' && mob.templateId !== '8800010')) return false;
  // The camera impulse precedes both overlap and the target's footing check.
  if (attack.tremble === 1) state.trembleAt = state.time;
  return attack.jumpAttack === 1 && targetFooting(movement,target?.motion.current) === false;
}

export function trembleCamera(camera,boss) {
  if (boss?.trembleAt == null || boss.phase === 'victory') return camera;
  const age = boss.time - boss.trembleAt;
  if (age < trembleStepMs || age >= trembleMs) return camera;
  const step = Math.floor(age / trembleStepMs);
  const radius = 30 * Math.pow(0.85,step-1);
  // 00429049..0042909a resets both axes in the update that takes
  // the next amplitude below one, even before the absolute deadline.
  if (radius * 0.85 < 1) return camera;
  const offset = salt => {
    let x = Math.imul(boss.trembleAt + step + salt,0x9e3779b1);
    x = Math.imul(x ^ (x >>> 16),0x85ebca6b);
    return (x >>> 0) % Math.trunc(2 * radius) - Math.trunc(radius);
  };
  return {cameraX:camera.cameraX+offset(1), cameraY:camera.cameraY+offset(73)};
}
