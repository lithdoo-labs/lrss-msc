import {punchVariant, dragonTimes} from '../../../../../src/simulation/skills/brawler.mjs';
import {heroHit, heroDelay} from '../../../../../src/simulation/skills/hero.mjs';
import {DAWN,dawnDelay,dawnHitAge,dawnHit,orbitFrame} from '../../../../../src/simulation/skills/dawn-warrior.mjs';
import {paladinHit,paladinDelay} from '../../../../../src/simulation/skills/paladin.mjs';
import {PARTNER_LAYER,partnerFrame} from '../../../../../src/simulation/skills/shadow-partner.mjs';
import {chargeFrames, isCrossbowAttack, PHOENIX, phoenixTiles, PIERCE} from '../../../../../src/simulation/skills/crossbow.mjs';
import {throwHit, throwAnchor} from '../../../../../src/simulation/skills/throwing.mjs';
import {bishopImpactDelay, SAVAGE_BLOW, lineIntervalMs} from '../../../../../src/simulation/skills/skill-timing.mjs';
import {GRENADE} from '../../../../../src/simulation/skills/captain.mjs';
import {chargeBarTiming} from '../../../../../src/presentation/projection/charge-bar.mjs';
import {impactAnchor, effectInstance, castPlacement, visibleAge} from '../../../../../src/simulation/skills/cast-effects.mjs';
import {summonFrame} from '../../../../../src/presentation/projection/player-summon.mjs';
import {batchEffectSlots} from '../../../../../src/presentation/projection/effect-batch.mjs';
import {mistClip} from '../../../../../src/presentation/projection/mist-layout.mjs';
import {areaEffects} from '../../../../../src/presentation/projection/area-effects.mjs';
import {projectileFrame} from '../../../../../src/simulation/skills/projectile.mjs';
import {particleClip} from '../../../../../src/simulation/skills/skill-particles.mjs';
import {effectOpacity} from '../../../../../src/presentation/components/ms-skill-visual/src/effect-opacity.mjs';
import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';

export function hitEffects(state, set, request, boss) {
  const claw = request.melee && !isCrossbowAttack(request.id) && set.definitions[request.id].throwing?.weapon !== 'bow';
  const id = 'hit' + (claw ? '4111005' : request.id);
  if (!set.tracks.some(t => t.id === id) || (request.nodeIndex && request.id!=='5101003' && request.id!=='5121001' && !request.throwing && !set.definitions[request.id].targetsAt && !set.definitions[request.id].zone && !set.definitions[request.id].summon)) return state;
  const endMs = Math.max(...set.tracks.filter(t => t.id === id).map(t => t.endMs));
  const effects = [...state.effects];
  for (const target of request.targets) {
    if (!target.hit) continue;
    const mob = boss.mobs.find(m => m.key === target.key);
    if (!mob || (target.spawnedAt !== undefined && mob.spawnedAt !== target.spawnedAt) ||
        (mob.capabilities && !mob.body && !target.anchor)) continue;
    const impact = {id, lane:target.targetIndex, facing:request.facing,
      elapsedMs:-bishopImpactDelay(request.id,target.targetIndex) || 0, endMs,
      target:mob.key, spawnedAt:mob.spawnedAt};
    const punch = punchVariant(request.id,request.nodeIndex,target.targetIndex,request.serial);
    if (punch !== undefined) {
      impact.variant = punch;
      if (request.id === '5121001') impact.elapsedMs = dragonTimes[punch];
    }
    if (request.dawn || request.paladin || request.hero) {
      const variant = request.hero ? heroHit(request.hero,target.targetIndex)
        : request.paladin ? paladinHit(request.paladin,target.targetIndex)
        : dawnHit(request.id,request.serial,target.targetIndex);
      target.damage.forEach((amount,line)=>{
        if (!amount || (line && request.id!==DAWN.brandish)) return;
        // Seek into the falling sword on commitment. Never forecast an unconfirmed hit.
        const start = request.hero ? heroDelay(target.targetIndex)
          : request.paladin ? paladinDelay(target.targetIndex)
          : -dawnHitAge(request.id,dawnDelay(request.id,target.targetIndex,line));
        const track=set.tracks.find(t=>t.id===id && t.variant===variant);
        let lane=0;
        while (effects.some(e=>e.id===id && e.variant===variant && e.lane===lane &&
          e.elapsedMs+start<e.endMs && e.elapsedMs+start> -track.endMs)) lane++;
        effects.push({...impact,lane,variant,elapsedMs:-start,endMs:track.endMs,
          anchor:{worldX:mob.worldX,worldY:mob.worldY,body:mob.body}});
      });
    } else if (request.id === PHOENIX) {
      const variant = target.targetIndex ? 1 : 0;
      effects.push({...impact, variant, lane:target.targetIndex-variant});
    } else if (request.throwing) {
      const baseCount = request.baseCount ?? request.lines;
      target.damage.forEach((amount,line) => {
        if (!(amount>0)) return;
        const elapsedMs = -line*lineIntervalMs(request.id);
        // Even a jump can advance the cast serial. Allocate by actual overlapping
        // lifetimes so two volleys cannot replace one another's pending flashes.
        if (request.id === PIERCE) impact.variant = target.targetIndex;
        let lane = 0;
        while (effects.some(e=>e.id===id && e.variant===impact.variant && e.lane===lane && Math.abs(e.elapsedMs-elapsedMs)<endMs)) lane++;
        effects.push({...impact,elapsedMs,lane,anchor:target.anchor,throwPoint:throwHit(target.impact,line,baseCount)});
      });
    } else if (request.id === GRENADE || request.id === '5201004') {
      // Explosions and long stun flashes from different casts can overlap.
      let lane = 0;
      while (effects.some(e=>e.id===id && e.lane===lane)) lane++;
      effects.push({...impact,lane});
    } else if (request.id === SAVAGE_BLOW.id) {
      target.damage.forEach((amount,line) => {
        if (amount > 0) effects.push({...impact,variant:line % 3,elapsedMs:-SAVAGE_BLOW.lineStepMs * line});
      });
    } else effects.push(impact);
  }
  return {...state, effects};
}

