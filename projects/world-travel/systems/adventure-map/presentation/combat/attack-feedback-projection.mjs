import {summonFrame,summonOrderKey} from '../../../../../../src/presentation/projection/player-summon.mjs';
import {crossbowSpray,ERUPTION,isCrossbowAttack,PHOENIX,PIERCE} from '../../../../../../src/simulation/skills/crossbow.mjs';
import {areaEffects} from '../../../../../../src/presentation/projection/area-effects.mjs';
import {projectileFrame} from '../../../../../../src/simulation/skills/projectile.mjs';
import { mapLookups } from '../../map/map-simulation-plan.mjs';
import { mobPlacement } from "../../combat/mob/mob-placement.mjs";
/** Shared attack projection/publication boundary, consumed by the formal scene owner. */
import { createDamageNumberProjection, layoutDamageNumber } from "./damage-number-projection.mjs";
import { validatePlayerAttackContentPlan } from "../../combat/player/player-attack-content-plan.mjs";
import { effectRenderNode } from "./skill-presentation.mjs";
import { presentationTimingAttrs } from "../../../../../../src/presentation/components/ms-avatar/src/presentation-attrs.mjs";
import { packEffectInstances } from "../../../../../../src/presentation/projection/effect-batch.mjs";
import { instanceSurface } from "../../../../../../src/presentation/rendering/instance-surface.mjs";
import { compareWorldOrder, mobWorldOrderKey, attachedEffectOrderKey, projectedEffectOrderKey } from "../../../../../../src/content/map/world-order.mjs";
import { effectOwnerOrderKey } from "../../combat/mob/mob-ordinary-feedback.mjs";
import { mobPosition } from "../../map/map-runtime-state.mjs";
import { mobDecimalAttr } from "../field/mob-render-projection.mjs";
import { applyProjectionPatches } from "../render-node-patches.mjs";
import { applyWorldRankPlan } from "../field/world-rank-plan.mjs";
import { validateFieldTree } from "../../../../../../src/presentation/components/ms-field/src/validate.mjs";
import { validateSkillResources, skillImage, skillResourceKey } from "../../../../../../src/presentation/components/ms-skill-visual/src/skill-resource-cache.mjs";
import { freezeDeep, requireMob } from "../../combat/mob/mob-contract.mjs";
import { attackFeedbackReactionActive, attackAnchor } from "../../combat/player/attack-feedback.mjs";
import { playerDynamicOrderKey } from "../field/world-depth-plan.mjs";

/** Extend the existing shared preparation owner, preserving its key and all incoming/Use resources. */
export function withAttackResources(manifest, inputContent, skillResources=[], role) {
  const content = validatePlayerAttackContentPlan(inputContent);
  requireMob(manifest.tag === "ms-skill-resources", "expected existing shared skill manifest");
  // Combat can resolve every preset, but the visual cache belongs to the equipped role.
  const ids = role?.forms && new Set(Object.values(role.forms).flatMap(form => Object.values(form.bindings)));
  if (ids && (role.combo || role.enchant || role.hero || role.energy)) for (const id of Object.keys(role.specs)) ids.add(id);
  if (ids && role.hero) ids.add(role.hero.final.id);
  if (role?.summonBindings) {
    ids.add(role.summonBindings.leftBumper);
    ids.add(role.summonBindings.rightBumper);
  }
  const skills = ids ? [...ids].map(id => content.skills[id]).filter(Boolean) : Object.values(content.skills);
  const all = [...manifest.data.resources, ...skills.flatMap(s => Object.values(s.effects).flatMap(e => e.clip.frames)), ...content.glyphs,
    ...skillResources.map(({width,height,...resource})=>({width,height,resource}))];
  // Count one retained image per identity. The damage glyphs and shared atlas
  // pages can appear in several clips, even though they occupy a single slot.
  const images = new Map();
  for (const frame of all) {
    const image = skillImage(frame);
    const key = skillResourceKey(image), previous = images.get(key);
    requireMob(!previous || previous.width === image.width && previous.height === image.height,
      'conflicting skill resource dimensions');
    images.set(key,image);
  }
  const resources = [...validateSkillResources({resources:[...images.values()]}).values()];
  return freezeDeep(structuredClone({ ...manifest, data: { resources } }));
}

