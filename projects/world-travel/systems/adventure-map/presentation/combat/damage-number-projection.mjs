import {dawnMaxDamage} from '../../../../../../src/simulation/skills/dawn-warrior.mjs';
import {SAVAGE_BLOW} from '../../../../../../src/simulation/skills/skill-timing.mjs';
import { layoutDamageGlyphs } from '../../../../../../src/presentation/components/ms-skill-visual/src/damage-number-layout.mjs';
import { stackedNumberY } from '../../../../../../src/presentation/projection/feedback-slots.mjs';
import { validateDamageNumberAttrs } from '../../../../../../src/presentation/components/ms-skill-visual/src/damage-number-contract.mjs';
import { damageNumberWorldOrderKey } from '../../../../../../src/content/map/world-order.mjs';
import { freezeDeep, isDeeplyFrozen } from '../../combat/mob/mob-contract.mjs';
import { mobDecimalAttr } from '../field/mob-render-projection.mjs';

// Admission and projection share immutable glyph geometry, never event
// ownership, lifetime or stacking state. Neither input is retained by a key.
const layoutsByPlan = new WeakMap();
export function layoutDamageNumber(outcome, glyphPlan) {
  const reusable = isDeeplyFrozen(outcome) && isDeeplyFrozen(glyphPlan);
  let layouts = reusable ? layoutsByPlan.get(glyphPlan) : undefined;
  const prior = layouts?.get(outcome);
  if (prior) return prior;
  // World Travel retains its own damage range independently of MSC display capacity.
  if (outcome.amount > (dawnMaxDamage[outcome.skillId] ?? (outcome.skillId==='4211006' ? 600 : 200))) throw new TypeError('invalid damage amount');
  const layout = freezeDeep(layoutDamageGlyphs(outcome, glyphPlan));
  if (reusable) {
    if (!layouts) {
      layouts = new WeakMap();
      layoutsByPlan.set(glyphPlan,layouts);
    }
    layouts.set(outcome,layout);
  }
  return layout;
}
/** Projection cache preserves each event's frozen layout; no lifetime clock here. */
export function createDamageNumberProjection(glyphPlan, {stackTargets=false, limit=8}={}) {
  let cache = new Map();
  function prepare(records) {
    if (!Array.isArray(records) || records.length > limit) throw new TypeError('damage number capacity exceeded');
    const next = new Map(), nodes = [], dynamics = [];
    // Place the newest line against the target. Older lines clear the actual glyph
    // rectangle including its rise, without changing the immutable hit anchors.
    const tops = new Map();
    for (const {outcome,ageMs,anchor=outcome.numberAnchor} of stackTargets ? [...records].reverse() : records) {
      if (!Number.isSafeInteger(ageMs) || ageMs < 0) throw new TypeError('invalid damage age');
      if (ageMs >= 1000) continue;
      const key = `damage:${outcome.sceneEpoch}:${outcome.eventId}`;
      if (next.has(key)) throw new TypeError('duplicate damage event');
      let entry = cache.get(key);
      if (entry && entry.outcome !== outcome) throw new TypeError('damage event identity reused');
      entry ??= {outcome,data:layoutDamageNumber(outcome,glyphPlan)}; next.set(key,entry);
      // Pre-spaced lines must not move earlier labels when a new line appears.
      const stack = stackTargets && outcome.delay===undefined && !outcome.perLineSound && outcome.skillId !== SAVAGE_BLOW.id && outcome.skillId !== '4211006';
      const y = stackedNumberY(tops, stack && outcome.targetInstanceId, anchor.worldY, entry.data.bounds, ageMs);
      const attrs = validateDamageNumberAttrs({'world-x':mobDecimalAttr(anchor.worldX),'world-y':mobDecimalAttr(y),'stack-rank':'1',visible:'true','elapsed-ms':String(ageMs)});
      nodes.push(Object.freeze({key,tag:'ms-damage-number',attrs:Object.freeze(attrs),data:entry.data,children:Object.freeze([])}));
      dynamics.push({key,orderKey:damageNumberWorldOrderKey(outcome)});
    }
    if (stackTargets) { nodes.reverse(); dynamics.reverse(); }
    return {output:{nodes,dynamics},commit(){cache=next;}};
  }
  return {
    prepare,
    project(records) {
      const ticket = prepare(records);
      ticket.commit();
      return ticket.output;
    },
    clear() { cache.clear(); },
  };
}
