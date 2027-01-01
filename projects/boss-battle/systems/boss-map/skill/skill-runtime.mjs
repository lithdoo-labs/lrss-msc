import {ASSASSINATE_FINISH,finishBody,finishLanding} from '../../../../../src/simulation/skills/assassinate.mjs';
import {BATTLESHIP, GRENADE, GRENADE_LIMIT, launchGrenade, stepGrenade} from '../../../../../src/simulation/skills/captain.mjs';
import {HERO, heroCast, heroControl, heroFollowUp, heroToggle, releaseHero} from '../../../../../src/simulation/skills/hero.mjs';
import {DAWN,advanceOrbit,dawnCast,groupArea,openCombo,releaseCombo} from '../../../../../src/simulation/skills/dawn-warrior.mjs';
import {PALADIN, paladinCast, paladinControl, startMagnet, advanceMagnet, MAGNET_REUSE_MS} from '../../../../../src/simulation/skills/paladin.mjs';
import {advanceBowPose,bowSupported,isBowAttack,PULSE} from '../../../../../src/simulation/skills/bow.mjs';
import {chargeLimit, ICE_ARROW, isCrossbowAttack, PHOENIX, PIERCE} from '../../../../../src/simulation/skills/crossbow.mjs';
import {advanceCharge,isChargedAttack,isPunchMovement,isScrewHold,punchSupported} from '../../../../../src/simulation/skills/held-skill.mjs';
import {classifyRequest} from '../boss/damage-source.mjs';
import {startPartner, stepPartner, endPartner, transferPartner} from '../../../../../src/simulation/skills/shadow-partner.mjs';
import {controlDenial, magicStartDenied} from '../../../../../src/simulation/skills/cast-admission.mjs';
import {armBomb,bombTargets,MESO_BOMB} from '../../../../../src/simulation/skills/meso-skills.mjs';
import {advanceEffect, areaPlacement, castSnapshot} from '../../../../../src/simulation/skills/cast-effects.mjs';
import {stepSummon} from '../../../../../src/simulation/skills/player-summon.mjs';
import {stepAreas} from '../../../../../src/simulation/skills/area-status.mjs';
import {lockBlade,launchBlade,lockProjectile,launchProjectile,advanceProjectile} from '../../../../../src/simulation/skills/projectile.mjs';
import {dragonNode, punchMotion} from '../../../../../src/simulation/skills/brawler-combat.mjs';
import {planThrow,enqueueThrow,stepThrows} from '../../../../../src/simulation/skills/throwing.mjs';
import {lockTargets,resolveTargets} from './attack-targets.mjs';
import {startRush} from './rush-motion.mjs';
import {PlayerSkillRegistry} from '../../../../../src/simulation/skills/skill-registry.mjs';
import {advanceActionState} from '../../../../../src/simulation/execution/action-state.mjs';
import {waveReach} from '../../../../../src/simulation/skills/wave-reach.mjs';
import {assaultLanding} from '../../../../../src/simulation/skills/ground-motion.mjs';
import {sealedWell,skillLimit} from '../deck.mjs';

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
  return registry.bindSet({version, id, revision, attacks, forms, summonBindings:set.summonBindings, teleport:set.teleport, darkSight:set.darkSight,
    hero:set.hero, energy:set.energy, combo:set.combo, enchant:set.enchant, revealAttackId:set.revealAttackId, shadowPartner:set.shadowPartner},
    {buttons: ['east', 'north', 'leftBumper', 'rightBumper'], actionsByForm});
}

export function initialSkills(forms, previous) {
  const state = {activeCast: null, effects: [], serial: 0, rush: null, rushReadyMs: 0, selfStunMs: 0};
  if (previous?.partner?.active) {
    state.partner = transferPartner(previous.partner);
    state.serial = previous.serial;
  }
  if (previous?.energy) {
    state.energy = true;
    state.serial = previous.serial;
  }
  if (previous?.pickpocketMs > 0) {
    state.pickpocketMs = previous.pickpocketMs;
    state.serial = previous.serial;
  }
  if (previous?.darkSightMs > 0) {
    state.darkSightMs = previous.darkSightMs;
    state.serial = previous.serial;
  }
  if (previous?.combo) {
    state.combo = {...previous.combo};
    state.serial = previous.serial;
    state.orbit = advanceOrbit(null,state.combo,0);
  }
  if (previous?.finalAttack || previous?.stanceMs > 0) {
    state.finalAttack = !!previous.finalAttack;
    state.stanceMs = previous.stanceMs ?? 0;
    state.serial = previous.serial;
  }
  if (previous?.enchant || previous?.magnetReuseMs > 0) {
    // Transfer the buff and reuse clock only. A previous map cannot release a pull here.
    state.enchant = previous.enchant ?? null;
    state.magnetReuseMs = previous.magnetReuseMs ?? 0;
    state.serial = previous.serial;
  }
  if (previous?.summon) {
    state.summon = {...previous.summon};
    state.serial = previous.serial;
  }
  if (!forms) return previous?.reuse ? {...state,reuse:previous.reuse} : state;
  return {...state, form: previous?.form ?? 'normal',
    bodySerial: 0, reuse: previous?.reuse ?? {}, fadeMs: 0};
}

