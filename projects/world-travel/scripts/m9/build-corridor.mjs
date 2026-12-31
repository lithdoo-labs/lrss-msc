/** Assemble the source-derived Helios and Eos corridors, preserving floor 2's reviewed actors. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readReactorTemplate } from '../../../../src/content/map/reactor.mjs';
import { validateFieldTree } from '../../../../src/presentation/components/ms-field/src/validate.mjs';
import { ordinaryMaps } from '../m10/scope.mjs';
import { deepMobs } from '../m10/deep-mobs.mjs';
import { factoryMobs } from '../m10/factory-mobs.mjs';
import { prairieMobs } from '../m10/prairie-mobs.mjs';
import { gateDrawables, hangarDrawables, staticDrawables } from '../m10/hangar.mjs';
import { westernMobs } from './derive-western-mobs.mjs';
import { easternMobs } from './derive-eastern-mobs.mjs';
import { projectionHash as hash } from '../../../../src/content/identity/hash.mjs';
import { buildCanonicalAdventureFieldPlanContent } from '../pwa/read-adventure-field-plan.mjs';
import { prepareSkillMap } from '../../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {
  npcClipBounds,
  npcResourceId,
  validateNpcMapPlan,
} from '../../systems/adventure-map/npc/npc-plan.mjs';
import { upgradeNpcField } from '../m87/derive-content.mjs';

export function buildNpc(field, source, reference, oldTemplates, policy = 'm9-east-v1') {
  const clip = (frames) => ({
    frames,
    durationMs: frames.reduce((s, f) => s + f.delayMs, 0),
    bounds: npcClipBounds(frames),
  });

  const visible = new Set(source.placements.filter(p=>p.fields.hide!==1).map(p=>p.fields.id));
  const templates = source.templates.filter(t=>visible.has(t.templateId)).map((t) => {
    if (oldTemplates.has(t.templateId)) return oldTemplates.get(t.templateId);
    const frames = t.stand.map(({ rgbaSha256, ...f }) => ({
      ...f,
      delayMs: f.sourceDelay === null ? 180 : Number(f.sourceDelay),
      delayProvenance:
        f.sourceDelay === null
          ? 'PRODUCT-DECISION:180'
          : typeof f.sourceDelay === 'string'
            ? 'SOURCE_DECIMAL_STRING'
            : 'SOURCE_INTEGER',
    }));
    const info = t.info ?? {},
      screen = info.MapleTV
        ? {
            ...reference.templates.find((t) => t.screenPlan).screenPlan,
            mediaOffset: [Number(info.MapleTVadX), Number(info.MapleTVadY) + 180],
            bannerOffset: [Number(info.MapleTVmsgX), Number(info.MapleTVmsgY) + 90],
          }
        : null;
    return {
      templateId: t.templateId,
      sourceStamp: hash(t),
      bodyClip: clip(frames),
      namePlan: {
        sourceName: t.name?.name || null,
        sourceFunc: t.name?.func || null,
        hideName: info.hideName === 1,
        fontPolicy: 'm87-local-cjk-v1',
        sizePx: 12,
        color: '#ffff00',
        backgroundAlpha: 160,
        maxCanvas: { width: 512, height: 64 },
      },
      screenPlan: screen,
      floatPolicy: info.float ? 'NO_PROCEDURAL_FLOAT' : 'GIVEN_FLOOR',
    };
  });
  const placements = source.placements.map((p) => {
    const f = p.fields,
      fh = field.footholdCollisionPlan.segments.find((s) => s.id === f.fh);
    assert.ok(fh && fh.x2 > fh.x1);
    const x = Math.max(fh.x1, Math.min(fh.x2, f.x));
    return {
      placementId: `npc:${source.mapId}:life:${p.sourceIndex}`,
      templateId: f.id,
      sourceIndex: p.sourceIndex,
      sourceOrder: p.sourceOrder,
      hidden: f.hide === 1,
      hiddenReason: f.hide === 1 ? 'SOURCE_HIDE_1' : null,
      worldX: Math.trunc(x) || 0,
      worldY: Math.trunc(fh.y1 + ((x - fh.x1) * (fh.y2 - fh.y1)) / (fh.x2 - fh.x1)) || 0,
      layer: fh.layer,
      platform: fh.platform,
      flipX: f.f === 1,
      sourcePath: `Map.wz:Map/Map${source.mapId[0]}/${source.mapId}.img/life/${p.sourceIndex}`,
    };
  });
  const frames = templates.flatMap((t) => [
    ...t.bodyClip.frames,
    ...Object.values(reference.markerClips).flatMap((c) => c.frames),
    ...(t.screenPlan ? [...t.screenPlan.media.frames, t.screenPlan.banner] : []),
  ]);
  const manifest = [
    ...new Map(
      frames.map((f) => [npcResourceId(f.resource), { ...f.resource, width: f.width, height: f.height }]),
    ).values(),
  ].sort((a, b) => (npcResourceId(a) < npcResourceId(b) ? -1 : 1));
  const npc = {
    formatVersion: 1,
    mapId: source.mapId,
    policyId: reference.policyId,
    policyStamp: reference.policyStamp,
    sourceStamp: hash(source),
    adoptionStamp: hash({ source, policy }),
    displayConfigStamp: reference.displayConfigStamp,
    source: {
      mapVersion: field.mapEnvironment.source.contentVersion,
      footholdHash: field.footholdCollisionPlan.hash,
      placementVersion: hash(source.placements),
    },
    placements,
    templates,
    markerClips: templates.length ? reference.markerClips : null,
    resourceManifest: manifest,
    demo: null,
  };
  npc.compatibilityStamp = hash(npc);
  validateNpcMapPlan(npc);
  return npc;
}

// JS remainder yields -0 for negative multiples of the tile width/height.
// Use the JSON wire value in generated plans so strict source replay also
// compares equal before serialization. Preserve nonzero signed offsets.
export function normalizeBackdropOrigins(field) {
  let changed=false;
  const children=field.root.children.map(node=>{
    if (node.tag!=='ms-map-back' || !node.data?.layout) return node;
    const layout=node.data.layout;
    const axes=['tileOriginX','tileOriginY'].filter(key=>Object.is(layout[key],-0));
    if (!axes.length) return node;
    changed=true;
    const next={...layout};
    for(const key of axes) next[key]=0;
    return {...node,data:{...node.data,layout:next}};
  });
  return changed ? {...field,root:{...field.root,children}} : field;
}

export async function buildCorridor(gameRoot, fields, m10 = 0) {
  const extra = ordinaryMaps(Math.min(1, m10));
  const read = async (file) => JSON.parse(await readFile(join(gameRoot, file)));
  const dir = 'content/[FSDB]adventure/';
  const heliosTemplate = readReactorTemplate(await read(dir + '[struct]map.Reactor/reactor.2208004.json'));
  const actors = await read('npc.json');
  const { maps: west, catalog } = await westernMobs(gameRoot, fields);
  const prairie = m10 >= 2 ? await prairieMobs(gameRoot, fields) : {maps:new Map(), reactors:{}};
  const factory = m10 >= 3 ? await factoryMobs(gameRoot, fields) : {maps:new Map(), reactors:{}};
  const deep = m10 >= 4 ? await deepMobs(gameRoot, fields) : {maps:new Map(), reactors:{}};
  const mobs = new Map([...(await easternMobs(gameRoot, fields, extra)), ...west, ...prairie.maps, ...factory.maps, ...deep.maps]);
  const publishedMapIds = [...new Set([...fields.map((f) => f.mapId), ...mobs.keys()])];
  const prior = fields.find((f) => f.mapId === '222020100');
  const reference = fields.find((f) => f.mapId === '222000000').npcPlan;
  const oldTemplates = new Map(fields.flatMap((f) => f.npcPlan.templates.map((t) => [t.templateId, t])));
  const added = [];
  for (const mapId of [prior.mapId, ...mobs.keys()]) {
    const previous = mapId === prior.mapId ? prior : null;
    const mobPlan = await prepareSkillMap(previous?.mobPlan ?? mobs.get(mapId));
    const { plan } = await buildCanonicalAdventureFieldPlanContent({
      gameRoot,
      repoRoot: gameRoot,
      mapId,
      viewport: { width: 1000, height: 700 },
      fieldState: previous?.fieldState,
      mobPlan,
      staticReactors: mapId === '221000200'
        ? hangarDrawables(readReactorTemplate(await read(dir + '[struct]map.Reactor/reactor.2212004.json')),
          mobPlan.footholdCollisionPlan.segments)
        : deep.reactors[mapId] ? gateDrawables(deep.reactors[mapId].map(r=>readReactorTemplate(r)), mobPlan.footholdCollisionPlan.segments)
        : factory.reactors[mapId] ? factory.reactors[mapId].flatMap((record, index) =>
          staticDrawables(readReactorTemplate(record), mobPlan.footholdCollisionPlan.segments, mapId, index))
        : prairie.reactors[mapId] ? staticDrawables(readReactorTemplate(prairie.reactors[mapId]),
          mobPlan.footholdCollisionPlan.segments, mapId) : undefined,
      heliosTemplate,
      publishedMapIds,
    });
    const npc =
      previous?.npcPlan ??
      buildNpc(
        plan,
        { mapId, ...actors[mapId] },
        reference,
        oldTemplates,
        deep.maps.has(mapId) ? 'm10-deep-v1' : factory.maps.has(mapId) ? 'm10-factory-v1' : prairie.maps.has(mapId) ? 'm10-prairie-v1' : extra.includes(mapId) ? 'm10-town-v1' : west.has(mapId) ? 'm9-west-v1' : 'm9-east-v1',
      );
    const field = normalizeBackdropOrigins(upgradeNpcField(plan, npc).field);
    assert.ok(validateFieldTree(field.root).ok, mapId);
    if (previous) {
      assert.deepEqual(field.mobPlan, previous.mobPlan);
      assert.deepEqual(field.npcPlan, previous.npcPlan);
    }
    added.push(field);
  }
  return { fields: added, catalog, prairieCatalog: prairie.catalog, factoryCatalog: factory.catalog, deepCatalog: deep.catalog };
}
