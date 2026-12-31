import {isChargedAttack} from './held-skill.mjs';

// Evidence applies to manual starts, never charge release or an active toggle.
// OpenMS skill-world-controller.js 215 is an explicit compatibility decision.
const rules = new Map();
function bind(role, button, id, kind, start, source) {
  rules.set(id, Object.freeze({role, button, kind, start, source}));
}
bind('ice-lightning','leftBumper','2211003','attack','support','062:007AB37E');
bind('ice-lightning','rightBumper','2211002','attack','support','062:007AB37E');
bind('ice-lightning','north','2121005','summon','ground','062:007BB613');
bind('ice-lightning','east','2201002','teleport','landing','062:007ACE9C');
bind('fire-poison','leftBumper','2111002','attack','support','062:007BAF24');
bind('fire-poison','rightBumper','2111006','attack','support','062:007AB37E');
bind('fire-poison','north','2111003','attack','support','062:007AB37E');
bind('fire-poison','east','2101002','teleport','landing','062:007ACE9C');
bind('blaze-wizard','leftBumper','12101006','attack','free','unverified');
bind('blaze-wizard','rightBumper','12111006','attack','free','unverified');
bind('blaze-wizard','north','12111005','attack','ground','OpenMS:area');
bind('blaze-wizard','east','12101003','teleport','landing','shared:teleport');
bind('bishop','leftBumper','2301005','attack','support','062:007AB37E');
bind('bishop','rightBumper','2301002','attack','free','062:007BAC94');
bind('bishop','leftBumper','2321007','attack','support','062:007AB37E');
bind('bishop','rightBumper','2311004','attack','support','062:007AB37E');
bind('bishop','north','2321003','summon','ground','062:007BB613');
bind('bishop','east','2301001','teleport','landing','shared:teleport');

export const mageRule = id => rules.get(id);

// Validate actual resolved content, including teleport which has no attack node.
export function validateMageBindings(commands, summoned = false) {
  const mage = [...commands.values()].map(c => rules.get(c.skillId)).find(Boolean);
  if (!mage) throw new TypeError('Unrecognized mage controls');
  if (commands.size !== 4) throw new TypeError('Incomplete mage controls');
  for (const [button, command] of commands) {
    const rule = rules.get(command.skillId);
    if (rule?.role !== mage.role || rule.button !== button || rule.kind !== command.kind)
      throw new TypeError('Invalid mage binding: ' + button + ' / ' + command.skillId);
  }
  if (mage.role === 'bishop') {
    if (commands.get('leftBumper').skillId !== (summoned ? '2321007' : '2301005') ||
        commands.get('rightBumper').skillId !== (summoned ? '2311004' : '2301002'))
      throw new TypeError('Invalid bishop spell pair');
  }
  return mage.role;
}

export function canStartMagic(id, grounded, swimming = false) {
  const start = mageRule(id)?.start;
  // Other jobs have their own form and movement checks.
  if (!start || start === 'free') return true;
  if (start === 'landing') return !!grounded && !swimming;
  return !!grounded || (start === 'support' && swimming);
}

// WT receives a presentation pose, BB receives a physical movement snapshot.
// Keep their existing water and seat policies until the special contact is known.
export function magicStartDenied(id, movement, pose) {
  if (pose !== undefined) {
    if (pose === 'climb') return 'climb';
    if (!['stand','walk','prone','jump','fall'].includes(pose)) return 'ground-only';
    const supported = pose !== 'jump' && pose !== 'fall';
    // The new placement rule needs both the pose and physical support.
    const rule = mageRule(id);
    if (rule?.kind === 'attack' && rule.start === 'ground' && movement?.grounded === false) return 'ground-only';
    return canStartMagic(id, supported) ? null : 'ground-only';
  }
  if (movement.mode === 'climb') return 'climb';
  return canStartMagic(id, movement.grounded, movement.medium === 'water') ? null : 'ground-only';
}

export function skillOperation(command, summon) {
  return command?.kind === 'summon' && summon ? 'dismiss' : command?.kind;
}

// Explicit compatibility switches preserve the two products' seal/dismiss
// order without bypassing input readiness or arming toggles for repetition.
export function controlDenial(command, canCast, {summon, dismissWhenSealed = false} = {}) {
  const operation = skillOperation(command, summon);
  if (!operation || operation === 'blocked') return 'unbound';
  if (operation === 'cancel' || (operation === 'dismiss' && dismissWhenSealed)) return null;
  return canCast ? null : 'control';
}

export function canRepeatCommand(command) {
  return skillOperation(command) === 'attack' && command.repeatable !== false && command.skillId !== '4211006' &&
    command.skillId !== '5201002' && command.skillId !== '3121004' && !isChargedAttack(command.skillId);
}
