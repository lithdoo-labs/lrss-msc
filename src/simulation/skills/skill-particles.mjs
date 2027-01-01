import {castTrack} from './cast-effects.mjs';
import {actionDuration} from '../execution/action-state.mjs';

// GMS062 428426 / 430d51. One effect host per cast, with a shared frame table.
// The deadline limits spawning. Previously emitted clips finish independently.
export function skillTracks({tracks, particles, definitions}) {
  if (!particles) return tracks;
  const {id, lt, rb, start, interval, duration, count, clips} = particles;
  const width = rb[0] - lt[0], height = rb[1] - lt[1];
  if (![width, height, interval, count, duration].every(n => Number.isSafeInteger(n) && n > 0) ||
      !Number.isSafeInteger(start) || start < 0 || start > duration || !clips.length ||
      count * (1 + Math.floor((duration - start) / interval)) > 256) throw new TypeError('Invalid special effect');
  const frames = [], variants = [];
  for (const clip of clips) {
    const first = frames.length;
    frames.push(...clip.frames);
    variants.push({first, end:frames.length});
  }
  const waves = [];
  let marginX = Math.trunc(width * 5 / 6), marginY = Math.trunc(height * 5 / 6);
  for (let time = start; time <= duration; time += interval) {
    const w = width - marginX, h = height - marginY;
    const left = Math.trunc((lt[0] + rb[0]) / 2) - Math.trunc(w / 2);
    const top = Math.trunc((lt[1] + rb[1]) / 2) - 40 - Math.trunc(h / 2);
    waves.push({at:time - start, left, top, w, h});
    marginX = Math.trunc(marginX * 3 / 4);
    marginY = Math.trunc(marginY * 3 / 4);
  }
  const endMs = start + waves.at(-1).at + Math.max(...clips.map(clip => actionDuration(clip)));
  return [...tracks, {id, startMs:start, endMs, behind:false, particle:{waves, count, variants},
    clip:{sourceFacing:'left', playback:{mode:'hold'}, frames}}].map(track => castTrack(track, definitions));
}

// Sample once at admission. Relative coordinates keep the whole field at the
// original cast point. Replaying a rejected publication consumes no combat RNG.
export function particleClip(clip, {waves, count, variants}, serial, travel) {
  const sprites = [];
  for (const {at, left, top, w, h} of waves) for (let i = 0; i < count; i++) {
    let seed = Math.imul(serial, 0x9e3779b1) ^ Math.imul(sprites.length + 1, 0x85ebca6b);
    function sample(size) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) % size;
    }
    const y = top + sample(h), x = left + sample(w);
    const variant=variants[sample(variants.length)];
    sprites.push({at, x, y, ...variant, ...(travel && travel(sample))});
  }
  return {...clip, particles:{serial, sprites}};
}