// Dispel changes the presented body immediately. The accepted attack still owns
// its serial, lock, terrain-constrained stride, node cursor and busy interval.
export function dispelPlayer(state, definitions, timing) {
  if (isScrewHold(state?.activeCast)) state = {...state,activeCast:null};
  if (state?.energy) state = {...state,energy:false,effects:state.effects.filter(e=>e.id!=='15100004')};
  if (state?.finalAttack || state?.stanceMs > 0) state = {...state,finalAttack:false,stanceMs:0};
  if (state?.enchant) state = {...state, enchant:null};
  if (state?.combo) {
    const cast = state.activeCast;
    state = {...state,combo:null,...(cast?.skill.id===DAWN.panic && !cast.nodeIndex &&
      {activeCast:null,effects:state.effects.filter(e=>e.serial!==state.serial)})};
  }
  if (state?.partner) state = {...state,partner:endPartner(state.partner)};
  if (state?.summon && definitions[state.summon.id]?.summon) {
    const spec = definitions[state.summon.id].summon;
    // The release step has already run. Begin the same non-attacking exit used by dismissal.
    const {entity} = stepSummon(state.companion,{toggle:null,spec,timing});
    state = {...state,summon:null,companion:entity};
  }
  if (!state?.form || state.form === 'normal' || state.form === 'armed') return state;
  return {...state,form:'normal',bodySerial:state.bodySerial+1,fadeMs:0,
    activeCast:state.activeCast && {...state.activeCast,dispelled:true},
    effects:state.effects.filter(e=>e.id!=='Transform' && e.id!=='TransformOnLadder')};
}

function changeBody(state, form, movement) {
  const id = movement.mode === 'climb' ? 'TransformOnLadder' : 'Transform';
  return {...state, form, bodySerial: state.bodySerial + 1, fadeMs: 500,
    activeCast: null, effects: [{id, facing: movement.facing, elapsedMs: 0, endMs: 700}]};
}

