import {HERO, heroOff, heroOn, heroLimits} from './hero.mjs';
import {brawlerRows, validBrawlerRow, strikerRows, strikerLimits} from './brawler.mjs';
import {validateMageBindings} from './cast-admission.mjs';
import {ASSASSINATE, FINISH_ACTION} from './assassinate.mjs';
import {DAWN,dawnOff,dawnOn,dawnLimits} from './dawn-warrior.mjs';
import {PALADIN,chargeIds,nextCharge,paladinOff,paladinOn,paladinLimits} from './paladin.mjs';
import {CONTRACT_VERSION, identity, requireContract} from '../contracts/definitions.mjs';

const bound = new WeakSet();
const blocked = Object.freeze({kind: 'blocked'});
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const matches = (row, bindings) => Object.entries(row).every(([key,id])=>bindings?.[key] === id);
export const isBoundPlayerSkillSet = value => bound.has(value);

// Each charge selects the same two attacks, but North always names the next
// operation. Keep the five rows immutable and independent of session state.
function bindEnchant(spec, definitions, actions, bindings) {
  const {charges,advanced,magnet} = spec;
  requireContract(Object.entries(paladinOff).every(([key,value])=>bindings[key]===value) &&
    definitions.size===4 && Object.keys(paladinLimits).every(key=>definitions.has(key)) &&
    advanced?.id===PALADIN.advanced && advanced.rank===10 && advanced.level?.x===100 &&
    magnet?.id===PALADIN.magnet && magnet.rank===30 && magnet.action==='dash' &&
    magnet.level?.range===400 && magnet.level.mobCount===6 && magnet.level.prop===95 &&
    actions.includes('alert4') && actions.includes('dash') &&
    record(charges) && Object.keys(charges).length===4 && chargeIds.every(id=>{
      const skill=charges[id];
      return skill?.id===id && skill.rank===(id===PALADIN.holy ? 20 : 30) &&
        skill.action==='alert4' && skill.body?.durationMs===900;
    }), 'INVALID_ENCHANT');
  const attack = skillId => Object.freeze({kind:'attack',skillId,definition:definitions.get(skillId).definition});
  const operation = (kind,skillId) => Object.freeze({kind,skillId,repeatable:false});
  const east = operation('magnet',magnet.id);
  const rows = new Map();
  for (const id of [null,...chargeIds]) {
    const {leftBumper,rightBumper} = id ? paladinOn : paladinOff;
    const next = nextCharge(id);
    const north = next ? operation('enchant',next) : operation('endEnchant',id);
    rows.set(id,{leftBumper:attack(leftBumper),rightBumper:attack(rightBumper),north,east});
  }
  return rows;
}

