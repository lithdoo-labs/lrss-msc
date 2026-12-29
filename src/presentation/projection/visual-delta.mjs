// A logical clock always advances. Only a sampled sprite may keep its last
// published time while the selected frame and all time consumers are unchanged.
const selections = new WeakMap();
function npcSelection(attrs) {
  let value = selections.get(attrs);
  if (!value) {
    value = JSON.parse(attrs['visual-state']);
    selections.set(attrs, value);
  }
  return value;
}

export function visualAttrs(old, attrs, data) {
  const before = old.attrs;
  if (before === attrs || old.data !== data) return attrs;
  if (old.tag === 'ms-npc' && before['visual-state'] && attrs['visual-state']) {
    const a = npcSelection(before), b = npcSelection(attrs);
    // Never suppress a sequence conflict, a marker change, or a new data binding.
    if (b.sequence > a.sequence && a.bodyFrame === b.bodyFrame &&
        a.mediaFrame === b.mediaFrame && a.markerFrame === b.markerFrame &&
        a.markerSemantic === b.markerSemantic) return before;
  }
  if (attrs['elapsed-ms'] === before['elapsed-ms'] || attrs['frame-index'] !== before['frame-index'] ||
      attrs.visible !== before.visible || attrs.action !== before.action ||
      attrs.facing !== before.facing || attrs.opacity !== before.opacity) return attrs;
  const sampled = old.tag === 'ms-effect' && data.clip && !data.clip.particles && !data.clip.rotatePeriod &&
      !data.clip.zoom?.[attrs['frame-index']] ||
    old.tag === 'ms-mob' && data.actions?.[attrs.action]?.playback?.mode === 'loop';
  if (!sampled || !Number.isSafeInteger(Number(attrs['elapsed-ms'])) || Number(attrs['elapsed-ms']) < 0) return attrs;
  return {...attrs, 'elapsed-ms':before['elapsed-ms']};
}
