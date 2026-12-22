import {impactBatch} from '../../../../../../src/simulation/skills/cast-effects.mjs';
import {combatGain} from '../../../../../../src/presentation/components/ms-audio/src/spatial-gain.mjs';
import {combatMobPosition} from '../../combat/mob/mob-combat-state.mjs';
import {audioWarning} from './scene-audio.mjs';

// Capture positions on the private tick. Never retain a draft or consult live mobs after commit.
export function collectSounds(cues, sound, runtime, listener, {outgoing, incoming, starts = [], skills = false}) {
  if (!sound || !runtime) return;
  try {
    function add(instanceId, clip, serial, group = 'mob') {
      const mob = runtime.mobs.find(m => m.instanceId === instanceId);
      if (!mob) return;
      const gain = combatGain(combatMobPosition(runtime.plan, mob), listener);
      const cue = sound.cue(group, mob.templateId, clip, instanceId + ':' + serial, gain);
      if (cue) cues.push(cue);
    }
    const deaths = outgoing?.settlements?.filter(s => s.lethal) ?? [];
    const played = new Set();
    for (const hit of outgoing?.outcomes ?? []) {
      const batch = hit.skillId + ':' + impactBatch(hit.castSerial, hit.nodeIndex);
      if (hit.kind === 'damage' && hit.amount > 0 && !played.has(batch)) {
        played.add(batch);
        const cue = sound.cue('skill', 'player', 'hit' + hit.skillId, hit.eventId);
        if (cue) cues.push(cue);
      }
      if (hit.kind === 'damage' && hit.amount > 0 && !deaths.some(s => s.eventId === hit.eventId))
        add(hit.targetInstanceId, 'Damage', hit.eventId);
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