// Eruption has one flash per lock. Bind its immutable clip gradually during
// flight, without predicting the damage event, the live anchor or its rank.
// A miss or a cancelled cast simply leaves an invisible, reusable host.
export function bindEruptionHits(output, state, runtime, cache) {
  const {sceneEpoch,volleys,contentPlan} = state;
  for (const row of volleys.pending) {
    if (row.id !== ERUPTION || row.locks.length < 2 || row.ageMs < 0) continue;
    const track = contentPlan.skills[ERUPTION].effects.hit;
    const due = row.locks[0].dueMs;
    if (!track || !due || row.ageMs >= due+track.durationMs || row.locks.some(l=>l.dueMs!==due)) continue;
    const {clip} = track;
    const waiting = row.ageMs < due;
    for (const [i,lock] of row.locks.entries()) {
      if (waiting && row.ageMs * (row.locks.length+1) < (i+1)*due) break;
      const key = `eruption:e${sceneEpoch}:c${row.serial}:${lock.key}`;
      const previous = cache.get(key);
      if (!waiting) {
        // Only an actual, projected hit may reveal a slot. Preserve its
        // event sequence in the depth plan and all business-owned attrs.
        if (!previous || previous.node.data.clip !== clip) continue;
        const hit = state.hits.find(h=>h.castSerial===row.serial && h.skillId===row.id && h.targetInstanceId===lock.key);
        const index = hit ? output.nodes.findIndex(n=>n.key===hit.key && n.data.clip===clip) : -1;
        if (index < 0) continue;
        output.nodes[index] = Object.freeze({...output.nodes[index],key,data:previous.node.data});
        output.dynamics[index] = {...output.dynamics[index],key};
        continue;
      }
      let binding = previous;
      if (!binding || binding.node.data.clip !== clip) {
        const mob = runtime.mobs.find(m=>m.instanceId===lock.key);
        if (!mob || mob.combat.life !== 'alive') continue;
        const placement = mobPlacement(runtime.plan,mob);
        const anchor = mob.motion.kind === 'ground'
          ? mapLookups(runtime.plan).supports.get(mobPosition(runtime.plan,mob).supportId) : placement.depthAnchor;
        const node = effectRenderNode({key,worldX:mobDecimalAttr(lock.x),worldY:mobDecimalAttr(lock.y),
          rank:1,visible:false,clip,alpha:track.alpha,facing:row.facing,timing:presentationTimingAttrs(clip,0),
          presentation:Object.freeze({sceneEpoch,effectKey:key,notifyReady:false})});
        const orderKey = attachedEffectOrderKey(mobWorldOrderKey(placement,anchor),
          {relation:'after',effectClass:'hit',castSerial:row.serial});
        binding = {node,dynamic:{key,orderKey}};
        cache.set(key,binding);
      }
      output.nodes.push(binding.node);
      output.dynamics.push(binding.dynamic);
    }
  }
}

// Piggyback on each prebound flash. A hidden MISS supplies the same valid
// placeholder as Boss Battle. Only settlement can supply a live event.
export function eruptionNumberReserve(state) {
  for (const row of state.volleys.pending) {
    if (row.id !== ERUPTION || row.locks.length < 2 || row.ageMs <= 0) continue;
    const due = row.locks[0].dueMs;
    if (row.ageMs >= due || !row.locks.every(lock => lock.dueMs === due)) continue;
    const count = Math.floor(row.ageMs * (row.locks.length + 1) / due);
    if (count) return {count,limit:state.contentPlan.numberLimit ?? 8,
      layout:eventId=>layoutDamageNumber({sceneEpoch:state.sceneEpoch,eventId,kind:'miss',amount:0,jitter:[]},state.contentPlan.glyphs)};
  }
}

