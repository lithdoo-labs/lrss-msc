/** Eight CMS079 skill bindings. Keep slot identity and transforms separate from PNG identity. */
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {projectionHash} from '../../../../src/content/identity/hash.mjs';
import {deriveContactFrame} from '../../../../src/simulation/contact/contact-plan.mjs';
import {permittedMobSkillImage} from '../../../../src/presentation/components/ms-skill-visual/src/mob-skill-permissions.mjs';
import {deriveMobAttack} from '../../systems/adventure-map/combat/mob/mob-attack-plan.mjs';
import {skillFrames} from '../m10/skill-frames.mjs';

const bodies = {
  '3000001': [9, 100], '4230106': [10, 90], '5100004': [8, [170,120,120,120,120,120,120,120]],
  '5120000': [10, 90], '6300000': [10, 90], '8150100': [9, 100], '9410051': [9, 100],
};
const existingBodies = new Set(['3000001', '8150100', '9410051']);

// Reuse the byte-identical images admitted by M10/M11. Frames keep their own
// source path, origin, delay and alpha, even when the image also has another use.
function visualKey(key) {
  return key.replace(/^110\/1\//u, '100/1/').replace('/mob0/', '/effect/')
    .replace(/^101\/2\//u, '111/1/').replace(/^103\/1\//u, '113/1/')
    .replace(/^11[13]\/1\/effect\/([067])$/u, '100/1/effect/$1')
    .replace(/^124\/4\//u, '124/1/');
}

async function compile(root) {
  const source = JSON.parse(await readFile(join(root, 'mob-visual-slots.json'), 'utf8'));
  assert.deepEqual(Object.keys(source.templates), Object.keys(bodies));
  assert.deepEqual(Object.keys(source.levels).sort(), ['100/1','101/2','102/1','103/1','110/1','124/4']);
  const images = new Map(), byTemplate = new Map(), levels = new Map();
  const read = async path => {
    const parts = /^\[resource\](Mob|MobSkill)\/(.+)\.png$/u.exec(path);
    assert.ok(parts, path);
    const [, kind, key] = parts;
    assert.match(key, kind === 'Mob' ? /^mob\/\d{7}\/skill1\/\d+$/u :
      /^\d{3}\/\d\/(effect|mob|mob0|affected)\/\d+$/u);
    const bytes = await readFile(join(root, 'mob-visual-slots', key + '.png'));
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a', key);
    const id = 'resource.' + kind + '/' + visualKey(key);
    if (images.has(id)) assert.ok(images.get(id).equals(bytes), 'conflicting skill PNG ' + key);
    else images.set(id, bytes);
    return bytes;
  };
  for (const [key, {fields, clips}] of Object.entries(source.levels)) {
    const visuals = {};
    for (const [name, {meta, frames: rows}] of Object.entries(clips)) {
      const prefix = 'Skill.wz/MobSkill.img/' + key.replace('/', '/level/') + '/' + name + '/';
      const icon = name === 'mob';
      const frames = await skillFrames(read, rows, 'MobSkill', prefix, icon ? null : 100,
        icon ? 1 : name === 'affected' ? 7 : 8);
      for (const [i, f] of frames.entries()) {
        assert.equal(f.resource.key, key + '/' + name + '/' + i);
        f.resource.key = visualKey(f.resource.key);
        assert.ok(permittedMobSkillImage(f), 'unknown visual slot image ' + f.resource.key);
        const {a0, a1} = rows[i].properties;
        if (a0 !== undefined || a1 !== undefined) {
          assert.deepEqual([i, a0, a1], [7, 255, 0]);
          f.alpha = {a0, a1};
        }
      }
      visuals[name] = {...meta, frames};
    }
    levels.set(key, {sourceFields:fields, visuals});
  }
  for (const [templateId, {body: rows, slots}] of Object.entries(source.templates)) {
    const prefix = 'Mob.wz/' + templateId + '.img/skill1/';
    const [count, delay] = bodies[templateId];
    const frames = await skillFrames(read, rows, 'Mob', prefix, delay, count);
    const contact = rows.map(row => deriveContactFrame(row, {mob:true}));
    const alpha = deriveMobAttack({mobId:templateId}, rows, {skill1:true}).alpha.skill1;
    for (const [i, f] of frames.entries()) {
      assert.equal(f.resource.key, 'mob/' + templateId + '/skill1/' + i);
      const resolved = rows[i].resolvedFrame;
      assert.equal(f.resource.contentVersion, frames[resolved].resource.contentVersion, 'invalid body UOL');
      Object.assign(f, {resolvedSource:prefix + resolved, alpha:alpha[i], contactFrame:contact[i]});
    }
    const durationMs = frames.reduce((n, frame) => n + frame.durationMs, 0);
    const body = {sourceFacing:'left', playback:{mode:'once'}, durationMs, frames};
    const bindings = slots.map(({skill:skillId, level, action, effectAfter}, sourceIndex) => {
      assert.deepEqual([action, effectAfter], [1, 0]);
      const {sourceFields, visuals} = levels.get(skillId + '/' + level);
      return {
        skillId, level, family:skillId === 124 ? 'curse' : skillId === 110 ? 'areaBuff' : 'selfBuff',
        sourceIndex, action:'skill1', sourceEffectAfter:effectAfter, releaseAgeMs:20,
        bodyExitAgeMs:Math.ceil(durationMs / 20) * 20, bodyDurationMs:durationMs,
        cooldownMs:sourceFields.interval * 1000, durationMs:sourceFields.time * 1000, sourceFields,
        probabilityPercent:sourceFields.prop ?? 100, clips:{body, ...visuals},
      };
    });
    byTemplate.set(templateId, {templateId, bindings, contact, alpha});
  }
  return {byTemplate, images};
}

export async function prepareVisualSlots(root, content = new Map()) {
  const {visualSlotStamps} = await import('../../systems/adventure-map/combat/mob/mob-visual-slot-stamps.mjs');
  const {byTemplate, images} = await compile(root);
  for (const [id, row] of byTemplate) assert.equal(projectionHash(row), visualSlotStamps[id], 'unreviewed visual slots ' + id);
  const resources = [];
  for (const [id, png] of images) {
    const existing = content.get(id);
    if (existing) assert.ok(png.equals(Buffer.from(existing.body, 'base64')), 'conflicting skill PNG ' + id);
    else resources.push({databasePath:'adventure', kind:'resource', namespace:id.slice(0, id.indexOf('/')),
      key:id.slice(id.indexOf('/') + 1), mime:'image/png', encoding:'base64', body:png.toString('base64')});
  }
  return {byTemplate, resources};
}

// The CLI checks committed stamps and permissions unless explicitly asked to regenerate them.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const {byTemplate} = await compile(resolve(process.argv[2]));
  const stamps = {}, bodyRows = [];
  const tuple = f => [f.resource.contentVersion, f.width, f.height];
  for (const [id, row] of byTemplate) {
    stamps[id] = projectionHash(row);
    if (!existingBodies.has(id)) bodyRows.push([id + '/skill1',
      row.bindings[0].clips.body.frames.map(f => [f.resource.key, ...tuple(f)])]);
  }
  const emit = async (path, name, value) => {
    const source = '// Generated by scripts/test-hub/mob-visual-slots.mjs\nexport const ' + name +
      ' = Object.freeze(' + JSON.stringify(value, null, 2) + ');\n';
    const file = new URL(path, import.meta.url);
    if (process.argv.includes('--write')) await writeFile(file, source);
    assert.equal((await readFile(file, 'utf8')).replaceAll('\r\n', '\n'), source);
  };
  await emit('../../systems/adventure-map/combat/mob/mob-visual-slot-stamps.mjs', 'visualSlotStamps', stamps);
  await emit('../../../../src/presentation/components/ms-mob/src/visual-slots.mjs', 'visualSlotBodies', bodyRows);
}
