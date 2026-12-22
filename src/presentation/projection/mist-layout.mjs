// GMS062 00424B14. The two floating-point factors are not in the lifted
// instruction stream. Until both are verified, ship the measured MG8 positions.
export function mistLayout(frames, {lt, rb, columns}, serial, origin) {
  const [left, top] = lt, [right, bottom] = rb;
  const width = right - left, height = bottom - top;
  if (!(width > 0 && height > 0) || !frames.length) throw new TypeError('Invalid mist bounds');
  const sprites = [];
  function place(first, x, y, phaseMs) {
    if (sprites.length >= 256) throw new RangeError('Mist sprite budget exceeded');
    sprites.push({first, end:first+1, at:0, x, y, phaseMs});
  }
  if (!columns) {
    if (frames.length !== 11) throw new TypeError('Unexpected CMS079 mist variants');
    for (let i = 0; i < 22; i++) {
      const row = Math.floor(i / 11) * 2 + (i % 11 >= 6 ? 1 : 0);
      const col = i % 11 - (row % 2 ? 6 : 0);
      place(i % 11, Math.round(left + (col + .5 + (row % 2) * .5) * width / 6),
        Math.round(top + (row + .5) * height / 4), i * 317);
    }
    return sprites;
  }

  const {insetFactor, stepFactor} = columns;
  if (![insetFactor,stepFactor].every(n => Number.isFinite(n) && n > 0 && n <= 1)) {
    throw new RangeError('Missing or invalid 062 layout factors');
  }
  let seed = Math.imul(serial, 0x9e3779b1) || 1;
  function sample(limit) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) % limit;
  }
  const ox = Math.trunc(origin.worldX), oy = Math.trunc(origin.worldY);
  const center = Math.trunc((2*ox + left + right)/2);
  for (let x = left; x < right; x += 35 + sample(20)) {
    const inset = height * Math.abs(ox+x-center) / width * insetFactor;
    let y = Math.trunc(oy + top + inset);
    while (y < oy + bottom - inset) {
      const first = sample(frames.length);
      // Preserve the draw sequence without guessing z-order or flipping.
      sample(10);
      sample(2);
      place(first, x, y-oy, 0);
      const next = Math.trunc(y + frames[first].height * stepFactor);
      if (!(next > y)) throw new RangeError('Invalid mist vertical step');
      y = next;
    }
  }
  return sprites;
}

// Projections are rebuilt every tick. Retain one layout per immutable source
// clip, keyed by placement rather than elapsed time or the combat RNG.
const last = new WeakMap();
export function mistClip(clip, spec, {serial, origin}) {
  const cached = last.get(clip);
  const {worldX, worldY} = origin;
  if (cached && cached.spec === spec && cached.serial === serial &&
      cached.x === worldX && cached.y === worldY) return cached.value;
  const sprites = mistLayout(clip.frames, spec, serial, origin);
  const value = {...clip, particles:{serial, mist:true, sprites}};
  last.set(clip,{spec, serial, x:worldX, y:worldY, value});
  return value;
}