export function createAttackFeedbackProjection(inputContent) {
  const content = validatePlayerAttackContentPlan(inputContent), numberProjection = createDamageNumberProjection(content.glyphs,{stackTargets:Boolean(content.basePolicy), limit:content.numberLimit});
  let effectData = new Map(), hitBindings = new Map();
  function prepare(state, runtime) {
    requireMob(state.contentPlan.compatibilityStamp === content.compatibilityStamp && state.mapId === runtime.plan.mapId
      && state.mapGeneration === runtime.instanceGeneration, "foreign feedback projection");
    const numbers = numberProjection.prepare(state.numbers.length ? state.numbers.filter(row => row.ageMs >= 0) : state.numbers), projected = numbers.output, next = new Map();
    const mobs = state.hits.length || state.markers.length ? new Map(runtime.mobs.map(m => [m.instanceId, m])) : null;
    const tracks = [['hit',state.hits],['mob',state.markers],['hit0',state.hits],['hit1',state.hits]];
    for (const [componentIndex,[type,records]] of tracks.entries()) for (const record of records) {
      const mob = mobs.get(record.targetInstanceId);
      if (!mob || (!record.keepHit && mob.combat.life !== "alive") || type === "mob" &&
        !(content.skills[record.skillId].stun ? mob.combat.stunMs : attackFeedbackReactionActive(content, mob))) continue;
      if (record.ageMs < 0 || ((record.catchTrack || record.variant !== undefined) && type !== 'hit')) continue;
      const track = content.skills[record.skillId].effects[record.catchTrack ?? (record.variant ? 'hit' + record.variant : type)];
      if (!track || (type !== 'mob' && record.ageMs >= track.durationMs)) continue;
      const clip = track.clip, key = componentIndex < 2 ? record.key : record.key + ':' + type;
      const placement = mobPlacement(runtime.plan,mob);
      const anchor = mob.motion.kind === "ground"
        ? mapLookups(runtime.plan).supports.get(mobPosition(runtime.plan, mob).supportId) : placement.depthAnchor;
      const owner = mobWorldOrderKey(placement, anchor);
      const cached = effectData.get(key), data = cached?.clip === clip ? cached : Object.freeze({ clip,
        presentation: Object.freeze({ sceneEpoch: state.sceneEpoch, effectKey: key, notifyReady: false }) });
      next.set(key, data);
      const node = effectRenderNode({ key, worldX: mobDecimalAttr(record.anchor.worldX), worldY: mobDecimalAttr(record.anchor.worldY),
        rank: 1, facing: record.facing, timing: presentationTimingAttrs(clip, type === 'mob' && track.repeat ? record.ageMs % track.durationMs : record.ageMs), clip, alpha:track.alpha, presentation: data.presentation });
      projected.nodes.push(Object.freeze({ ...node, data }));
      // A channel shares a cast across pulses. Even same-tick hits have
      // distinct committed event sequences, independent of render slot reuse.
      projected.dynamics.push({ key, orderKey: attachedEffectOrderKey(owner, {
        relation: "after", effectClass: type === 'mob' ? 'reaction' : 'hit',
        castSerial: record.castSerial, eventSequence: record.eventSequence, componentIndex,
      }) });
    }
    if (state.areas) {
      projected.tiles = [];
      for (const track of areaTracks(state,runtime,state.sceneEpoch)) {
        if (!track.owner) {
          projected.tiles.push(track);
          continue;
        }
        // Status markers can leave the visible page and return. Route them
        // through the scene's reusable feedback slots, just like hit effects.
        const {key,origin} = track;
        projected.nodes.push(effectRenderNode({...track,worldX:origin.worldX,worldY:origin.worldY,rank:1,
          presentation:{sceneEpoch:state.sceneEpoch,effectKey:key,notifyReady:false}}));
        const owner = effectOwnerOrderKey(runtime,track.owner);
        projected.dynamics.push({key,orderKey:projectedEffectOrderKey(owner,track)});
      }
    }
    const bindings = new Map(hitBindings);
    if (state.volleys) bindEruptionHits(projected,state,runtime,bindings);
    if (bindings.size) {
      const live = new Set(projected.nodes.map(n=>n.key));
      for (const key of bindings.keys()) if (!live.has(key)) bindings.delete(key);
    }
    return {output:projected,commit(){numbers.commit();effectData=next;hitBindings=bindings;}};
  }
  return {
    prepare,
    project(state, runtime) {
      const ticket = prepare(state, runtime);
      ticket.commit();
      return ticket.output;
    },
    clear() { effectData.clear(); hitBindings.clear(); numberProjection.clear(); },
  };
}

