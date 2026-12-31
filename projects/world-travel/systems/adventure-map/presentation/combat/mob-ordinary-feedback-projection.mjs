/** DR-05 ordinary-only Render projection; full metadata never crosses the component ABI. */
import { assertMobOrdinaryFeedback, effectOwnerOrderKey } from '../../combat/mob/mob-ordinary-feedback.mjs';
import { ordinaryBodyAppearance } from '../../combat/mob/mob-ordinary-attack-plan.mjs';
import { mobDecimalAttr } from '../field/mob-render-projection.mjs';
import { seekClipPresentation } from '../../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
import { validateEffectData, validateEffectAttrs } from '../../../../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import { projectedEffectOrderKey } from '../../../../../../src/content/map/world-order.mjs';
import { freezeDeep } from '../../combat/mob/mob-contract.mjs';
import { createFeedbackRenderPublisher } from './attack-feedback-projection.mjs';

export function ordinaryClipTiming(clip, ageMs) {
  const phase = clip.playback.mode === 'loop' ? ageMs % clip.durationMs : Math.min(ageMs, clip.durationMs - 1);
  const timing = seekClipPresentation(clip, phase), frame = clip.frames[timing.frameIndex], alpha = frame.alpha;
  const opacity = alpha ? Math.floor(alpha.a0 + (alpha.a1 - alpha.a0) * timing.elapsedWithinFrame / frame.durationMs) : 255;
  return { 'frame-index': String(timing.frameIndex), 'elapsed-ms': String(ageMs), opacity: String(opacity) };
}

export function createMobOrdinaryFeedbackProjection() {
  let dataByKey = new Map();
  function prepare(state, runtime, playerOrderKey) {
    assertMobOrdinaryFeedback(state, runtime);
    const nodes = [], effects = [], dynamics = [], next = new Map();
    for (const [kind, records] of [['effect', state.effects], ['ball', state.balls], ['hit', state.hit ? [state.hit] : []]]) {
      for (const e of records) {
        const old = dataByKey.get(e.key);
        const data = old ?? freezeDeep({ presentation: { sceneEpoch: state.context.sceneEpoch, effectKey: e.key, notifyReady: false }, clip: ordinaryBodyAppearance(e.clip) });
        next.set(e.key, data);
        const attrs = { 'world-x': mobDecimalAttr(e.anchor.worldX), 'world-y': mobDecimalAttr(e.anchor.worldY),
          'stack-rank': '1', visible: 'true', facing: e.facing, ...ordinaryClipTiming(e.clip, e.ageMs) };
        validateEffectData(data); validateEffectAttrs(attrs, data);
        nodes.push(freezeDeep({ key: e.key, tag: 'ms-effect', attrs, data, children: [] }));
        const descriptor = { key: e.key, relation: 'after', effectClass:'ordinary', orderSerial: e.castSerial, componentIndex: { effect: 0, ball: 1, hit: 2 }[kind],
          owner: kind === 'hit' ? { kind: 'player' } : e.owner ?? { kind: 'mob', instanceId: e.sourceInstanceId } };
        effects.push(descriptor);
        dynamics.push({ key: e.key, orderKey: projectedEffectOrderKey(effectOwnerOrderKey(runtime, descriptor.owner, playerOrderKey), descriptor) });
      }
    }
    return {output:freezeDeep({ nodes, effects, dynamics }),commit(){dataByKey=next;}};
  }
  return {
    prepare,
    project(state, runtime, playerOrderKey) {
      const ticket = prepare(state, runtime, playerOrderKey);
      ticket.commit();
      return ticket.output;
    },
    clear() { dataByKey.clear(); },
  };
}

/** Explicit opt-in only; the formal subsystem does not construct this owner in DR-05. */
export const createMobOrdinaryRenderPublisher = () => createFeedbackRenderPublisher(createMobOrdinaryFeedbackProjection());
