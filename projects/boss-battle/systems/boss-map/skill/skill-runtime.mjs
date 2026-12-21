import {lockTargets,resolveTargets} from './attack-targets.mjs';
import {startRush} from './rush-motion.mjs';
import {PlayerSkillRegistry} from '../../../../../src/simulation/skills/skill-registry.mjs';
import {advanceActionState} from '../../../../../src/simulation/execution/action-state.mjs';
import {waveReach} from '../../../../../src/simulation/skills/wave-reach.mjs';
import {skillLimit} from '../deck.mjs';

// See research/skills/BB2.3-REFERENCE-RUNTIME.md for sources and open CMS079 questions.
export function bindBossSkills(set, bodyFor) {
  const registry = new PlayerSkillRegistry();
  const attacks = Object.values(set.definitions).map(definition => {
    const {id, revision, form = 'normal'} = registry.register(definition);
    return {id, revision, form};
  });
  const forms = set.forms ?? {normal: {bindings: set.buttons}};
  const actionsByForm = Object.fromEntries(Object.keys(forms).map(form =>
    [form, Object.keys(bodyFor({form}).actions)]));
  const {version, id, revision} = set;
  return registry.bindSet({version, id, revision, attacks, forms},
    {buttons: ['east', 'north', 'leftBumper', 'rightBumper'], actionsByForm});
}

export function initialSkills(forms, previous) {
  const state = {activeCast: null, effects: [], serial: 0, rush: null, rushReadyMs: 0, selfStunMs: 0};
  if (!forms) return state;
  return {...state, form: previous?.form ?? 'normal', remainingMs: previous?.remainingMs ?? 0,
    bodySerial: 0, reuse: previous?.reuse ?? {}, fadeMs: 0};
}

function changeBody(state, form, remainingMs, movement) {
  const id = movement.mode === 'climb' ? 'TransformOnLadder' : 'Transform';
  return {...state, form, remainingMs, bodySerial: state.bodySerial + 1, fadeMs: 500,
    activeCast: null, effects: [{id, facing: movement.facing, elapsedMs: 0, endMs: 700}]};
}

export function admitCommand(state, command, movement, {field, receivers, canCast}) {
  if (state.activeCast || movement.mode === 'climb') return state;
  if (command.kind === 'cancel') return changeBody(state, 'normal', 0, movement);
  if (!canCast) return state;
  if (command.kind === 'enter') {
    return changeBody(state, command.target, field.skillSet.forms[command.target].stats.timeMs, movement);
  }
  if (command.kind !== 'attack') return state;
  return admitSkill(state, command.definition, movement, skillLimit(field, command.skillId), receivers,
    field.footholdCollisionPlan.segments);
}

export function admitSkill(state, skill, movement, fieldLimit, receivers, segments) {
  if (state.activeCast || state.selfStunMs > 0 || movement.mode === 'climb') return state;
  if (skill.form && (skill.form !== state.form || state.reuse[skill.id] > 0 ||
      (skill.form !== 'normal' && !movement.grounded) ||
      (skill.id === '5121005' && (fieldLimit & 2)))) return state;
  if (skill.id === '1311006' && !movement.grounded) return state;
  if (skill.id === '1321003' && (!movement.grounded || (fieldLimit & 2) ||
      movement.simulationTimeMs < state.rushReadyMs)) return state;
  // HP and MP are unrestricted in Boss Battle, including the Roar threshold.
  const serial = state.serial + 1;
  const facing = movement.facing;
  const activeCast = {skill, elapsedMs: 0, body: skill.body, facing, nodeIndex: 0};
  if (skill.targetsAt) {
    const reach = waveReach(segments, movement.worldX, movement.worldY, facing === 'left' ? -1 : 1);
    if (!reach) return state;
    activeCast.reach = reach;
  }
  // Lock without rolling damage or starting a reaction. Immunity and life are checked again at release.
  const request = release(activeCast, movement, serial, null, movement.simulationTimeMs);
  activeCast.origin = {worldX: movement.worldX, worldY: movement.worldY};
  if (receivers) activeCast.locked = lockTargets(request, receivers);
  if (skill.id === '5121007' && !activeCast.locked?.length) return state;
  if (skill.form) state = {...state, reuse: {...state.reuse, [skill.id]: skill.body.durationMs + skill.extraReuseMs}};
  return {...state, serial, activeCast, selfStunMs: skill.id === '1311006' ? skill.level.y * 1000 : 0,
    effects: [...state.effects, {id: skill.id, facing, elapsedMs: 0, endMs: skill.effectEndMs,
      ...(activeCast.reach && {origin: activeCast.origin, columns: (activeCast.reach - 30) / 55})}]};
}

