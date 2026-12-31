import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {idleActor, skill} from '../../../shared/avatar-presets/preview.mjs';
import {equipmentReference, sha256} from '../../../shared/avatar-presets/content.mjs';
import {bundleExecutableSource, assertExecutableGraph} from '../pwa/build-installation-bundle.mjs';
import {settings} from '../../systems/game-settings/settings.mjs';
import {worldMapNamespace, verifyWorldMapContent} from './world-map-content.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';

const key = 'game-settings';
const logicalModule = 'subsystems/game-settings.mjs';
const baseModule = 'subsystems/base.mjs';
const script = 'game-settings/game-settings.browser.js';
const read = e => JSON.parse(Buffer.from(e.body, 'base64'));
const version = bytes => 'sha256:' + sha256(bytes);

async function compile(root) {
  const baseSource = await bundleExecutableSource(root, resolve(root, 'systems/base/subsystem.mjs'), baseModule);
  const dir = resolve(root, 'systems/game-settings');
  const source = await bundleExecutableSource(root, resolve(dir, 'subsystem.mjs'), logicalModule);
  const browser = await build({absWorkingDir: root, entryPoints: [resolve(dir, 'game-settings.browser.mjs')],
    platform: 'browser', format: 'iife', target: 'chrome140', bundle: true, minify: true, write: false});
  return {baseSource, source, body: Buffer.from(browser.outputFiles[0].contents).toString('base64')};
}

