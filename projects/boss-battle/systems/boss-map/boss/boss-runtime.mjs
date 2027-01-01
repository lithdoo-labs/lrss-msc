import {seekClipPresentation} from '../../../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
import {releaseAreas} from './detonation.mjs';
import {resolveSimulationTiming} from '../../../../../src/simulation/timing/simulation-timing.mjs';
import {commitStarts} from './spells.mjs';
import {coreAction} from './core-action.mjs';
import {encounterFor} from './encounter.mjs';
import {trembleMs} from './altar-quake.mjs';
import {bodyElapsed, createMonster, stepMonster} from './combat.mjs';
import {stackedNumberY} from '../../../../../src/presentation/projection/feedback-slots.mjs';

export function createBoss(field) {
  if (!field.boss) return null;
  const state = {time: 0, seed: Math.floor(Math.random() * 4294967296), mobs: [], numbers: [], hits: 0};
  const {event} = field.boss;
  encounterFor(event).enter?.(event, state);
  return state;
}

// Stage all state, including random draws, before the host publishes any changes.
export function stepBoss(previous, field, nodes, player, target, readyAction = null, sessionTiming) {
  const timing = resolveSimulationTiming(sessionTiming);
  if (field.boss.event.kind === 'sequence' && previous.phase === 'victory') return previous;
  const state = {...previous, time: previous.time + timing.fixedStepMs, numbers: previous.numbers.slice(),
    mobs: previous.mobs.map(m => ({...m}))};
  if (state.trembleAt != null && state.time-state.trembleAt >= trembleMs) delete state.trembleAt;
  state.numbers.forEach((row, index) => {
    if (row?.next && state.time >= row.next.at) state.numbers[index] = row.next;
    else if (row && state.time - row.at >= 1000) state.numbers[index] = null;
  });
  const {event, slots, templates} = field.boss;
  const controller = encounterFor(event);
  if (event.kind === 'sequence') {
    // Additional tracks can be scheduled by an ordinary attack before spells
    // run, including encounters without any spells. Own this tick's list.
    state.visuals = previous.visuals.filter(v=>v.until>state.time || (v.flash && !v.published));
    releaseAreas(state);
  }
  const active = controller.advance(event, state);
  // Allocate the roster once. Only an explicit summon or split can reuse a retired slot.
  if (active && !state.mobs.length) {
    state.mobs = slots.map(slot => createMonster(slot, templates[slot.templateId], state.time, event));
  } else {
    const starts=event.parallel ? [] : null;
    for (const [index, mob] of state.mobs.entries()) {
      // A split can fill a later slot during this pass. Its first tick starts
      // after birth, exactly as it would for a slot already visited.
      if (mob.hidden || mob.retired || mob.spawnedAt === state.time || state.phase === 'victory') continue;
      const actions = nodes.get(slots[index].bodyKey).data.actions;
      const request = coreAction(field.boss, mob);
      const legacyToken = typeof readyAction === 'string' ? readyAction : readyAction?.ready === true && readyAction.token;
      const canCast = mob.capabilities ? !mob.stopped : !request || (!request.casting && request.token === legacyToken);
      const reply=readyAction instanceof Map ? readyAction.get(request?.token) : readyAction;
      stepMonster(state,mob,field,actions,player,target,canCast,mob.capabilities ? reply : request?.name,starts,timing);
    }
    if (starts?.length) commitStarts(state,field.boss,starts,player);
  }
  controller.afterStep?.(field.boss, state);
  // Freeze each delayed line where its original receiver is when the line opens.
  state.numbers.forEach((row,index)=>{
    if (!row?.follow || row.at !== state.time) return;
    const {follow} = row;
    const mob = state.mobs.find(m=>m.key===follow.key && m.spawnedAt===follow.spawnedAt);
    if (mob?.hp && !mob.retired && !mob.hidden) state.numbers[index] = {...row,
      x:row.x+(mob.worldX-follow.x),y:row.y+(mob.worldY-follow.y)};
  });
  return state;
}

function position(x, y) {
  return {'world-x': String(Math.round(x)), 'world-y': String(Math.round(y))};
}