export function admitCommand(state, command, movement, {field, receivers, canAttach, canCast, drops, tickStart}) {
  if (state.activeCast || (movement.mode === 'climb' && !(command.skillId === BATTLESHIP && command.kind === 'cancel'))) return state;
  if (controlDenial(command, canCast)) return state;
  if (command.skillId === BATTLESHIP) {
    const enter = command.kind === 'enter';
    if (enter && !movement.grounded) return state;
    // No morph timer or displacement. Changing seats preserves a held V,
    // airborne rounds and explosions already committed to this scene.
    const effects = state.effects.filter(e=>e.id !== BATTLESHIP);
    if (enter) {
      const track = field.skillSet.tracks.find(t=>t.id === BATTLESHIP);
      effects.push({id:BATTLESHIP, facing:movement.facing, elapsedMs:0, endMs:track.endMs});
    }
    return {...state,form:enter ? command.target : 'normal',bodySerial:state.bodySerial+1,effects};
  }
  if (state.chargeStartedAt !== undefined) return state;
  if (command.kind === 'energy') {
    const serial = state.serial + 1, energy = !state.energy;
    const effects = state.effects.filter(e=>e.id!==command.skillId);
    if (energy) effects.push({id:command.skillId,serial,facing:movement.facing,elapsedMs:0,
      endMs:field.skillSet.tracks.find(t=>t.id===command.skillId).endMs});
    return {...state,energy,serial,effects};
  }
  if (command.skillId === GRENADE) {
    // A flight reserves its explosion lane until the last frame of special.
    const bursts = state.effects.filter(e=>e.id==='special'+GRENADE).length;
    if ((state.grenades?.length ?? 0)+bursts >= GRENADE_LIMIT) return state;
    return {...state,chargeStartedAt:movement.simulationTimeMs};
  }
  if (field.skillSet?.hero && command.kind !== 'attack') {
    if (state.selfStunMs > 0) return state;
    const serial = state.serial + 1;
    const transition = heroToggle(command.kind,state,field.skillSet.hero,serial);
    if (!transition) return state;
    const {skill,patch} = transition;
    if (!skill) return {...state,...patch};
    const facing = movement.facing;
    return {...state,...patch,serial,activeCast:{skill,elapsedMs:0,body:skill.body,facing},
      effects:[...state.effects,{id:skill.id,facing,elapsedMs:0,endMs:skill.effectEndMs,serial}]};
  }
  if (command.kind === 'endEnchant') return state.enchant === PALADIN.holy ? {...state,enchant:null} : state;
  if (command.kind === 'magnet') {
    if (state.magnetReuseMs > 0 || state.selfStunMs > 0) return state;
    const skill = field.skillSet.enchant.magnet, serial = state.serial + 1;
    return {...state,serial,magnet:startMagnet(serial),magnetReuseMs:MAGNET_REUSE_MS,
      activeCast:{skill,body:skill.body,facing:movement.facing,elapsedMs:0}};
  }
  if (command.kind === 'enchant') {
    if (state.selfStunMs > 0) return state;
    const skill = field.skillSet.enchant.charges[command.skillId];
    const serial = state.serial + 1, facing = movement.facing;
    return {...state,serial,enchant:skill.id,activeCast:{skill,body:skill.body,facing,elapsedMs:0},
      effects:[...state.effects,{id:skill.id,serial,facing,elapsedMs:0,endMs:skill.effectEndMs}]};
  }
  if (command.kind==='endCombo') return state.combo?.orbs===0 ? {...state,combo:null} : state;
  if (command.kind==='combo' && (state.combo || state.selfStunMs>0)) return state;
  const meso = command.skillId === MESO_BOMB;
  if (meso && state.pickpocketMs > 0) {
    const off = {...state,pickpocketMs:0};
    const next = admitSkill(off,command.definition,movement,0);
    if (next === off) return state;
    const bomb = drops && armBomb(drops,movement,movement.facing,tickStart);
    // An explicit empty lock keeps the release from selecting nearby monsters.
    next.activeCast.locked = bomb ? bombTargets(bomb.centers,receivers ?? []) : [];
    return bomb ? {...next,reserved:bomb.field} : next;
  }
  if (meso || command.kind === 'combo' || command.kind === 'darkSight' || command.kind === 'shadowPartner') {
    if (command.kind === 'shadowPartner' && state.partner?.active)
      return {...state,partner:endPartner(state.partner)};
    if (command.kind === 'darkSight' && state.darkSightMs > 0) {
      const visible = {...state,darkSightMs:0};
      const skill = command.revealAttack;
      if (!skill || !receivers?.length) return visible;
      // A pure immunity query must not consume the darkness or damage rolls.
      const candidates = canAttach ? receivers.filter(t=>canAttach(t,skill.id)) : receivers;
      return admitSkill(visible,skill,movement,0,candidates);
    }
    const skill = meso ? field.skillSet.pickpocket : field.skillSet[command.kind];
    const serial = state.serial + 1, facing = movement.facing;
    const activeCast = {skill, elapsedMs:0, body:skill.body, facing};
    const smoke = {id:skill.id, facing, elapsedMs:0, endMs:skill.effectEndMs, serial};
    const status = command.kind==='combo' ? {combo:openCombo(serial,skill)}
      : command.kind === 'shadowPartner' ? {partner:startPartner(skill,serial)}
      : {[meso ? 'pickpocketMs' : 'darkSightMs']:skill.durationMs};
    return {...state,serial,activeCast,...status,effects:[...state.effects,smoke]};
  }
  if (command.kind === 'cancel') return changeBody(state, 'normal', movement);
  if (command.kind === 'enter') {
    return changeBody(state, command.target, movement);
  }
  if (command.kind === 'summon') {
    const next = admitSkill(state,command.definition,movement,0);
    return next === state ? state : {...next,summon:{id:command.skillId,serial:next.serial}};
  }
  if (command.kind !== 'attack') return state;
  const limit = skillLimit(field,command.skillId);
  const next = admitSkill(state, command.definition, movement, limit, receivers, field.footholdCollisionPlan.segments,field.skillSet?.hero);
  if (next === state || command.skillId !== '4211002') return next;
  const landing = assaultLanding(movement,field,Math.abs(command.definition.area.lt[0]),limit);
  if (!landing || sealedWell(field,landing.contact.footholdId)) return state;
  return {...next,landing};
}

// The charge owns one serial. Recheck support and cooldown, then take a
// fresh facing, origin and target lock only when the button is released.
export function releaseCharge(state,movement,receivers,field) {
  const cast = state.activeCast;
  if (cast?.chargeMs === undefined) return state;
  if (cast.skill.id === PIERCE) return releasePierce(state,movement,receivers);
  const idle = {...state,activeCast:null};
  if (state.energy || cast.dispelled) return idle;
  return admitSkill(idle,cast.skill,movement,skillLimit(field,cast.skill.id),receivers,
    field.footholdCollisionPlan.segments,undefined,cast.serial);
}

export function releasePierce(state, movement, receivers) {
  const cast = state.activeCast;
  if (cast?.chargeMs === undefined || cast.skill.id !== PIERCE) return state;
  const skill = cast.skill;
  const limit = Math.min(skill.throwing.limit,chargeLimit(cast.chargeMs));
  return startThrow(state,skill,movement,movement.facing ?? cast.facing,receivers,state.serial,{...skill.throwing,limit});
}

