import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
import {mobScatterClip} from '../../../../../src/presentation/projection/mob-scatter.mjs';
import {living} from './roster.mjs';
import {roll} from './motion.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';

// The altar's historical combat draws use state.seed directly. Introducing
// streams on that object would also change its combat, skill and summon rolls.
export function scheduleAttackEffect(state, caster, action, segments, effectPoints) {
  if (!action) return;
  const rng={seed:state.ornamentSeed ?? (state.seed ^ 0xe011)};
  const draw=n=>roll(rng,n);
  const start=state.time;
  const points=action.columns ? effectPoints(action.columns,caster,segments,draw,action.tracks.length)
    : [{x:caster.worldX,y:caster.worldY}];
  const rows=points.map(({x,y,variant},lane)=>{
    const track=action.tracks.length===1 ? action.tracks[0] : action.tracks[variant ?? draw(action.tracks.length)];
    const row={track,source:caster.key,serial:caster.castSerial,lane,x,y,facing:caster.castFacing,start};
    if (action.scatter) return {...row,scatter:action.scatter,seed:draw(0x100000000),
      at:start+action.startMs,until:start+action.endMs};
    const at=start+action.after;
    return {...row,at,until:at+track.duration};
  });
  state.ornamentSeed=rng.seed;
  if (rows.length) state.ornaments=(state.ornaments ?? []).concat(rows);
}

// Commit one effect only after a reserved or available slot actually spawns.
// 005c8974 reads the last child position once after the parent delay expires.
export function scheduleBirth(state, parent, child, lane, track) {
  if (!track) return;
  const at=state.time+track.after;
  state.ornaments=(state.ornaments ?? []).concat({track,source:child.key,born:child.spawnedAt,
    serial:parent.castSerial,lane,x:child.worldX,y:child.worldY,facing:'left',
    start:state.time,at,until:at+track.duration,...(track.after>0 && {pending:true})});
}

// Called after same-tick damage. Retain already emitted particles at their
// original ages, and discard pending releases from a dead or superseded life.
export function finishMonsterEffects(state,timing) {
  if (!state.ornaments?.length) return;
  const {fixedStepMs}=resolveSimulationTiming(timing);
  const now=state.time;
  if (state.phase==='victory') {state.ornaments=[];return;}
  const next=[];
  for (const row of state.ornaments) {
    const source=state.mobs.find(m=>m.key===row.source);
    if (row.pending) {
      if (!living(source) || source.spawnedAt!==row.born) continue;
      if (now<=row.at) next.push({...row,x:source.worldX,y:source.worldY});
      else next.push({...row,pending:false,at:now,until:now+row.track.duration});
      continue;
    }
    if (now>=row.until) continue;
    if (living(source) && (row.born==null || row.born===source.spawnedAt)) {
      next.push(row);
    } else if (row.at<now) {
      const spec=row.scatter;
      if (!spec || now>row.start+spec.delay+spec.duration || row.cut) {
        next.push(row);
        continue;
      }
      // A kill cancels emissions not yet observed at the end of the preceding tick.
      const duration=now-row.start-spec.delay-fixedStepMs;
      if (duration<spec.start) continue;
      const waves=d=>Math.floor((d-spec.start)/spec.interval);
      const until=row.until-(waves(spec.duration)-waves(duration))*spec.interval;
      if (until>now) next.push({...row,until,scatter:{...spec,duration},cut:true});
    }
  }
  state.ornaments=next;
}

const particleClips=new WeakMap();
export function projectMonsterEffects(state, plan, nodes) {
  const result=[];
  for (const row of state.ornaments ?? []) {
    if (row.pending || state.time<row.at || state.time>=row.until) continue;
    const original=nodes.get(plan.tracks[row.track.tag]);
    const key=['tail',original.key,row.source,row.serial,row.start,row.lane,Number(!!row.cut)].join(':');
    let {clip}=original.data;
    const age=state.time-(row.scatter ? row.start : row.at);
    let frameIndex=0, opacity=255, scale=100;
    if (row.scatter) {
      if (!particleClips.has(row)) particleClips.set(row,mobScatterClip(clip,row.scatter,row.seed));
      clip=particleClips.get(row);
    } else {
      const pose=seekClipPresentation(clip,age);
      frameIndex=pose.frameIndex;
      const frame=clip.frames[frameIndex];
      // Keep the authored delay of the near-transparent 1x1 placeholder.
      if (frame.width===1 && frame.height===1) continue;
      const span=row.track.motion?.[frameIndex];
      if (span) {
        const t=pose.elapsedWithinFrame/frame.durationMs;
        // Shape2D 5140809f truncates the signed change before adding a0.
        opacity=span.a0+Math.trunc((span.a1-span.a0)*pose.elapsedWithinFrame/frame.durationMs);
        scale=Math.round(span.z0+(span.z1-span.z0)*t);
      }
    }
    result.push({...original,key,data:{clip},attrs:{...original.attrs,visible:'true',
      facing:row.facing,'world-x':String(Math.round(row.x)),'world-y':String(Math.round(row.y)),
      'elapsed-ms':String(age),'frame-index':String(frameIndex),opacity:String(opacity),
      ...(row.track.motion && {'scale-percent':String(scale)})}});
  }
  return result;
}