function release(cast, movement, serial, epoch, tickStart) {
  const {id, level, area, nodes} = cast.skill;
  const {worldX: x, worldY: y} = movement;
  const left = cast.facing === 'left';
  const [leftEdge, t] = area.lt, [r, b] = area.rb;
  const l = cast.reach ? -cast.reach : leftEdge;
  const nodeIndex = cast.nodeIndex;
  return {id, serial, epoch, nodeIndex, originX: x, originY: y, range: Math.abs(l), facing: cast.facing,
    ...(cast.skill.offsets && {punch: cast.skill.offsets[nodeIndex] * (left ? -1 : 1)}),
    atMs: tickStart + nodes[nodeIndex].atMs - cast.elapsedMs,
    rect: {left: x + (left ? l : -r), right: x + (left ? r : -l), top: y + t, bottom: y + b},
    damagePercent: level.damage, maxTargets: level.mobCount, lines: level.attackCount ?? 1};
}

// One release describes an attack request, never a fabricated hit or damage result.
export function stepSkills(state, movement, epoch, delta, requests, combat) {
  if (state.form) {
    const reuse = {};
    for (const [id, ms] of Object.entries(state.reuse)) if (ms > delta) reuse[id] = ms - delta;
    state = {...state, reuse, fadeMs: Math.max(0, state.fadeMs - delta), remainingMs: Math.max(0, state.remainingMs - delta)};
    if (state.form !== 'normal' && !state.remainingMs) return changeBody(state, 'normal', 0, movement);
  }
  if (state.selfStunMs > 0) state = {...state, selfStunMs: Math.max(0,state.selfStunMs - delta)};
  if (!state.activeCast && !state.effects.length) return state;
  const cast = state.activeCast && {...state.activeCast};
  while (cast && cast.elapsedMs + delta >= cast.skill.nodes[cast.nodeIndex]?.atMs) {
    const request = release(cast, cast.origin ?? movement, state.serial, epoch, movement.simulationTimeMs);
    // The wave propagates in target order. Later strikes never replace a dead or respawned target.
    const {targetsAt, nodes} = cast.skill;
    if (combat && !cast.locked) cast.locked = lockTargets(request, combat.receivers);
    const locked = targetsAt ? cast.locked?.filter((_, i) => targetsAt[i] === nodes[cast.nodeIndex].atMs) : cast.locked;
    const targets = combat ? resolveTargets(request, combat.receivers, combat.evaluate, locked) : [];
    if (targetsAt) for (const t of targets) t.targetIndex = cast.locked.findIndex(item => item.key === t.key);
    requests.push({...request, targets});
    if (request.id === '1321003' && targets.some(t => t.hit)) {
      state = {...state, rush: startRush(request), rushReadyMs: request.atMs + 1770};
    }
    cast.nodeIndex++;
  }
  const body = advanceActionState({activeCast: cast, locomotionElapsedMs: 0}, delta);
  const effects = state.effects.map(effect => ({...effect, elapsedMs: effect.elapsedMs + delta}))
    .filter(effect => effect.elapsedMs < effect.endMs);
  return {...state, activeCast: body.activeCast, effects, remainder: body.locomotionElapsedMs};
}
