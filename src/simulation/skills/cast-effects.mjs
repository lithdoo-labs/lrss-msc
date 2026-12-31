import {HERO} from './hero.mjs';
// 00406336, 007BB506 and 007AB541. The preparation runs in full.
// The signed fraction applies only to the separately timed attack clip.
export function castTimeline(rows, attackMs, prepare) {
  const total = rows.reduce((sum,f) => sum + Math.abs(f.delay), 0);
  // Direct clips (shoot1) release on the last frame. Redirects use the
  // signed lead, including a zero lead for the all-positive alert2.
  const lead = rows.some(f => f.action || f.delay < 0)
    ? rows.reduce((sum,f) => sum + Math.max(0,-f.delay), 0)
    : total - rows.at(-1).delay;
  const transition = prepare?.durationMs ?? 0;
  return {body:{durationMs:transition + attackMs, ...(prepare && {prepare})},
    atMs:transition + Math.trunc(attackMs * lead / total)};
}

export function castPose(action, elapsedMs, prepare) {
  if (!prepare) return {action, elapsedMs};
  return elapsedMs < prepare.durationMs ? {action:prepare.action, elapsedMs}
    : {action, elapsedMs:elapsedMs - prepare.durationMs};
}

export function castSnapshot(prepare, previousMs, elapsedMs, player) {
  if (!prepare || previousMs >= prepare.durationMs || elapsedMs < prepare.durationMs) return null;
  const {worldX, worldY, facing} = player;
  return {origin:{worldX,worldY}, facing};
}

export function castTrack(track, definitions) {
  const prepare = definitions?.[track.id]?.body.prepare;
  if (!prepare) return track;
  if (track.branch === 'prepare') return {...track, anchor:'prepare'};
  return {...track, anchor:'snapshot', startMs:track.startMs + prepare.durationMs,
    endMs:track.endMs + prepare.durationMs};
}

// Positions belong to the committed simulation tick, not to a rendered frame.
// WT stores a row per branch, BB stores one cast feeding several branches.
export function advanceEffect(row, delta, player) {
  const elapsedMs = row.elapsedMs + delta;
  const next = {...row, elapsedMs};
  const snapshot = player && castSnapshot(row.prepare, row.elapsedMs, elapsedMs, player);
  if (snapshot) {
    next.castOrigin = snapshot.origin;
    next.facing = snapshot.facing ?? row.facing;
  }
  if (row.anchor === 'prepare' && player?.facing) next.facing = player.facing;
  return next;
}

export function visibleAge(track, elapsedMs) {
  const start = track.startMs ?? 0;
  return elapsedMs >= start && elapsedMs < (track.endMs ?? track.durationMs) ? elapsedMs - start : null;
}

export function castPlacement(track, row, player) {
  let origin = track.anchor === 'snapshot' || track.particle ? row.castOrigin : row.origin;
  const facing = track.particle ? 'left' : track.anchor === 'prepare' ? player?.facing ?? row.facing : row.facing;
  if (track.offsetX && origin)
    origin = {...origin,worldX:origin.worldX + (facing === 'left' ? -track.offsetX : track.offsetX)};
  return {origin:origin ?? player, facing};
}

// The host supplies a local main rect or a world-space boss part.
// Preserve subpixel coordinates until projection into the host's space.
export function impactAnchor(rect, type, localFacing) {
  const x = (rect.left + rect.right) / 2;
  return {x:localFacing === 'right' ? -x : x, y:type === 'hit' ? (rect.top + rect.bottom) / 2 : rect.top};
}

// Preserve authored selectors without treating the unknown A4E property as
// proof of a specific bone. Both projections retain the compatibility anchor.
export function impactMetadata({branch,pos,repeat,hitAfter}) {
  return {branch, ...(pos !== undefined && {pos}), ...(repeat !== undefined && {repeat}),
    ...(hitAfter !== undefined && {hitAfter}),
    anchorBasis:branch === 'hit' ? 'main-rect-center' : 'main-rect-top'};
}

// One cue per release or pulse, independent of target and damage line count.
// The caller owns the scene, skill channel and positive-hit policy.
export function impactBatch(serial, nodeIndex = 0) {
  return serial + ':' + nodeIndex;
}

// Ordinary effects get independent lifetimes (00427AF9 / 0043449B).
// The same bound drives preallocated hosts and dynamic feedback capacity.
export function effectCopies(durationMs, repeatMs) {
  return repeatMs > 0 ? Math.max(1, Math.ceil(durationMs / repeatMs)) : 1;
}

export function effectSlots(track, definitions) {
  const hit = track.id.startsWith('hit');
  const skill = definitions[hit ? track.id.slice(3) : track.id];
  const independent = skill && !skill.zone && !skill.summon && (!skill.form || skill.id === '5101003' || skill.id === '5121001') && !skill.targetsAt;
  const copies = independent ? effectCopies(track.endMs - track.startMs, skill.body.durationMs) : 1;
  // Static hosts must cover every possible simultaneous placement. One cast
  // occupies the body until its final tick and identical casts place at the same offset.
  const area = track.id.startsWith('tile') && definitions[track.id.slice(4).split('/')[0]];
  const lanes = area?.zone ? Math.ceil(area.zone.durationMs / area.body.durationMs) : track.slots ?? 1;
  return Array.from({length:lanes * copies}, (_,i) => ({
    ...track, ...(track.slots && {lane:i % lanes}),
    ...((copies > 1 || track.particle) && {copy:Math.floor(i / lanes)}),
  }));
}

export function effectInstance(track, effects) {
  let index = 0, last;
  for (const row of effects) {
    if (row.id !== track.id || row.lane !== track.lane || (row.variant !== undefined && track.variant !== row.variant) ||
        (track.id===HERO.final && track.branch==='effect' && row.pose) ||
        (track.finish && track.finish!==row.orbs) || (track.pose && track.pose!==row.pose) ||
        (track.element && track.element!==row.element) ||
        (track.column && !(row.columns > track.column)) || visibleAge(track,row.elapsedMs) === null) continue;
    if (track.copy !== undefined && index++ === track.copy) return row;
    last = row;
  }
  return track.copy === undefined ? last : undefined;
}

// A release commits exactly one payload. Both products keep the admitted
// anchor for delayed placements, and supply only their own target views.
export function areaPlacement(id, serial, facing, origin, spec) {
  return {id, serial, facing, origin:{worldX:origin.worldX, worldY:origin.worldY}, spec};
}

// A local portal may replace the combat context. Never carry a pending hit,
// projectile or actor lock across that boundary.
export function retainedFieldEffects({areas, companion}) {
  return {...(areas && {areas}), ...(companion && {companion})};
}
