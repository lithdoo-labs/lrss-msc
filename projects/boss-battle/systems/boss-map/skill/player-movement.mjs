// All forms share the two percentages validated by the settings panel.
export function playerMovementConfig(base, {speed = 100, jump = 100} = {}) {
  if (speed === 100 && jump === 100) return base;
  return {...base,
    walkSpeed: base.walkSpeed * speed / 100,
    jumpSpeed: base.jumpSpeed * jump / 100,
  };
}
