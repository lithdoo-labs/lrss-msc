import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {projectRoot, sha256} from './content.mjs';
import {pianusPlan} from './pianus.mjs';
import {planEncounters} from './encounters.mjs';
import {worldRanks} from '../systems/boss-map/runtime.mjs';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {buildFieldProjection} from '../../../src/presentation/components/ms-field/src/field-project.mjs';
import {readReactorTemplate} from '../../../src/content/map/reactor.mjs';
import {reactorDrawable} from '../../../src/presentation/projection/map-adapter/reactor.mjs';
import {avatarSortKey} from '../../../src/content/map/depth.mjs';
import {playerWorldOrderKey} from '../../../src/content/map/world-order.mjs';
import {UNCONTACTED_LAYER} from '../../../src/simulation/movement/movement-sim.mjs';
import {buildFootholdCollisionPlan} from '../../world-travel/systems/adventure-map/content-build/foothold-collision-plan-build.mjs';
import {buildRopeCollisionPlan} from '../../world-travel/systems/adventure-map/content-build/rope-collision-plan-build.mjs';
import {readMapEnvironment} from '../../world-travel/scripts/pwa/read-adventure-field-plan.mjs';
import {buildNpc} from '../../world-travel/scripts/m9/build-corridor.mjs';
import {initialDisplay} from '../../world-travel/scripts/source-build/product-input.mjs';
import {catalogSource} from '../../../src/presentation/components/ms-npc/scripts/catalog-source.mjs';

const json = async path => JSON.parse(await readFile(path, 'utf8'));
const catalogPath = new URL('../../../src/presentation/components/ms-npc/src/boss-permissions.mjs', import.meta.url);

function portal(entries, name, targetMap, targetName) {
  const matches = entries.filter(p => p.name === name);
  assert.equal(matches.length, 1, 'missing or ambiguous portal ' + name);
  const {x, y, sourceOrder} = matches[0];
  return {name, x, y, sourceOrder, targetMap, targetName};
}