function startThrow(state,skill,movement,facing,receivers,serial,spec) {
  const candidates = (receivers ?? []).filter(r=>r.active && r.alive && !r.invincible && !r.fault &&
    (!r.allowedSkills?.length || r.allowedSkills.includes(skill.id)));
  const index = state.throwIndex ?? 0;
  const plan = planThrow(skill.id,spec,movement,facing,candidates,movement.locomotion==='prone',index,state.partner);
  if (skill.freezeMs && !plan.melee) plan.freezeMs = skill.freezeMs;
  const volleys = enqueueThrow(state.volleys,plan,serial,skill.nodes[0].atMs);
  const {action} = plan;
  const activeCast = {skill, elapsedMs:0, body:skill.body, facing, nodeIndex:0};
  if (plan.channel) Object.assign(activeCast,{channel:true,serial});
  if (plan.melee) {
    activeCast.body = {durationMs:plan.melee.durationMs};
    activeCast.melee = true;
  }
  if (action !== skill.action) activeCast.skill = {...skill,action,body:activeCast.body};
  return {...state,serial,activeCast,volleys,throwIndex:index+1,effects:plan.melee ? state.effects :
    [...state.effects,{id:skill.id,facing,elapsedMs:0,endMs:skill.effectEndMs,serial}]};
}

export function admitSkill(state, skill, movement, fieldLimit, receivers, segments, heroSpec, chargeSerial) {
  if (state.darkSightMs > 0 && skill.id !== MESO_BOMB) return state;
  if (state.activeCast || state.selfStunMs > 0 || magicStartDenied(skill.id, movement)) return state;
  if (isPunchMovement(skill.id) && ((fieldLimit & 2) || !punchSupported(movement) || state.reuse?.[skill.id] > 0)) return state;
  if (skill.form && (skill.form !== state.form || state.reuse[skill.id] > 0 ||
      (skill.form !== 'normal' && !movement.grounded) ||
      (skill.id === '5121005' && (fieldLimit & 2)))) return state;
  if ((isBowAttack(skill.id) || isCrossbowAttack(skill.id)) &&
      (!bowSupported(movement) || ((skill.id === PULSE || skill.id === ICE_ARROW) && (fieldLimit & 2)))) return state;
  if (skill.id === PHOENIX && (!movement.grounded || movement.mode === 'climb' || movement.ropeContact)) return state;
  if (skill.id === '1311006' && !movement.grounded) return state;
  if (skill.id === '5201004' && (fieldLimit & 2)) return state;
  if (skill.id === '1321003' && (!movement.grounded || (fieldLimit & 2) ||
      movement.simulationTimeMs < state.rushReadyMs)) return state;
  // HP and MP are unrestricted in Boss Battle, including the Roar threshold.
  const serial = chargeSerial ?? state.serial + 1;
  const facing = movement.facing;
  const dawn = skill.dawn && dawnCast(skill.dawn,state.combo,serial);
  const paladin = skill.paladin && paladinCast(skill.paladin,state.enchant,serial);
  const hero = skill.hero && heroCast(skill.hero,state,serial);
  if ((skill.dawn && !dawn) || (skill.paladin && !paladin) || (skill.hero && !hero)) return state;
  const pose = dawn ?? paladin ?? hero;
  if (pose) skill = {...skill,action:pose.action,area:pose.area,nodes:[{...skill.nodes[0],atMs:pose.atMs}],
    ...(pose.durationMs && {body:{...skill.body,durationMs:pose.durationMs}})};
  const {prepare} = skill.body;
  const activeCast = {skill, elapsedMs: 0, body: skill.body, facing, nodeIndex: 0};
  if (dawn) activeCast.dawn = dawn;
  if (paladin) activeCast.paladin = paladin;
  if (hero) {
    activeCast.hero = hero;
    if (hero.proc) activeCast.final = heroSpec.final;
  }
  if (chargeSerial === undefined && isChargedAttack(skill.id)) return {...state,serial,activeCast:{...activeCast,serial,chargeMs:0}};
  if (skill.throwing) return startThrow(state,skill,movement,facing,receivers,serial,skill.throwing);
  if (skill.targetsAt) {
    const reach = waveReach(segments, movement.worldX, movement.worldY, facing === 'left' ? -1 : 1);
    if (!reach) return state;
    activeCast.reach = reach;
  }
  // Lock without rolling damage or starting a reaction. Immunity and life are checked again at release.
  const request = release(activeCast, movement, serial, null, movement.simulationTimeMs);
  activeCast.origin = {worldX: movement.worldX, worldY: movement.worldY};
  if (!prepare && receivers && !skill.zone && !skill.summon) activeCast.locked = lockTargets(request, receivers);
  if (activeCast.locked?.length && [DAWN.group,PALADIN.group,PALADIN.blow,HERO.coma].includes(skill.id)) {
    activeCast.skill={...skill,area:groupArea(skill.area,skill.level.range)};
    activeCast.locked=lockTargets(release(activeCast,movement,serial,null,movement.simulationTimeMs),receivers);
  }
  if (skill.projectile?.mode==='blade') activeCast.locked=lockBlade(skill.projectile,movement,facing,receivers ?? []);
  if (skill.projectile?.mode === 'locked') {
    activeCast.projectileLock = lockProjectile(skill.projectile,activeCast.origin,facing,activeCast.locked?.[0],receivers);
  }
  if ((skill.id === '5121007' || skill.id === '4211002' || skill.finisher) && !activeCast.locked?.length) return state;
  if (skill.form) state = {...state, reuse: {...state.reuse, [skill.id]: skill.body.durationMs + skill.extraReuseMs}};
  return {...state, serial, activeCast, selfStunMs: skill.id === '1311006' ? skill.level.y * 1000 : 0,
    effects: skill.summon ? state.effects : [...state.effects, {id: skill.id, facing, elapsedMs: 0, ...(prepare && {prepare}), endMs: skill.effectEndMs,
      serial, castOrigin:activeCast.origin,...(dawn && {pose:dawn.action,orbs:dawn.orbs}),
      ...(paladin && {pose:paladin.action,element:paladin.element}),
      ...(hero && {pose:hero.action,orbs:hero.finish}),
      ...(activeCast.reach && {origin: activeCast.origin, columns: (activeCast.reach - 30) / 55})}]};
}

