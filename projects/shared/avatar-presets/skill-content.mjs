import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {sha256} from './content.mjs';
import {buildCanonicalAdventureAvatarContent} from '../../world-travel/scripts/pwa/read-adventure-fsdb.mjs';
import {buildPlayerAvatarSubtree} from '../../../src/presentation/components/ms-field/src/avatar-field-projection.mjs';
import {validateEffectData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';

export function resourceEntry(namespace, key, mime, bytes) {
  return {databasePath: 'adventure', kind: 'resource', namespace, key, mime, encoding: 'base64',
    body: bytes.toString('base64')};
}

function reference(entry, bytes) {
  return {namespace: entry.namespace, key: entry.key, contentVersion: 'sha256:' + sha256(bytes)};
}

// Source clips are independent. No assumption about cast timing, hit order or eligibility.
export async function buildSkillContent(root, evidence, player = {nodeKey: 'player:preview'}) {
  const resources = [], clips = {}, sounds = {};
  for (const [path, {size: [width, height]}] of Object.entries(evidence.images)) {
    const [id, ...parts] = path.split('/');
    const bytes = await readFile(resolve(root, path + '.png'));
    assert.equal(bytes.readUInt32BE(16), width);
    assert.equal(bytes.readUInt32BE(20), height);
    const entry = resourceEntry('resource.Skill', 'skill/' + path, 'image/png', bytes);
    resources.push(entry);
    if (parts[0].startsWith('icon')) continue;
    const properties = parts.reduce((node, key) => node[key], evidence.skills[id].data);
    const clipKey = path.slice(0, path.lastIndexOf('/'));
    const clip = clips[clipKey] ??= {sourceFacing: 'left', playback: {mode: 'hold'}, frames: []};
    assert.equal(String(clip.frames.length), parts.at(-1), path);
    // Partner poses are addressed by the avatar's frame index, without a separate clock.
    const pose = id === '4111002' && parts[0] === 'special';
    const durationMs = pose ? 0 : Number(properties.delay);
    assert.ok(Number.isSafeInteger(durationMs) && (pose || durationMs > 0), path);
    clip.frames.push({durationMs, width, height, origin: properties.origin, resource: reference(entry, bytes)});
  }
  for (const clip of Object.values(clips)) validateEffectData({clip});
  for (const [id, {useSound, hitSound}] of Object.entries(evidence.skills)) {
    if (hitSound) {
      const hit = await readFile(resolve(root, id, 'Hit.mp3'));
      assert.equal(sha256(hit), hitSound.sha256, id);
      const entry = resourceEntry('resource.Sound', 'skill/' + id + '/Hit', 'audio/mpeg', hit);
      resources.push(entry);
      sounds['hit' + id] = reference(entry, hit);
    }
    const bytes = await readFile(resolve(root, id, 'Use.mp3'));
    assert.equal(sha256(bytes), useSound.sha256, id);
    const entry = resourceEntry('resource.Sound', 'skill/' + id + '/Use', 'audio/mpeg', bytes);
    resources.push(entry);
    sounds[id] = reference(entry, bytes);
  }
  for (const [name, meta] of Object.entries(evidence.weaponSounds ?? {})) {
    const bytes = await readFile(resolve(root, name + '.mp3'));
    assert.equal(sha256(bytes), meta.sha256);
    const entry = resourceEntry('resource.Sound', 'weapon/tGlove/' + name, 'audio/mpeg', bytes);
    resources.push(entry);
    sounds['claw' + name] = reference(entry, bytes);
  }
  const {keys, parts, hashes, transparent} = JSON.parse(await readFile(resolve(root, 'avatar.json')));
  assert.equal(parts.weapon, evidence.weaponId);
  assert.equal(parts.body, evidence.body);
  const {plan, entries, feedbackPlans} = await buildCanonicalAdventureAvatarContent({
    gameRoot: root, parts: keys, additionalActions: evidence.actions, includeContactFeedback: true,
  });
  const avatar = buildPlayerAvatarSubtree(player, plan, feedbackPlans);
  for (const {kind, namespace, key, mime, bytes} of entries) {
    if (kind === 'resource') resources.push(resourceEntry(namespace, key, mime, bytes));
  }
  return {formatVersion: 1, evidence, clips, sounds, avatar, parts, hashes, ...(transparent && {transparent}), resources, locomotion: plan.locomotionActions};
}
