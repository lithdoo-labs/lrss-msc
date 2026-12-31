import {ASSASSINATE} from '../../../../src/simulation/skills/assassinate.mjs';
import {GRENADE} from '../../../../src/simulation/skills/captain.mjs';
import {DAWN} from '../../../../src/simulation/skills/dawn-warrior.mjs';
import {SAVAGE_BLOW} from '../../../../src/simulation/skills/skill-timing.mjs';
import {impactBatch} from '../../../../src/simulation/skills/cast-effects.mjs';
import {chargeTiming} from '../../../../src/simulation/skills/held-skill.mjs';
import {audioMixer, trackPlayer, clipPlayer} from '../../../../src/presentation/components/ms-audio/src/scene-audio.mjs';
import {playCue} from '../../../../src/presentation/components/ms-audio/src/audio-event.mjs';
import {combatGain} from '../../../../src/presentation/components/ms-audio/src/spatial-gain.mjs';
import {dropVolume} from '../../../../src/presentation/projection/field-drops.mjs';
export {combatVolume} from '../../../../src/presentation/components/ms-audio/src/spatial-gain.mjs';

// Render state restores only sustained music. Cues are published after a successful tick commit.
const skillKey = field => 'audio:skill:e' + field.sceneEpoch;
const dropKey = field => 'audio:drops:e' + field.sceneEpoch;
const hitKey = slot => 'audio:player:' + (slot.slotKey ?? slot.key);
const mobKey = mob => 'audio:' + (mob.slotKey ?? mob.key);

export function skillClips(field) {
  return field.drops?.blastSound ? {...field.skillSet.sounds,hit4211006:field.drops.blastSound} : field.skillSet.sounds;
}

export function sceneAudio(field) {
  const children = [];
  if (field.music) children.push(trackPlayer({key: 'audio:bgm:e' + field.sceneEpoch, track: field.music}));
  if (field.drops?.sounds) children.push(clipPlayer({key:dropKey(field),group:'game',clips:field.drops.sounds}));
  if (field.skillSet?.sounds) children.push(clipPlayer({key: skillKey(field), group: 'skill', clips: skillClips(field)}));
  for (const slot of field.boss?.slots ?? []) {
    const clips = {}, hits = {};
    for (const [name, ref] of Object.entries(field.boss.templates[slot.templateId].sounds)) {
      const bank = name.startsWith('CharDam') ? hits : clips;
      bank[name] = ref;
    }
    if (Object.keys(hits).length) children.push(clipPlayer({key: hitKey(slot), group: 'character', clips: hits}));
    if (Object.keys(clips).length) children.push(clipPlayer({key: mobKey(slot), group: 'mob', clips}));
  }
  return audioMixer({children});
}

function play(targetKey, clip, serial, volume = 1) {
  return playCue({targetKey, clip, volume, eventId: targetKey + ':' + clip + ':' + serial});
}

export function skillSound(field, skills, id = skills.activeCast.skill.id, serial) {
  const movement = id === field.skillSet?.teleport?.id || id === field.skillSet?.flashJump?.id;
  return play(skillKey(field), id, serial ?? (skills.activeCast || movement ? skills.serial : skills.bodySerial));
}

// Pierce restarts at 700 ms (702 ms cue), Screw Punch every 1000 ms.
// The same event ID also stops a pending asynchronous audio decode.
export function chargeSound(field, skills, stop = false) {
  const cast = skills?.activeCast;
  if (cast?.chargeMs === undefined) return;
  const age = cast.chargeAgeMs ?? 0;
  const {id,loopMs} = chargeTiming(cast);
  if (!stop && age % loopMs) return;
  const cycle = Math.floor(Math.max(0,age-(stop ? 1 : 0))/loopMs);
  const cue = skillSound(field, skills, 'loop'+id, skills.serial+':'+cycle);
  return stop ? {targetKey:cue.targetKey,name:'stop',data:{eventId:cue.data.eventId}} : cue;
}

