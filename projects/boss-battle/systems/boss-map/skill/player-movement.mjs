import {JUMP_OPTIONS} from '../../game-settings/settings.mjs';

// Always scale the map's original coefficients. Like Travel, forms grant jump only.
export function playerMovementConfig(base, {speed = 100, jump = 100} = {}, jumpBonus = 0) {
  const effectiveJump = Math.min(JUMP_OPTIONS.at(-1), jump + jumpBonus);
  if (speed === 100 && effectiveJump === 100) return base;
  return {...base,
    walkSpeed: base.walkSpeed * speed / 100,
    jumpSpeed: base.jumpSpeed * effectiveJump / 100,
  };
}