function release(cast, movement, serial, epoch, tickStart) {
  const {id, level, area, nodes} = cast.skill;
  const {worldX: x, worldY: y} = movement;
  const left = cast.facing === 'left';
  const [leftEdge, t] = area.lt, [r, b] = area.rb;
  const l = cast.reach ? -cast.reach : leftEdge;
  const nodeIndex = cast.nodeIndex;
  return {id, serial, epoch, nodeIndex, ...(cast.dawn && {dawn:cast.dawn}), originX: x, originY: y, range: Math.abs(l), facing: cast.facing,
    ...(cast.paladin && {paladin:cast.paladin,...paladinControl(cast.paladin)}),
    ...(cast.hero && {hero:cast.hero,...heroControl(cast.hero)}),
    ...(cast.skill.offsets && {punch: cast.skill.offsets[nodeIndex] * (left ? -1 : 1)}),
    atMs: tickStart + nodes[nodeIndex].atMs - cast.elapsedMs,
    rect: {left: x + (left ? l : -r), right: x + (left ? r : -l), top: y + t, bottom: y + b},
    ...(level.damage !== undefined && {damagePercent:level.damage}), ...(area.ray && {ray:true}), maxTargets: level.mobCount,
    lines: nodes[nodeIndex].lines ?? level.attackCount ?? 1};
}

// Recheck only the original life at the pre-stride position. The ordinary lock
// remains authoritative for damage after crossing through the target.
export function finishAssassinate(state, movement, field, targets) {
  const cast = state.activeCast, finish = cast.skill.finisher;
  if (!cast.openingSelected) return null;
  const lock = cast.locked[0];
  const original = targets?.receivers?.find(t=>t.key === lock.key && t.spawnedAt === lock.spawnedAt);
  if (!original || targets.canAttach?.(original,cast.skill.id) === false) return null;
  const request = release(cast,movement,state.serial,field.sceneEpoch,movement.simulationTimeMs);
  const landing = finishLanding(movement,field,cast.facing,finish,lockTargets(request,[original]).length,
    skillLimit(field,cast.skill.id));
  if (!landing || sealedWell(field,landing.contact.footholdId)) return null;
  const effect = {id:ASSASSINATE_FINISH,serial:state.serial,facing:cast.facing,castOrigin:{worldX:landing.worldX,worldY:landing.worldY},
    elapsedMs:cast.elapsedMs-finish.atMs,endMs:finish.effectEndMs};
  return {landing,skills:{...state,activeCast:{...cast,body:finishBody(cast.body,finish)},
    effects:[...state.effects,effect]}};
}

// Drop the pose immediately on a missing held button. Retain the start only
// while the matching up event can still arrive. Blur alone never throws.
export function updateGrenadeHold(state, skill, movement, held, released, canCast, pending) {
  const {chargeStartedAt, pendingChargeAt, ...rest} = state;
  const start = chargeStartedAt ?? pendingChargeAt;
  if (!canCast || movement.mode === 'climb' || state.activeCast || start === undefined) return rest;
  if (!released) {
    if (held && chargeStartedAt !== undefined) return state;
    if (!pending) return rest;
    return pendingChargeAt === start ? state : {...rest,pendingChargeAt:start};
  }
  const {facing,simulationTimeMs} = movement;
  const serial = state.serial + 1;
  const shot = launchGrenade(movement,facing,simulationTimeMs-start,serial);
  return {...rest, serial, grenades:[...(state.grenades ?? []),shot],
    activeCast:{skill,body:skill.body,elapsedMs:0,facing}};
}