export function projectTracks(tracks, hosts, state, movement, emit, boss, scene, partner, bodyAttrs) {
  const companion = state.companion && summonFrame(state.companion);
  const areas = state.areas ? areaEffects(state.areas) : [];
  const byLane = new Map();
  for (const row of areas) byLane.set(row.id + ':' + row.lane, row);
  // Project each active particle once even with dozens of independent static hosts.
  const missiles = new Map();
  for (const shot of state.volleys?.shots ?? []) missiles.set((shot.phase ?? 'ball') + shot.id + ':' + shot.index,shot);
  for (const shot of chargeFrames(state.activeCast,movement)) missiles.set(shot.phase + shot.id + ':' + shot.index,shot);
  for (const tile of phoenixTiles(state.companion)) missiles.set(tile.phase + ':' + tile.index,tile);
  const mobs = new Map(boss?.mobs?.map(m=>[m.key,m]));
  const stunned = boss?.mobs?.filter(m => m.hp > 0 && m.assaultAt !== undefined && m.stunnedUntil > boss.time);
  // Keep indices aligned with the fixed host table, but do not allocate
  // patches for already hidden slots (up to 40 seconds of zone capacity).
  const patches = [];
  const add = patch => patches.push(patch);
  tracks.forEach((track, i) => {
    const {key, data} = hosts[i];
    if (track.id === 'chargeBar') {
      const timing = chargeBarTiming(state,movement.simulationTimeMs);
      if (!timing) return add(scene.get(key).attrs.visible === 'false' ? null : {key,attrs:{set:{visible:'false'}}});
      return add({key,attrs:{set:{visible:'true',facing:'left',...timing,
        'world-x':String(movement.worldX),'world-y':String(movement.worldY)}}});
    }
    if (track.id==='comboOrbit') {
      const orb=orbitFrame(state.orbit,track.lane,movement);
      if (!orb) return add({key,attrs:{set:{visible:'false'}}});
      const frame=orb.book*6+orb.frame;
      return add({key,attrs:{set:{visible:'true',facing:'left',opacity:String(orb.opacity),'scale-percent':String(Math.round(100*orb.scale)),
        'world-x':String(orb.x),'world-y':String(orb.y),'frame-index':String(frame),'elapsed-ms':String(frame*300)}}});
    }
    if (track.id === PARTNER_LAYER) {
      const shadow = partnerFrame(state.partner,partner,movement,bodyAttrs);
      if (!shadow) return add({key,attrs:{set:{visible:'false'}}});
      return add({key,attrs:{set:{visible:'true',facing:shadow.facing,opacity:shadow.opacity,...shadow.timing,
        'world-x':String(shadow.origin.worldX),'world-y':String(shadow.origin.worldY)}}});
    }
    const star = track.id === 'ball'+GRENADE ? state.grenades?.[track.lane] : missiles.get(track.id + ':' + track.lane);
    if (star || (state.projectile && track.id === 'ball' + state.projectile.id)) {
      const frame = projectileFrame(star ?? state.projectile, track.endMs);
      const {worldX, worldY, facing} = frame;
      const elapsedMs = star?.id === PIERCE && !star.phase ? Math.min(track.endMs-1,star.elapsedMs) : frame.elapsedMs;
      const {frameIndex} = seekClipPresentation(data.clip, elapsedMs);
      const opacity = track.alpha ? effectOpacity(data.clip,track.alpha,elapsedMs) : 255;
      return add({key, attrs:{set:{visible:'true', facing, 'world-x':String(worldX), 'world-y':String(worldY),
        'elapsed-ms':String(elapsedMs), 'frame-index':String(frameIndex), opacity:String(opacity)}}});
    }
    const area = areas.length && track.lane !== undefined && byLane.get(track.id + ':' + track.lane);
    const status = track.branch==='mob' && stunned?.filter(m=>track.id==='mob'+(m.stunSource??'4211002'))[track.lane];
    const held = track.id === GRENADE && state.chargeStartedAt !== undefined;
    const aura = track.id === 'energyAura' && state.energy;
    const active = aura ? {facing:movement.facing,elapsedMs:movement.simulationTimeMs%track.endMs} : held ? {facing:movement.facing,elapsedMs:(movement.simulationTimeMs-state.chargeStartedAt)%track.endMs} :
      status ? {target:status.key,spawnedAt:status.spawnedAt,facing:status.facing,
      elapsedMs:(boss.time-status.assaultAt)%track.endMs} : companion?.track === track.id ? companion : area ? {...area, facing:'left', elapsedMs:area.ageMs % track.endMs} : effectInstance(track, state.effects);
    const mist = active && track.mist && mistClip(data.clip, track.mist, active, state.areas.zones);
    if (!active || (track.mist && !mist)) return add(scene.get(key).attrs.visible === 'false' ? null : {key, attrs:{set:{visible:'false'}}});
    const elapsed = visibleAge(track, active.elapsedMs);
    const {particle} = track;
    const clip = data.clip;
    const previous = (particle || mist) && scene.get(key).data.clip.particles;
    // Older zones can only expire. The same cast only gains uncovered points.
    const change = (particle || mist) && (previous?.serial !== active.serial ||
      (mist && previous.sprites.length !== mist.particles.sprites.length));
    const replacement = change && (mist || particleClip(clip,particle,active.serial));
    const {frameIndex} = seekClipPresentation(clip, elapsed);
    const opacity = effectOpacity(clip, track.alpha, elapsed);
    const {origin, facing} = castPlacement(track, active, movement);
    let {worldX, worldY} = origin;
    if (active.target) {
      const current = mobs.get(active.target);
      const mob = active.anchor && (!current?.hp || current.retired || current.spawnedAt!==active.spawnedAt || !current.body)
        ? {...active.anchor,spawnedAt:active.spawnedAt} : current;
      if (!mob?.body || (track.variant !== undefined && !mob.hp && !active.anchor) || mob.retired || mob.spawnedAt !== active.spawnedAt) return add(scene.get(key).attrs.visible === 'false' ? null : {key, attrs:{set:{visible:'false'}}});
      if (active.throwPoint) {
        ({worldX,worldY} = throwAnchor(active.throwPoint,mob.worldX,mob.worldY,mob.body));
      } else {
        const point = impactAnchor(mob.body, area || status || track.branch === 'catch' ? 'status' : 'hit');
        worldX = Math.round(point.x);
        worldY = Math.round(point.y);
      }
    }
    add({key, ...(change && {data:{set:{clip:replacement}}}),
      attrs: {set: {visible: 'true', facing, opacity: String(opacity),
      'world-x': String(worldX), 'world-y': String(worldY),
      'elapsed-ms': String(elapsed), 'frame-index': String(frameIndex)}}});
  });
  // equipLoadout emits consecutive lanes attached to the same player rank.
  const areaLoadout = tracks.some((track, i) => track.mist || hosts[i].data.clip.fixedSurface);
  for (let i = 0; areaLoadout && i < tracks.length;) {
    const first = tracks[i];
    let end = i+1;
    if (first.lane === 0 && /^(mob|hit)/.test(first.id)) {
      while (end < tracks.length && tracks[end].id === first.id && tracks[end].lane === end-i) end++;
      if (end > i+1) batchEffectSlots(patches,hosts[i].data.clip.frames,i,end);
    }
    i = end;
  }
  for (const patch of patches) {
    if (!patch) continue;
    if (patch.attrs.set.visible === 'false' && scene.get(patch.key).attrs.visible === 'false') continue;
    emit(patch);
  }
}
