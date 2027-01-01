/** Build-time adoption of reviewed World Travel assets, never a runtime dependency. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {sourceRoot, sha256} from '../../shared/avatar-presets/content.mjs';
import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
export {sourceRoot, sha256};
export const record = (namespace, key, value) => ({databasePath: 'adventure', kind: 'record', namespace, key,
  mime: 'application/json; charset=utf-8', encoding: 'base64', body: Buffer.from(JSON.stringify(value)).toString('base64')});

export async function adoptField({original, fieldSha256, npc}) {
  const config = JSON.parse(await readFile(resolve(projectRoot, 'content/project.json')));
  assert.equal(config.initialMapId, '910000000');
  assert.equal(config.initialMapId, config.mapIds[0]);
  assert.ok(!config.mapMonsters.some(p => p.mapId === original.mapId));
  const root = structuredClone(original.root);
  assert.equal(original.mapId, config.initialMapId); assert.equal(original.mobPlan.placements.length, 0);
  assert.equal(original.npcPlan.demo, null, 'this host admits original ambient NPCs only');
  const player = root.children.find(n => n.key === original.fieldState.player.nodeKey);
  const avatar = player.children[0];
  avatar.children = avatar.children.filter(n => config.hubSourceActions.includes(n.attrs.name));
  assert.deepEqual(avatar.children.map(n => n.attrs.name), config.hubSourceActions);
  avatar.data.expressions = {default: avatar.data.expressions.default};
  const sprites = new Set();
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (typeof value.sprite === 'string') sprites.add(value.sprite);
    for (const child of Object.values(value)) visit(child);
  }
  visit(avatar.children); visit(avatar.data.expressions);
  avatar.data.sprites.items = Object.fromEntries(Object.entries(avatar.data.sprites.items).filter(([key]) => sprites.has(key)));
  const pages = new Set(Object.values(avatar.data.sprites.items).map(s => s.page));
  avatar.data.sprites.pages = Object.fromEntries(Object.entries(avatar.data.sprites.pages).filter(([key]) => pages.has(key)));
  const {sceneEpoch, planStamp, nodes, orderKeys} = npc;
  root.children.push(...nodes);
  root.data.npcSource = {planStamp, sceneEpoch};
  return {formatVersion: 1, mapId: original.mapId, sourceSha256: fieldSha256, sceneEpoch, root,
    player: original.fieldState.player, footholdCollisionPlan: original.footholdCollisionPlan,
    ropeCollisionPlan: original.ropeCollisionPlan, movementConfig: original.movementConfig, mapEnvironment: original.mapEnvironment,
    staticUnits: original.worldDepthPlan.staticUnits.map(({planKey, ...u}) => ({key: planKey, ...u})),
    npcOrderKeys: orderKeys,
  };
}

export async function adoptContent(fields, {payload: baseline, gameRoot, resources, loadouts} = {}) {
  assert.ok(Array.isArray(baseline?.content), "Boss Battle production requires the admitted WZ source payload");
  // A part shared with the source avatar may have a different atlas for this action set.
  const byKey = new Map(baseline.content.filter(e => !['resource.Avatar', 'resource.Skill', 'resource.Mob', 'resource.Effect'].includes(e.namespace))
    .map(e => [e.namespace + '/' + e.key, e]));
  for (const entry of resources) byKey.set(entry.namespace + '/' + entry.key, entry);
  const content = fields.map((field, i) => record('struct.BossBattleField', i ? 'map' + field.mapId : 'bootstrap', field));
  for (const [key, data] of Object.entries(loadouts)) content.push(record('struct.BossBattleLoadouts', key, data));
  const included = new Set();
  for (const field of [...fields, loadouts]) {
    for (const {resource: r, width, height} of collectRenderResources(field)) {
      assert.ok(['resource.Avatar', 'resource.Skill', 'resource.Map', 'resource.Mob', 'resource.Effect', 'resource.Npc', 'resource.NpcUi'].includes(r.namespace), r.namespace);
      const id = r.namespace + '/' + r.key;
      let entry = byKey.get(id);
      const warning = r.namespace === 'resource.Effect' && (
        /^mob\/\d+\/(?:attack\d+\/areaWarning|attack[13]\/effect0\/[0-4]|warning|regen|skill[1-4]|affected|effect|mob0?|tile\d+)\/\d+$/.test(r.key) ||
        /^mob\/(?:880000[012]\/attack1\/effect0\/[0-2]|880000[012]\/attack2\/effect0\/[0-4]\/[0-5]|8800005\/attack1\/effect\/[0-2]\/[0-2]|8800006\/attack2\/effect0\/[0-5]\/[0-5])$/.test(r.key) ||
        /^Summon\/(?:1\/[0-3]|5\/(?:\d|1[01]))$/.test(r.key));
      if (!entry && field !== fields[0] && (warning || ['resource.Map', 'resource.Mob', 'resource.Npc'].includes(r.namespace))) {
        assert.ok(/^[a-zA-Z0-9_.\/-]+$/u.test(r.key) && !r.key.includes('..') && !r.key.startsWith('/'));
        const bytes = await readFile(resolve(gameRoot, 'content/[FSDB]adventure/[resource]' + r.namespace.slice(9), r.key + '.png'));
        entry = {databasePath: 'adventure', kind: 'resource', namespace: r.namespace, key: r.key,
          mime: 'image/png', encoding: 'base64', body: bytes.toString('base64')};
        byKey.set(id, entry);
      }
      assert.ok(entry, 'admitted source payload is missing ' + r.namespace + '/' + r.key);
      const bytes = Buffer.from(entry.body, 'base64');
      assert.equal('sha256:' + sha256(bytes), r.contentVersion);
      // Original Avatar atlas extents describe used pixels; the PNG page may be padded.
      if (r.namespace === 'resource.Avatar') {
        assert.ok(bytes.readUInt32BE(16) >= width); assert.ok(bytes.readUInt32BE(20) >= height);
      } else {
        assert.equal(bytes.readUInt32BE(16), width); assert.equal(bytes.readUInt32BE(20), height);
      }
      if (!included.has(id)) content.push(entry);
      included.add(id);
    }
  }
  for (const entry of resources.filter(r => r.namespace === 'resource.Sound')) content.push(entry);
  return content;
}