function bindHero(spec,definitions,actions,bindings) {
  const {combo,final,stance} = spec;
  requireContract(Object.entries(heroOff).every(([k,v])=>bindings[k]===v) &&
    definitions.size===4 && Object.keys(heroLimits).every(id=>definitions.has(id)) &&
    combo?.id===HERO.combo && combo.rank===30 && combo.action==='alert4' && combo.body?.durationMs===900 &&
    combo.advanced?.id===HERO.advanced && combo.advanced.rank===30 &&
    combo.advanced.level?.x===10 && combo.advanced.level.prop===60 &&
    stance?.id===HERO.stance && stance.rank===30 && stance.action==='alert4' &&
    stance.level?.prop===90 && stance.body?.durationMs===900 &&
    final?.id===HERO.final && final.rank===30 && final.action==='alert2' && final.body?.durationMs===600 &&
    final.level?.prop===60 && Array.isArray(final.variants) && final.variants.length===2 &&
    ['swingTF','stabOF'].every(action=>actions.includes(action) &&
      final.variants.some(v=>v.action===action && [700,742].includes(v.durationMs))) &&
    actions.includes('alert2') && actions.includes('alert4'), 'INVALID_HERO');
  const attack = skillId => Object.freeze({kind:'attack',skillId,definition:definitions.get(skillId).definition});
  const op = (kind,skillId) => Object.freeze({kind,skillId,repeatable:false});
  return new Map([heroOff,heroOn].map(row=>[row===heroOn,{
    leftBumper:attack(row.leftBumper),rightBumper:attack(row.rightBumper),
    north:op(row===heroOn ? 'endCombo' : 'heroCombo',combo.id),
    east:op(row===heroOn ? 'heroStance' : 'heroFinal',row.east),
  }]));
}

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
      shadowPartner.rank === 30 && shadowPartner.level?.x === 80 &&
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
  const combo = manifest.combo;
  const cycle = forms.transform?.enterSkill === '5111005' && forms.normal.bindings.north === '5111005';
  if (cycle) {
    requireContract(Object.keys(forms).length === 3 && buttons.length === 4 &&
      forms.super?.enterSkill === '5121003' && forms.super.morphId === '1101' && forms.transform.morphId === '1100' &&
      Object.keys(brawlerRows).every(name=>validBrawlerRow(name,forms[name]?.bindings)), 'INVALID_SKILL_FORM');
  }
  if (manifest.energy) {
    const energy = manifest.energy;
    requireContract(id === 'striker' && energy.id === '15100004' && energy.rank === 20 &&
      !combo && !manifest.hero && !manifest.enchant && !teleport && !darkSight && !shadowPartner &&
      !summonBindings && Object.keys(forms).length === 1 && buttons.length === 4 &&
      definitions.size === 6 && Object.keys(strikerLimits).every(key=>definitions.has(key)) &&
      matches(strikerRows.normal, forms.normal.bindings) && matches(strikerRows.energy, energy.bindings),
      'INVALID_ENERGY');
    const rows = [strikerRows.normal,strikerRows.energy].map(row=>new Map(buttons.map(button=>{
      const skillId = row[button];
      return [button,button === 'north' ? Object.freeze({kind:'energy',skillId:energy.id,repeatable:false})
        : Object.freeze({kind:'attack',skillId,definition:definitions.get(skillId).definition,
          ...(button === 'east' && {repeatable:false})})];
    })));
    const result = Object.freeze({
      version:CONTRACT_VERSION,id,revision,formForMorph:()=>undefined,
      command(form,button,active) {
        if (!allowed.has(button)) return null;
        return form === 'normal' ? rows[active ? 1 : 0].get(button) : blocked;
      },
    });
    bound.add(result);
    return result;
  }
  if (manifest.enchant || manifest.hero) {
    const hero = manifest.hero;
    requireContract(!hero || !manifest.enchant, 'INVALID_HERO');
    requireContract(!combo && summonBindings === undefined && !teleport && !darkSight && !shadowPartner && buttons.length===4 &&
      Object.keys(forms).length===1, 'INVALID_ENCHANT');
    const rows = hero ? bindHero(hero,definitions,actionsByForm.normal,forms.normal.bindings)
      : bindEnchant(manifest.enchant,definitions,actionsByForm.normal,forms.normal.bindings);
    const result = Object.freeze({
      version:CONTRACT_VERSION, id, revision, formForMorph:()=>undefined,
      command(form, button, active) {
        if (!allowed.has(button)) return null;
        return form==='normal' ? rows.get(hero ? !!active : active ?? null)?.[button] ?? blocked : blocked;
      },
    });
    bound.add(result);
    return result;
  }
  let charged;
  if (combo) {
    requireContract(Object.keys(forms).length===1 && buttons.length===4 &&
      Object.entries(dawnOff).every(([key,value])=>forms.normal.bindings[key]===value) &&
      combo.id===DAWN.combo && combo.rank===20 && combo.action==='alert4' && combo.body.durationMs===900 &&
      combo.advanced.id===DAWN.advanced && combo.advanced.rank===20 && combo.advanced.level.x===10 &&
      combo.advanced.level.prop===30 && actionsByForm.normal.includes(combo.action) &&
      definitions.size===7 && Object.keys(dawnLimits).every(key=>definitions.has(key)) &&
      !teleport && !darkSight && !shadowPartner, 'INVALID_COMBO');
    charged = new Map();
    for (const [key,skillId] of Object.entries(dawnOn)) {
      charged.set(key,Object.freeze({kind:'attack',skillId,definition:definitions.get(skillId).definition,
        repeatable:key!=='north'}));
      used.add(skillId);
    }
  }
  let summoned, summonId;
  for (const [name, form] of Object.entries(forms)) {
    const row = new Map();
    for (const button of buttons) {
      const skillId = form.bindings[button];
      if (cycle && button === 'north') {
        if (name === 'super') row.set(button,Object.freeze({kind:'cancel',skillId:form.enterSkill}));
        else {
          used.add(skillId);
          row.set(button,Object.freeze({kind:'enter',skillId,target:entries.get(skillId)}));
        }
      } else if (name !== 'normal' && forms.normal.bindings[button] === form.enterSkill) {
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
        if (combo && combo.id === skillId) {
          row.set(button,Object.freeze({kind:'combo',skillId,repeatable:false}));
        } else if (teleport && teleport.id === skillId) {
          requireContract(name === 'normal', 'INVALID_SKILL_FORM');
          row.set(button, Object.freeze({kind: 'teleport', skillId, range: teleport.range}));
        } else if (darkSight && darkSight.id === skillId) {
          row.set(button, Object.freeze({kind:'darkSight', skillId, ...(reveal && {revealAttack:reveal.definition})}));
        } else if (shadowPartner && shadowPartner.id === skillId) {
          row.set(button, Object.freeze({kind:'shadowPartner', skillId, repeatable:false}));
        } else if (entries.has(skillId)) {
          requireContract(name === 'normal', 'INVALID_SKILL_FORM');
          row.set(button, Object.freeze({kind: 'enter', skillId, target: entries.get(skillId)}));
        } else {
          const attack = definitions.get(skillId);
          requireContract(attack?.form === name, 'INVALID_SKILL_BINDINGS');
          row.set(button, Object.freeze({kind: attack.definition.summon ? 'summon' : 'attack', skillId, definition: attack.definition,
            ...(cycle && button === 'east' && {repeatable:false})}));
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
  requireContract(used.size === definitions.size + entries.size + Number(!!teleport) + Number(!!darkSight) + Number(!!shadowPartner) + Number(!!combo), 'UNBOUND_SKILL');
  const result = Object.freeze({
    version: CONTRACT_VERSION, id, revision,
    formForMorph: morphId => morphs.get(morphId),
    command(form, button, status) {
      if (!allowed.has(button)) return null;
      if (charged && form==='normal' && status) {
        if (button==='north' && !status.orbs)
          return Object.freeze({kind:'endCombo',skillId:combo.id,repeatable:false});
        return charged.get(button);
      }
      const row = summoned && form === 'normal' && status?.id === summonId ? summoned : commands.get(form);
      return row?.get(button) ?? blocked;
    },
  });
  bound.add(result);
  return result;
}
