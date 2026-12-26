export const HP_DIVISORS = [500, 250, 100, 40, 12, 3, 1];
export const BALROG_COUNTS = [1, 2, 4, 8, 12];

// Scale each part independently, including the eight arms before summing for the menu.
export function scaledStats({maxHP, hpRecovery}, divisor) {
  return {maxHP: Math.ceil(maxHP / divisor), hpRecovery: Math.ceil(hpRecovery / divisor)};
}

export function zakumHealth(parts, divisor) {
  let arms = 0;
  const cores = [];
  for (const part of parts) {
    const {maxHP} = scaledStats(part, divisor);
    if (part.part === 'arm') arms += maxHP;
    else cores.push(maxHP);
  }
  return [arms, ...cores];
}

function altar(field, divisor) {
  const {boss} = field;
  if (!HP_DIVISORS.includes(divisor)) throw new RangeError('Invalid Zakum HP divisor');
  const templates = {...boss.templates};
  for (const part of boss.originalStats) {
    const template = templates[part.templateId];
    const info = {...template.info, ...scaledStats(part, divisor)};
    templates[part.templateId] = {...template, info};
  }
  return {...field, boss: {...boss, templates, event: {...boss.event, hpDivisor: divisor}}};
}

function ship(field, count, loadout) {
  const {boss, root} = field;
  if (!BALROG_COUNTS.includes(count) || count > boss.slots.length) throw new RangeError('Invalid Balrog count');
  // Prune before resource preparation, epoch binding, depth allocation and audio registration.
  const slots = boss.slots.slice(0, count);
  // Five gold-finger strikes can overlap during one second, even against a lone Balrog.
  const numbers = boss.numbers.slice(0, Math.max(count * boss.linesPerSlot, loadout === 'brawler' ? 5 : loadout === 'chief-bandit' ? 6 : 0));
  const unused = new Set(boss.numbers.slice(numbers.length));
  for (const slot of boss.slots.slice(count)) {
    unused.add(slot.key);
    for (const key of Object.values(slot.effects)) unused.add(key);
  }
  return {...field, boss: {...boss, slots, numbers, event: {...boss.event, count}},
    root: {...root, children: root.children.filter(node => !unused.has(node.key))}};
}

// Always start with the immutable installed record. Never rescale a live encounter.
export function configureEncounter(field, settings) {
  const event = field.boss?.event;
  if (event?.kind === 'altar') return altar(field, settings?.zakumHpDivisor ?? event.hpDivisor);
  if (event?.kind === 'ship-invasion') return ship(field, settings?.balrogCount ?? event.count, settings?.loadout);
  return field;
}