export function projectBoss(state, field, nodes, add, previous) {
  const {slots, event, numbers} = field.boss;
  const attrs = (key, set) => add({key, attrs: {set}});
  const backdrop = encounterFor(event).backdrop?.(state);
  if (backdrop) attrs(event.backdropKey, {...position(backdrop.x, backdrop.y), visible: 'true', opacity: String(backdrop.opacity)});
  slots.forEach(({key, bodyKey, effects}, index) => {
    const m = state.mobs[index];
    const old = previous.mobs[index];
    const oldGroup = old?.capabilities && !old.hidden && !old.retired &&
      field.boss.onDemand?.[old.templateId]?.[old.action];
    // A pose or a stage clear can hide the body without another ordinary action.
    // Release its deferred data even when the slot no longer draws this frame.
    if (oldGroup && (!m || m.hidden || m.retired || Object.hasOwn(effects,m.action+':pose'))) {
      const idle = field.boss.templates[old.templateId].idle;
      add({key:bodyKey,data:{set:{actions:nodes.get(bodyKey).data.actions}},
        attrs:{set:{action:idle,'frame-index':'0','elapsed-ms':'0',opacity:'255'}}});
      if (!m || m.hidden || m.retired) {
        for (const kind of ['pose','effect']) {
          const fx = effects[old.action+':'+kind];
          if (fx) add({key:fx,data:{set:{clip:nodes.get(fx).data.clip}},
            attrs:{set:{'frame-index':'0','elapsed-ms':'0'}}});
        }
      }
    }
    if (!m || m.hidden || m.retired) {
      attrs(key, {visible: 'false'});
      for (const id of Object.values(effects)) attrs(id, {visible: 'false'});
      return;
    }
    const posing = Object.hasOwn(effects, m.action + ':pose');
    attrs(key, {...position(m.worldX, m.worldY), visible: String(!posing)});
    const base = nodes.get(bodyKey).data.actions;
    const deferred = field.boss.onDemand?.[m.templateId];
    const active = deferred?.[m.action];
    const prior = deferred?.[previous.mobs[index]?.action];
    if (!posing && active !== prior) {
      add({key: bodyKey, data: {set: {actions: active ? {[m.action]: active.body} : base}}});
    }
    if (!posing) {
      const clip = active?.body ?? base[m.action];
      const last = clip.frames.at(-1).durationMs;
      const fading = m.action === 'die1' && m.frameIndex === clip.frames.length - 1 &&
        field.boss.templates[m.templateId].fadeDeath;
      const opacity = fading ? Math.round(255 * (1 - seekClipPresentation(clip, m.elapsedMs).elapsedWithinFrame / last)) : 255;
      attrs(bodyKey, {action: m.action, facing: m.facing, opacity: String(opacity),
        'frame-index': String(m.frameIndex), 'elapsed-ms': String(bodyElapsed(m, clip))});
    }
    for (const [id, effectKey] of Object.entries(effects)) {
      const [action, kind, column] = id.split(':');
      const original = nodes.get(effectKey).data.clip;
      const dynamic = (kind === 'effect' || kind === 'pose') && deferred?.[action];
      const effect = dynamic && active === dynamic ? (kind === 'pose' ? active.body : active.effect) : original;
      if (dynamic && (active === dynamic) !== (prior === dynamic)) {
        add({key: effectKey, data: {set: {clip: effect}}});
        attrs(effectKey, {'frame-index': '0', 'elapsed-ms': '0'});
      }
      const age = kind === 'warning' ? (m.zone?.name === action ? state.time - m.zone.at : null)
        : kind === 'ball' ? (m.ball?.action === action ? m.ball.age : null) : kind === 'hit'
        ? m.hit?.name === action ? state.time - m.hit.at : null
        : m.action === action ? m.elapsedMs - (kind === 'effect' ? field.boss.templates[m.templateId].attacks[action].effectAfter ?? 0 : 0) : null;
      if (age == null || age < 0 || kind !== 'ball' && age >= effect.frames.reduce((sum, f) => sum + f.durationMs, 0)) {
        attrs(effectKey, {visible: 'false'});
        continue;
      }
      const target = kind === 'hit' ? m.hit : kind === 'warning' ? m.zone?.areas[column] : m;
      if (!target) { attrs(effectKey, {visible: 'false'}); continue; }
      const pos = kind === 'ball' ? position(m.ball.x, m.ball.y) : position(target.worldX, target.worldY);
      const frame = seekClipPresentation(effect, age).frameIndex;
      attrs(effectKey, {...pos, visible: 'true', facing: kind === 'ball' ? m.ball.facing : target.facing ?? m.facing,
        'frame-index': String(frame), 'elapsed-ms': String(age)});
    }
  });
  // Older strikes float above newer ones on the same receiver, including different glyph heights.
  const tops = new Map(), positions = new Map();
  for (const row of state.numbers.filter(n => n?.target && n.at <= state.time).sort((a,b) => b.at - a.at)) {
    positions.set(row, stackedNumberY(tops, row.target, row.y, row.data.bounds, state.time - row.at, true));
  }
  numbers.forEach((key, i) => {
    const row = state.numbers[i];
    if (!row || state.time >= row.at + 1000 || state.time < row.at) { attrs(key, {visible: 'false'}); return; }
    attrs(key, {...position(row.x, positions.get(row) ?? row.y), visible: 'true', 'elapsed-ms': String(state.time - row.at)});
    if (row !== previous.numbers[i] || previous.time < row.at) add({key, data: {set: row.data}});
  });
}