/** One staged scene publication merges effects/numbers/retirement with existing player and incoming units.
 * The caller supplies the latest root and existing dynamic descriptors. No business clock or ready gate here.
 */
export function createAttackRenderPublisher(content) {
  return createFeedbackRenderPublisher(createAttackFeedbackProjection(content));
}

/** Shared staged publication; an isolated ordinary projection can use the same attrs-only path. */
export function createFeedbackRenderPublisher(projection) {
  let keys = new Set(), revision = 0;
  return {
    prepare({ session, root, player, feedback, playerEffects = [], otherDynamics = [] }) {
      requireMob((feedback.sceneEpoch ?? feedback.context?.sceneEpoch) === session.active.scene.sceneEpoch, "foreign feedback scene");
      const stamp = revision, output = projection.project(feedback, session.active.runtime, playerDynamicOrderKey(player, session.active.depth));
      const map = session.prepareRender(player, [...playerEffects, ...(output.effects ?? [])],
        [...otherDynamics, ...(output.effects ? [] : output.dynamics)]);
      const removed = new Set([...keys, ...map.removeKeys]);
      const assembled = applyProjectionPatches([...root.children.filter(n => !removed.has(n.key)), ...output.nodes], map.nodes);
      const children = applyWorldRankPlan(assembled, map.ranks, root.children);
      const nextRoot = { ...root, children }, previous = new Map(), patches = [];
      const index = nodes => { for (const node of nodes) { previous.set(node.key, node); index(node.children ?? []); } };
      index(root.children);
      let structural = false, visited = 0;
      const diff = nodes => { for (const node of nodes) {
        visited++; const old = previous.get(node.key);
        if (!old || old.tag !== node.tag || old.data !== node.data
          || Object.keys(old.attrs).some(k => !Object.hasOwn(node.attrs, k))) structural = true;
        if (old) {
          const set = Object.fromEntries(Object.entries(node.attrs).filter(([k, v]) => old.attrs[k] !== v));
          if (Object.keys(set).length) patches.push({ key: node.key, attrs: { set } });
        }
        diff(node.children ?? []);
      } };
      diff(children); structural ||= visited !== previous.size;
      // Stable poses update attrs only; validate the entire scene only for structural/data changes.
      if (structural) {
        const validation = validateFieldTree(nextRoot);
        requireMob(validation.ok, `invalid attack scene: ${validation.path}: ${validation.detail}`);
      }
      const nextKeys = new Set(output.nodes.map(n => n.key));
      const updates = Object.freeze(structural ? [] : patches);
      return { root: nextRoot, structural, patches: updates,
        removeKeys: Object.freeze(root.children.filter(n => !children.some(c => c.key === n.key)).map(n => n.key)),
        publish(publish) {
          requireMob(stamp === revision, "stale attack render candidate"); map.assertCurrent();
          publish(nextRoot, { structural, patches: updates }); // Failure leaves deletion/identity caches retryable.
          map.commit(); keys = nextKeys; revision++;
        } };
    },
    // Retain the bounded published key set until the next successful publication removes it.
    clear() { revision++; projection.clear(); },
  };
}

// A six-target Eruption wave has 18 arrows. Taking the first 16 can
// strand two distant singletons. Try contiguous cuts without reordering
// overlapping sprites. The padded area limit is not monotone in count.
function eruptionRuns(entries, start, end, frame) {
  const n = end - start, cost = new Uint8Array(n+1), next = new Uint8Array(n);
  for (let i = n-1; i >= 0; i--) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    cost[i] = 1 + cost[i+1];
    next[i] = i+1;
    for (let j = i; j < n && j-i < 16; j++) {
      const {worldX:x,worldY:y} = entries[start+j].track.origin;
      left = Math.min(left,x); right = Math.max(right,x);
      top = Math.min(top,y); bottom = Math.max(bottom,y);
      const w = right-left+frame.width, h = bottom-top+frame.height;
      if (w > 512 || h > 384) break;
      if (1 + cost[j+1] >= cost[i] || !instanceSurface(frame,w,h,j-i+1)) continue;
      cost[i] = 1 + cost[j+1];
      next[i] = j+1;
    }
  }
  return next;
}

