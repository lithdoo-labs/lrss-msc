import {identity, requireContract} from '../contracts/definitions.mjs';

const defaults = Object.freeze({
  equipment: null,
  skills: null,
  attributes: Object.freeze({speed: 100, jump: 100}),
});

function checkFields(value, keys) {
  requireContract(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).every(key => keys.includes(key) && 'value' in Object.getOwnPropertyDescriptor(value, key)),
  'INVALID_AVATAR_CONFIGURATION');
}

// References pin whole sets. Content resolution belongs to the product adapter.
function reference(value) {
  if (value === null) return null;
  checkFields(value, ['id', 'revision']);
  return Object.freeze({id: identity(value.id), revision: identity(value.revision)});
}

function percentage(value) {
  requireContract(Number.isFinite(value) && value > 0, 'INVALID_AVATAR_ATTRIBUTE');
  return value;
}

function merge(base, patch) {
  checkFields(patch, ['equipment', 'skills', 'attributes']);
  let attributes = base.attributes;
  if (Object.hasOwn(patch, 'attributes')) {
    const changes = patch.attributes;
    checkFields(changes, ['speed', 'jump']);
    attributes = Object.freeze({
      speed: Object.hasOwn(changes, 'speed') ? percentage(changes.speed) : attributes.speed,
      jump: Object.hasOwn(changes, 'jump') ? percentage(changes.jump) : attributes.jump,
    });
  }
  return Object.freeze({
    equipment: Object.hasOwn(patch, 'equipment') ? reference(patch.equipment) : base.equipment,
    skills: Object.hasOwn(patch, 'skills') ? reference(patch.skills) : base.skills,
    attributes,
  });
}

/** One committed snapshot per Avatar. Even a change back to the same values has a new identity. */
export class AvatarConfiguration {
  #current;
  #residency;
  #publishing = false;

  constructor(initial = {}, residency) {
    this.#current = merge(defaults, initial);
    this.#residency = residency;
  }

  get current() {
    requireContract(this.#current !== null, 'AVATAR_CONFIGURATION_CLOSED');
    return this.#current;
  }

  prepare(patch, {signal} = {}) {
    const base = this.current, arrival = this.#residency.revision;
    let cancelled = false;
    const assertCurrent = () => {
      requireContract(!cancelled && !signal?.aborted, 'AVATAR_CONFIGURATION_CANCELLED');
      requireContract(!this.#publishing && this.current === base && this.#residency.revision === arrival,
        'STALE_AVATAR_CONFIGURATION');
    };
    assertCurrent();
    const result = merge(base, patch);
    const publish = (callback = () => {}) => {
      assertCurrent();
      this.#publishing = true;
      try {
        // Match the synchronous publication boundary used by the other simulation candidates.
        const response = callback();
        requireContract(typeof response?.then !== 'function', 'ASYNC_PUBLICATION');
      } finally {
        this.#publishing = false;
      }
      assertCurrent();
      this.#current = result;
      return result;
    };
    return Object.freeze({result, assertCurrent, publish, commit: () => publish(), cancel() { cancelled = true; }});
  }

  close() { this.#current = null; }
}
