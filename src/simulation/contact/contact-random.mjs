/** Replayable uint32 sources. No callbacks, wall clock, global RNG or mutation. */
import { freezeDeep, id, list, number, requireMob } from './mob-contract.mjs';

export const CONTACT_RANDOM_LIMIT = 4294967196;
export const MAX_CONTACT_RANDOM_DRAWS = 32;
const sources = new WeakSet();
const own = value => { Object.freeze(value); sources.add(value); return value; };

export class ContactRandomError extends Error {
  constructor(code) { super(code); this.name = 'ContactRandomError'; this.code = code; }
}
export function createContactRandom({ id: sourceId, seed }) {
  id(sourceId); number(seed, 0, 0xffffffff, true);
  return own({ id: sourceId, algorithm: 'lcg32-mix-v1', seed, wordState: seed, cursor: 0 });
}
export function createContactRandomSequence({ id: sourceId, words }) {
  id(sourceId); list(words, 65536);
  for (const word of words) number(word, 0, 0xffffffff, true);
  return own({ id: sourceId, algorithm: 'uint32-sequence-v1', words: Object.freeze([...words]), cursor: 0 });
}
export function assertContactRandom(source) {
  requireMob(sources.has(source), 'random source must be created by the contact module');
}
function draw(source) {
  assertContactRandom(source);
  if (source.cursor === Number.MAX_SAFE_INTEGER) throw new ContactRandomError('CONTACT_RANDOM_CURSOR_EXHAUSTED');
  if (source.algorithm === 'uint32-sequence-v1') {
    if (source.cursor >= source.words.length) throw new ContactRandomError('CONTACT_RANDOM_SEQUENCE_EXHAUSTED');
    return { word: source.words[source.cursor], source: own({ ...source, cursor: source.cursor + 1 }) };
  }
  // Full-period uint32 LCG, followed by a bijective xor/odd-multiply mixer.
  // The mixer avoids using the LCG's alternating low bit as glyph jitter.
  const { wordState, word } = nextLcgWord(source.wordState);
  return { word, source: own({ ...source, wordState, cursor: source.cursor + 1 }) };
}
export function nextLcgWord(previous) {
  const wordState = (Math.imul(previous, 1664525) + 1013904223) >>> 0;
  let word = wordState;
  word = Math.imul(word ^ (word >>> 16), 0x85ebca6b) >>> 0;
  word = Math.imul(word ^ (word >>> 13), 0xc2b2ae35) >>> 0;
  word = (word ^ (word >>> 16)) >>> 0;
  return { word, wordState };
}
function trace(before, after, words) {
  return freezeDeep({ sourceId: before.id, algorithm: before.algorithm, seed: before.seed ?? null,
    cursorBefore: before.cursor, cursorAfter: after.cursor,
    stateBefore: before.wordState ?? null, stateAfter: after.wordState ?? null, words });
}
// A blinded attacker uses the same 75% MISS / 200 positive outcomes as
// ordinary attacks under darkness. Keep the normal stream untouched otherwise.
const BLIND_BUCKETS = 800;
const BLIND_LIMIT = Math.floor(0x100000000 / BLIND_BUCKETS) * BLIND_BUCKETS;
export function drawContactAmount(source, blinded = false) {
  assertContactRandom(source);
  const before = source, words = [];
  for (let i = 0; i < MAX_CONTACT_RANDOM_DRAWS; i++) {
    const next = draw(source); source = next.source; words.push(next.word);
    if (next.word >= (blinded ? BLIND_LIMIT : CONTACT_RANDOM_LIMIT)) continue;
    const amount = blinded ? Math.max(0,next.word % BLIND_BUCKETS - 599) : next.word % 201;
    return Object.freeze({ amount, source, trace: trace(before, source, words) });
  }
  throw new ContactRandomError('CONTACT_RANDOM_REJECTION_LIMIT');
}
export function drawContactJitter(source, count) {
  assertContactRandom(source); number(count, 0, 3, true);
  const before = source, words = [], values = [];
  for (let i = 0; i < count; i++) {
    const next = draw(source); source = next.source; words.push(next.word); values.push(next.word % 2);
  }
  return Object.freeze({ values: Object.freeze(values), source, trace: trace(before, source, words) });
}
