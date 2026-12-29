import {validateMageBindings} from './cast-admission.mjs';
import {ASSASSINATE, FINISH_ACTION} from './assassinate.mjs';
import {CONTRACT_VERSION, identity, requireContract} from '../contracts/definitions.mjs';

const bound = new WeakSet();
const blocked = Object.freeze({kind: 'blocked'});
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isBoundPlayerSkillSet = value => bound.has(value);

/** Resolve every attack once. Transforms are form transitions, not attack executions. */
export function bindPlayerSkillSet(registry, manifest, {buttons, actionsByForm}) {
  requireContract(manifest?.version === CONTRACT_VERSION, 'UNSUPPORTED_VERSION');
  const {id, revision, forms, attacks, teleport, darkSight, shadowPartner, summonBindings} = manifest;
  identity(id); identity(revision);
  requireContract(Array.isArray(buttons) && buttons.length > 0 && new Set(buttons.map(identity)).size === buttons.length,
    'INVALID_SKILL_BUTTONS');
  requireContract(record(forms) && Object.hasOwn(forms, 'normal') && Array.isArray(attacks), 'INVALID_SKILL_SET');
  const allowed = new Set(buttons), entries = new Map(), morphs = new Map(), definitions = new Map();
  for (const [name, form] of Object.entries(forms)) {
    identity(name);
    requireContract(record(form) && record(form.bindings) && Object.keys(form.bindings).length === allowed.size &&
      buttons.every(button => Object.hasOwn(form.bindings, button)), 'INVALID_SKILL_BINDINGS');
    requireContract(record(actionsByForm) && Object.hasOwn(actionsByForm, name) &&
      Array.isArray(actionsByForm[name]) && actionsByForm[name].length > 0, 'MISSING_SKILL_ACTION');
    if (name === 'normal') {
      requireContract(form.enterSkill === undefined && form.morphId === undefined, 'INVALID_SKILL_FORM');
    } else {
      const enter = identity(form.enterSkill), morph = identity(form.morphId);
      requireContract(enter !== 'cancel' && !entries.has(enter) && !morphs.has(morph), 'INVALID_SKILL_FORM');
      entries.set(enter, name);
      morphs.set(morph, name);
    }
  }
  for (const ref of attacks) {
    requireContract(record(ref), 'INVALID_SKILL_SET');
    const skillId = identity(ref.id), form = identity(ref.form);
    requireContract(skillId !== 'cancel' && !entries.has(skillId) && !definitions.has(skillId), 'DUPLICATE_SKILL');
    const definition = registry.get(skillId, identity(ref.revision));
    requireContract(Object.hasOwn(forms, form) && (definition.form === undefined || definition.form === form),
      'INVALID_SKILL_FORM');
    requireContract(actionsByForm[form].includes(definition.action), 'MISSING_SKILL_ACTION');
    requireContract(definition.nodes.length > 0, 'INVALID_NODES');
    if (definition.rank !== undefined) {
      requireContract(Number.isSafeInteger(definition.rank) && definition.rank > 0, 'INVALID_SKILL_RANK');
    }
    definitions.set(skillId, {form, definition});
  }

  if (teleport !== undefined) {
    requireContract(record(teleport) && identity(teleport.id) !== 'cancel' && !entries.has(teleport.id) &&
      !definitions.has(teleport.id) && Number.isSafeInteger(teleport.range) && teleport.range > 0 &&
      Number.isSafeInteger(teleport.rank) && teleport.rank > 0, 'INVALID_TELEPORT');
  }
  if (darkSight !== undefined) {
    requireContract(record(darkSight) && !teleport && !entries.has(darkSight.id) && !definitions.has(darkSight.id) &&
      darkSight.id === '4001003' && darkSight.action === 'darksight' && actionsByForm.normal.includes(darkSight.action) &&
      darkSight.rank === 20 && darkSight.durationMs === 200000 && darkSight.body?.durationMs === 100 &&
      darkSight.effectEndMs === 480 && forms.normal.bindings.east === darkSight.id, 'INVALID_DARK_SIGHT');
  }
  if (shadowPartner !== undefined) {
    requireContract(record(shadowPartner) && shadowPartner.id === '4111002' && forms.normal.bindings.north === shadowPartner.id &&
      !definitions.has(shadowPartner.id) && shadowPartner.action === 'alert' && actionsByForm.normal.includes('alert') &&
      shadowPartner.rank === 30 && shadowPartner.durationMs === 180000 && shadowPartner.level?.x === 80 &&
      shadowPartner.level.y === 50 && shadowPartner.body?.durationMs === 1500, 'INVALID_SHADOW_PARTNER');
  }
  const commands = new Map(), used = new Set();
  const {revealAttackId} = manifest;
  const reveal = definitions.get(revealAttackId);
  if (revealAttackId !== undefined || definitions.has(ASSASSINATE)) {
    requireContract(id === 'chief-bandit' && darkSight && !shadowPartner && revealAttackId === ASSASSINATE &&
      reveal?.form === 'normal' && reveal.definition.action === 'assassination' && reveal.definition.rank === 30 &&
      reveal.definition.nodes.length === 2 && actionsByForm.normal.includes(FINISH_ACTION), 'INVALID_REVEAL_ATTACK');
    // This registered attack is reachable only from the existing Dark Sight toggle.
    used.add(revealAttackId);
  }
  let summoned, summonId;
  for (const [name, form] of Object.entries(forms)) {
    const row = new Map();
    for (const button of buttons) {
      const skillId = form.bindings[button];
      if (name !== 'normal' && forms.normal.bindings[button] === form.enterSkill) {
        requireContract(skillId === 'cancel', 'INVALID_SKILL_CANCEL');
        row.set(button, Object.freeze({kind: 'cancel', skillId: form.enterSkill}));
      } else if (skillId === null) {
        row.set(button, blocked);
      } else if (skillId === 'inherit') {
        // An explicit same-button reference keeps the normal definition unique.
        // Check both actions here, independent of the order of the form records.
        const source = forms.normal.bindings[button];
        const attack = definitions.get(source);
        requireContract(name !== 'normal' && attack?.form === 'normal' && !attack.definition.summon,
          'INVALID_SKILL_BINDINGS');
        requireContract(actionsByForm[name].includes(attack.definition.action), 'MISSING_SKILL_ACTION');
        row.set(button, Object.freeze({kind:'attack', skillId:source, definition:attack.definition}));
      } else {
        requireContract(skillId !== 'cancel' && !used.has(skillId), 'INVALID_SKILL_BINDINGS');
        used.add(skillId);
        if (teleport && teleport.id === skillId) {
          requireContract(name === 'normal', 'INVALID_SKILL_FORM');
          row.set(button, Object.freeze({kind: 'teleport', skillId, range: teleport.range}));
        } else if (darkSight && darkSight.id === skillId) {
          row.set(button, Object.freeze({kind:'darkSight', skillId, ...(reveal && {revealAttack:reveal.definition})}));
        } else if (shadowPartner && shadowPartner.id === skillId) {
          row.set(button, Object.freeze({kind:'shadowPartner', skillId}));
        } else if (entries.has(skillId)) {
          requireContract(name === 'normal', 'INVALID_SKILL_FORM');
          row.set(button, Object.freeze({kind: 'enter', skillId, target: entries.get(skillId)}));
        } else {
          const attack = definitions.get(skillId);
          requireContract(attack?.form === name, 'INVALID_SKILL_BINDINGS');
          row.set(button, Object.freeze({kind: attack.definition.summon ? 'summon' : 'attack', skillId, definition: attack.definition}));
        }
      }
    }
    if (name === 'normal' && teleport && buttons.length === 4 && validateMageBindings(row) === 'bishop') {
      requireContract(record(summonBindings) && Object.keys(summonBindings).length === 3 &&
        summonBindings.summonId === row.get('north').skillId && Object.keys(forms).length === 1,
        'INVALID_SUMMON_BINDINGS');
      summonId = summonBindings.summonId;
      summoned = new Map(row);
      for (const button of ['leftBumper','rightBumper']) {
        const skillId = summonBindings[button], attack = definitions.get(skillId);
        requireContract(!used.has(skillId) && attack?.form === name && !attack.definition.summon,
          'INVALID_SUMMON_BINDINGS');
        used.add(skillId);
        summoned.set(button, Object.freeze({kind:'attack',skillId,definition:attack.definition}));
      }
      validateMageBindings(summoned, true);
    }
    commands.set(name, row);
  }
  requireContract(summonBindings === undefined || summoned, 'INVALID_SUMMON_BINDINGS');
  requireContract(used.size === definitions.size + entries.size + Number(!!teleport) + Number(!!darkSight) + Number(!!shadowPartner), 'UNBOUND_SKILL');
  const result = Object.freeze({
    version: CONTRACT_VERSION, id, revision,
    formForMorph: morphId => morphs.get(morphId),
    command(form, button, summon) {
      if (!allowed.has(button)) return null;
      const row = summoned && form === 'normal' && summon?.id === summonId ? summoned : commands.get(form);
      return row?.get(button) ?? blocked;
    },
  });
  bound.add(result);
  return result;
}