// All these effects attach to the same player, after the body. Order by
// the actual rank keys before batching: generation order is lock-major.
export function projectPlayerProjectiles(tracks, owner, sceneEpoch) {
  const entries = tracks.map(track => ({track, orderKey: projectedEffectOrderKey(owner, track)}));
  entries.sort((a,b) => compareWorldOrder(a.orderKey, b.orderKey));
  const nodes = [], dynamics = [];
  const packable = t => t.eventSequence > 0 && t.clip.frames.length === 1 &&
    !t.clip.zoom && !t.clip.rotatePeriod && !t.clip.particles && !t.clip.frames[0].pieces &&
    !t.presentation && !t.alpha && t.scale === undefined && t.opacity === undefined &&
    t.visible !== false && Number.isSafeInteger(t.origin.worldX) && Number.isSafeInteger(t.origin.worldY);
  for (let i = 0; i < entries.length;) {
    const {track} = entries[i];
    const {clip,facing,timing} = track;
    let end = i+1, packed;
    let runs;
    if (packable(track)) {
      const eruption = track.flightAgeMs !== undefined;
      while (end < entries.length && end-i < (eruption ? 18 : 16)) {
        const other = entries[end].track;
        if (other.clip !== clip || other.facing !== facing || other.orderSerial !== track.orderSerial ||
          other.flightAgeMs !== track.flightAgeMs ||
          other.timing['elapsed-ms'] !== timing['elapsed-ms'] || !packable(other)) break;
        end++;
      }
      if (end > i+1 && end-i <= 16) packed = packEffectInstances(entries.slice(i,end).map(e => e.track.origin),clip.frames[0]);
      if (eruption && !packed && end > i+1) runs = eruptionRuns(entries,i,end,clip.frames[0]);
    }
    if (!runs && !packed) end = i+1;
    const start = i;
    while (i < end) {
      let stop = runs ? start + runs[i-start] : end;
      if (runs) packed = stop === i+1 ? null : packEffectInstances(entries.slice(i,stop).map(e=>e.track.origin),clip.frames[0]);
      if (!packed) stop = i+1;
      const {track:shot,orderKey:rank} = entries[i];
      nodes.push(effectRenderNode({...shot,rank:1,worldX:packed?.worldX ?? shot.origin.worldX,
        worldY:packed?.worldY ?? shot.origin.worldY, instances:packed?.instances,
        presentation:{sceneEpoch,effectKey:shot.key,notifyReady:false}}));
      dynamics.push({key:shot.key,orderKey:rank});
      i = stop;
    }
  }
  return {nodes,dynamics};
}

// stepThrows retains the frozen locks across ticks. Each wave has different
// jitter and keys, but once sorted its arrows rise together. Keep only value
// plans here, independent of the scene's publication and slot lifecycle.
const eruptionLayouts = new WeakMap();
function eruptionLayout(row, content, owner, epoch, wave) {
  const {locks,serial,facing,spray} = row;
  const {clip} = content.skills[ERUPTION].effects.ball;
  let cast = eruptionLayouts.get(locks);
  if (!cast || cast.serial !== serial || cast.facing !== facing || cast.spray !== spray ||
      cast.clip !== clip || cast.epoch !== epoch) {
    cast = {serial,facing,spray,clip,epoch,waves:new Map()};
    eruptionLayouts.set(locks,cast);
  }
  let layout = cast.waves.get(wave);
  if (!layout) {
    const sample = [];
    crossbowSpray(sample,row,locks[0].dueMs + spray.offset + wave*spray.interval);
    const arrows = sample.filter(s => s.elapsedMs === 0);
    const tracks = arrows.map(s => projectileTrack(s,content,epoch));
    const {nodes,dynamics} = projectPlayerProjectiles(tracks,owner,epoch);
    layout = {arrows,nodes,dynamics,owner,leaders:nodes.map(n => tracks.find(t => t.key === n.key))};
    cast.waves.set(wave,layout);
  }
  return layout;
}