export async function buildMaps(gameRoot, hub, original, writeCatalog = false, validatePianus = false) {
  const config = await json(resolve(projectRoot, 'content/project.json'));
  const routes = await json(resolve(projectRoot, 'content/routes.json'));
  assert.deepEqual(routes.map(r => r.hubPortal), ['in01', 'in02', 'in03', 'in04']);
  assert.deepEqual([hub.mapId, ...routes.map(r => r.mapId)], config.mapIds);
  assert.equal(new Set(config.mapIds).size, 5);
  assert.ok(config.mapIds.every(id => /^\d{9}$/u.test(id)));
  const source = await json(resolve(gameRoot, 'source.json'));
  const encounters = planEncounters(config.mapMonsters,source.maps);
  if (!validatePianus) {
    const cave=pianusPlan('both',source.maps);
    assert.ok(!encounters.has(cave.placement.mapId));
    encounters.set(cave.placement.mapId,cave);
  }
  const variants = validatePianus ? ['right','left'].map(side=>pianusPlan(side,source.maps)) : [];
  const actors = await json(resolve(gameRoot, 'npc.json'));
  hub = {...hub, portals: []};
  const fields = [hub], plans = {}, templates = {};
  for (const {mapId, hubPortal, portal: name, portalLayer} of routes) {
    const {reactor, exit} = source.maps[mapId];
    const reactors = [];
    if (reactor) {
      const t = readReactorTemplate(reactor);
      const idleCount = t.graph[0].transitions[0]?.sequence[0].frame ?? t.sprites.length;
      assert.ok(idleCount===1 || t.sprites.slice(0,idleCount).every(f=>Number.isSafeInteger(f.delay) && f.delay>0));
      reactors.push(reactorDrawable(t, t.instances[0], {sortKey: avatarSortKey(5, 0) - 1, sourceOrder: 0, state: 0}));
    }
    const {mapEnvironment} = await readMapEnvironment(gameRoot, mapId);
    const encounter = encounters.get(mapId);
    const projection = await buildFieldProjection({mapId, gameRoot, reactors, viewport: {width: 1000, height: 700},
      portalLayers: portalLayer === undefined ? undefined : new Map([[name, portalLayer]]),
      player: {worldX: exit.x, worldY: exit.y - 10},
      worldInsertionKeys: [...(encounter?.insertionKeys ?? []),
        ...variants.filter(v=>v.placement.mapId===mapId).flatMap(v=>v.insertionKeys),
        playerWorldOrderKey({layer: portalLayer ?? UNCONTACTED_LAYER, zM: 0, controllerFlag: true})]});
    const {map, fieldState: {player}} = projection;
    assert.ok(map.closure.ok, 'incomplete map ' + mapId);
    assert.equal(mapEnvironment.swim, 0);
    const root = structuredClone(projection.root);
    const avatar = hub.root.children.find(n => n.key === hub.player.nodeKey);
    root.children.find(n => n.key === player.nodeKey).children = structuredClone(avatar.children);
    const footholdCollisionPlan = buildFootholdCollisionPlan(map.scene.footholds, mapId);
    const ropeCollisionPlan = buildRopeCollisionPlan(mapId, map.scene.ropes, map.scene.groupStatus.rope,
      {groupFileKey: 'map.' + mapId + '.jsonl', contentVersion: map.facts.groups.rope?.contentVersion ?? null});
    const doors = map.scene.portals.map(p => ({...p, name: p.pn}));
    const back = portal(doors, name, hub.mapId, hubPortal);
    assert.deepEqual([back.x,back.y], [exit.x,exit.y]);
    hub.portals.push(portal(original.portalLogicalIndex.entries, hubPortal, mapId, name));
    const field = {formatVersion: 1, mapId, sceneEpoch: 1, root, player, footholdCollisionPlan, ropeCollisionPlan,
      ...(portalLayer !== undefined && {arrivalLayer: portalLayer}),
      mapEnvironment, locomotionActions: hub.locomotionActions, movementConfig: hub.movementConfig, portals: [back], npcOrderKeys: [],
      staticUnits: map.paintUnits.map(({stableId: key, firstOrderKey, lastOrderKey}) => ({key, firstOrderKey, lastOrderKey}))};
    if (actors[mapId].placements.length) {
      const p = buildNpc(field, {mapId, ...actors[mapId]}, original.npcPlan, new Map(), 'boss-battle-bb1');
      if (!writeCatalog) {
        const npc = initialDisplay(p);
        root.children.push(...npc.nodes);
        root.data.npcSource = {planStamp: npc.planStamp, sceneEpoch: npc.sceneEpoch};
        field.npcOrderKeys = npc.orderKeys;
      }
      for (const {templateId, bodyClip, namePlan, screenPlan} of p.templates) templates[templateId] = {bodyClip, namePlan, screenPlan};
      plans[p.compatibilityStamp] = {mapId, policyStamp: p.policyStamp, templates: p.templates.map(t => t.templateId),
        demo: null, resources: p.resourceManifest, placements: p.placements.filter(x => !x.hidden).length};
    }
    field.sourceSha256 = sha256(JSON.stringify({input: source.maps[mapId], projection: projection.hash, actors: actors[mapId]}));
    const ranks = worldRanks(field, {...player, platform: player.zM});
    root.children = root.children.map(node => ({...node, attrs: {...node.attrs, 'stack-rank': ranks[node.key]}}));
    const checked = validateFieldTree(root);
    assert.ok(checked.ok, mapId + ': ' + checked.detail);
    fields.push(field);
  }
  const catalog = catalogSource({plans, templates}).replace(/^.*?\n/u, '/* Generated by Boss Battle scripts/maps.mjs */\n');
  if (writeCatalog) await writeFile(catalogPath, catalog);
  assert.ok(await readFile(catalogPath, 'utf8') === catalog, 'Boss Battle NPC catalog drift');
  return {fields, encounters, source, variants};
}
