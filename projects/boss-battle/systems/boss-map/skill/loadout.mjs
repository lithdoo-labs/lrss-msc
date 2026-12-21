import {buildBodyVisualPlan, prepareAvatarVisual} from '../../../../../src/presentation/projection/contact/body-visual-plan.mjs';
import {playerMovementConfig} from './player-movement.mjs';

// Replace the player slice before binding the scene epoch. Boss, map and NPC nodes stay intact.
export function equipBrawler(field, {avatar, locomotionActions, set}) {
  const children = field.root.children.filter(n => !n.key.startsWith('use:'))
    .map(n => n.key === field.player.nodeKey ? {...n, children: [avatar]} : n);
  const tracks = [];
  for (const {clip, slots, ...track} of set.tracks) {
    for (let lane = 0; lane < (slots ?? 1); lane++) {
      children.push({key: 'use:brawler:' + tracks.length, tag: 'ms-effect', children: [], data: {clip},
        attrs: {'world-x': '0', 'world-y': '0', 'frame-index': '0', 'elapsed-ms': '0',
          facing: 'left', opacity: '255', visible: 'false'}});
      tracks.push(slots ? {...track, lane} : track);
    }
  }
  return {...field, root: {...field.root, children}, skillSet: {...set, tracks}, locomotionActions};
}

const morphActions = {stand: 'stand', walk: 'walk', jump: 'jump', swim: 'fly', climb: 'rope', prone: 'prone', sit: 'sit'};

export function playerBodies(field, contact) {
  const avatar = field.root.children.find(n => n.key === field.player.nodeKey).children[0];
  const actions = Object.fromEntries(avatar.children.map(n => [n.attrs.name, n.data.clip]));
  const normal = {node: avatar, actions, locomotion: field.locomotionActions,
    visual: contact && prepareAvatarVisual(avatar)};
  const bodies = {normal};
  for (const [name, form] of Object.entries(field.skillSet?.forms ?? {})) {
    if (!form.morphId) continue;
    const node = {tag: 'ms-morph', data: {actions: form.actions}, attrs: {}, children: []};
    bodies[name] = {node, actions: form.actions, jumpBonus: form.stats.jump, locomotion: morphActions,
      visual: contact && buildBodyVisualPlan(node), geometry: form.contact.morph};
  }
  function setMovementSettings(settings) {
    for (const body of Object.values(bodies)) {
      body.config = playerMovementConfig(field.movementConfig, settings, body.jumpBonus);
    }
  }
  setMovementSettings();
  return {bodyFor: skills => bodies[skills?.form ?? 'normal'], setMovementSettings};
}

// A retired body and all its action keys are consumed for the rest of this RenderDomain.
export function projectBody(scene, field, skills, body, attrs, add) {
  const world = scene.get(field.player.nodeKey);
  const key = skills?.bodySerial || body.geometry
    ? 'player:body:e' + field.sceneEpoch + ':b' + skills.bodySerial : body.node.key;
  if (world.children[0].key === key) {
    add({key, attrs: {set: attrs}});
    return;
  }
  const node = {...body.node, key, attrs: {...body.node.attrs, ...attrs},
    children: body.node.children.map((child, i) => ({...child, key: key + ':a' + i}))};
  return scene.root.children.map(n => n === world ? {...world, children: [node]} : n);
}
