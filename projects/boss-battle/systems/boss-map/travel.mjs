import {buildArrivalMovementState, playerInPortalTriggerBox} from '../../../../src/simulation/map/portal.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';
import {createMapHost} from './runtime.mjs';
import {configureEncounter} from '../game-settings/encounters.mjs';

export function entrance(field, movement, event) {
  if (event.action !== 'down' || event.button !== 'up' || event.repeat ||
      !movement.grounded || !movement.contact || movement.mode === 'climb') return null;
  return field.portals.find(p => playerInPortalTriggerBox(movement, p)) ?? null;
}

// RenderDomain keys cannot be consumed a second time after leaving a scene.
// The avatar stays mounted. NPC bindings and the static rank table follow the new scene.
export function bindScene(field, epoch) {
  const keys = new Map();
  const rekey = key => {
    if (key === field.player.nodeKey || key === field.player.nodeKey + ':avatar') return key;
    return key.startsWith('npc:e1:') ? key.replace('npc:e1:', 'npc:e' + epoch + ':') : key + ':e' + epoch;
  };
  function visit(node) {
    const key = rekey(node.key);
    keys.set(node.key, key);
    let data = node.data;
    if (node.tag === 'ms-damage-number') data = {...data, presentation: {sceneEpoch: epoch, eventId: key}};
    if (data?.npcSource) data = {...data, npcSource: {...data.npcSource, sceneEpoch: epoch}};
    if (data?.presentation?.bodyKey) {
      data = {...data, presentation: {sceneEpoch: epoch, bodyKey: rekey(data.presentation.bodyKey)}};
      if (data.actorVisualId) data.actorVisualId = rekey(data.actorVisualId);
    }
    return {...node, key, data, children: node.children.map(visit)};
  }
  const root = visit(field.root);
  const rename = row => ({...row, key: keys.get(row.key)});
  return {...field, root, sceneEpoch: epoch, staticUnits: field.staticUnits.map(rename),
    npcOrderKeys: field.npcOrderKeys.map(rename),
    ...(field.boss && {boss: {...field.boss,
      event: field.boss.event.backdropKey
        ? {...field.boss.event, backdropKey: keys.get(field.boss.event.backdropKey)}
        : field.boss.event,
      ...(field.boss.tracks && {tracks: Object.fromEntries(Object.entries(field.boss.tracks)
        .map(([id, key]) => [id, keys.get(key)]))}),
      numbers: field.boss.numbers.map(key => keys.get(key)), incomingKey: keys.get(field.boss.incomingKey),
      slots: field.boss.slots.map(slot => ({...rename(slot), bodyKey: keys.get(slot.bodyKey),
        effects: Object.fromEntries(Object.entries(slot.effects).map(([id, key]) => [id, keys.get(key)]))}))}})};
}

export async function prepareTravel(content, source, portal, facing, signal, priorIncoming, settings) {
  const key = portal.targetMap === '910000000' ? 'bootstrap' : 'map' + portal.targetMap;
  const {value} = await content.record('adventure', 'struct.BossBattleField', key, {signal});
  const target = configureEncounter(value, settings);
  const exits = target.portals.filter(p => p.name === portal.targetName &&
    p.targetMap === source.mapId && p.targetName === portal.name);
  if (target.mapId !== portal.targetMap || exits.length !== 1) throw new Error('Missing reciprocal portal');
  // Deferred clips are bundled offline but read and decoded only before their own cast.
  const resources = collectRenderResources(target.boss?.onDemand
    ? {...target, boss: {...target.boss, onDemand: null}} : target);
  for (let i = 0; i < resources.length; i += 8) {
    signal.throwIfAborted();
    await Promise.all(resources.slice(i, i + 8).map(async ({resource: r}) => {
      const found = await content.resource('adventure', r.namespace, r.key, {signal});
      if (found.contentVersion !== r.contentVersion) throw new Error('Changed scene resource ' + r.key);
    }));
  }
  signal.throwIfAborted();
  const field = bindScene(target, source.sceneEpoch + 1);
  const movement = buildArrivalMovementState(exits[0], field.footholdCollisionPlan, {mapEnvironment: field.mapEnvironment, facing});
  return {field, host: createMapHost(field, movement, priorIncoming)};
}
