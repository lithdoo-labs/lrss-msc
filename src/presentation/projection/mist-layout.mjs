// Skill 131 levels 1, 3, 5 and 7 have two canvases per tile. The compiled
// clips share the bitmap, but the source a0/a1 endpoints remain distinct.
export function mobMistOpacity(clip, ageMs) {
  const [rise,fall] = clip.frames;
  const phase = ageMs % (rise.durationMs + fall.durationMs);
  return phase < rise.durationMs
    ? 128 + Math.trunc(127 * phase / rise.durationMs)
    : 255 + Math.trunc(-127 * (phase-rise.durationMs) / fall.durationMs);
}

// GMS062 00424B14. Player casts keep the measured MG8 positions. Monster
// skill 131 uses the column loop with inferred inset and height factors.
export function mobMistTiles(frames, box, seed) {
  const {left,top,right,bottom} = box;
  const columns = {insetFactor:.5,stepFactor:.8,layered:true};
  // 00424b57 / 00424ba0 / 00424d28 truncate the midpoint, first row and
  // successive rows in signed map coordinates. Truncation changes at zero.
  const sprites = mistLayout(frames,{lt:[0,0],rb:[right-left,bottom-top],columns},
    seed,{worldX:left,worldY:top});
  // Preserve creation order for equal depths. Both hosts publish by index.
  return sprites.sort((a,b)=>a.depth-b.depth)
    .map(({first,x,y,facing}) => ({variant:first,x:left+x,y:top+y,facing}));
}

export function mistLayout(frames, {lt, rb, columns}, serial, origin) {
  const [left, top] = lt, [right, bottom] = rb;
  const width = right - left, height = bottom - top;
  if (!(width > 0 && height > 0) || !frames.length) throw new TypeError('Invalid mist bounds');
  const sprites = [];
  function place(first, x, y, phaseMs, layer) {
    if (sprites.length >= 256) throw new RangeError('Mist sprite budget exceeded');
    sprites.push({first, end:first+1, at:0, x, y, phaseMs,...layer});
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
    const inset = Math.abs(ox+x-center) / width * insetFactor * height;
    let y = Math.trunc(oy + top + inset);
    while (y < oy + bottom - inset) {
      const first = sample(frames.length);
      // 00424c23..00424c78 -> 0042e5bf, layer depth and horizontal flip.
      const depth=sample(10), facing=sample(2) ? 'right' : 'left';
      place(first, x, y-oy, 0, columns.layered ? {depth,facing} : undefined);
      const next = Math.trunc(y + frames[first].height * stepFactor);
      if (!(next > y)) throw new RangeError('Invalid mist vertical step');
      y = next;
    }
  }
  return sprites;
}

// Test the actual point first. For the 6 x 4 layout also require coverage
// on the world grid. Otherwise a trail of casts a few pixels apart would
// each hide the next one's leading edge, leaving only the first cast drawn.
function coveredAxis(offset, current, older, low, high, cells) {
  const point = offset + current - older;
  if (point < low || point >= high) return false;
  if (!cells) return true;
  const step = (high - low) / cells;
  const snapped = offset + (Math.round(current / step) - Math.round(older / step)) * step;
  return snapped >= low && snapped < high;
}

// stepAreas keeps placements in cast order, even when an expired lane is reused.
// Older mist owns the overlap. A surviving cast can only gain sprites, so a
// fully covered cast needs no render host until its first uncovered point.
function covered(sprite, origin, zone, columns) {
  const {lt, rb} = zone.spec;
  return coveredAxis(sprite.x, origin.worldX, zone.origin.worldX, lt[0], rb[0], columns ? 0 : 6) &&
    coveredAxis(sprite.y, origin.worldY, zone.origin.worldY, lt[1], rb[1], columns ? 0 : 4);
}

// Placement origins and bounds survive clock updates. Reuse the projection
// until an older placement expires, including a cached fully covered result.
const layouts = new WeakMap();
export function mistClip(clip, spec, {serial, origin, id, skillId = id}, zones = []) {
  const index = zones.findIndex(z => z.serial === serial && z.id === skillId);
  const count = Math.max(0, index);
  const cached = layouts.get(origin);
  if (cached && cached.clip === clip && cached.spec === spec && cached.serial === serial &&
      cached.older.length === count && cached.older.every((z,i) =>
        z.origin === zones[i].origin && z.spec === zones[i].spec && z.id === zones[i].id)) return cached.value;
  const older = zones.slice(0, count);
  const sprites = mistLayout(clip.frames, spec, serial, origin)
    .filter(sprite => !older.some(z => z.id === skillId && covered(sprite, origin, z, spec.columns)));
  const value = sprites.length ? {...clip, particles:{serial, mist:true, sprites}} : null;
  layouts.set(origin,{clip, spec, serial, older, value});
  return value;
}
