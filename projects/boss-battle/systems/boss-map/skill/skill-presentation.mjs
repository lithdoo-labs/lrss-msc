import {summonFrame} from '../../../../../src/presentation/projection/player-summon.mjs';
import {areaEffects} from '../../../../../src/presentation/projection/area-effects.mjs';
import {projectileFrame} from '../../../../../src/simulation/skills/projectile.mjs';
import {particleClip} from '../../../../../src/simulation/skills/skill-particles.mjs';
import {effectOpacity} from '../../../../../src/presentation/components/ms-skill-visual/src/effect-opacity.mjs';
import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';

export function hitEffects(state, set, request, boss) {
  const id = 'hit' + request.id;
  if (!set.tracks.some(t => t.id === id) || (request.nodeIndex && !set.definitions[request.id].targetsAt && !set.definitions[request.id].zone && !set.definitions[request.id].summon)) return state;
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

export function projectTracks(tracks, hosts, state, movement, add, boss, scene) {
  const companion = state.companion && summonFrame(state.companion);
  const areas = state.areas ? areaEffects(state.areas) : [];
  tracks.forEach((track, i) => {
    const {key, data} = hosts[i];
    if (state.projectile && track.id === 'ball' + state.projectile.id) {
      const {worldX, worldY, facing, elapsedMs} = projectileFrame(state.projectile, track.endMs);
      const {frameIndex} = seekClipPresentation(data.clip, elapsedMs);
      return add({key, attrs:{set:{visible:'true', facing, 'world-x':String(worldX), 'world-y':String(worldY),
        'elapsed-ms':String(elapsedMs), 'frame-index':String(frameIndex), opacity:'255'}}});
    }
    const matches = effect => effect.id === track.id && effect.lane === track.lane &&
      (!track.column || effect.columns > track.column) &&
      effect.elapsedMs >= track.startMs && effect.elapsedMs < track.endMs;
    const area = areas.find(row => row.id === track.id && row.lane === track.lane);
    const active = companion?.track === track.id ? companion : area ? {...area, facing:'left', elapsedMs:area.ageMs % track.endMs} : track.particle ? state.effects.filter(matches)[track.copy] : state.effects.findLast(matches);
    if (!active) return add({key, attrs: {set: {visible: 'false'}}});
    const elapsed = active.elapsedMs - track.startMs;
    const {particle} = track;
    const clip = data.clip;
    const change = particle && scene.get(key).data.clip.particles?.serial !== active.serial;
    const {frameIndex} = seekClipPresentation(clip, elapsed);
    const opacity = effectOpacity(clip, track.alpha, elapsed);
    let {worldX, worldY} = particle ? active.castOrigin : active.origin ?? movement;
    if (active.target) {
      const mob = boss.mobs.find(m => m.key === active.target && m.spawnedAt === active.spawnedAt);
      if (!mob?.body || mob.retired) return add({key, attrs: {set: {visible: 'false'}}});
      worldX = Math.round((mob.body.left + mob.body.right) / 2);
      worldY = area ? Math.round(mob.body.top) : Math.round((mob.body.top + mob.body.bottom) / 2);
    }
    add({key, ...(change && {data:{set:{clip:particleClip(clip, particle, active.serial)}}}),
      attrs: {set: {visible: 'true', facing: particle ? 'left' : active.facing, opacity: String(opacity),
      'world-x': String(worldX), 'world-y': String(worldY),
      'elapsed-ms': String(elapsed), 'frame-index': String(frameIndex)}}});
  });
}
