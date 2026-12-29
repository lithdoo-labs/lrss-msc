import {GRENADE} from '../../../../../../src/simulation/skills/captain.mjs';
import {ASSASSINATE} from '../../../../../../src/simulation/skills/assassinate.mjs';
import {heroLimits} from '../../../../../../src/simulation/skills/hero.mjs';
import {paladinLimits} from '../../../../../../src/simulation/skills/paladin.mjs';
import {SAVAGE_BLOW} from '../../../../../../src/simulation/skills/skill-timing.mjs';
import {PHOENIX} from '../../../../../../src/simulation/skills/crossbow.mjs';
import {impactBatch} from '../../../../../../src/simulation/skills/cast-effects.mjs';
import {combatGain} from '../../../../../../src/presentation/components/ms-audio/src/spatial-gain.mjs';
import {combatMobPosition} from '../../combat/mob/mob-combat-state.mjs';
import {audioWarning} from './scene-audio.mjs';

// Capture positions on the private tick. Never retain a draft or consult live mobs after commit.
export function collectSounds(cues, sound, runtime, listener, {outgoing, volleys, companion, bursts = [], numbers = [], incoming, starts = [], skills = false}) {
  if (!sound || !runtime) return;
  try {
    function add(instanceId, clip, serial, group = 'mob') {
      const mob = runtime.mobs.find(m => m.instanceId === instanceId);
      if (!mob) return;
      const gain = combatGain(combatMobPosition(runtime.plan, mob), listener);
      const cue = sound.cue(group, mob.templateId, clip, instanceId + ':' + serial, gain);
      if (cue) cues.push(cue);
    }
    if (companion?.id===PHOENIX && companion.action==='attack1' && companion.elapsedMs===0) {
      const cue = sound.cue('skill','player',PHOENIX,companion.serial+':'+companion.round);
      if (cue) cues.push(cue);
    }
    for (const {clip,serial} of volleys?.cues ?? []) {
      const cue = sound.cue('skill','player',clip,serial);
      if (cue) cues.push(cue);
    }
    for (const burst of bursts) if (!burst.elapsedMs) {
      const cue = sound.cue('skill','player','hit'+GRENADE,burst.serial);
      if (cue) cues.push(cue);
    }
    const deaths = outgoing?.settlements?.filter(s => s.lethal) ?? [];
    // Only the first visible tick of each positive line emits a cue. Numbers outlive lethal reactions.
    for (const {outcome, ageMs} of numbers) {
      if (ageMs !== 0 || (outcome.skillId !== SAVAGE_BLOW.id && !outcome.perLineSound) || outcome.kind !== 'damage' || !(outcome.amount > 0)) continue;
      if (outcome.perLineSound && (outcome.skillId === ASSASSINATE || outcome.skillId === '4111005' || outcome.skillId === '3111006' || outcome.melee || Object.hasOwn(paladinLimits,outcome.skillId) || Object.hasOwn(heroLimits,outcome.skillId))) {
        if (runtime.mobs.some(m=>m.instanceId === outcome.targetInstanceId && m.combat.life === 'alive'))
          add(outcome.targetInstanceId,'Damage',outcome.eventId);
        continue;
      }
      const cue = sound.cue('skill', 'player', 'hit' + outcome.skillId, outcome.eventId);
      if (cue) cues.push(cue);
    }
    const played = new Set();
    for (const hit of outgoing?.outcomes ?? []) {
      if (hit.skillId === SAVAGE_BLOW.id || hit.perLineSound || hit.kind !== 'damage' || !(hit.amount > 0)) continue;
      const batch = hit.skillId + ':' + impactBatch(hit.castSerial, hit.nodeIndex);
      if (hit.skillId === '4211006' || hit.delay!==undefined) {
        const key = batch + ':' + hit.targetInstanceId;
        if (!played.has(key) && !deaths.some(s=>s.targetInstanceId===hit.targetInstanceId))
          add(hit.targetInstanceId,'Damage',hit.eventId);
        played.add(key);
        continue;
      }
      if (!hit.melee && hit.skillId !== GRENADE && !played.has(batch)) {
        played.add(batch);
        const cue = sound.cue('skill', 'player', 'hit' + hit.skillId, hit.eventId);
        if (cue) cues.push(cue);
      }
      if (!deaths.some(s => s.eventId === hit.eventId)) add(hit.targetInstanceId, 'Damage', hit.eventId);
    }
    for (const death of deaths) add(death.targetInstanceId, 'Die', death.castSerial);
    for (const start of starts) add(start.sourceInstanceId, 'Attack' + start.action.slice(6), start.castSerial);
    if (skills) for (const mob of runtime.mobs) {
      const cast = mob.skill?.cast;
      if (cast?.ageMs === 0 && /^skill[1-4]$/.test(mob.action))
        add(mob.instanceId, 'Skill' + mob.action.slice(5), cast.serial);
    }
    if (incoming?.kind === 'damage' && incoming.amount > 0 && incoming.sourceKind === 'ordinary')
      add(incoming.sourceInstanceId, 'CharDam' + incoming.action.slice(6), incoming.eventId, 'character');
  } catch (error) {
    audioWarning(error);
  }
}