export function dropSound(field, event, listener) {
  if (event.clip === 'hit4211006') return play(skillKey(field),event.clip,event.id);
  return play(dropKey(field),event.clip,event.id,dropVolume(event,listener));
}

export function attackSounds(events, before, boss, listener, plan) {
  for (const [i, mob] of boss.mobs.entries()) {
    if (!before.mobs.length && !mob.hidden && plan.templates[mob.templateId].sounds.Regen)
      events.push(play(mobKey(mob), 'Regen', boss.time));
    if (mob.castSerial <= (mob.key === before.mobs[i]?.key ? before.mobs[i].castSerial : 0)) continue;
    const clip = mob.action.replace(/^attack/, 'Attack').replace(/^skill/, 'Skill');
    if (plan.templates[mob.templateId].sounds[clip]) {
      events.push(play(mobKey(mob), clip, mob.generation ? mob.key + ':' + mob.castSerial : mob.castSerial, combatGain(mob, listener)));
    }
  }
}

// The number carries its own deadline and identity even after a lethal hit.
export function lineHitSounds(events, boss, field, listener) {
  for (const row of boss.numbers) {
    if (row?.at !== boss.time) continue;
    if (row.damageTarget) {
      const target = row.damageTarget;
      const mob = boss.mobs.find(m=>m.key===target.key && m.spawnedAt===target.spawnedAt);
      if (mob?.hp && !mob.retired && field.boss.templates[mob.templateId].sounds.Damage)
        events.push(play(mobKey(mob),'Damage',row.data.presentation.eventId,combatGain(mob,listener)));
      continue;
    }
    if (!row.hitSkill) continue;
    const clip = 'hit' + row.hitSkill;
    if (field.skillSet?.sounds?.[clip]) events.push(play(skillKey(field), clip, row.data.presentation.eventId));
  }
}

export function damageSounds(events, boss, request, listener, plan, field) {
  const lineSound = request.hero || request.paladin || request.id === DAWN.blade || request.id === DAWN.brandish ||
    request.id === SAVAGE_BLOW.id || request.id === ASSASSINATE || (request.throwing && request.lines>1);
  // The torpedo has one release but separate contact batches down its path.
  const serial = impactBatch(request.serial, request.id === '5221008' ? request.atMs : request.nodeIndex ?? 0);
  const hit = 'hit' + request.id;
  if (!lineSound && !request.melee && request.id !== GRENADE && request.id !== '4211006' && field?.skillSet.sounds?.[hit] && request.targets.some(t => t.hit))
    events.push(play(skillKey(field), hit, serial));
  // One cue per target, independent of the number of displayed lines or the knockback threshold.
  for (const target of request.targets) {
    if (!target.hit || !target.damage.some(n => n > 0)) continue;
    const mob = boss.mobs.find(m => m.key === target.key);
    if (!mob || (lineSound && mob.hp)) continue;
    const clip = mob.hp ? 'Damage' : 'Die';
    if (plan.templates[mob.templateId].sounds[clip]) {
      events.push(play(mobKey(mob), clip, serial, combatGain(mob, listener)));
    }
  }
}

export function incomingSound(field, boss, outcome, listener) {
  if (outcome?.kind !== 'damage' || !(outcome.amount > 0)) return;
  if (outcome.sourceKind === 'area') {
    // A slot may already contain a different life or be hidden by stage cleanup.
    const area = boss.releasedAreas?.find(a=>a.areaId===outcome.areaId);
    const clip = area?.hitSound;
    if (clip && field.boss.templates[area.templateId].sounds[clip]) {
      return play(hitKey({key:area.sourcePlacementId}),clip,area.areaId,combatGain(area.sourcePoint,listener));
    }
    return;
  }
  if (outcome.sourceKind !== 'ordinary') return;
  const mob = boss.mobs.find(m => m.key === outcome.sourceInstanceId);
  const clip = outcome.action.replace(/^attack/, 'CharDam');
  if (mob && field.boss.templates[mob.templateId].sounds[clip]) {
    return play(hitKey(mob), clip, outcome.eventId, combatGain(mob, listener));
  }
}