// Prime only the opening two overlapping batches, while they have a known
// layout and the player is still winding up. Their clocks stay at zero.
// Only live shots can make them visible. Don't reserve a fleet of singletons
// for widely separated locks that won't fit the normal surface budget.
function primeEruptionWaves(row,content,owner,epoch,first,hosts) {
  const {offset,duration,interval} = row.spray;
  for (let wave=0; wave<2 && offset+wave*interval<=duration; wave++) {
    if (row.ageMs < wave*first/2 || row.ageMs >= first+wave*interval) continue;
    const layout = eruptionLayout(row,content,owner,epoch,wave);
    if (layout.nodes.length > 2 || layout.nodes.some(n=>!n.attrs.instances)) continue;
    layout.hidden ??= layout.nodes.map(n=>Object.freeze({...n,attrs:Object.freeze({...n.attrs,visible:'false'})}));
    hosts.nodes.push(...layout.hidden);
    hosts.dynamics.push(...layout.dynamics);
  }
}

export function projectEruptionVolley({pending,shots}, content, owner, epoch, hosts) {
  let active;
  for (const row of pending) {
    if (row.id !== ERUPTION || !row.spray || row.locks.length < 2 || !Object.isFrozen(row.locks)) continue;
    const {clip,durationMs} = content.skills[ERUPTION].effects.ball;
    if (clip.frames.length !== 1 || durationMs !== 1) continue;
    const {offset,duration,interval} = row.spray;
    const first = row.locks[0].dueMs + offset;
    if (hosts && row.ageMs >= 0 && row.ageMs < first+interval && row.locks.every(l=>l.dueMs===row.locks[0].dueMs))
      primeEruptionWaves(row,content,owner,epoch,first,hosts);
    if (row.ageMs >= 0 && row.ageMs < first) {
      // Spread the work across the wind-up, including overlapping casts.
      const waves = 1 + Math.floor((duration-offset)/interval);
      eruptionLayout(row,content,owner,epoch,Math.floor(row.ageMs*waves/first));
    } else if (shots.length && row.serial === shots[0].serial) active = row;
  }
  if (!active || !shots.length) return null;
  const {count} = active.spray;
  const groups = new Map();
  for (const shot of shots) {
    if (shot.id !== ERUPTION || shot.serial !== active.serial || shot.phase !== 'ball' ||
        shot.facing !== active.facing || !Number.isSafeInteger(shot.elapsedMs)) return null;
    const wave = Math.floor(shot.emission/count);
    if (!groups.has(wave)) groups.set(wave,[]);
    groups.get(wave).push(shot);
  }
  const nodes = [], dynamics = [];
  for (const wave of [...groups.keys()].sort((a,b) => a-b)) {
    const group = groups.get(wave);
    const plan = eruptionLayout(active,content,owner,epoch,wave);
    if (group.length !== plan.arrows.length) return null;
    const dy = group[0].worldY - plan.arrows[0].worldY;
    for (let i = 0; i < group.length; i++) {
      const a = group[i], b = plan.arrows[i];
      if (a.index !== b.index || a.emission !== b.emission || a.elapsedMs !== group[0].elapsedMs ||
          a.worldX !== b.worldX || a.worldY !== b.worldY+dy) return null;
    }
    for (const node of plan.nodes) nodes.push(dy === 0 ? node : Object.freeze({...node,
      attrs:Object.freeze({...node.attrs,'world-y':String(Number(node.attrs['world-y'])+dy)})}));
    // A down-jump can change player depth between lock and impact.
    if (compareWorldOrder(owner,plan.owner) === 0) dynamics.push(...plan.dynamics);
    else for (const t of plan.leaders) dynamics.push({key:t.key,orderKey:projectedEffectOrderKey(owner,t)});
  }
  return {nodes,dynamics};
}

