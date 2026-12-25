// Presentation only. CMS079 supplies eleven fog clips but no emitter coordinates.
export const STATUS_SLOTS = 16;

export function areaEffects({zones, statuses}) {
  const rows = [];
  let barriers;
  for (const zone of zones) {
    const {id, serial, origin, ageMs} = zone;
    // Both products draw all Flame Gear tiles on one player-relative plane,
    // facing left. Keep the oldest live cast at each exact world anchor.
    // A later cast gets its own lane and current clock on first exposure.
    if (id === '12111005') {
      barriers ??= new Set();
      const anchor = origin.worldX + ',' + origin.worldY;
      if (barriers.has(anchor)) continue;
      barriers.add(anchor);
    }
    rows.push({id:'tile'+id+'/0', skillId:id, serial, origin, lane:zone.lane, ageMs});
  }
  const totals = new Map();
  for (const s of statuses) totals.set(s.id, (totals.get(s.id) ?? 0)+1);
  const lanes = new Map();
  for (const s of statuses) {
    const lane = lanes.get(s.id) ?? 0;
    lanes.set(s.id,lane + 1);
    const total = totals.get(s.id);
    const page = Math.floor((zones[0]?.ageMs ?? s.ageMs) / 400) % Math.ceil(total / STATUS_SLOTS);
    if (Math.floor(lane / STATUS_SLOTS) !== page) continue;
    rows.push({id:'mob' + s.id, skillId:s.id, serial:s.serial, lane:lane % STATUS_SLOTS,
      target:s.key, spawnedAt:s.spawnedAt, ageMs:s.ageMs});
  }
  return rows;
}
