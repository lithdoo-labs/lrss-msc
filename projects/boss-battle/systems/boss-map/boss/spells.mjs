import {affectedAnchor} from '../../../../../src/presentation/projection/effect-anchor.mjs';
import {mobMistTiles} from '../../../../../src/presentation/projection/mist-layout.mjs';
import {applyAilment} from '../../../../../src/simulation/actor/ailments.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';
import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
import {roll} from './motion.mjs';
import {living,activateSlot} from './roster.mjs';
import {scheduleBirth} from './monster-effects.mjs';
import {recoveryAmount} from '../../game-settings/boss-presets.mjs';

export function healAmount(rule,recipient,plan,draw) {
  const raw = rule.x + draw((rule.y ?? 0)+1);
  const caps = recipient.capabilities;
  if (caps?.recoveryScale || caps?.hpDivisor) return recoveryAmount(raw, caps);
  return Math.ceil(raw / (recipient.part === 'summon' ? 1 : plan.event.hpDivisor ?? 1));
}

const diseases = {120: 'seal', 121: 'darkness', 122: 'weakness', 123: 'stun', 124: 'curse', 126:'slow'};
const partyBuffs = new Set([110,111,112,113]);
const known = id => Object.hasOwn(diseases,id) || partyBuffs.has(id) ||
  [100,114,127,131,140,141,200].includes(id);
const inRange = (caster, rule, target) => !rule.lt ||
  (target.worldX >= caster.worldX + rule.lt[0] && target.worldX <= caster.worldX + rule.rb[0] &&
   target.worldY >= caster.worldY + rule.lt[1] && target.worldY <= caster.worldY + rule.rb[1]);
const vacant = m => m.hidden || m.retired;

function summonIds(rule) {
  return Object.keys(rule).filter(n => /^\d+$/.test(n)).map(n => String(rule[n]));
}

// The compiled floor is a contiguous, level run. Avoid the ledges inside the vertical range.
export function summonPoints(rule,caster,count) {
  if (rule.placement === 'sample' || rule.placement === 'spread') return rule.points.filter(p=>inRange(caster,rule,p));
  if (rule.placement !== 'divide') return rule.points;
  const {floor,lt,rb,pool} = rule;
  const left = Math.max(floor.left,caster.worldX+lt[0]);
  const right = Math.min(floor.right,caster.worldX+rb[0]);
  const {worldY,layer,platform} = floor;
  if (right-left<count || worldY<caster.worldY+lt[1] || worldY>caster.worldY+rb[1]+1) return [];
  return Array.from({length:count},(_,i)=>{
    const worldX = Math.round(left+(i+.5)*(right-left)/count);
    return {key:[pool,worldX,worldY].join(':'),worldX,worldY,layer,platform};
  });
}

// A preview owns nothing and consumes no draws. Allocate the whole wave before shuffling points.
export function previewBatch(state,plan,rule,explain,caster,commit=false) {
  const wave = summonIds(rule);
  if (!wave.length) return null;
  const usedSlots = new Set(), usedPoints = new Set();
  for (const mob of state.mobs) {
    for (const row of mob.pendingSpell?.batch?.rows ?? []) {
      usedSlots.add(row.index);
      usedPoints.add(row.point.key);
    }
    if (!vacant(mob) && mob.homePoint) usedPoints.add(mob.homePoint);
  }
  const rows = [];
  const points = summonPoints(rule,caster,wave.length).filter(p=>{
    if (usedPoints.has(p.key)) return false;
    usedPoints.add(p.key);
    return true;
  });
  const candidates=plan.slots.map((s,i)=>i).filter(i=>plan.slots[i].pool===rule.pool &&
    vacant(state.mobs[i]) && !usedSlots.has(i));
  if (plan.event?.parallel) candidates.sort((i,j)=>plan.slots[i].key.localeCompare(plan.slots[j].key,'en'));
  for (const templateId of wave) {
    const index = candidates.find(i=>plan.slots[i].templateId===templateId && !usedSlots.has(i)) ?? -1;
    const point = points[rows.length];
    if (index<0 || !point) {
      explain?.(index<0?'slots':'points');
      return null;
    }
    rows.push({index,templateId,point});
    usedSlots.add(index);
  }
  if (commit && rule.placement === 'sample') {
    for (const row of rows) row.point = points.splice(roll(state,points.length,'summon'),1)[0];
  }
  if (commit && rule.placement==='spread') {
    // Prefer one ledge and four floor points. Preserve whole waves with any
    // remaining five free supports. Draw only to break equal spread scores.
    for (const [i,row] of rows.entries()) {
      const preferred=points.filter(p=>(p.platform!==0)===(i===0));
      const candidates=preferred.length ? preferred : points;
      const separation=p=>Math.min(...rows.slice(0,i).map(r=>Math.abs(p.worldX-r.point.worldX)));
      const farthest=Math.max(...candidates.map(separation));
      const best=candidates.filter(p=>separation(p)===farthest);
      row.point=best.length===1 ? best[0] : best[roll(state,best.length,'summon')];
      points.splice(points.indexOf(row.point),1);
    }
  }
  return rows;
}

