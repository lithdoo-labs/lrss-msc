/** DR-05 ordinary-only Render projection; full metadata never crosses the component ABI. */
import { assertMobOrdinaryFeedback, effectOwnerOrderKey } from '../../combat/mob/mob-ordinary-feedback.mjs';
import { ordinaryBodyAppearance } from '../../combat/mob/mob-ordinary-attack-plan.mjs';
import { mobScatterClip } from '../../../../../../src/presentation/projection/mob-scatter.mjs';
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

function visualClip(effect) {
  const clip = ordinaryBodyAppearance(effect.clip);
  // 005c7ccc sets the trajectory angle. 005c7ed0 creates an unflipped layer,
  // so do not mirror the source a second time on a rightward shot.
  if (effect.track?.rotatePeriod) return {...clip, sourceFacing:effect.facing,
    rotateStartTurns:effect.rotateStartTurns, rotatePeriod:effect.track.rotatePeriod};
  if (!effect.track?.scatter) return clip;
  // The key includes scene, generation, caster and serial. Never consume a
  // movement, attack or skill draw for a visual or its publication retry.
  let seed = 2166136261;
  for (const c of effect.key) seed = Math.imul(seed ^ c.charCodeAt(0),16777619);
  return mobScatterClip(clip,effect.track.scatter,seed >>> 0);
}

export function createMobOrdinaryFeedbackProjection() {
  let dataByKey = new Map();
  function prepare(state, runtime, playerOrderKey) {
    assertMobOrdinaryFeedback(state, runtime);
    const nodes = [], effects = [], dynamics = [], next = new Map();
    for (const [kind, records] of [['effect', state.effects], ['ball', state.balls], ['hit', state.hit ? [state.hit] : []]]) {
      for (const e of records) {
        if (e.track?.scatter && e.ageMs < e.track.startMs) continue;
        const old = dataByKey.get(e.key);
        const data = old ?? freezeDeep({ presentation: { sceneEpoch: state.context.sceneEpoch, effectKey: e.key, notifyReady: false }, clip: visualClip(e) });
        next.set(e.key, data);
        const timing = data.clip.particles ? {'frame-index':'0','elapsed-ms':String(e.ageMs),opacity:'255'} : ordinaryClipTiming(e.clip,e.ageMs);
        const attrs = { 'world-x': mobDecimalAttr(e.anchor.worldX), 'world-y': mobDecimalAttr(e.anchor.worldY),
          'stack-rank': '1', visible: 'true', facing: e.facing, ...timing };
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
