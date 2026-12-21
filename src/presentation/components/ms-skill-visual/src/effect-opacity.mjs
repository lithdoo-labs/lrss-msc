import {seekClipPresentation} from '../../ms-avatar/src/presentation-timing.mjs';

export function effectOpacity(clip, alpha, elapsedMs) {
  if (!alpha) return 255;
  const {frameIndex, elapsedWithinFrame} = seekClipPresentation(clip, elapsedMs);
  const {a0 = 255, a1 = a0} = alpha[frameIndex] ?? {};
  return Math.round(a0 + (a1 - a0) * elapsedWithinFrame / clip.frames[frameIndex].durationMs);
}