// All actors have advanced through the tick before either caster reserves a slot.
// Compare only ready, still eligible requests. Never rotate on an input or asset failure.
export function commitStarts(state,plan,starts,player) {
  const rank=entry=>plan.event.sequence.indexOf(entry.mob.templateId);
  starts.sort((a,b)=>rank(a)-rank(b));
  const bids=starts.filter(({mob,reply})=>{
    const request=mob.preparing;
    return request?.key && reply?.ready===true && reply.token===request.token &&
      plan.spells[request.key]?.pool && availableSpells(state,plan,mob,player)
        .some(s=>s.key===request.key && s.name===request.name);
  });
  if (bids.length!==2) {
    for (const entry of starts) entry.commit();
    return;
  }
  const [first,second]=bids;
  const rule=plan.spells[first.mob.preparing.key];
  const other=plan.spells[second.mob.preparing.key];
  // Both bindings in this pool have the same ten legal points. A non-random preview
  // accounts for existing reservations without spending a summon draw.
  const rows=previewBatch(state,plan,rule,null,first.mob);
  const shadow={mobs:state.mobs.map(m=>m===first.mob ? {...m,pendingSpell:{batch:{rows}}}:m)};
  let shortage;
  if (previewBatch(shadow,plan,other,r=>{shortage=r;},second.mob)) {
    first.commit();
    second.commit();
    return;
  }
  const [winner,loser]=state.summonPriority===second.mob.templateId ? [second,first] : [first,second];
  winner.commit();
  // Revalidate against the winning reservation. planAction can now choose a different group.
  loser.commit();
  state.summonPriority=loser.mob.templateId;
  state.lastContest={at:state.time,winner:winner.mob.templateId,waiting:loser.mob.templateId,reason:shortage};
}

function spawnReserved(state,plan,parent,batch,birth) {
  if (parent.key !== batch.owner || batch.serial !== parent.castSerial ||
      batch.rows.some(({index})=>!vacant(state.mobs[index]))) throw new Error('Lost summon reservation');
  for (const {index,point} of batch.rows) {
    const m = activateSlot(state,plan,index,point);
    Object.assign(m,{layer:point.layer,platform:point.platform,homePoint:point.key,parent:parent.key});
    scheduleBirth(state,parent,m,index,birth);
  }
}

export function availableSpells(state, plan, m, player, unavailable) {
  if (!plan.spells) return [];
  const info = plan.templates[m.templateId].info;
  return (info.skills ?? []).flatMap(binding => {
    const key = binding.skill + '/' + binding.level;
    const rule = plan.spells[key];
    if (!rule || !known(rule.id)) throw new Error('Unknown spell binding '+key);
    function exclude(reason) {
      if (unavailable) unavailable[key] = reason;
      return [];
    }
    if ((m.cooldowns?.[key] ?? 0) > state.time) return exclude('cooldown');
    if (m.mp < (rule.mpCon ?? 0)) return exclude('mp');
    if (m.hp * 100 > (rule.hp ?? 100) * (m.maxHP ?? info.maxHP)) return exclude('hp');
    if ((diseases[rule.id] || rule.id === 127) && !inRange(m, rule, player)) return exclude('range');
    if ((rule.id === 140 || rule.id === 141) &&
        (m.immunity?.until > state.time || m.immuneReadyAt > state.time)) return exclude('immunity');
    if (rule.id === 114 && !state.mobs.some(t => living(t) && inRange(m, rule, t) &&
        t.hp < (t.maxHP ?? plan.templates[t.templateId].info.maxHP))) return exclude('recipient');
    if (rule.id === 200 && rule.pool) {
      if (!previewBatch(state,plan,rule,exclude,m)) return [];
    } else if (rule.id === 200) {
      // Reserve an entire authored wave and its potential offspring. Never truncate a revive.
      const wave = summonIds(rule);
      const children = plan.templates[wave[0]].info.children ?? [];
      for (const group of [wave, wave.flatMap(() => children)]) {
        if (group.length && state.mobs.filter(t => t.templateId === group[0] && vacant(t)).length < group.length) return exclude('slots');
      }
    }
    return [{name: 'skill' + binding.action, key, after: binding.effectAfter}];
  });
}

