// One contiguous, world-ordered run of opaque single-frame sprites. The
// top-left host moves with the run; mirrored sprites keep world-space offsets.
export function packEffectInstances(origins, frame) {
  if (origins.length < 2 || origins.length > 16) return null;
  const x = Math.min(...origins.map(o => o.worldX));
  const y = Math.min(...origins.map(o => o.worldY));
  const offsets = origins.map(o => [o.worldX - x, o.worldY - y]);
  const w = frame.width + Math.max(...offsets.map(o => o[0]));
  const h = frame.height + Math.max(...offsets.map(o => o[1]));
  if (w > 512 || h > 384 || offsets.some(([dx,dy]) => !Number.isSafeInteger(dx) || !Number.isSafeInteger(dy))) return null;
  // Avoid clearing a mostly empty canvas for widely separated sprites.
  const pixels = Math.ceil(w / 64) * Math.ceil(h / 64) * 4096;
  if (pixels > 4 * origins.length * frame.width * frame.height) return null;
  return {worldX: x, worldY: y, instances: JSON.stringify(offsets)};
}

// The caller supplies one uninterrupted, same-depth run of slots from a
// single track. Other actors, ranks and source clips are never reordered.
export function batchEffectSlots(patches, frames, start = 0, end = patches.length) {
  let group = [];
  function commit() {
    // CSS applies opacity after compositing, which would change overlaps.
    if (group.length < 2 || group[0].opacity !== '255') return;
    const first = group[0];
    const frame = frames[Number(first['frame-index'])];
    const x = Math.min(...group.map(a=>Number(a['world-x'])));
    const y = Math.min(...group.map(a=>Number(a['world-y'])));
    const offsets = group.map(a=>[Number(a['world-x'])-x,Number(a['world-y'])-y]);
    if (offsets.some(([dx,dy])=> !Number.isSafeInteger(dx) || !Number.isSafeInteger(dy) ||
        dx+frame.width>512 || dy+frame.height>384)) return;
    first['world-x'] = String(x);
    first['world-y'] = String(y);
    first.instances = JSON.stringify(offsets);
    for (let i=1;i<group.length;i++) group[i].visible = 'false';
  }
  for (let i = start; i < end; i++) {
    if (!patches[i]) continue;
    const a = patches[i].attrs.set;
    if (a.visible !== 'true') continue;
    a.instances = '[]';
    const last = group.at(-1);
    if (last && (group.length === 16 || a.facing !== last.facing ||
        a.opacity !== last.opacity || a['frame-index'] !== last['frame-index'])) {
      commit();
      group = [];
    }
    group.push(a);
  }
  commit();
  // Do not publish redundant per-target time, frame or coordinate changes.
  // A newly visible slot receives the complete set including its offsets.
  for (let i = start; i < end; i++) {
    const patch = patches[i];
    if (patch?.attrs.set.visible === 'false') patch.attrs.set = {visible:'false'};
  }
}
