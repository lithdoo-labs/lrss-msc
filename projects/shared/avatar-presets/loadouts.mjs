import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {buildPlayerAvatarSubtree} from '../../../src/presentation/components/ms-field/src/avatar-field-projection.mjs';
import {idleActor, skill} from './preview.mjs';
import {equipmentReference, sourceRoot} from './content.mjs';
import {buildSkillContent, resourceEntry} from './skill-content.mjs';
import {extractSkills, verifySkills} from './skill-input.mjs';
import {compileSkills} from './skill-plan.mjs';
import {buildArcher} from './archer.mjs';
import {buildMarksman} from './marksman.mjs';
import {buildChiefBandit, buildNightLord} from './chief-bandit.mjs';
import {buildMages} from './mages.mjs';
import {buildDawnWarrior} from './dawn-warrior.mjs';
import {buildPaladin} from './paladin.mjs';
import {buildHero} from './hero.mjs';
import {compileBrawler} from './brawler.mjs';
import {buildCaptain} from './captain.mjs';
import {buildStriker} from './striker.mjs';

function travelRecord(payload, namespace, key) {
  const entry = payload.content.find(e => e.kind === 'record' && e.namespace === namespace && e.key === key);
  assert.ok(entry, 'Missing Travel record ' + namespace + '/' + key);
  return JSON.parse(Buffer.from(entry.body, 'base64'));
}

// Shared attacks can use the same icon and voice in different presets. Never
// replace a matching key with another weapon's image or a different sound.
function addDistinct(resources, installed, incoming) {
  const shared = new Map(installed.map(r => [r.namespace + '/' + r.key, r]));
  for (const entry of incoming) {
    const existing = shared.get(entry.namespace + '/' + entry.key);
    if (existing) assert.equal(entry.body, existing.body, 'Conflicting preset resource ' + entry.key);
    else resources.push(entry);
  }
}

function travelActor(payload, resources, player, native) {
  // The source free-market fixture predates Travel's final outfit overlay. Use its released plan.
  const plan = travelRecord(payload, 'struct.AdventureAvatarPlan', 'bootstrap');
  const pages = new Map(payload.content.filter(e => e.namespace === 'resource.Avatar').map(e => [e.key, e]));
  const hit = travelRecord(payload, 'struct.AdventureAvatarPlan', 'feedback.hit');
  const actor = buildPlayerAvatarSubtree(player, plan, {hit});
  // Imported outfits can pack the same item ID into different atlases.
  const atlas = {...actor.data.sprites.pages};
  for (const [id, spritePage] of Object.entries(atlas)) {
    const {resource} = spritePage;
    const page = pages.get(resource.key);
    assert.ok(page, 'Missing Travel atlas ' + resource.key);
    const key = native ? page.key : 'brawler/' + page.key;
    atlas[id] = {...spritePage, resource: {...resource, key}};
    resources.push({...page, key});
  }
  return {avatar: {...actor, data: {...actor.data, sprites: {...actor.data.sprites, pages: atlas}}},
    locomotion: plan.locomotionActions};
}

// The native outfit retains its original page keys. Only the imported outfit
// needs a prefix, including pages shared by items with different action sets.
export async function buildDragonPreset({root, parserRoot, player, rank, native, wzRoot}) {
  assert.ok(['dragon-knight', 'brawler'].includes(native));
  const evidence = extractSkills(parserRoot, root, wzRoot);
  await verifySkills(evidence);
  const assets = await buildSkillContent(root, evidence, player);
  const {resources} = assets;
  const compiled = compileSkills(assets, rank);
  if (native === 'brawler') {
    for (const page of Object.values(compiled.avatar.data.sprites.pages)) {
      page.resource.key = 'dragon-knight/' + page.resource.key;
    }
    for (const entry of resources) {
      if (entry.namespace === 'resource.Avatar') entry.key = 'dragon-knight/' + entry.key;
    }
  }
  const locomotionActions = {...assets.locomotion, sit: 'sit'};
  const dragon = {...compiled, locomotionActions,
    equipment: equipmentReference(compiled.set.id, compiled.avatar, locomotionActions)};
  const dragonSkills = {};
  for (const [id, {rank}] of Object.entries(compiled.set.definitions)) {
    const entry = resources.find(e => e.namespace === 'resource.Skill' && e.key === 'skill/' + id + '/icon');
    dragonSkills[id] = skill(id, rank, evidence.skills[id].text.name, entry);
  }

  const preview = {parts: assets.parts, actor: idleActor(dragon), equipment: dragon.equipment,
    skillSet: {id: compiled.set.id, revision: compiled.set.revision},
    forms: {normal: {bindings: compiled.set.buttons}}, skills: dragonSkills};
  return {dragon, preview, resources, hashes: {...assets.hashes, ...evidence.archives}, parts: assets.parts};
}