export function inflict(state, plan, binding) {
  const rule = plan.spells?.[binding];
  if (!rule || !diseases[rule.id] || roll(state, 100) >= rule.prop) return;
  const kind = diseases[rule.id];
  state.ailments = applyAilment(state.ailments, kind, state.time, rule.time * 1000, plan.event.cleanseDelayMs,
    kind === 'slow' ? rule.x / 100 : undefined)
    .map(a => a.kind === kind ? {...a, binding} : a);
}

export function queueSpell(state, plan, m, spell) {
  const rule = plan.spells[spell.key];
  const rows = rule.pool && previewBatch(state,plan,rule,null,m,true);
  if (rule.pool && !rows) throw new Error('Incomplete summon reservation');
  m.cooldowns = {...m.cooldowns, [spell.key]: state.time + rule.interval * 1000};
  m.mp -= rule.mpCon ?? 0;
  m.pendingSpell = {key:spell.key,due:state.time+spell.after,
    ...(rows && {batch:{rows,owner:m.key,serial:m.castSerial,pool:rule.pool}})};
}

// Only publish casts that survived the player's same-tick damage.
export function finishSpells(state, field, player, timing) {
  const plan = field.boss;
  if (!plan.spells) return;
  const {fixedStepMs} = resolveSimulationTiming(timing);
  const now = state.time;
  state.visuals = (state.visuals ?? []).filter(v => (v.until > now || (v.flash && !v.published)) &&
    (!v.owner || state.mobs.some(m => m.key === v.owner && m.hp)));
  if (state.mist?.until <= now) delete state.mist;
  for (const m of state.mobs) {
    if (m.immunity && (!m.hp || m.immunity.until <= now)) delete m.immunity;
    if (m.buffs) {
      const entries = Object.entries(m.buffs).filter(([, buff]) => m.hp && buff.until > now);
      if (!entries.length) delete m.buffs;
      else if (entries.length !== Object.keys(m.buffs).length) m.buffs = Object.fromEntries(entries);
    }
    if (!living(m) || !m.pendingSpell || now < m.pendingSpell.due) continue;
    const {key,batch} = m.pendingSpell;
    delete m.pendingSpell;
    const rule = plan.spells[key];
    const until = now + (rule.activeMs ?? (rule.time ?? 0) * 1000);
    const show = (kind, lifetime, x = m.worldX, y = m.worldY, instance, facing) => {
      const track = rule.tracks[kind];
      if (!track) return;
      const tag = track.perCaster ? track.tag+':'+m.templateId : track.tag;
      state.visuals.push({tag, x, y, at: now, until: now + (lifetime ?? track.duration),
        ...((m.capabilities || kind === 'effect' || kind === 'mob0' || instance != null) &&
          {source:m.key,serial:m.castSerial,...(m.part==='summon' && {born:m.spawnedAt}),
            ...(instance != null && {instance}),...(facing && {facing})}),
        ...(kind === 'mob' ? {owner: m.key} : {})});
    };
    show('effect');
    show('mob0');
    if (diseases[rule.id]) {
      if (inRange(m, rule, player)) inflict(state, plan, key);
    } else if (rule.id === 127) {
      if (inRange(m,rule,player) && roll(state,100)<rule.prop) {
        state.dispelAt = now;
        const track = rule.tracks.affected;
        if (track) state.visuals.push({tag:track.tag,flash:key,at:now,until:now+track.duration,
          source:m.key,serial:m.castSerial});
      }
    } else if (rule.id === 100) {
      m.buffs = {...m.buffs, [rule.id]:{binding:key,value:rule.x,until}};
    } else if (rule.id === 200) {
      if (batch) spawnReserved(state,plan,m,batch,rule.birth);
      else spawnBatch(state, field, summonIds(rule), m,rule.birth);
    } else if (rule.id === 140 || rule.id === 141) {
      m.immunity = {id: rule.id, until};
      if (rule.restMs) m.immuneReadyAt = until + rule.restMs;
      show('mob', until - now);
    } else if (rule.id === 131) {
      if (roll(state, 100) >= rule.prop) continue;
      const nodes = new Map(field.root.children.map(node=>[node.key,node]));
      const frames = Array.from({length:11},(_,i)=>
        nodes.get(plan.tracks[rule.tracks['tile'+i].tag]).data.clip.frames[0]);
      const box = {left:m.worldX+rule.lt[0],right:m.worldX+rule.rb[0],
        top:m.worldY+rule.lt[1],bottom:m.worldY+rule.rb[1]};
      // Avoid consuming the damage / spell probability stream on the altar.
      const seed = state.seed ^ now ^ m.castSerial ^ state.mobs.indexOf(m);
      for (const [i,tile] of mobMistTiles(frames,box,seed).entries()) {
        show('tile'+tile.variant, until-now, tile.x, tile.y, 'mist'+i, tile.facing);
      }
      state.mist = {owner: m.key, key, at: now, until};
    } else if (rule.id === 114 || partyBuffs.has(rule.id)) {
      for (const t of state.mobs) {
        if (!living(t) || !inRange(m, rule, t)) continue;
        const info = plan.templates[t.templateId].info;
        if (rule.id === 114) {
          const max = t.maxHP ?? info.maxHP;
          if (t.capabilities && t.hp >= max) continue;
          t.hp = Math.min(max,t.hp+healAmount(rule,t,plan,n=>roll(state,n)));
        } else {
          t.buffs = {...t.buffs, [rule.id]: {binding: key, value: rule.x, until}};
        }
      }
      if (rule.id === 114) show('mob', until - now);
    } else throw new Error('Unknown spell effect '+key);
  }
  if (state.mist?.until > now) {
    const {key, owner} = state.mist;
    const caster = state.mobs.find(m => m.key === owner);
    if (inRange(caster, plan.spells[key], player)) {
      state.visuals.push({tag: plan.spells[key].tracks.affected.tag, at: state.mist.at,
        until: now + fixedStepMs, mistBinding: key});
    }
  }
}

