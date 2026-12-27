import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {adoptContent, adoptField, projectRoot, sourceRoot, sha256} from './content.mjs';
import {extractBoss} from './boss-input.mjs';
import {addAltar} from './altar.mjs';
import {addShipBoss} from './boss-plan.mjs';
import {stageParser} from '../../shared/avatar-presets/parser.mjs';
import {readProductInput} from './product-input.mjs';
import {pathToFileURL} from 'node:url';
import {buildMaps} from './maps.mjs';
import {resourceEntry} from '../../shared/avatar-presets/skill-content.mjs';
import {addSkills} from './skill-plan.mjs';
import {buildAvatarPresets} from '../../shared/avatar-presets/loadouts.mjs';
import {buildDropContent} from '../../shared/field-drops/build.mjs';

// Reuse the parser view created by the complete source build. Only load pinned files.
export async function buildMapContent(hub, original, payload, writeCatalog = false) {
  const work = resolve(projectRoot, process.env.BB_BUILD_TEMP || '.work');
  await mkdir(work, {recursive: true});
  const gameRoot = await mkdtemp(resolve(work, 'maps-'));
  try {
    const parserRoot = await stageParser(gameRoot);
    execFileSync(process.env.PYTHON ?? 'python', ['-B', '-X', 'utf8', resolve(projectRoot, 'scripts/extract-maps.py'),
      '--parser-root', parserRoot, '--out', gameRoot], {stdio: 'inherit'});
    const {playerSkillLevel, mapMonsters, playerDamage} = JSON.parse(await readFile(resolve(projectRoot, 'content/project.json')));
    const {presets, preview, hashes, parts, resources} = await buildAvatarPresets({
      root: gameRoot, parserRoot, payload, player: hub.player, rank: playerSkillLevel, native: 'dragon-knight',
    });
    const compiled = presets['dragon-knight'];
    const {avatar, locomotionActions} = compiled;
    const actions = avatar.children.map(node => node.attrs.name);
    for (const name of [...Object.values(locomotionActions), 'ladder']) assert.ok(actions.includes(name), name);
    const children = hub.root.children.map(n => n.key === hub.player.nodeKey ? {...n, children: [avatar]} : n);
    const initialField = {...hub, root: {...hub.root, children}, locomotionActions};
    const {fields, source} = await buildMaps(gameRoot, initialField, original, writeCatalog);
    if (writeCatalog) return;
    const drops = await buildDropContent({root:gameRoot, parserRoot});
    resources.push(...drops.resources);
    const archives = {...source.hashes, ...hashes, ...drops.hashes};
    for (const placement of mapMonsters) {
      const arena = fields.find(f => f.mapId === placement.mapId);
      assert.ok(arena && source.maps[arena.mapId] && !arena.boss, 'missing or duplicate encounter map');
      const map = source.maps[arena.mapId];
      if (placement.kind === 'altar') {
        assert.equal(String(map.reactor?.templateId), '2111001');
        Object.assign(archives, await addAltar(arena, placement, parserRoot, gameRoot, playerDamage, resources));
        continue;
      }
      assert.equal(placement.kind, 'ship-invasion', 'unregistered encounter');
      assert.deepEqual(map.life, []);
      const boss = await extractBoss(parserRoot, gameRoot);
      const compiledArena = await addShipBoss(arena, placement, boss, map.shipObj, gameRoot, playerDamage);
      resources.push(...compiledArena.resources);
      Object.assign(archives, boss.archives);
    }
    // Supply the menu with the same source values without loading the altar to open it.
    const altar = fields.find(f => f.boss?.event.kind === 'altar').boss;
    const invasion = fields.find(f => f.boss?.event.kind === 'ship-invasion').boss;
    fields[0].settings = {zakum: altar.originalStats, zakumHpDivisor: altar.event.hpDivisor,
      balrogCount: invasion.event.count};
    const songs = new Map();
    for (const field of fields) {
      const key = source.music[field.mapId];
      if (!songs.has(key)) {
        const bytes = await readFile(resolve(gameRoot, field.mapId + '.mp3'));
        resources.push(resourceEntry('resource.Sound', key, 'audio/mpeg', bytes));
        songs.set(key, {namespace: 'resource.Sound', key, contentVersion: 'sha256:' + sha256(bytes)});
      }
      field.music = songs.get(key);
      field.drops = {clips:drops.clips, sounds:drops.sounds};
      addSkills(field, compiled);
    }
    const loadouts = {preview, ...Object.fromEntries(Object.entries(presets).filter(([id]) => id !== compiled.set.id))};
    const content = await adoptContent(fields, {payload, gameRoot, resources, loadouts});
    const maps = fields.map(f => ({mapId: f.mapId, portals: f.portals, sourceSha256: f.sourceSha256,
      npcs: f.npcOrderKeys.length, bosses: f.boss ? f.boss.slots.map(slot => slot.templateId) : [], footholds: f.footholdCollisionPlan.segments.length,
      rawExit: source.maps[f.mapId]?.exit, reactor: source.maps[f.mapId]?.reactor?.templateId}));
    return {content, mapIds: fields.map(f => f.mapId), maps, initialAvatar: {parts, actions},
      skillLevels: Object.fromEntries(Object.keys(compiled.set.definitions).map(id => [id, playerSkillLevel])),
      archives};
  } finally {
    await rm(gameRoot, {recursive: true, force: true, maxRetries: 4});
  }
}

// Explicit maintenance command. Normal builds only compare against the checked-in catalog.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  assert.deepEqual(process.argv.slice(2), ['--write-catalog']);
  const sourceReport = resolve(sourceRoot, '.work/source-build/out/source-build.json');
  const {fieldInput, payload} = await readProductInput({sourceRoot, sourceReport});
  await buildMapContent(await adoptField(fieldInput), fieldInput.original, payload, true);
}
