import {buildArrivalMovementState, playerInPortalTriggerBox} from '../../../../src/simulation/map/portal.mjs';
import {verifyRenderResources} from '../../../../src/presentation/rendering/verify-render-resources.mjs';
import {createMapHost, worldRanks} from './runtime.mjs';
import {createBossPlayer} from './skill/player.mjs';
import {configureEncounter} from '../game-settings/encounters.mjs';
import {equipLoadout} from './skill/loadout.mjs';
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

export async function prepareTravel(content, source, portal, facing, signal, priorIncoming, settings, priorSkills, player) {
  const guard = player?.guard();
  const key = portal.targetMap === MARKET ? 'bootstrap' : 'map' + portal.targetMap;
  const {value} = await content.record('adventure', 'struct.BossBattleField', key, {signal});
  const exits = value.portals.filter(p => p.name === portal.targetName &&
    p.targetMap === source.mapId && p.targetName === portal.name);
  if (value.mapId !== portal.targetMap || exits.length !== 1) throw new Error('Missing reciprocal portal');
  const movement = buildArrivalMovementState(exits[0], value.footholdCollisionPlan, {mapEnvironment: value.mapEnvironment, facing});
  guard?.();
  return prepareScene(content, source, configureEncounter(value, settings), movement, signal, priorIncoming, settings, priorSkills, player);
}

export async function prepareMarketChange(content, source, state, signal, settings, player) {
  if (source.mapId !== MARKET) throw new Error('Loadout changes require the Free Market');
  const guard = player?.guard();
  const {value} = await content.record('adventure', 'struct.BossBattleField', 'bootstrap', {signal});
  guard?.();
  // The field template predates live NPC updates. A loop can show the same
  // frame again, so seed visual deltas from the last committed scene.
  return prepareScene(content, {...source, root:state.root}, value, state.movement, signal, state.incoming, settings, undefined, player, state.drops);
}

export function prepareStartup(content, field, settings, signal, player) {
  return prepareScene(content, null, field, null, signal, null, settings, undefined, player);
}

// Keep the live market's scenery, NPC and player host keys. Only the new
// outfit's replaceable branches need fresh keys inside the existing scene.
function marketOutfit(source, target) {
  const outfitSerial = (source.outfitSerial ?? 0) + 1;
  const outfitKey = ':o' + outfitSerial;
  const player = target.root.children.find(n => n.key === target.player.nodeKey);
  const effects = target.root.children.filter(n => n.key.startsWith('use:'))
    .map(n => ({...n, key:n.key + ':e' + source.sceneEpoch + outfitKey}));
  // The first host publication projects the live drop state with the new outfit's ranks.
  const children = source.root.children.filter(n => !n.key.startsWith('use:') && !n.key.startsWith('drop:e'))
    .map(n => n.key === player.key ? player : n);
  const drops = source.skillSet.blasts ? {...source.drops,blasts:source.skillSet.blasts,
    blastSound:source.skillSet.sounds.hit4211006} : source.drops;
  return {...source, drops, outfitSerial, outfitKey, equipment:target.equipment, skillSet:target.skillSet,
    locomotionActions:target.locomotionActions, root:{...source.root, children:[...children, ...effects]}};
}

async function prepareScene(content, source, target, movement, signal, priorIncoming, settings, priorSkills, player, marketDrops) {
  const guard = player?.guard();
  if (settings?.loadout && settings.loadout !== 'dragon-knight') {
    const {value} = await content.record('adventure', 'struct.BossBattleLoadouts', settings.loadout, {signal});
    target = equipLoadout(target, value);
  }
  // Player assets go through the loadout adapter. The core's deferred clips stay on demand.
  const sameMarket = source?.mapId === MARKET && target.mapId === MARKET;
  if (source && !sameMarket) {
    const map = preflightField(target);
    await verifyRenderResources(map, (r, options) => content.resource('adventure', r.namespace, r.key, options), {signal});
  }
  guard?.();
  const owner = player ?? createBossPlayer(content);
  try {
    const scene = sameMarket ? marketOutfit(source, target) : source ? bindScene(target, source.sceneEpoch + 1) : target;
    const start = movement ?? owner.handler.createMovement({...scene.player, platform: scene.player.zM,
      mapEnvironment: scene.mapEnvironment, segments: scene.footholdCollisionPlan.segments});
    const ranks = worldRanks(scene, start);
    const children = scene.root.children.map(n => ranks[n.key] && n.attrs['stack-rank'] !== ranks[n.key]
      ? {...n, attrs: {...n.attrs, 'stack-rank': ranks[n.key]}} : n);
    const prepared = await owner.prepare(scene, start, settings, children, signal);
    guard?.();
    const field = {...scene, root: prepared.fieldRoot};
    const sameSkills = source?.skillSet?.id === field.skillSet.id && source.skillSet.revision === field.skillSet.revision;
    const host = createMapHost(field, start, priorIncoming, sameSkills ? priorSkills : undefined,
      {...prepared, guard, sameMarket, marketDrops, owned: !player});
    return {field, host};
  } catch (error) {
    if (!player) owner.close();
    throw error;
  }
}

export function preflightField(target) {
  const children = target.root.children.filter(n => n.key !== target.player.nodeKey && n.tag !== 'ms-effect');
  return {...target,skillSet:null,root:{...target.root,children},
    boss:target.boss && {...target.boss,onDemand:null}};
}
