import {HERO_NUMBERS} from '../../../../src/simulation/skills/hero.mjs';
import {DAWN_NUMBERS} from '../../../../src/simulation/skills/dawn-warrior.mjs';
import {PALADIN_NUMBERS} from '../../../../src/simulation/skills/paladin.mjs';
import {BOSS_DEFAULTS, CLOCK_MAP, CAVE_MAP, clockPreset, clockStats, pianusEvent, pianusPreset} from './boss-presets.mjs';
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
  return {...field, boss: {...boss, templates, event: {...boss.event, hpDivisor: divisor, damagePolicy: 'skill-source'}}};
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

// Six targets × five bomb rows, plus room for two overlapping six-line blows.
// Reserve damage labels before binding the scene. Two volleys can overlap.
function damageLanes(field, loadout) {
  const {boss,root} = field;
  const numbers = [...boss.numbers], children = [...root.children];
  const example = children.find(node => node.key === numbers[0]);
  // Captain can have eight grenades plus two volleys. Additional damage
  // waits for a free slot if all 42 outgoing lanes are occupied.
  // Three overlapping crossbow casts and one bird strike. Bishop has two casts and a dragon.
  // Two six-target attacks can overlap. A late energy chain and the next
  // shark can both still be showing when the three-target blast arrives.
  const count = loadout === 'brawler' ? Math.max(5,2*Math.min(6,boss.slots.length))
    : loadout === 'striker' || loadout === 'bishop' ? 2*Math.min(6,boss.slots.length)+Math.min(3,boss.slots.length)
    : loadout === 'marksman' ? 3*Math.min(6,boss.slots.length)+Math.min(4,boss.slots.length)
    : loadout === 'captain' ? Math.min(42,8*Math.min(6,boss.slots.length)+8)
    : loadout === 'hero' ? HERO_NUMBERS : loadout === 'paladin' ? PALADIN_NUMBERS
    : loadout === 'dawn-warrior' ? DAWN_NUMBERS
    : loadout === 'archer' ? 24 : loadout === 'night-lord' ? 36 : Math.min(6,boss.slots.length)*5+12;
  while (numbers.length < count) {
    const key = 'damage:' + numbers.length;
    numbers.push(key);
    children.push({...example,key,data:{...example.data,presentation:{...example.data.presentation,eventId:key}}});
  }
  return {...field,boss:{...boss,numbers},root:{...root,children}};
}

function configureGoals(field, stats) {
  const slots = field.boss.slots.map(slot => slot.capabilities.goal
    ? {...slot, capabilities: {...slot.capabilities, ...stats(slot.templateId)}} : slot);
  return {...field, boss: {...field.boss, slots}};
}

// The pair's render keys are permanent. Only lookup tags follow the compact
// roster (additional attack columns and explosion markers use slot indices).
function singleFish(field, mode) {
  const {boss, root} = field;
  const {parallel, ...base} = boss.event;
  const event = {...base, ...pianusEvent(mode)};
  const id = event.sequence[0];
  const unused = new Set();
  const slots = boss.slots.filter(slot => {
    if (!slot.capabilities.goal || slot.templateId === id) return true;
    unused.add(slot.key);
    for (const key of Object.values(slot.effects)) unused.add(key);
    return false;
  });
  const templates = Object.fromEntries(slots.map(s => [s.templateId, boss.templates[s.templateId]]));
  const spells = Object.fromEntries(templates[id].info.skills.map(({skill, level}) => {
    const key = skill + '/' + level;
    return [key, boss.spells[key]];
  }));
  const tracks = {};
  const indices = boss.slots.map(s => slots.indexOf(s));
  for (const [tag, key] of Object.entries(boss.tracks)) {
    const [owner, kind, caster] = tag.split(':');
    if (owner === 'birth') {
      if (Object.values(spells).some(s=>String(s.summonEffect)===kind)) tracks[tag]=key;
    } else if (owner === 'area') {
      tracks['area:' + indices[kind]] = key;
    } else if (kind === 'line') {
      if (owner === id) tracks[tag.slice(id.length + 1)] = key;
    } else if (owner.includes('/')) {
      // Shared immunity clips in the public bundle are keyed per caster.
      if (spells[owner] && (!caster || caster === id)) tracks[tag] = key;
    } else if (indices[owner] >= 0) {
      tracks[indices[owner] + tag.slice(owner.length)] = key;
    }
  }
  const retained = new Set(Object.values(tracks));
  for (const key of Object.values(boss.tracks)) if (!retained.has(key)) unused.add(key);
  return {...field, boss: {...boss, event, slots, templates, spells, tracks, onDemand: {[id]: boss.onDemand[id]}},
    root: {...root, children: root.children.filter(node => !unused.has(node.key))}};
}

// Always start with the immutable installed record. Never rescale a live encounter.
export function configureEncounter(field, settings) {
  const event = field.boss?.event;
  if (event?.kind === 'altar') field = altar(field, settings?.zakumHpDivisor ?? event.hpDivisor);
  else if (event?.kind === 'ship-invasion') field = ship(field, settings?.balrogCount ?? event.count, settings?.loadout);
  else if (!event) return field;
  else if (event.kind === 'sequence' && field.mapId === CLOCK_MAP) {
    const preset = clockPreset(settings?.clockHpPreset ?? BOSS_DEFAULTS.clockHpPreset);
    field = configureGoals(field, id => clockStats(id, preset));
  } else if (event.kind === 'sequence' && field.mapId === CAVE_MAP) {
    const preset = pianusPreset(settings?.pianusHpDivisor ?? BOSS_DEFAULTS.pianusHpDivisor);
    // Standalone validation packages ship one side only.
    const mode = event.side ?? settings?.pianusMode ?? BOSS_DEFAULTS.pianusMode;
    if (event.parallel && mode !== 'both') field = singleFish(field, mode);
    field = configureGoals(field, () => preset);
  }
  return ['brawler','striker','chief-bandit','night-lord','bishop','archer','marksman','captain','dawn-warrior','paladin','hero'].includes(settings?.loadout) ? damageLanes(field,settings.loadout) : field;
}
