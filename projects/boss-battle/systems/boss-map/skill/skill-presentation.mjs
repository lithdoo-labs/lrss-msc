import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';

// Reserve consecutive ranks around the player, keeping all existing world order intact.
export function placeTracks(ranks, player, tracks, hosts) {
  const at = Number(ranks[player]);
  for (const key of Object.keys(ranks)) {
    if (Number(ranks[key]) > at) ranks[key] = String(Number(ranks[key]) + tracks.length);
  }
  let below = at, above = at + tracks.filter(t => t.behind).length + 1;
  ranks[player] = String(above - 1);
  tracks.forEach((track, i) => { ranks[hosts[i].key] = String(track.behind ? below++ : above++); });
}

export function hitEffects(state, set, request, boss) {
  const id = 'hit' + request.id;
  if (!set.sounds?.[id] || (request.nodeIndex && !set.definitions[request.id].targetsAt)) return state;
  const endMs = Math.max(...set.tracks.filter(t => t.id === id).map(t => t.endMs));
  const effects = [...state.effects];
  for (const target of request.targets) {
    if (!target.hit) continue;
    const mob = boss.mobs.find(m => m.key === target.key);
    effects.push({id, lane: target.targetIndex, facing: request.facing, elapsedMs: 0, endMs,
      target: mob.key, spawnedAt: mob.spawnedAt});
  }
  return {...state, effects};
}

export function projectTracks(tracks, hosts, state, movement, add, boss) {
  tracks.forEach((track, i) => {
    const {key, data: {clip}} = hosts[i];
    const active = state.effects.findLast(effect => effect.id === track.id && effect.lane === track.lane &&
      (!track.column || effect.columns > track.column) &&
      effect.elapsedMs >= track.startMs && effect.elapsedMs < track.endMs);
    if (!active) return add({key, attrs: {set: {visible: 'false'}}});
    const elapsed = active.elapsedMs - track.startMs;
    const {frameIndex, elapsedWithinFrame} = seekClipPresentation(clip, elapsed);
    const {a0 = 255, a1 = a0} = track.alpha?.[frameIndex] ?? {};
    const opacity = Math.round(a0 + (a1 - a0) * elapsedWithinFrame / clip.frames[frameIndex].durationMs);
    let {worldX, worldY} = active.origin ?? movement;
    if (active.target) {
      const mob = boss.mobs.find(m => m.key === active.target && m.spawnedAt === active.spawnedAt);
      if (!mob?.body || mob.retired) return add({key, attrs: {set: {visible: 'false'}}});
      worldX = Math.round((mob.body.left + mob.body.right) / 2);
      worldY = Math.round((mob.body.top + mob.body.bottom) / 2);
    }
    add({key, attrs: {set: {visible: 'true', facing: active.facing, opacity: String(opacity),
      'world-x': String(worldX), 'world-y': String(worldY),
      'elapsed-ms': String(elapsed), 'frame-index': String(frameIndex)}}});
  });
}
