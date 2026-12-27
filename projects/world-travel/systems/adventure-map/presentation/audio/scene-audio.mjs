import {SAVAGE_BLOW} from '../../../../../../src/simulation/skills/skill-timing.mjs';
import {audioMixer, clipPlayer, trackPlayer} from '../../../../../../src/presentation/components/ms-audio/src/scene-audio.mjs';
import {playCue} from '../../../../../../src/presentation/components/ms-audio/src/audio-event.mjs';
import {wrapSceneWithViewportFrame} from '../field/viewport-frame.mjs';

export function sceneRoots(root, binding, transition, sound) {
  const viewport = wrapSceneWithViewportFrame(root, binding, transition);
  return sound ? [sound.mixer, viewport] : [viewport];
}

let reported = false;
export function audioWarning(error) {
  if (reported) return;
  reported = true;
  try { globalThis.console?.warn?.('[adventure-map] audio unavailable', error.message); } catch {}
}

export async function readAudioPlan(content, signal) {
  try {
    const {value} = await content.record('adventure', 'struct.AdventureAudioPlan', 'default', {signal});
    if (value.formatVersion !== 1) throw new TypeError('Unknown audio catalog');
    return value;
  } catch (error) {
    if (!signal.aborted) audioWarning(error);
    return null;
  }
}

// An epoch scopes short sounds. A stable music node only receives a new track on song changes.
export function prepareAudio(plan, field, epoch) {
  if (!plan) return null;
  try {
    const children = [], players = new Map();
    const track = plan.resources[plan.maps[field.mapId]];
    if (track) children.push(trackPlayer({key: 'audio:bgm', track}));
    function bind(group, id, entries, maxVoices = group === 'mob' ? 8 : 4) {
      const clips = {};
      for (const [name, hash] of entries) if (plan.resources[hash]) clips[name] = plan.resources[hash];
      if (!Object.keys(clips).length) return;
      const key = ['audio', group, id, epoch].join(':');
      players.set(group + ':' + id, {key, clips});
      children.push(clipPlayer({key, group, clips, maxVoices}));
    }
    if (plan.drops) bind('game', 'drops', Object.entries(plan.drops));
    // Keep the six overlapping impacts from stealing the cast sound or other skills' voices.
    const savageHit = 'hit' + SAVAGE_BLOW.id;
    bind('skill', 'player', Object.entries(plan.skills).filter(([name]) => name !== savageHit));
    if (plan.skills[savageHit]) bind('skill', SAVAGE_BLOW.id, [[savageHit, plan.skills[savageHit]]], 6);
    for (const {templateId} of field.mobPlan?.templates ?? []) {
      const entries = Object.entries(plan.mobs[templateId] ?? {});
      bind('mob', templateId, entries.filter(([clip]) => !clip.startsWith('CharDam')));
      bind('character', templateId, entries.filter(([clip]) => clip.startsWith('CharDam')));
    }
    return {
      mixer: audioMixer({children}),
      cue(group, id, clip, serial, volume) {
        const channel = group === 'skill' && clip === savageHit ? SAVAGE_BLOW.id : id;
        const player = players.get(group + ':' + channel);
        if (!player?.clips[clip]) return null;
        const targetKey = player.key;
        return playCue({targetKey, clip, eventId: [targetKey, clip, serial].join(':'), volume});
      },
    };
  } catch (error) {
    audioWarning(error);
    return null;
  }
}

export function emitSounds(domain, cues) {
  for (const cue of cues) if (cue) {
    try { domain.emit(cue); } catch (error) { audioWarning(error); }
  }
}
