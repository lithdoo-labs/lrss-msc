import {groundColumns} from '../../../src/simulation/contact/ground-areas.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {DEPTH_BASE} from '../../../src/content/map/depth.mjs';
import {mobWorldOrderKey} from '../../../src/content/map/world-order.mjs';
import {footholdYAtX} from '../../../src/simulation/movement/foothold-collision-plan.mjs';
import {readFile} from 'node:fs/promises';
import {resourceEntry} from './skill-content.mjs';
import {addEncounter, effect} from './boss-plan.mjs';
import {addMonsterEffects} from './monster-effects.mjs';
import {projectRoot, sha256} from './content.mjs';
import {HP_DIVISORS, scaledStats} from '../systems/game-settings/encounters.mjs';

// Same order for static batch splitting and live ranking. See BB4.0 GEOMETRY.md.
const anchor = {layer: 5, platform: 0};
export const altarParts = [...Array.from({length: 8}, (_, i) => String(8800003 + i)), '8800000', '8800001', '8800002']
  .map((templateId, index) => {
    const placementId = 'boss:' + templateId + ':' + index;
    const ordinary = mobWorldOrderKey({placementId, sourceOrder: index, depthAnchor: anchor});
    const primary = DEPTH_BASE + 29985 + Math.min(4, Math.floor(index / 2)) + 10 * (anchor.layer * 3000 - anchor.platform);
    return {templateId, part: index < 8 ? 'arm' : 'core', orderKey: {...ordinary, primary}};
  });

// One full WZ batch per family plus two child slots for each possible Paats king.
const summons = ['6130104','6230101','6300003','6400003','6400004','6300004'];
export const summonParts = summons.flatMap(templateId =>
  Array.from({length: templateId === '6300004' ? 10 : 5}, (_, i) => {
    const sourceOrder = 11 + summons.indexOf(templateId) * 5 + i;
    const placementId = 'boss:' + templateId + ':' + sourceOrder;
    return {templateId, part: 'summon', orderKey: mobWorldOrderKey({placementId, sourceOrder, depthAnchor: anchor})};
  }));

function compileSpells(field, levels) {
  const spells = {}, tracks = {};
  for (const [binding, {visuals, affectedPos, ...rule}] of Object.entries(levels)) {
    const [id, level] = binding.split('/').map(Number);
    const tracksForSkill = {};
    for (const [kind, frames] of Object.entries(visuals)) {
      const tag = binding + ':' + kind;
      const clip = frames.map(f => ({width: f.width, height: f.height, origin: f.origin, durationMs: f.delay ?? 100,
        resource: {namespace: 'resource.Effect', key: f.key, contentVersion: 'sha256:' + f.sha256}}));
      const loop = kind === 'affected' || kind === 'mob' || kind.startsWith('tile');
      tracksForSkill[kind] = {tag, duration: clip.reduce((n, f) => n + f.durationMs, 0)};
      if (kind === 'affected' && affectedPos !== undefined) tracksForSkill[kind].pos = affectedPos;
      const register = name => {
        const key = 'altar:spell:' + name;
        tracks[name] = key;
        field.root.children.push(effect(key, clip, loop));
      };
      if (kind === 'mob' && id >= 110 && id <= 113) {
        // Arm buffs share one forehead icon per skill. Summons keep individual icons.
        const arms = altarParts.some(p => p.part === 'arm' && field.boss.templates[p.templateId].info.skills
          .some(s => s.skill === id && s.level === level));
        if (arms) register(tag + ':arms');
        else field.boss.slots.forEach((slot, index) => {
          if (slot.part !== 'arm') register(tag + ':' + index);
        });
      } else register(tag);
    }
    spells[binding] = {...rule, id, level, tracks: tracksForSkill};
  }
  return {spells, tracks};
}

// HP and passive healing share a scale. A hit reacts to one damage line, never the HP scale.
export function altarBalance({hpDivisor, hitThreshold}, damage) {
  const pushed = hitThreshold === 'minDamage' ? damage.min : hitThreshold;
  assert.ok(Number.isSafeInteger(hpDivisor) && hpDivisor > 0, 'invalid altar hpDivisor');
  assert.ok(Number.isSafeInteger(pushed) && pushed > 0, 'invalid altar hitThreshold');
  return {hpDivisor, pushed};
}

