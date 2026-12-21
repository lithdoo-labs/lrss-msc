import {requireContract} from '../contracts/definitions.mjs';

// Preserve the exact map value on an unchanged axis. Never scale gravity, swim
// speed, action timing or the live velocity stored in the movement state.
function scale(value, percent) {
  if (percent === 100) return value;
  const scaled = value * percent / 100;
  requireContract(Number.isFinite(scaled) && scaled > 0, 'INVALID_PLAYER_MOVEMENT_SPEED');
  return scaled;
}

/** Per-Handler cache. Only immutable map inputs can be reused between ticks. */
export function createPlayerMovementConfig() {
  let cached;
  return (base, attributes) => {
    const {speed, jump} = attributes;
    if (speed === 100 && jump === 100) return base;
    if (cached && cached.base === base && cached.attributes === attributes) return cached.config;
    const config = Object.freeze({
      ...base,
      walkSpeed: scale(base.walkSpeed, speed),
      jumpSpeed: scale(base.jumpSpeed, jump),
    });
    if (Object.isFrozen(base)) cached = {base, attributes, config};
    return config;
  };
}
