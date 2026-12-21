import {affectedAnchor} from '../../../../../src/presentation/projection/effect-anchor.mjs';
import {applyAilment} from '../../../../../src/simulation/actor/ailments.mjs';
import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
import {roll} from './motion.mjs';

const diseases = {120: 'seal', 121: 'darkness', 122: 'weakness', 123: 'stun', 124: 'curse'};
const inRange = (caster, rule, target) => !rule.lt ||
  (target.worldX >= caster.worldX + rule.lt[0] && target.worldX <= caster.worldX + rule.rb[0] &&
   target.worldY >= caster.worldY + rule.lt[1] && target.worldY <= caster.worldY + rule.rb[1]);
const vacant = m => m.hidden || m.retired;

function summonIds(rule) {
  return Object.keys(rule).filter(n => /^\d+$/.test(n)).map(n => String(rule[n]));
}

export function availableSpells(state, plan, m, player) {
  if (!plan.spells) return [];
  const info = plan.templates[m.templateId].info;
  return info.skills.flatMap(binding => {
    const key = binding.skill + '/' + binding.level;
    const rule = plan.spells[key];
    if ((m.cooldowns?.[key] ?? 0) > state.time || m.mp < (rule.mpCon ?? 0) ||
        m.hp * 100 > (rule.hp ?? 100) * info.maxHP) return [];
    if (diseases[rule.id] && !inRange(m, rule, player)) return [];
    if ((rule.id === 140 || rule.id === 141) && m.immunity?.until > state.time) return [];
    if (rule.id === 114 && !state.mobs.some(t => t.hp && inRange(m, rule, t) &&
        t.hp < plan.templates[t.templateId].info.maxHP)) return [];
    if (rule.id === 200) {
      // Reserve an entire authored wave and its potential offspring. Never truncate a revive.
      const wave = summonIds(rule);
      const children = plan.templates[wave[0]].info.children ?? [];
      for (const group of [wave, wave.flatMap(() => children)]) {
        if (group.length && state.mobs.filter(t => t.templateId === group[0] && vacant(t)).length < group.length) return [];
      }
    }
    return [{name: 'skill' + binding.action, key, after: binding.effectAfter}];
  });
}

export function inflict(state, plan, binding) {
  const rule = plan.spells?.[binding];
  if (!rule || !diseases[rule.id] || roll(state, 100) >= rule.prop) return;
  const kind = diseases[rule.id];
  state.ailments = applyAilment(state.ailments, kind, state.time, rule.time * 1000, plan.event.cleanseDelayMs)
    .map(a => a.kind === kind ? {...a, binding} : a);
}

export function queueSpell(state, plan, m, spell) {
  const rule = plan.spells[spell.key];
  m.cooldowns = {...m.cooldowns, [spell.key]: state.time + rule.interval * 1000};
  m.mp -= rule.mpCon ?? 0;
  m.pendingSpell = {key: spell.key, due: state.time + spell.after};
}