export function spawnBatch(state, field, ids, parent, birth) {
  const {slots, templates, event} = field.boss;
  const {left, right, top, bottom} = field.root.data.bounds.sourceBounds;
  for (const id of ids) {
    const index = state.mobs.findIndex(m => m.templateId === id && vacant(m));
    if (index < 0) continue;
    const {info, idle, geometry} = templates[id];
    // Local placement around the caster. A split inherits its parent's position.
    const x = Math.round(Math.max(left, Math.min(right, parent.worldX + (parent.part === 'core' ? roll(state, 401) - 200 : 0))));
    const floor = floorAt(field, x, parent.worldY);
    const y = idle === 'stand' ? floor : Math.round(Math.max(top, Math.min(bottom,
      parent.worldY - (parent.part === 'core' ? roll(state, 121) : 0))));
    const {lt, rb} = geometry[idle][0];
    const old = state.mobs[index];
    state.mobs[index] = {key: slots[index].key, part: 'summon', templateId: id, hp: info.maxHP, mp: info.maxMP,
      spawnedAt: state.time, readyAt: state.time + event.attackIntervalMs, elapsedMs: 0, frameIndex: 0,
      facing: 'left', worldX: x, worldY: y, vx: 0, vy: 0, action: idle, castSerial: old.castSerial, nextAttack: 0,
      body: {left: x + lt[0], right: x + rb[0], top: y + lt[1], bottom: y + rb[1]}};
    scheduleBirth(state,parent,state.mobs[index],index,birth);
  }
}