// BB trial rules only. CMS079 records signed radii and grid parameters, not their interpretation.
export function configureAltarAttacks(templates, {radiusMode, areaMode}, segments, x, y) {
  assert.ok(['off', 'absolute', 'directional'].includes(radiusMode), 'invalid altar radiusMode');
  assert.ok(['off', 'ground'].includes(areaMode), 'invalid altar areaMode');
  for (const source of templates) {
    for (const [name, attack] of Object.entries(source.attacks)) {
      if (attack.type === 0) continue;
      if ((attack.type === 1 ? radiusMode : areaMode) === 'off') {
        delete source.actions[name];
        delete source.attacks[name];
        delete source.audio['Attack' + name.slice(6)];
        delete source.audio['CharDam' + name.slice(6)];
      } else if (attack.type === 1) {
        attack.radiusMode = radiusMode;
      } else {
        assert.equal(attack.type, 3);
        const {attackCount} = attack.range;
        attack.ground = groundColumns(segments, x, y, attack.range, 1, 'first');
        assert.ok(attack.ground.filter(Boolean).length >= attackCount, 'not enough supported altar columns');
      }
    }
  }
}

export async function addAltar(field, placement, parser, root, damage, resources) {
  assert.equal(field.mapId, '280030000');
  const floor = field.footholdCollisionPlan.segments.find(s => s.id === placement.foothold);
  assert.deepEqual([floor?.layer, floor?.platform], [anchor.layer, anchor.platform]);
  const x = placement.x, ground = footholdYAtX(floor, x);
  assert.ok(Number.isFinite(ground));
  const y = Math.round(ground) - 1;
  const {archives, templates, levels, extras, births} = JSON.parse(execFileSync(process.env.PYTHON ?? 'python', [
    '-B', '-X', 'utf8', resolve(projectRoot, 'scripts/extract_altar.py'), '--parser-root', parser, '--out', root,
  ], {encoding: 'utf8', maxBuffer: 8 * 1024 ** 2}));
  assert.deepEqual(templates.map(t => t.templateId), [...altarParts.map(p => p.templateId), ...summons]);
  const minions = templates.splice(altarParts.length);
  assert.deepEqual(minions.filter(t=>t.info.selfDestruction).map(t=>[t.templateId,t.info.selfDestruction]),
    [['6300004',{action:1,hp:5000}]]);
  const song = await readFile(resolve(root, 'altar/FinalFight.mp3'));
  const music = {namespace: 'resource.Sound', key: 'Bgm06/FinalFight', contentVersion: 'sha256:' + sha256(song)};
  resources.push(resourceEntry(music.namespace, music.key, 'audio/mpeg', song));
  const {hpDivisor, pushed} = altarBalance(placement, damage);
  assert.ok(HP_DIVISORS.includes(hpDivisor), 'unsupported default HP divisor');
  const {spawnMs, cleanseDelayMs, attackIntervalMs} = placement;
  for (const ms of [spawnMs, cleanseDelayMs, attackIntervalMs]) assert.ok(Number.isSafeInteger(ms) && ms >= 0);
  assert.ok(attackIntervalMs > 0);
  const cores = templates.filter((_, i) => altarParts[i].part === 'core');
  for (const [i, core] of cores.entries()) assert.equal(core.info.revive, cores[i + 1]?.templateId);
  configureAltarAttacks(templates, placement.experimental, field.footholdCollisionPlan.segments, x, y);
  const inputs = templates.map(source => {
    const info = {...source.info, pushed, ...scaledStats(source.info, hpDivisor)};
    return {source: {...source, info}, root: resolve(root, 'altar', source.templateId), idle: 'stand'};
  });
  for (const source of minions) inputs.push({source, root: resolve(root, 'altar', source.templateId),
    idle: source.actions.fly ? 'fly' : 'stand'});
  await addEncounter(field, {kind: placement.kind, music, hpDivisor, spawnMs, cleanseDelayMs, attackIntervalMs, cores: cores.map(c => c.templateId)},
    inputs, [...altarParts, ...summonParts].map(part => ({...part, x, y})), damage, resources);
  Object.assign(field.boss, compileSpells(field, levels));
  addMonsterEffects(field,births,extras);
  field.boss.originalStats = templates.map(({templateId, info: {maxHP, hpRecovery}}, i) =>
    ({templateId, part: altarParts[i].part, maxHP, hpRecovery}));
  field.sourceSha256 = sha256(JSON.stringify([field.sourceSha256, placement, damage, archives, altarParts, templates, minions, levels, extras, births]));
  return archives;
}