// Only publish casts that survived the player's same-tick damage.
export function finishSpells(state, field, player) {
  const plan = field.boss;
  if (!plan.spells) return;
  const now = state.time;
  state.visuals = (state.visuals ?? []).filter(v => v.until > now &&
    (!v.owner || state.mobs.some(m => m.key === v.owner && m.hp)));
  if (state.mist?.until <= now) delete state.mist;
  for (const m of state.mobs) {
    if (m.immunity && (!m.hp || m.immunity.until <= now)) delete m.immunity;
    if (m.buffs) {
      const entries = Object.entries(m.buffs).filter(([, buff]) => m.hp && buff.until > now);
      if (!entries.length) delete m.buffs;
      else if (entries.length !== Object.keys(m.buffs).length) m.buffs = Object.fromEntries(entries);
    }
    if (!m.hp || !m.pendingSpell || now < m.pendingSpell.due) continue;
    const {key} = m.pendingSpell;
    delete m.pendingSpell;
    const rule = plan.spells[key];
    const until = now + (rule.time ?? 0) * 1000;
    const show = (kind, lifetime, x = m.worldX, y = m.worldY) => {
      const track = rule.tracks[kind];
      if (!track) return;
      state.visuals.push({tag: track.tag, x, y, at: now, until: now + (lifetime ?? track.duration),
        ...(kind === 'mob' ? {owner: m.key} : {})});
    };
    show('effect');
    show('mob0');
    if (diseases[rule.id]) {
      if (inRange(m, rule, player)) inflict(state, plan, key);
    } else if (rule.id === 200) {
      spawnBatch(state, field, summonIds(rule), m);
    } else if (rule.id === 140 || rule.id === 141) {
      m.immunity = {id: rule.id, until};
      show('mob', until - now);
    } else if (rule.id === 131) {
      if (roll(state, 100) >= rule.prop) continue;
      const tiles = Object.keys(rule.tracks).filter(k => k.startsWith('tile'));
      for (let i = 0; i < tiles.length; i++) {
        const x = m.worldX + rule.lt[0] + (i + .5) * (rule.rb[0] - rule.lt[0]) / tiles.length;
        show(tiles[i], until - now, x, m.worldY);
      }
      state.mist = {owner: m.key, key, at: now, until};
    } else {
      for (const t of state.mobs) {
        if (!t.hp || !inRange(m, rule, t)) continue;
        const info = plan.templates[t.templateId].info;
        if (rule.id === 114) {
          const scale = t.part === 'summon' ? 1 : plan.event.hpDivisor;
          t.hp = Math.min(info.maxHP, t.hp + Math.ceil((rule.x + roll(state, rule.y + 1)) / scale));
        } else {
          t.buffs = {...t.buffs, [rule.id]: {binding: key, value: rule.x, until}};
        }
      }
      if (rule.id === 114) show('mob', until - now);
    }
  }
  if (state.mist?.until > now) {
    const {key, owner} = state.mist;
    const caster = state.mobs.find(m => m.key === owner);
    if (inRange(caster, plan.spells[key], player)) {
      state.visuals.push({tag: plan.spells[key].tracks.affected.tag, at: state.mist.at,
        until: now + 20, mistBinding: key});
    }
  }
}

export function spawnBatch(state, field, ids, parent) {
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
  const active = new Map(state.visuals?.map(v => [v.tag, v]));
  function showBuffs(m, slot, buffs) {
    const template = plan.templates[m.templateId];
    const frame = template.geometry[m.action][m.frameIndex];
    const [hx, hy] = frame.head ?? template.geometry[template.idle][0].head;
    // The arm row sits inside the crown, just above the brow (see the README reference).
    const x = m.worldX + (m.facing === 'left' ? hx : -hx) + (slot === 'arms' ? 6 : 0);
    const y = m.worldY + hy + (slot === 'arms' ? 10 : 0);
    // Keep each WZ icon's own origin and center the row on the head anchor.
    buffs.forEach(({binding}, column) => {
      const tag = plan.spells[binding].tracks.mob.tag + ':' + slot;
      active.set(tag, {at: state.time, x: x + (column - (buffs.length - 1) / 2) * 24, y});
    });
  }
  // The locked body supplies only the anchor. Surviving arms own the timers.
  const armBuffs = {};
  state.mobs.forEach((m, index) => {
    if (!m.buffs || !m.hp || vacant(m)) return;
    if (m.part === 'arm') Object.assign(armBuffs, m.buffs);
    else showBuffs(m, index, Object.values(m.buffs));
  });
  if (state.phase === 'arms') {
    const core = state.mobs.find(m => m.part === 'core' && !vacant(m));
    if (core) showBuffs(core, 'arms', Object.values(armBuffs));
  }
  function showAffected(kind, binding, at) {
    const track = plan.spells[binding].tracks.affected;
    const anchor = affectedAnchor(kind, track, visual, bodyAttrs, movement);
    active.set(track.tag, {at, x: anchor.worldX, y: anchor.worldY});
  }
  for (const v of state.visuals ?? []) {
    if (v.mistBinding) showAffected('mist', v.mistBinding, v.at);
  }
  for (const row of state.ailments) showAffected(row.kind, row.binding, row.since);
  for (const [tag, key] of Object.entries(plan.tracks)) {
    const v = active.get(tag);
    const age = v && state.time - v.at;
    const frame = v && seekClipPresentation(nodes.get(key).data.clip, age).frameIndex;
    add({key, attrs: {set: !v ? {visible: 'false'} : {visible: 'true', 'world-x': String(Math.round(v.x)),
      'world-y': String(Math.round(v.y)), 'frame-index': String(frame), 'elapsed-ms': String(age)}}});
  }
}