function floorAt(field, x, y) {
  const heights = field.footholdCollisionPlan.segments
    .filter(s => s.x1 < s.x2 && s.x1 <= x && s.x2 >= x)
    .map(s => s.y1 + Math.trunc((x - s.x1) * (s.y2 - s.y1) / (s.x2 - s.x1)));
  return heights.sort((a,b) => Math.abs(a-y) - Math.abs(b-y))[0] ?? y;
}

export function walkSummon(m, field, player) {
  const dx = player.worldX - m.worldX;
  if (Math.abs(dx) < 1) return;
  const x = m.worldX + Math.sign(dx) * 2;
  const y = floorAt(field, x, m.worldY);
  if (Math.abs(y - m.worldY) > 8) return;
  m.worldX = x;
  m.worldY = y;
  m.facing = dx < 0 ? 'left' : 'right';
}

export function projectSpells(state, plan, nodes, add, movement, visual, bodyAttrs) {
  if (!plan.tracks) return;
  const active = new Map(state.visuals?.filter(v=>v.at<=state.time && !v.instance?.startsWith('mist')).map(v => [v.tag, v]));
  function showBuffs(m, slot, buffs) {
    const template = plan.templates[m.templateId];
    const frame = template.geometry[m.action][m.frameIndex];
    const [hx, hy] = frame.head ?? template.geometry[template.idle][0].head;
    // The arm row sits inside the crown, just above the brow (see the README reference).
    const x = m.worldX + (m.facing === 'left' ? hx : -hx) + (slot === 'arms' ? 6 : 0);
    const y = m.worldY + hy + (slot === 'arms' ? 10 : 0);
    // Keep each WZ icon's own origin and center the row on the head anchor.
    buffs.forEach(({binding}, column) => {
      const track = plan.spells[binding].tracks.mob;
      if (!track) return;
      const tag = track.tag + ':' + slot;
      active.set(tag, {at: state.time, x: x + (column - (buffs.length - 1) / 2) * 24, y});
    });
  }
  // The locked body supplies only the anchor. Surviving arms own the timers.
  const armBuffs = {};
  state.mobs.forEach((m, index) => {
    if (!m.buffs || !living(m)) return;
    if (m.part === 'arm') Object.assign(armBuffs, m.buffs);
    else showBuffs(m, index, Object.values(m.buffs));
  });
  if (state.phase === 'arms') {
    const core = state.mobs.find(m => m.part === 'core' && !vacant(m));
    if (core) showBuffs(core, 'arms', Object.values(armBuffs));
  }
  function showAffected(kind, binding, at) {
    const track = plan.spells[binding].tracks.affected;
    if (!track) return;
    const anchor = affectedAnchor(kind, track, visual, bodyAttrs, movement);
    active.set(track.tag, {at, x: anchor.worldX, y: anchor.worldY});
  }
  for (const m of state.mobs) {
    if (!m.zone || !living(m)) continue;
    const attack = plan.templates[m.templateId].attacks[m.zone.name];
    if (!attack.clipped || state.time>=m.zone.at+attack.attackAfter) continue;
    const prefix=plan.event.parallel ? m.templateId+':' : '';
    m.zone.areas.forEach(({rect},i)=>active.set(prefix+'line:'+i+':'+(rect.right-rect.left),
      {at:m.zone.at,x:(rect.left+rect.right)/2,y:rect.bottom}));
  }
  for (const area of state.pendingAreas ?? []) active.set('area:'+area.sourceOrder,
    {at:area.at,x:area.sourcePoint.worldX,y:area.sourcePoint.worldY});
  for (const v of state.visuals ?? []) {
    if (v.flash) showAffected('dispel',v.flash,Math.max(v.at,Math.min(state.time,v.until-1)));
    if (v.mistBinding) showAffected('mist', v.mistBinding, v.at);
  }
  for (const row of state.ailments) showAffected(row.kind, row.binding, row.since);
  for (const [tag, key] of Object.entries(plan.tracks)) {
    const row = active.get(tag);
    const v = row?.at<=state.time ? row : null;
    const age = v && state.time - v.at;
    const frame = v && seekClipPresentation(nodes.get(key).data.clip, age).frameIndex;
    add({key, attrs: {set: !v ? {visible: 'false'} : {visible: 'true', 'world-x': String(Math.round(v.x)),
      'world-y': String(Math.round(v.y)), 'frame-index': String(frame), 'elapsed-ms': String(age)}}});
  }
}