export async function buildAvatarPresets({root, parserRoot, payload, player, rank, native, wzRoot}) {
  const options = {root, parserRoot, player, wzRoot};
  const {dragon, preview: dragonPreview, resources, hashes, parts: dragonParts} =
    await buildDragonPreset({...options, rank, native});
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
  const {avatar, locomotion} = travelActor(payload, resources, player, native === 'brawler');
  const brawler = await compileBrawler(payload, resources, avatar, locomotion, (ns, key) => travelRecord(payload, ns, key));
  const mages = await buildMages(options);
  const archer = await buildArcher(options);
  resources.push(...archer.resources);
  const marksman = await buildMarksman({...options, packSheets:native === 'brawler'});
  resources.push(...marksman.resources);
  const dawn = await buildDawnWarrior(options);
  resources.push(...dawn.resources);
  const paladin = await buildPaladin(options);
  resources.push(...paladin.resources);
  const assembleStriker = await buildStriker(options,paladin.preset.set.chargeBar);
  const striker = assembleStriker(avatar,brawler.locomotionActions,parts,transparent);
  addDistinct(resources,resources,striker.resources);
  const hero = await buildHero(options);
  addDistinct(resources, paladin.resources, hero.resources);
  const bandit = await buildChiefBandit(options);
  resources.push(...bandit.resources);
  const lord = await buildNightLord(options);
  addDistinct(resources, bandit.resources, lord.resources);
  resources.push(...mages.resources);
  const captain = await buildCaptain(options);
  addDistinct(resources, marksman.resources, captain.resources);
  const presets = {'dragon-knight': dragon, brawler, striker:striker.preset, ...mages.presets,
    archer:archer.preset, marksman:marksman.preset,
    'night-lord':lord.preset, 'chief-bandit':bandit.preset, captain:captain.preset,
    'dawn-warrior':dawn.preset, paladin:paladin.preset, hero:hero.preset};
  const preview = {
    'dragon-knight': dragonPreview,
    brawler: {parts, transparent, actor: idleActor(brawler), forms: config.forms, skills: brawlerSkills},
    striker:striker.preview,
    ...mages.preview, archer:archer.preview, marksman:marksman.preview,
    'night-lord':lord.preview, 'chief-bandit':bandit.preview, captain:captain.preview,
    'dawn-warrior':dawn.preview, paladin:paladin.preview, hero:hero.preview,
  };
  for (const [id, {equipment, set}] of Object.entries(presets)) {
    const item = preview[id];
    item.equipment = equipment;
    item.skillSet = {id: set.id, revision: set.revision};
    assert.deepEqual(item.summonBindings, set.summonBindings);
    if (set.summonBindings) {
      assert.equal(set.summonBindings.summonId,set.buttons.north);
      assert.ok(set.definitions[set.buttons.north].summon);
      for (const button of ['leftBumper','rightBumper']) assert.ok(item.skills[set.summonBindings[button]]);
    }
    for (const [form, {bindings}] of Object.entries(item.forms)) {
      assert.deepEqual(bindings, form==='energy' ? set.energy.bindings : set.forms?.[form]?.bindings ?? set.buttons);
      for (const [button, binding] of Object.entries(bindings)) {
        const skillId = binding === 'inherit' ? set.buttons[button] : binding;
        if (skillId && skillId !== 'cancel') assert.ok(item.skills[skillId], 'Missing preview ' + skillId);
      }
    }
    for (const attack of Object.values(set.definitions)) assert.equal(item.skills[attack.id].level, attack.rank);
  }
  return {presets, preview, resources, hashes, parts: dragonParts};
}