function stepGrenades(state, field, epoch, delta, atMs, requests, combat) {
  const {footholdCollisionPlan,skillSet} = field;
  const grenades = [], effects = [...state.effects];
  const skill = skillSet.definitions[GRENADE];
  for (const shot of state.grenades) {
    const {next,impact} = stepGrenade(shot,delta,footholdCollisionPlan.segments,false);
    if (next) grenades.push(next);
    if (!impact) continue;
    const {worldX,worldY,facing,serial} = impact;
    const id = 'special'+GRENADE;
    const track = skillSet.tracks.find(t=>t.id===id);
    let lane = 0;
    while (effects.some(e=>e.id===id && e.lane===lane)) lane++;
    effects.push({id,lane,serial,facing,origin:{worldX,worldY},elapsedMs:0,endMs:track.endMs});
    const request = release({skill,facing,nodeIndex:0,elapsedMs:0},impact,serial,epoch,atMs);
    if (combat?.classify) request.magic = combat.classify(GRENADE);
    // Sample the current life and immunity at contact, never at key-down.
    const targets = combat ? resolveTargets(request,combat.receivers,combat.evaluate) : [];
    const result = {...request,targets};
    requests.push(combat?.submit ? combat.submit(result) : result);
  }
  return {...state,grenades:grenades.length ? grenades : undefined,effects};
}

// The follow-up owns a second swing and a fresh immunity/damage check, but only
// against the generations that took a positive hit from the original swing.
function beginFinal(state, cast, origin) {
  const hero = heroFollowUp(cast.hero,cast.final);
  const {id,action,area,atMs,durationMs,serial} = hero;
  const {facing,followLocks:locked} = cast;
  const body = {durationMs}, skill = {id,action,area,body,nodes:[{operation:'release',atMs}],
    level:{mobCount:cast.skill.level.mobCount}};
  const activeCast = {hero,skill,body,facing,locked,elapsedMs:0,nodeIndex:0,
    origin:{worldX:origin.worldX,worldY:origin.worldY}};
  return {...state,activeCast,effects:[...state.effects,
    {id,serial,pose:action,facing,elapsedMs:0,endMs:durationMs}]};
}

// A live parent can move during temporary immunity. Locked shots recheck on
// arrival. Sweeps and energy chains can only acquire damageable contacts.
function stepProjectile(shot, delta, atMs, epoch, requests, combat) {
  const candidates = ((shot.lock && combat?.live) || combat?.receivers || []).filter(t => t.active && t.alive && (shot.lock ||
    (!t.invincible && !t.fault && (!t.allowedSkills?.length || t.allowedSkills.includes(shot.id)))));
  const {next, impacts} = advanceProjectile(shot, delta, candidates);
  if (impacts.length) {
    const request = {id:shot.id, serial:shot.serial, epoch, nodeIndex:0, facing:shot.facing, lines:1,
      originX:shot.originX, originY:shot.originY, range:shot.spec.range, atMs};
    if (shot.dawn) request.dawn=shot.dawn;
    classifyRequest(request,combat);
    const targets = resolveTargets(request, candidates, combat.evaluate, impacts);
    for (const target of targets) target.targetIndex = impacts[target.targetIndex].lane;
    const result = {...request,targets};
    requests.push(combat.submit ? combat.submit(result) : result);
  }
  return next;
}