export function grenadeTracks(state, epoch) {
  const track = (shot, kind, componentIndex) => {
    const {clip,durationMs} = state.contentPlan.skills[shot.id].effects[kind];
    const origin = kind === 'ball' ? projectileFrame(shot,durationMs) : shot;
    return {key:'player:adventure:grenade:e'+epoch+':'+shot.serial+':'+kind, effectClass:'projectile', clip, origin, facing:shot.facing,
      timing:presentationTimingAttrs(clip,origin.elapsedMs), orderSerial:shot.serial, componentIndex, relation:'after'};
  };
  return [...(state.grenades ?? []).map(g => track(g,'ball',5)), ...(state.bursts ?? []).map(b => track(b,'special',6))];
}

export function projectileTrack(shot, content, epoch) {
  const {clip,durationMs} = content.skills[shot.id].effects[shot.phase ?? 'ball'];
  const origin = projectileFrame(shot,durationMs);
  // Lanes may be recycled. A retired Render key must never be inserted again in this scene.
  const crossbow = isCrossbowAttack(shot.id) || shot.id === PHOENIX;
  // Distinct keys for overlapping ice variants, rising arrows and successive
  // summon rounds. Visual lanes may be reused, retired Render keys may not.
  const orderSerial = crossbow ? shot.serial*64+shot.index :
    shot.index === undefined ? shot.serial : shot.serial*32+(shot.phase ? 31 : shot.index);
  const emission = crossbow ? [shot.phase ?? 'ball',shot.emission ?? 0].join(':') : shot.phase ?? shot.emission;
  const key = 'player:adventure:ball:e'+epoch+':'+orderSerial+(emission===undefined ? '' : ':'+emission);
  if (shot.id===PIERCE && !shot.phase) origin.elapsedMs = Math.min(shot.elapsedMs,durationMs-1);
  return {key, clip, origin, facing:shot.facing,
    // The one-frame animation clock wraps. Only arrows of the same age
    // translate as a group when successive Eruption waves overlap.
    ...(shot.id===ERUPTION && {flightAgeMs:shot.elapsedMs}),
    timing:presentationTimingAttrs(clip,origin.elapsedMs), effectClass:'projectile', orderSerial:shot.serial,
    eventSequence:shot.emission === undefined ? 0 : shot.emission+1, componentIndex:shot.index ?? 0, relation:'after'};
}

import {mistClip} from '../../../../../../src/presentation/projection/mist-layout.mjs';

export function areaTracks(state, runtime, epoch) {
  return areaEffects(state.areas).flatMap((row,i) => {
    const effects = state.contentPlan.skills[row.skillId].effects;
    const {clip:source, durationMs, alpha, mist} = row.target ? effects.status : effects[row.id];
    const clip = mist ? mistClip(source, mist, row, state.areas.zones) : source;
    if (!clip) return [];
    let origin = row.origin, owner;
    if (row.target) {
      const mob = runtime.mobs.find(m => m.instanceId === row.target);
      if (mob?.combat.life !== 'alive') return [];
      owner = {kind:'mob', instanceId:row.target};
      origin = attackAnchor(runtime,mob,'status',null);
      if (!origin) return [];
    }
    // A refresh may change the source cast while the same status clock runs.
    const identity = row.target
      ? row.id + ':' + row.target + ':' + row.spawnedAt + ':' + (state.atMs-row.ageMs)
      : row.serial + ':' + row.id + ':' + row.lane;
    return [{key:'player:adventure:area:e' + epoch + ':' + identity,
      skillId:row.skillId, branch:row.target ? 'mob' : 'tile', effectClass:'area',
      clip, alpha, origin, owner, facing:'left', timing:presentationTimingAttrs(clip,row.ageMs % durationMs),
      orderSerial:row.serial, componentIndex:i, relation:'after'}];
  });
}

export function summonTrack(state,epoch) {
  const entity = state.companion;
  const {track,origin,facing,elapsedMs} = summonFrame(entity);
  const {clip,alpha} = state.contentPlan.skills[entity.id].effects[track];
  return {key:'player:adventure:summon:e'+epoch+':'+entity.serial,clip,alpha,facing,origin,
    timing:presentationTimingAttrs(clip,elapsedMs),summonOrder:summonOrderKey(entity),
    relation:'before',orderSerial:entity.serial};
}
