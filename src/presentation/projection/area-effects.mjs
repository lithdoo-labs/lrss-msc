// Presentation only. CMS079 supplies eleven fog clips but no emitter coordinates.
// Stagger two copies of each across the rectangle. Fire uses one full-size tile.
export const STATUS_SLOTS = 16;

export function areaEffects({zone, statuses}) {
  const rows = [];
  if (zone) {
    const {id, serial, origin, spec, ageMs} = zone;
    const {lt, rb, variants} = spec;
    const count = variants === 1 ? 1 : variants * 2;
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / 11) * 2 + (i % 11 >= 6 ? 1 : 0);
      const col = i % 11 - (row % 2 ? 6 : 0);
      const point = count === 1 ? origin : {
        worldX:origin.worldX + Math.round(lt[0] + (col + .5 + (row % 2) * .5) * (rb[0]-lt[0]) / 6),
        worldY:origin.worldY + Math.round(lt[1] + (row + .5) * (rb[1]-lt[1]) / 4)
      };
      rows.push({id:'tile' + id + '/' + (i % variants), skillId:id, serial, origin:point,
        lane:Math.floor(i / variants), ageMs:ageMs + i * 317});
    }
  }
  const lanes = new Map();
  for (const s of statuses) {
    const lane = lanes.get(s.id) ?? 0;
    lanes.set(s.id,lane + 1);
    const total = statuses.filter(t => t.id === s.id).length;
    const page = Math.floor((zone?.ageMs ?? s.ageMs) / 400) % Math.ceil(total / STATUS_SLOTS);
    if (Math.floor(lane / STATUS_SLOTS) !== page) continue;
    rows.push({id:'mob' + s.id, skillId:s.id, serial:s.serial, lane:lane % STATUS_SLOTS,
      target:s.key, spawnedAt:s.spawnedAt, ageMs:s.ageMs});
  }
  return rows;
}