// One release describes an attack request, never a fabricated hit or damage result.
export function stepSkills(state, movement, epoch, delta, requests, combat, player = movement, field) {
  if (state.stanceMs > 0) state = {...state,stanceMs:Math.max(0,state.stanceMs-delta)};
  if (state.magnetReuseMs > 0) state = {...state,magnetReuseMs:Math.max(0,state.magnetReuseMs-delta)};
  if (state.magnet) {
    // The one-shot and walking clocks do not determine when the hold ends.
    return {...state,magnet:advanceMagnet(state.magnet,delta),
      effects:state.effects.map(e=>advanceEffect(e,delta,player)).filter(e=>e.elapsedMs<e.endMs)};
  }
  if (state.orbit || state.combo) state={...state,orbit:advanceOrbit(state.orbit,state.combo,delta)};
  if (state.reuse) {
    const reuse = {};
    for (const [id, ms] of Object.entries(state.reuse)) if (ms > delta) reuse[id] = ms - delta;
    state = {...state, reuse, ...(state.form && {fadeMs: Math.max(0, state.fadeMs - delta)})};
  }
  if (state.partner) state = {...state,partner:stepPartner(state.partner,delta,player,state.activeCast?.facing)};
  if (state.darkSightMs > 0) state = {...state,darkSightMs:Math.max(0,state.darkSightMs-delta)};
  if (state.pickpocketMs > 0) state = {...state,pickpocketMs:Math.max(0,state.pickpocketMs-delta)};
  if (state.selfStunMs > 0) state = {...state, selfStunMs: Math.max(0,state.selfStunMs - delta)};
  if (state.grenades) state = stepGrenades(state,field,epoch,delta,movement.simulationTimeMs+delta,requests,combat);
  if (state.volleys) {
    const {next,impacts} = stepThrows(state.volleys,delta,combat?.live ?? combat?.receivers ?? [],
      {player,held:state.activeCast?.channel ? state.activeCast.serial : undefined});
    state = {...state,volleys:next};
    if (combat) for (const {row,locks} of impacts) {
      const {id,serial,facing,originX,originY} = row;
      const request = {id,serial,epoch,facing,originX,originY,nodeIndex:row.pulse ?? 0,lines:row.count,
        throwing:true,baseCount:row.baseCount,partnerPercent:row.partnerPercent,melee:Boolean(row.melee),atMs:movement.simulationTimeMs+delta};
      if (row.freezeMs) request.freezeMs = row.freezeMs;
      classifyRequest(request,combat);
      const targets = resolveTargets(request,combat.receivers,combat.evaluate,locks,combat.canDamage);
      for (const target of targets) {
        const lock = locks[target.targetIndex];
        target.targetIndex = lock.lane;
        target.impact = lock;
        if (row.gun || row.baseCount===3 || row.weapon==='bow' || row.weapon==='crossBow') {
          const receiver = combat.receivers.find(r=>r.key===target.key);
          target.anchor = {worldX:receiver.worldX,worldY:receiver.worldY,body:receiver.body};
        }
      }
      const result = {...request,targets};
      requests.push(combat.submit ? combat.submit(result) : result);
    }
  }
  if (state.projectile) {
    state = {...state,projectile:stepProjectile(state.projectile,delta,movement.simulationTimeMs+delta,epoch,requests,combat)};
  }
  if (!state.activeCast && !state.effects.length) return state;
  const cast = state.activeCast && {...state.activeCast};
  const snapshot = cast && castSnapshot(cast.body.prepare, cast.elapsedMs, cast.elapsedMs + delta, player);
  if (snapshot) {
    cast.facing = snapshot.facing ?? cast.facing;
    cast.origin = snapshot.origin;
    const request = release(cast, cast.origin, state.serial, epoch, movement.simulationTimeMs);
    cast.locked = lockTargets(request, combat?.receivers ?? []);
  }
  while (cast && cast.chargeMs === undefined && cast.skill.id !== GRENADE && !cast.skill.throwing && cast.skill.nodes && !cast.skill.summon && cast.elapsedMs + delta >= cast.skill.nodes[cast.nodeIndex]?.atMs) {
    const request = release(cast, cast.origin ?? movement, state.serial, epoch, movement.simulationTimeMs);
    // The wave propagates in target order. Later strikes never replace a dead or respawned target.
    const {targetsAt, nodes} = cast.skill;
    if (cast.skill.zone) {
      state = {...state, placement:areaPlacement(request.id, request.serial, cast.facing, cast.origin, cast.skill.zone)};
      cast.nodeIndex++;
      continue;
    }
    if (combat && !cast.locked) cast.locked = lockTargets(request, combat.receivers);
    if (cast.skill.projectile?.mode==='blade') {
      const shot=launchBlade(cast.skill.projectile,cast.dawn,cast.origin,cast.facing,cast.locked ?? [],combat?.receivers ?? []);
      const {next,impacts}=advanceProjectile(shot,cast.elapsedMs+delta-nodes[cast.nodeIndex].atMs,combat?.receivers ?? []);
      const combo=releaseCombo(state.combo,cast.dawn,shot.locks.length);
      state={...state,projectile:next,combo,orbit:advanceOrbit(state.orbit,combo,0)};
      if (impacts.length) {
        if (combat.classify) request.magic=combat.classify(request.id);
        const targets=resolveTargets(request,combat.receivers,combat.evaluate,impacts);
        for (const t of targets) t.targetIndex=impacts[t.targetIndex].lane;
        const result={...request,targets};
        requests.push(combat.submit ? combat.submit(result) : result);
      }
      cast.nodeIndex++;
      continue;
    }
    if (cast.skill.projectile) {
      let projectile = launchProjectile(cast.skill.projectile, request.id, request.serial, cast.facing,
        cast.origin, cast.projectileLock, combat?.live ?? combat?.receivers);
      const remaining = cast.elapsedMs+delta-nodes[cast.nodeIndex].atMs;
      if (cast.skill.projectile.mode==='chain' || (request.id==='15111007' && remaining>0))
        projectile = stepProjectile(projectile,remaining,movement.simulationTimeMs+delta,epoch,requests,combat);
      state = {...state, projectile};
      cast.nodeIndex++;
      continue;
    }
    if (cast.skill.stun && !cast.paladin && !cast.hero) request.stun = cast.skill.stun;
    if (cast.skill.freezeMs) request.freezeMs = cast.skill.freezeMs;
    const dragon = request.id === '5121001';
    const locked = dragon ? cast.locked?.filter(lock=>dragonNode(lock.distance)===cast.nodeIndex)
      : targetsAt ? cast.locked?.filter((_, i) => targetsAt[i] === nodes[cast.nodeIndex].atMs) : cast.locked;
    classifyRequest(request,combat);
    const targets = combat ? resolveTargets(request, combat.receivers, combat.evaluate, locked) : [];
    if (targetsAt || dragon) for (const t of targets) t.targetIndex = cast.locked.findIndex(item => item.key === t.key);
    const result = {...request,targets};
    const committed = combat?.submit ? combat.submit(result) : result;
    if (cast.skill.finisher && cast.nodeIndex === 0) cast.openingSelected = committed.targets.length > 0;
    if (cast.hero && (committed.epoch??epoch)===epoch) {
      const hit = committed.targets.some(t=>t.hit);
      if (state.combo && hit) {
        const combo = releaseHero(state.combo,cast.hero,hit);
        state = {...state,combo,orbit:advanceOrbit(state.orbit,combo,0)};
      }
      if (cast.hero.proc && state.finalAttack && hit) {
        cast.followLocks = cast.locked.filter(lock=>committed.targets.some(t=>
          t.hit && t.key===lock.key && t.spawnedAt===lock.spawnedAt));
      }
    }
    if (cast.dawn && (committed.epoch??epoch)===epoch) {
      const combo=releaseCombo(state.combo,cast.dawn,committed.targets.length);
      state={...state,combo,orbit:advanceOrbit(state.orbit,combo,0)};
    }
    requests.push(committed);
    if (request.id === '1321003' && committed.targets.some(t => t.hit)) {
      state = {...state, rush: startRush(request), rushReadyMs: request.atMs + 1770};
    }
    // The map advances rush after this release, so include only time from
    // previous ticks here. Reuse, in contrast, has already advanced by delta.
    const motion = committed.targets.length && punchMotion(request.id,request.facing,cast.elapsedMs);
    if (motion) {
      const reuse = {...state.reuse};
      for (const id of motion.skills) reuse[id] = Math.max(0,motion.deadline-cast.elapsedMs-delta);
      state = {...state,rush:motion.rush,reuse};
    }
    cast.nodeIndex++;
  }
  const body = {activeCast:cast,locomotionElapsedMs:0};
  if (!advanceCharge(cast,delta) && !advanceBowPose(cast,delta)) advanceActionState(body,delta);
  const effects = state.effects.map(effect => advanceEffect(effect, delta, player))
    .filter(effect => effect.elapsedMs < effect.endMs);
  const next = {...state,activeCast:body.activeCast,effects,remainder:body.locomotionElapsedMs};
  return !body.activeCast && cast?.followLocks && state.finalAttack ? beginFinal(next,cast,player) : next;
}

