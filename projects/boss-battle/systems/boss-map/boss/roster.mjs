export function box(actor, {lt, rb}) {
  const {worldX: x, worldY: y, facing} = actor;
  return {left: x + (facing === 'left' ? lt[0] : -rb[0]), right: x + (facing === 'left' ? rb[0] : -lt[0]),
    top: y + lt[1], bottom: y + rb[1]};
}

export function createMonster(slot, template, time, event, generation = slot.capabilities?.initial === false ? 0 : 1) {
  const {key, templateId, x, y} = slot;
  const {info, idle, geometry} = template;
  const mob = {key, templateId, part: slot.part, worldX: x, worldY: y, vx: 0, vy: 0,
    facing: 'left', action: idle, elapsedMs: 0, frameIndex: 0, spawnedAt: time,
    readyAt: time + (event.attackIntervalMs ?? 2400), nextAttack: 0, castSerial: 0};
  if (slot.capabilities) {
    const caps = slot.capabilities;
    mob.slotKey = key;
    mob.key = key + ':life' + generation;
    mob.generation = generation;
    mob.capabilities = caps;
    if (!generation) {
      mob.hidden = true;
      delete mob.readyAt;
      delete mob.spawnedAt;
      return mob;
    }
    mob.maxHP = Math.ceil(info.maxHP / (caps.hpDivisor ?? 1));
    mob.recovery = Math.ceil((info.hpRecovery ?? 0) / (caps.hpDivisor ?? 1));
    mob.hp = mob.maxHP;
    mob.mp = info.maxMP;
    mob.layer = slot.depthAnchor?.layer;
    mob.platform = slot.depthAnchor?.platform;
    if (!caps.cast) delete mob.readyAt;
  } else if (slot.part === 'summon') mob.hidden = true;
  else if (slot.part === 'core') {
    mob.locked = true;
    mob.hidden = templateId !== event.cores[0];
  } else {
    mob.hp = info.maxHP;
    mob.mp = info.maxMP;
  }
  // The altar's regen frames carry no contact or damage rectangles.
  if (!mob.hidden && template.poseTiming?.regen) mob.action = 'regen';
  mob.body = mob.action === 'regen' || !geometry[idle][0].lt ? null : box(mob, geometry[idle][0]);
  return mob;
}

// Display slots stay bound to the scene. Only the life key is exposed to combat.
export function activateSlot(state, plan, index, position) {
  const slot = plan.slots[index];
  const previous = state.mobs[index];
  const spawn = {...slot,x:position.worldX,y:position.worldY};
  return state.mobs[index] = createMonster(spawn,plan.templates[slot.templateId],state.time,
    plan.event,(previous?.generation ?? 0)+1);
}

export const living = m => m?.hp > 0 && !m.hidden && !m.retired && !m.detonating;
export const hittable = m => living(m) && !!m.body && m.capabilities?.damage !== false;