// Only the full hub owns a dressed brawler and form skills. Leave historical
// fixture manifests and hosts without the settings launch parameter unchanged.
export async function installTravelSettings(payload, root, hub, {icons, dragon, mages, bandit, lord, archer, marksman, captain, dawn, paladin, hero, drops, assembleStriker}, record, worldMap) {
  assert.equal(worldMap.plan.version, 2, 'World Travel requires destination data');
  const game = JSON.parse(payload.gameEntryText), launch = JSON.parse(payload.launchManifestText);
  game.initial.input = {...game.initial.input, settings: true};
  game.subsystems.push({key});
  launch.subsystems.push({key, module: logicalModule});
  payload.gameEntryText = JSON.stringify(game);
  payload.launchManifestText = JSON.stringify(launch);
  // The inherited two-subsystem package can predate the Base routing loop.
  const {baseSource, source, body} = await compile(root);
  const base = payload.executables.find(e => e.logicalModule === baseModule);
  Object.assign(base, {source: baseSource, contentVersion: version(baseSource)});
  payload.executables.push({logicalModule, mime: 'text/javascript', source, contentVersion: version(source)});
  assertExecutableGraph(payload.executables);
  payload.presentation.scripts.push({databasePath: 'adventure', namespace: 'Presentation', key: script});
  const index = new Map(payload.content.map(e => [e.namespace + '/' + e.key, e]));
  const add = entry => {
    const id = entry.namespace + '/' + entry.key;
    assert.ok(!index.has(id), 'Duplicate settings entry ' + id);
    index.set(id, entry);
    payload.content.push(entry);
  };
  add({databasePath: 'adventure', kind: 'resource', namespace: 'resource.Presentation', key: script,
    mime: 'text/javascript; charset=utf-8', encoding: 'base64', body});
  const avatar = hub.root.children.find(n => n.key === hub.fieldState.player.nodeKey).children.find(n => n.tag === 'ms-avatar');
  const {locomotionActions} = read(index.get('struct.AdventureAvatarPlan/bootstrap'));
  const {config} = read(index.get('struct.AdventurePlayerSkillPlan/travel.v1'));
  const skills = {};
  for (const {id, name, bytes} of icons) {
    const entry = {databasePath: 'adventure', kind: 'resource', namespace: 'resource.Skill',
      key: 'skill/' + id + '/icon', mime: 'image/png', encoding: 'base64', body: bytes.toString('base64')};
    add(entry);
    skills[id] = skill(id, config.levels[id], name, entry);
  }
  assert.deepEqual(Object.keys(skills).sort(), Object.keys(config.levels).sort());
  const actor = idleActor({avatar, locomotionActions});
  const {parts,transparent} = read(index.get('struct.AdventureInitialAvatar/default'));
  const striker = assembleStriker(avatar,{...locomotionActions,sit:'sit'},parts,transparent);
  const preview = {brawler: {actor, equipment: equipmentReference('brawler', avatar, {...locomotionActions, sit:'sit'}), forms: config.forms, skills},
    striker:striker.preview,
    'dragon-knight':dragon.preview, 'chief-bandit':bandit.preview, 'night-lord':lord.preview, ...mages.preview, archer:archer.preview, marksman:marksman.preview, captain:captain.preview,
    'dawn-warrior':dawn.preview, paladin:paladin.preview, hero:hero.preview};
  const presets = {'dragon-knight':dragon.dragon, striker:striker.preset, 'chief-bandit':bandit.preset, 'night-lord':lord.preset,
    ...mages.presets, archer:archer.preset, marksman:marksman.preset, captain:captain.preset, 'dawn-warrior':dawn.preset, paladin:paladin.preset, hero:hero.preset};
  add(record(settings.namespace, 'preview', preview));
  add(record(worldMapNamespace, 'default', worldMap.plan));
  for (const image of worldMap.resources) add(image);
  for (const [id,preset] of Object.entries(presets)) add(record(settings.namespace, id, preset));
  const assets = new Map([...dragon.resources, ...bandit.resources, ...lord.resources, ...mages.resources, ...striker.resources,
    ...archer.resources, ...marksman.resources, ...captain.resources, ...dawn.resources, ...paladin.resources, ...hero.resources].map(e => [e.namespace + '/' + e.key, e]));
  for (const {resource} of collectRenderResources([presets, preview])) {
    const id = resource.namespace + '/' + resource.key;
    if (!index.has(id)) add(assets.get(id));
    assert.equal(version(Buffer.from(index.get(id).body, 'base64')), resource.contentVersion);
  }
  const catalog = index.get('struct.AdventureAudioPlan/default');
  const audio = catalog && read(catalog);
  add(record('struct.AdventureDropPlan', 'default', {clips:drops.clips}));
  for (const entry of drops.resources) if (entry.mime === 'image/png') add(entry);
  if (audio && Object.keys(audio.skills).length) {
    audio.drops = {};
    for (const [name, ref] of Object.entries(drops.sounds)) {
      const hash = ref.contentVersion.slice(7);
      if (!audio.resources[hash]) {
        add(drops.resources.find(e=>e.key===ref.key));
        audio.resources[hash] = ref;
      }
      audio.drops[name] = hash;
    }
    for (const [id, ref] of Object.entries(Object.assign({}, ...Object.values(presets).map(p => p.set.sounds)))) {
      const hash = ref.contentVersion.slice(7);
      if (!audio.resources[hash]) {
        add(assets.get(ref.namespace + '/' + ref.key));
        audio.resources[hash] = ref;
      }
      audio.skills[id] = hash;
    }
    // The audio builder reuses its entries for the reproducibility pass.
    // Replace only this installation's catalog, keeping the source cache pristine.
    payload.content[payload.content.indexOf(catalog)] = record(catalog.namespace, catalog.key, audio);
  }
  payload.content.sort((a,b) => a.namespace < b.namespace ? -1 : a.namespace > b.namespace ? 1 :
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

export async function verifyTravelSettings(payload, root, worldMapSource) {
  const worldMap = verifyWorldMapContent(payload.content, worldMapSource);
  const game = JSON.parse(payload.gameEntryText), launch = JSON.parse(payload.launchManifestText);
  assert.equal(game.initial.input.settings, true);
  assert.deepEqual(game.subsystems.filter(s => s.key === key), [{key}]);
  assert.deepEqual(launch.subsystems.filter(s => s.key === key), [{key, module: logicalModule}]);
  const {baseSource, source, body} = await compile(root);
  assert.equal(payload.executables.find(e => e.logicalModule === baseModule).source, baseSource);
  assert.equal(payload.executables.find(e => e.logicalModule === logicalModule).source, source);
  const browser = Buffer.from(body, 'base64').toString('utf8');
  for (const tag of [settings.tag, 'wt-basic-menu', 'wt-map-router']) {
    assert.ok(source.includes(tag) && browser.includes(tag), 'Missing settings page or component ' + tag);
  }
  assert.match(browser, /customElements\.define\("wt-world-map",/, 'Missing world map component');
  assert.equal(payload.presentation.scripts.filter(s => s.key === script).length, 1);
  const index = new Map(payload.content.map(e => [e.namespace + '/' + e.key, e]));
  assert.equal(index.get('resource.Presentation/' + script).body, body);
  const preview = read(index.get(settings.namespace + '/preview'));
  assert.deepEqual(Object.keys(preview).sort(), ['archer', 'bishop', 'blaze-wizard', 'brawler', 'captain', 'chief-bandit', 'dawn-warrior', 'dragon-knight', 'fire-poison',
    'hero', 'ice-lightning', 'marksman', 'night-lord', 'paladin', 'striker']);
  const presets = Object.keys(preview).filter(id => id !== 'brawler').map(id => read(index.get(settings.namespace + '/' + id)));
  for (const dragon of presets) {
  const menu = preview[dragon.set.id];
  assert.deepEqual(menu.actor, idleActor(dragon));
  assert.deepEqual(menu.equipment, dragon.equipment);
  assert.deepEqual(menu.forms.normal.bindings, dragon.set.buttons);
  if (dragon.set.id === 'captain') assert.deepEqual(menu.forms.armed.bindings, dragon.set.forms.armed.bindings);
  if (dragon.set.id === 'striker') assert.deepEqual(menu.forms.energy.bindings, dragon.set.energy.bindings);
  assert.equal(menu.skillSet.revision, dragon.set.revision);
  for (const skill of Object.values(dragon.set.definitions)) assert.equal(menu.skills[skill.id].level, skill.rank);
  }
  const {config} = read(index.get('struct.AdventurePlayerSkillPlan/travel.v1'));
  assert.deepEqual(preview.brawler.forms, config.forms);
  assert.deepEqual(Object.fromEntries(Object.entries(preview.brawler.skills).map(([id, s]) => [id, s.level])), config.levels);
  for (const {resource} of collectRenderResources([preview, presets])) {
    const ref = index.get(resource.namespace + '/' + resource.key);
    assert.equal(version(Buffer.from(ref.body, 'base64')), resource.contentVersion);
  }
  return worldMap;
}
