import {immutableData, requireContract} from '../contracts/definitions.mjs';
import {isBoundPlayerSkillSet} from '../skills/player-skill-set.mjs';

function sameReference(a, b) {
  return a === b || (a !== null && b !== null && a.id === b.id && a.revision === b.revision);
}

const candidateErrors = {
  equipment: 'UNKNOWN_EQUIPMENT_CANDIDATE',
  skills: 'UNKNOWN_SKILL_CANDIDATE',
  loadout: 'UNKNOWN_LOADOUT_CANDIDATE',
};

function logicalBody(state, code) {
  requireContract(state && typeof state === 'object' && !Array.isArray(state) && !state.then, code);
  return immutableData(state);
}

function isPlan(value) {
  return value !== null && typeof value === 'object' && !value.then && Object.isFrozen(value);
}

/** Keep adapter objects private. One candidate owns both the references and the prepared bindings. */
export class AvatarBindings {
  #pending = new WeakMap();
  #current = {equipment: null, skills: null, loadout: null};
  #loadEquipment;
  #loadSkills;
  #resetSkillState;
  #prepareLoadout;
  #loadoutRevision;

  constructor(configuration, {loadEquipment, loadSkills, resetSkillState, prepareLoadout, loadoutRevision}) {
    if (loadEquipment !== undefined) {
      requireContract(typeof loadEquipment === 'function', 'INVALID_EQUIPMENT_LOADER');
      requireContract(configuration.equipment === null, 'UNPREPARED_AVATAR_EQUIPMENT');
    }
    if (loadSkills !== undefined) {
      requireContract(typeof loadSkills === 'function', 'INVALID_SKILL_LOADER');
      requireContract(configuration.skills === null, 'UNPREPARED_AVATAR_SKILLS');
    }
    if (prepareLoadout !== undefined || loadoutRevision !== undefined) {
      requireContract(typeof prepareLoadout === 'function' && loadEquipment && loadSkills, 'INVALID_LOADOUT_ADAPTER');
      requireContract(loadoutRevision === undefined || typeof loadoutRevision === 'function', 'INVALID_LOADOUT_REVISION');
    }
    this.#prepareLoadout = prepareLoadout;
    this.#loadoutRevision = loadoutRevision;
    this.#loadEquipment = loadEquipment;
    this.#loadSkills = loadSkills;
    this.#resetSkillState = resetSkillState;
  }

  get current() { return this.#current; }

  forCandidate(change, key) {
    requireContract(this.#pending.has(change), candidateErrors[key]);
    change.assertCurrent();
    return this.#pending.get(change)[key];
  }

  prepare(change, previous, owner, signal) {
    const equipmentChanged = this.#loadEquipment && !sameReference(previous.equipment, change.result.equipment);
    const skillsChanged = this.#loadSkills && !sameReference(previous.skills, change.result.skills);
    if (!equipmentChanged && !skillsChanged) {
      this.#pending.set(change, this.#current);
      return change;
    }
    return this.#resolve(change, owner, signal, equipmentChanged, skillsChanged);
  }

  async #resolve(change, owner, signal, equipmentChanged, skillsChanged) {
    const {actor, movement, combat} = owner;
    const checkBody = actor.guard();
    const revision = this.#loadoutRevision?.();
    const checkSource = () => {
      if (this.#prepareLoadout) {
        requireContract(owner.movement === movement && owner.combat === combat &&
          Object.is(this.#loadoutRevision?.(), revision), 'STALE_AVATAR_LOADOUT');
      }
      checkBody();
    };
    const assertCurrent = () => { change.assertCurrent(); checkSource(); };
    const next = {...this.#current};
    if (equipmentChanged) {
      const ref = change.result.equipment;
      const value = ref === null ? null : await this.#loadEquipment(ref, {signal, assertCurrent});
      assertCurrent();
      requireContract(ref === null || (value?.id === ref.id && value.revision === ref.revision &&
        Object.isFrozen(value)), 'INVALID_AVATAR_EQUIPMENT');
      next.equipment = value;
    }
    // A retained skill set still needs action validation against the replacement body.
    if (skillsChanged || (equipmentChanged && this.#loadSkills && change.result.skills)) {
      const ref = change.result.skills;
      const value = ref === null ? null : await this.#loadSkills(ref, {signal, assertCurrent, equipment: next.equipment});
      assertCurrent();
      requireContract(ref === null || (isBoundPlayerSkillSet(value) && sameReference(value, ref)), 'INVALID_AVATAR_SKILLS');
      next.skills = value;
    }
    let body = skillsChanged || this.#prepareLoadout ? actor.query() : null;
    if (skillsChanged && body !== null) {
      requireContract(typeof this.#resetSkillState === 'function', 'MISSING_SKILL_RESET');
      body = logicalBody(this.#resetSkillState(body, {previous: this.#current.skills, next: next.skills}),
        'INVALID_SKILL_RESET');
    }
    if (this.#prepareLoadout) {
      assertCurrent();
      const prepared = await this.#prepareLoadout({
        configuration: change.result, equipment: next.equipment, skills: next.skills, body, movement,
        signal, assertCurrent,
      });
      assertCurrent();
      const {presentation, combat: plan} = prepared ?? {};
      requireContract(isPlan(presentation) && isPlan(plan), 'INVALID_AVATAR_LOADOUT');
      body = logicalBody(prepared.body, 'INVALID_LOADOUT_BODY');
      next.loadout = Object.freeze({presentation, combat: plan});
    }
    const reset = body === null ? null : actor.prepare(body);
    assertCurrent();
    const publish = callback => {
      assertCurrent();
      const result = change.publish(() => {
        const response = callback?.();
        requireContract(typeof response?.then !== 'function', 'ASYNC_PUBLICATION');
        checkSource();
      });
      reset?.install();
      this.#current = next;
      return result;
    };
    const candidate = Object.freeze({result: change.result, assertCurrent, publish, commit: () => publish(), cancel: change.cancel});
    this.#pending.set(candidate, next);
    return candidate;
  }
}
