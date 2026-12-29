import {seekClipPresentation} from '../../ms-avatar/src/presentation-timing.mjs';

export function effectOpacity(clip, alpha, elapsedMs) {
  if (!alpha) return 255;
  const {frameIndex, elapsedWithinFrame} = seekClipPresentation(clip, elapsedMs);
  const {a0 = 255, a1 = a0} = alpha[frameIndex] ?? {};
  const delta = (a1 - a0) * elapsedWithinFrame / clip.frames[frameIndex].durationMs;
  // The Gr2D zoom and alpha vectors share signed integer interpolation.
  return clip.zoom?.[frameIndex] ? a0 + Math.trunc(delta) : Math.round(a0 + delta);
}
