import {effectSlots, impactMetadata} from '../../../../../src/simulation/skills/cast-effects.mjs';
import {ICE_ARROW} from '../../../../../src/simulation/skills/crossbow.mjs';
import {skillTracks} from '../../../../../src/simulation/skills/skill-particles.mjs';
import {chargeBarTrack} from '../../../../../src/presentation/projection/charge-bar.mjs';
import {avatarReference} from '../../../../../src/presentation/projection/avatar-catalog.mjs';
import {buildBodyVisualPlan} from '../../../../../src/presentation/projection/contact/body-visual-plan.mjs';
import {prepareEquippedAvatar, projectAvatarBody} from '../../../../../src/presentation/appearance/avatar-equipment.mjs';

// Replace the player slice before binding the scene epoch. Boss, map and NPC nodes stay intact.
export function equipLoadout(field, {avatar, locomotionActions, set, equipment}) {
  const children = field.root.children.filter(n => !n.key.startsWith('use:'))
    .map(n => n.key === field.player.nodeKey ? {...n, children: [avatar]} : n);
  const tracks = [];
  const layers = skillTracks(set);
  for (const {clip, ...track} of set.chargeBar ? [...layers,chargeBarTrack(set.chargeBar)] : layers) {
    for (const slot of effectSlots(track, set.definitions)) {
      // Ice hit slots already include overlapping casts and are allocated by lifetime.
      if (track.id === 'hit'+ICE_ARROW && slot.copy > 0) continue;
      children.push({key: 'use:' + set.id + ':' + tracks.length, tag: 'ms-effect', children: [], data: {clip},
        attrs: {'world-x': '0', 'world-y': '0', 'frame-index': '0', 'elapsed-ms': '0',
          facing: 'left', opacity: '255', visible: 'false'}});
      tracks.push(track.branch === 'hit' || track.branch === 'mob' ? {...slot, ...impactMetadata(track)} : slot);
    }
  }
  return {...field, root: {...field.root, children}, skillSet: {...set, tracks}, equipment, locomotionActions};
}

const morphActions = {stand: 'stand', walk: 'walk', jump: 'jump', swim: 'fly', climb: 'rope', prone: 'prone', sit: 'sit'};

export function playerBodies(field, prepared) {
  const normal = prepared ?? prepareEquippedAvatar(
    field.root.children.find(n => n.key === field.player.nodeKey).children[0], field.locomotionActions);
  const bodies = {normal};
  for (const [name, form] of Object.entries(field.skillSet?.forms ?? {})) {
    if (!form.morphId) continue;
    const node = {tag: 'ms-morph', data: {actions: form.actions}, attrs: {}, children: []};
    bodies[name] = {node, actions: form.actions, locomotion: morphActions,
      visual: buildBodyVisualPlan(node), geometry: form.contact.morph};
  }
  return skills => bodies[skills?.form ?? 'normal'];
}

// A retired body and all its action keys are consumed for the rest of this RenderDomain.
export function projectBody(scene, field, skills, body, attrs, add, normalKey = body.node.key) {
  const world = scene.get(field.player.nodeKey);
  const key = skills?.bodySerial || body.node.tag === 'ms-morph'
    ? 'player:body:e' + field.sceneEpoch + (field.outfitKey ?? '') + ':b' + skills.bodySerial : normalKey;
  if (world.children[0].key === key) {
    add({key, attrs: {set: attrs}});
    return;
  }
  const node = projectAvatarBody(body, key, attrs, field.sceneEpoch);
  const presentation = {bodyKey:key, sceneEpoch:field.sceneEpoch};
  const bound = {...node, data:{...node.data, presentation}};
  const child = world.data.avatarCatalog && node.tag === 'ms-avatar' ? avatarReference(bound) : bound;
  return scene.root.children.map(n => n === world
    ? {...world, data:{...world.data, presentation}, children:[child]} : n);
}
