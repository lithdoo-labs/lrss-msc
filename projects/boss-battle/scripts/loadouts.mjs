import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {buildPlayerAvatarSubtree} from '../../../src/presentation/components/ms-field/src/avatar-field-projection.mjs';
import {validateAvatarRenderData} from '../../../src/presentation/components/ms-avatar/src/avatar-render-data.mjs';
import {sha256, sourceRoot} from './content.mjs';
import {resourceEntry} from './skill-content.mjs';
import {compileBrawler} from './brawler.mjs';

// Keep only the standing pose and default face. There are no scene bindings in the menu.
function idleActor(avatar) {
  const {appearance, sprites, expressions} = avatar.data;
  const action = avatar.attrs.action;
  const {clip} = avatar.children.find(node => node.attrs.name === action).data;
  assert.equal(clip.playback.mode, 'loop');
  const items = {}, pages = {};
  for (const {layers} of [...clip.frames, ...expressions.default.frames]) {
    for (const {sprite} of layers) {
      const item = sprites.items[sprite];
      items[sprite] = item;
      pages[item.page] = sprites.pages[item.page];
    }
  }
  const data = validateAvatarRenderData({appearance, sprites: {pages, items}, expressions: {default: expressions.default}});
  return {action, clip, data};
}

function travelRecord(payload, namespace, key) {
  const entry = payload.content.find(e => e.kind === 'record' && e.namespace === namespace && e.key === key);
  assert.ok(entry, 'Missing Travel record ' + namespace + '/' + key);
  return JSON.parse(Buffer.from(entry.body, 'base64'));
}

function travelActor(payload, resources, player) {
  // The source free-market fixture predates Travel's final outfit overlay. Use its released plan.
  const plan = travelRecord(payload, 'struct.AdventureAvatarPlan', 'bootstrap');
  const pages = new Map(payload.content.filter(e => e.namespace === 'resource.Avatar').map(e => [e.key, e]));
  const hit = travelRecord(payload, 'struct.AdventureAvatarPlan', 'feedback.hit');
  const actor = buildPlayerAvatarSubtree(player, plan, {hit});
  // Two products can pack the same item ID into different atlases. Give Travel its own keys.
  const atlas = {...actor.data.sprites.pages};
  for (const [id, spritePage] of Object.entries(atlas)) {
    const {resource} = spritePage;
    const page = pages.get(resource.key);
    assert.ok(page, 'Missing Travel atlas ' + resource.key);
    const key = 'brawler/' + page.key;
    atlas[id] = {...spritePage, resource: {...resource, key}};
    resources.push({...page, key});
  }
  return {avatar: {...actor, data: {...actor.data, sprites: {...actor.data.sprites, pages: atlas}}},
    locomotion: plan.locomotionActions};
}

function skill(id, level, name, entry) {
  assert.ok(entry && name && Number.isInteger(level) && level > 0, 'Invalid skill ' + id);
  const bytes = Buffer.from(entry.body, 'base64');
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [32, 32]);
  return {name, level, icon: {width: 32, height: 32, resource: {
    namespace: entry.namespace, key: entry.key, contentVersion: 'sha256:' + sha256(bytes),
  }}};
}

export async function buildLoadouts(root, payload, assets, compiled, player) {
  const {resources, evidence} = assets;
  const dragonSkills = {};
  for (const [id, {rank}] of Object.entries(compiled.set.definitions)) {
    const entry = resources.find(e => e.namespace === 'resource.Skill' && e.key === 'skill/' + id + '/icon');
    dragonSkills[id] = skill(id, rank, evidence.skills[id].text.name, entry);
  }

  const {parts, transparent} = travelRecord(payload, 'struct.AdventureInitialAvatar', 'default');
  const {config} = travelRecord(payload, 'struct.AdventurePlayerSkillPlan', 'travel.v1');
  for (const [file, value] of [['initial-avatar', parts], ['skills', config]]) {
    assert.deepEqual(value, JSON.parse(await readFile(resolve(sourceRoot, 'content', file + '.json'))),
      'Rebuild World Travel before importing its ' + file);
  }
  const names = JSON.parse(await readFile(resolve(root, 'travel-icons.json')));
  const brawlerSkills = {};
  for (const [id, level] of Object.entries(config.levels)) {
    const bytes = await readFile(resolve(root, id, 'icon.png'));
    const entry = resourceEntry('resource.Skill', 'skill/' + id + '/icon', 'image/png', bytes);
    resources.push(entry);
    brawlerSkills[id] = skill(id, level, names[id], entry);
  }
  const {avatar, locomotion} = travelActor(payload, resources, player);
  const brawler = await compileBrawler(payload, resources, avatar, locomotion, (ns, key) => travelRecord(payload, ns, key));
  const preview = {
    'dragon-knight': {parts: assets.parts, actor: idleActor(compiled.avatar),
      forms: {normal: {bindings: compiled.set.buttons}}, skills: dragonSkills},
    brawler: {parts, transparent, actor: idleActor(avatar),
      forms: config.forms, skills: brawlerSkills},
  };
  return {preview, brawler};
}
