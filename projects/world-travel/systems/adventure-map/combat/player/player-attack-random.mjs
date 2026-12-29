import {dawnMaxDamage} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
import { nextLcgWord } from '../contact/contact-random.mjs';
/** Serializable, independent attack stream. No global randomness or mutable callback. */
import { list, number, record, requireMob } from "../mob/mob-contract.mjs";

export const ATTACK_RANDOM_LIMIT = 4294967196; // floor(2**32 / 201) * 201
export const ATTACK_RANDOM_MAX_DRAWS = 32;
const owned = new WeakSet();
const own = value => { Object.freeze(value); owned.add(value); return value; };

export function restoreAttackRandom(value) {
  if (owned.has(value)) return value;
  const sequence = value?.algorithm === "attack-uint32-sequence-v1";
  record(value, sequence ? ["algorithm", "words", "cursor"] : ["algorithm", "wordState", "cursor"]);
  number(value.cursor, 0, Number.MAX_SAFE_INTEGER, true);
  if (sequence) {
    list(value.words, 65536).forEach(word => number(word, 0, 0xffffffff, true));
    requireMob(value.cursor <= value.words.length, "attack sequence cursor outside tape");
    return own({ ...value, words: Object.freeze([...value.words]) });
  }
  requireMob(value.algorithm === "attack-lcg32-mix-v1", "unknown attack random algorithm");
  number(value.wordState, 0, 0xffffffff, true);
  return own({ ...value });
}

export const createAttackRandom = seed => restoreAttackRandom({ algorithm: "attack-lcg32-mix-v1", wordState: seed, cursor: 0 });
export const createAttackRandomSequence = words => restoreAttackRandom({ algorithm: "attack-uint32-sequence-v1", words, cursor: 0 });

function nextWord(source) {
  requireMob(source.cursor < Number.MAX_SAFE_INTEGER, "attack random cursor exhausted");
  if (source.algorithm === "attack-uint32-sequence-v1") {
    requireMob(source.cursor < source.words.length, "attack random sequence exhausted");
    return { word: source.words[source.cursor], source: own({ ...source, cursor: source.cursor + 1 }) };
  }
  // Same full-period LCG + bijective mixer as contact-random, with separate state/algorithm identity.
  const {wordState,word}=nextLcgWord(source.wordState);
  return { word, source: own({ ...source, wordState, cursor: source.cursor + 1 }) };
}

// 75% final MISS while dark, including the normal miss chance. One unbiased
// sample per target per node; the other 200 outcomes remain equiprobable.
// Set to false to retain the visual status without changing normal accuracy.
const DARKNESS_PENALTY_ENABLED = true;
const DARK_MISSES = 600;
const DARK_BUCKETS = DARK_MISSES + 200;
const DARK_LIMIT = Math.floor(0x100000000 / DARK_BUCKETS) * DARK_BUCKETS;
export function drawAttackChance(input, chance) {
  let source = restoreAttackRandom(input);
  for (let i = 0; i < ATTACK_RANDOM_MAX_DRAWS; i++) {
    const next = nextWord(source);
    source = next.source;
    if (next.word < 0x100000000 - 0x100000000 % 100) return {success:next.word % 100 < chance,source};
  }
  throw new TypeError("attack random rejection limit exceeded");
}

export function drawOutcome201(input, darkness = false) {
  let source = restoreAttackRandom(input);
  for (let i = 0; i < ATTACK_RANDOM_MAX_DRAWS; i++) {
    const next = nextWord(source); source = next.source;
    if (darkness && DARKNESS_PENALTY_ENABLED) {
      if (next.word < DARK_LIMIT) return Object.freeze({
        amount: Math.max(0,next.word % DARK_BUCKETS - DARK_MISSES + 1), source,
      });
      continue;
    }
    if (next.word < ATTACK_RANDOM_LIMIT) return Object.freeze({ amount: next.word % 201, source });
  }
  throw new TypeError("attack random rejection limit exceeded");
}

/** Cosmetic bits depend only on the shared event ID, never on the result stream. */
export function attackNumberJitter(eventId, amount, grouped = false, skillId) {
  requireMob(typeof eventId === "string" && /^(0|[1-9]\d*):[1-9]\d*$/u.test(eventId), "invalid attack event id");
  number(amount, 0, dawnMaxDamage[skillId] ?? (grouped ? 600 : 200), true);
  let hash = 2166136261;
  for (const character of eventId) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return Object.freeze(Array.from({ length: amount === 0 ? 0 : String(amount).length }, (_, i) => (hash >>> (i * 7)) & 1));
}