export function advanceBossAreas(state, definitions, direct, combat, epoch, atMs, commit, field, movement, timing) {
  const {placement, areas, ...rest} = state;
  const impacts = [];
  for (const request of direct) {
    const spec = definitions[request.id]?.poison;
    if (!spec) continue;
    for (const t of request.targets) if (t.hit) impacts.push({id:request.id, serial:request.serial,
      key:t.key, spawnedAt:t.spawnedAt, facing:request.facing, spec,
      origin:{worldX:request.originX, worldY:request.originY}});
  }
  if (!placement && !areas && !impacts.length && !state.summon && !state.companion) return state;
  const roster = combat();
  const receivers = roster?.receivers.filter(t => t.active && t.alive) ?? [];
  const next = stepAreas(areas,{receivers:roster?.attachments ?? receivers, placement, impacts, timing,
    canAttach:roster?.canApplyStatus ?? roster?.canAttach});
  if (state.summon || state.companion) {
    const {entity,strike} = stepSummon(state.companion,{toggle:state.summon,timing,
      spec:definitions[(state.summon ?? state.companion).id].summon,receivers,mapId:field.mapId,
      player:{...movement,footholdId:movement.contact?.footholdId},segments:field.footholdCollisionPlan.segments});
    rest.companion = entity;
    if (strike) next.pulses.unshift(strike);
  }
  let updated = next.state ? {...rest, areas:next.state} : rest;
  for (const {id, serial, origin, facing, targets} of next.pulses) {
    const request = {id, serial, epoch, atMs, nodeIndex:atMs, periodic:true, facing, lines:1,
      originX:origin.worldX, originY:origin.worldY};
    if (id === PHOENIX) request.freezeMs = definitions[id].freezeMs;
    const current = combat();
    classifyRequest(request,current);
    request.targets = resolveTargets(request, current.receivers, current.evaluate, targets);
    if (id === PHOENIX) for (const hit of request.targets) hit.targetIndex = targets[hit.targetIndex].lane;
    if (request.targets.length) updated = commit(updated, request);
  }
  return updated;
}
