import {buildArrivalMovementState, playerInPortalTriggerBox} from '../../../../src/simulation/map/portal.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';
import {createMapHost} from './runtime.mjs';
import {configureEncounter} from '../game-settings/encounters.mjs';
import {equipBrawler} from './skill/loadout.mjs';
import {MARKET} from '../game-settings/settings.mjs';

export function entrance(field, movement, event) {
  if (event.action !== 'down' || event.button !== 'up' || event.repeat ||
      !movement.grounded || !movement.contact || movement.mode === 'climb') return null;
  return field.portals.find(p => playerInPortalTriggerBox(movement, p)) ?? null;
}

// RenderDomain keys cannot be consumed a second time after leaving a scene.
// Keep the player host. A morph may already have retired its original avatar.
export function bindScene(field, epoch) {
  const keys = new Map();
  const rekey = key => {
    if (key === field.player.nodeKey) return key;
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

export async function prepareTravel(content, source, portal, facing, signal, priorIncoming, settings, priorSkills) {
  const key = portal.targetMap === MARKET ? 'bootstrap' : 'map' + portal.targetMap;
  const {value} = await content.record('adventure', 'struct.BossBattleField', key, {signal});
  const exits = value.portals.filter(p => p.name === portal.targetName &&
    p.targetMap === source.mapId && p.targetName === portal.name);
  if (value.mapId !== portal.targetMap || exits.length !== 1) throw new Error('Missing reciprocal portal');
  const movement = buildArrivalMovementState(exits[0], value.footholdCollisionPlan, {mapEnvironment: value.mapEnvironment, facing});
  return prepareScene(content, source, configureEncounter(value, settings), movement, signal, priorIncoming, settings, priorSkills);
}

export async function prepareMarketChange(content, source, state, signal, settings) {
  if (source.mapId !== MARKET) throw new Error('Loadout changes require the Free Market');
  const {value} = await content.record('adventure', 'struct.BossBattleField', 'bootstrap', {signal});
  return prepareScene(content, source, value, state.movement, signal, state.incoming, settings);
}

async function verifyResources(content, data, signal) {
  const resources = collectRenderResources(data);
  for (let i = 0; i < resources.length; i += 8) {
    signal.throwIfAborted();
    await Promise.all(resources.slice(i, i + 8).map(async ({resource: r}) => {
      const found = await content.resource('adventure', r.namespace, r.key, {signal});
      if (found.contentVersion !== r.contentVersion) throw new Error('Changed scene resource ' + r.key);
    }));
  }
  signal.throwIfAborted();
}

export async function restoreMarket(content, field, settings, signal) {
  if (settings.saved.loadout === 'brawler') {
    const {value} = await content.record('adventure', 'struct.BossBattleLoadouts', 'brawler', {signal});
    await verifyResources(content, value, signal);
    field = equipBrawler(field, value);
  }
  settings.arrived(field.mapId);
  return field;
}

async function prepareScene(content, source, target, movement, signal, priorIncoming, settings, priorSkills) {
  if (settings?.loadout === 'brawler') {
    const {value} = await content.record('adventure', 'struct.BossBattleLoadouts', 'brawler', {signal});
    target = equipBrawler(target, value);
  }
  // Deferred clips are bundled offline but read and decoded only before their own cast.
  await verifyResources(content, target.boss?.onDemand
    ? {...target, boss: {...target.boss, onDemand: null}} : target, signal);
  const field = bindScene(target, source.sceneEpoch + 1);
  const host = createMapHost(field, movement, priorIncoming, priorSkills);
  host.setMovementSettings(settings);
  return {field, host};
}
