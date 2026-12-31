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

export async function keyDownBar(root, resources, name) {
  const bytes = await readFile(resolve(root, name + '.png'));
  const page = resourceEntry('resource.Skill', 'skill/ui/' + name, 'image/png', bytes);
  resources.push(page);
  return {resource:reference(page, bytes), width:bytes.readUInt32BE(16), height:bytes.readUInt32BE(20)};
}

// Source clips are independent. No assumption about cast timing, hit order or eligibility.
export async function buildSkillAssets(root, evidence) {
  const resources = [], clips = {}, sounds = {};
  const pages = new Map();
  for (const [path, {size: [width, height], page, sheet, sourceX = 0, sourceY, pieces,
    pageWidth: expectedWidth, pageHeight: expectedHeight}] of Object.entries(evidence.images)) {
    const [id, ...parts] = path.split('/');
    const name = page ?? sheet ?? path;
    if (!pages.has(name)) {
      const bytes = await readFile(resolve(root, name + '.png'));
      const entry = resourceEntry('resource.Skill', 'skill/' + name, 'image/png', bytes);
      resources.push(entry);
      pages.set(name,{resource:reference(entry,bytes),pageWidth:bytes.readUInt32BE(16),pageHeight:bytes.readUInt32BE(20)});
    }
    const {resource,pageWidth,pageHeight} = pages.get(name);
    if (!page) {
      assert.equal(pageWidth, sheet ? expectedWidth : width, path);
      assert.equal(pageHeight, sheet ? expectedHeight : height, path);
    }
    if (parts[0].startsWith('icon')) continue;
    const properties = parts.reduce((node, key) => node[key], evidence.skills[id].data);
    const clipKey = path.slice(0, path.lastIndexOf('/'));
    const clip = clips[clipKey] ??= {sourceFacing: 'left', playback: {mode: 'hold'}, frames: []};
    assert.equal(String(clip.frames.length), parts.at(-1), path);
    // Partner poses are addressed by the avatar's frame index, without a separate clock.
    const pose = id === '4111002' && parts[0] === 'special';
    // Static arrow canvases stay visible for the lifetime of their shot.
    const fallback = ['3111006/ball/0','3111004/special/0/0','3211003/ball/0','3211004/special/0/0'].includes(path)
      ? 1 : /^2301005\/ball\/[0-2]$/.test(path) ? 120 : undefined;
    const durationMs = pose ? 0 : Number(properties.delay ?? fallback);
    assert.ok(Number.isSafeInteger(durationMs) && (pose || durationMs > 0), path);
    clip.frames.push({durationMs, width, height, origin: properties.origin, resource,
      ...((page || sheet) && {pageWidth,pageHeight,...(pieces ? {pieces} : {sourceX,sourceY})})});
  }
  for (const clip of Object.values(clips)) validateEffectData({clip});
  for (const [id, {useSound, useSound2, hitSound, useVariants, extraSounds}] of Object.entries(evidence.skills)) {
    if (id === '11110005' || id === '1220010' || id === '1120003') {
      assert.ok(!useSound && !useSound2 && !hitSound && !useVariants && !extraSounds, 'Passive skill has audio: ' + id);
      continue;
    }
    const cues = {...(useVariants ?? {[id]: {cue:'Use', ...useSound}})};
    if (hitSound) cues['hit'+id] = {cue:'Hit', ...hitSound};
    if (useSound2) cues['finish'+id] = {cue:'Use2', ...useSound2};
    for (const [cue, sound] of Object.entries(extraSounds ?? {})) {
      assert.ok(cue === 'Loop' || cue === 'Summon', cue);
      cues[cue.toLowerCase()+id] = {cue, ...sound};
    }
    for (const [key, {cue, sha256: hash}] of Object.entries(cues)) {
      const bytes = await readFile(resolve(root, id, cue + '.mp3'));
      assert.equal(sha256(bytes), hash, key);
      const entry = resourceEntry('resource.Sound', 'skill/' + id + '/' + cue, 'audio/mpeg', bytes);
      resources.push(entry);
      sounds[key] = reference(entry, bytes);
    }
  }
  for (const [name, meta] of Object.entries(evidence.weaponSounds ?? {})) {
    const bytes = await readFile(resolve(root, name + '.mp3'));
    assert.equal(sha256(bytes), meta.sha256);
    const entry = resourceEntry('resource.Sound', 'weapon/' + (evidence.weaponSfx ?? 'tGlove') + '/' + name, 'audio/mpeg', bytes);
    resources.push(entry);
    sounds[(evidence.weaponSfx ?? 'claw') + name] = reference(entry, bytes);
  }
  return {resources,clips,sounds};
}

export async function buildSkillContent(root, evidence, player = {nodeKey: 'player:preview'}) {
  const {resources,clips,sounds} = await buildSkillAssets(root,evidence);
  const {keys, parts, hashes, transparent, nameTag} = JSON.parse(await readFile(resolve(root, 'avatar.json')));
  assert.equal(parts.weapon, evidence.weaponId);
  assert.equal(parts.body, evidence.body);
  const {plan, entries, feedbackPlans} = await buildCanonicalAdventureAvatarContent({
    gameRoot: root, parts: keys, additionalActions: evidence.actions, includeContactFeedback: true,
  });
  const avatar = buildPlayerAvatarSubtree(player, plan, feedbackPlans);
  for (const {kind, namespace, key, mime, bytes} of entries) {
    if (kind === 'resource') resources.push(resourceEntry(namespace, key, mime, bytes));
  }
  return {formatVersion: 1, evidence, clips, sounds, avatar, parts, hashes, ...(transparent && {transparent}),
    ...(nameTag && {nameTag}), resources, locomotion: plan.locomotionActions};
}
