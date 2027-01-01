/** Materialize the independently pinned death branches without modifying M8.6 maps. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {contentVersionOf, projectionHash} from '../../../../src/content/identity/hash.mjs';
import {validateMobAppearance} from '../../../../src/presentation/components/ms-mob/src/validate.mjs';
import {deriveMobContact, validateMobContact} from '../../systems/adventure-map/combat/contact/contact-plan.mjs';
import {deriveMobAttack, validateMobAttack} from '../../systems/adventure-map/combat/mob/mob-attack-plan.mjs';
import {ordinaryBodyAppearance, validateOrdinaryAttack} from '../../systems/adventure-map/combat/mob/mob-ordinary-attack-plan.mjs';
import {deriveAttack} from '../m9/derive-western-mobs.mjs';
import {selfBuff, successorResources} from './self-buff.mjs';

const descriptor = ({resource, width, height}) => ({...resource, width, height});
const keyOf = image => image.namespace + '/' + image.key;
const parentIds = ['5100001', '6130201', '7130102', '8140555'];

async function compileTemplate(templateId, raw, read) {
  const {artworkId, info} = raw.templates[templateId];
  const {rows, attack} = raw.artwork[artworkId];
  const flight = rows.some(frame => frame.action === 'fly');
  const actions = {};
  for (const row of rows) {
    if (row.action === 'attack1' || row.action === 'skill1') continue;
    const mode = ['hit1', 'die1'].includes(row.action) ? 'once' : 'loop';
    const clip = actions[row.action] ??= {sourceFacing: 'left', playback: {mode}, frames: []};
    const png = await read('[resource]Mob/' + row.resource + '.png');
    assert.equal(png.readUInt32BE(16), row.width);
    assert.equal(png.readUInt32BE(20), row.height);
    clip.frames.push({
      durationMs: row.properties.delay, width: row.width, height: row.height, origin: row.properties.origin,
      resource: {namespace: 'resource.Mob', key: row.resource, contentVersion: contentVersionOf(png)},
    });
  }
  const ordinaryAttacks = [], auxiliaryResources = [];
  if (attack) {
    const ordinary = await deriveAttack(read, rows, artworkId, attack);
    validateOrdinaryAttack(ordinary, {artworkId, templateId});
    ordinaryAttacks.push(ordinary);
    actions.attack1 = ordinaryBodyAppearance(ordinary.body);
    auxiliaryResources.push(...Object.values(ordinary.clips).flatMap(clip => clip.frames.map(descriptor)));
  }
  const skillBindings = [], skillResources = [];
  if (templateId === '6130202') {
    const binding = await selfBuff(raw,read);
    skillBindings.push(binding);
    actions.skill1 = ordinaryBodyAppearance(binding.clips.body);
    skillResources.push(...[...binding.clips.effect.frames, ...binding.clips.mob.frames].map(descriptor));
  } else assert.equal(info.skill, undefined, 'unreviewed successor skill');
  assert.equal(info.firstAttack === 1, templateId === '7130020');
  const template = {
    templateId, artworkId, ordinaryAttacks, auxiliaryResources, actions,
    motionKind: flight ? 'free' : 'ground', speedPercent: 100 + (flight ? info.flySpeed : info.speed),
    mirroring: info.noFlip === 1 ? 'fixed' : 'directional', diagnostics: [],
    contact: deriveMobContact({info}, rows, actions), attack: deriveMobAttack({mobId: templateId, info}, rows, actions),
    skillBindings, skillResources, ...(info.firstAttack === 1 ? {firstAttack:true} : {}),
  };
  validateMobAppearance({mirroring: template.mirroring, actions}, {ordinary: true, skillTemplate:templateId});
  validateMobContact(template.contact, actions);
  validateMobAttack(template.attack, template);
  return {...template, contentStamp: projectionHash({info, template})};
}

export async function prepareMobSuccessors({heliosRoot, fields, content}) {
  const byTemplate = new Map(), resources = [];
  const parents = new Set(fields.flatMap(f => f.mobPlan.placements.map(p => p.templateId)));
  if (!heliosRoot || !parentIds.some(id => parents.has(id))) return {byTemplate, resources};
  const raw = JSON.parse(await readFile(join(heliosRoot, 'mob-successors.json')));
  assert.deepEqual(Object.keys(raw.slots).sort(), parentIds, 'incomplete successor source');
  const bytes = new Map();
  const read = successorResources(heliosRoot,bytes);
  for (const [parentId, slots] of Object.entries(raw.slots)) {
    if (!parents.has(parentId)) continue;
    const templates = [], images = new Map();
    for (const id of new Set(slots)) {
      const template = await compileTemplate(id, raw, read);
      templates.push(template);
      const body = Object.values(template.actions).flatMap(clip => clip.frames.map(descriptor));
      for (const image of [...body, ...template.auxiliaryResources, ...template.skillResources]) images.set(keyOf(image), image);
    }
    const deathDelaysMs = raw.deathDelaysMs[parentId];
    assert.ok(deathDelaysMs?.length && deathDelaysMs.every(ms => Number.isSafeInteger(ms) && ms > 0));
    byTemplate.set(parentId, {parentId, slots, deathDelaysMs, templates, images: [...images.values()]});
  }
  for (const [id, body] of bytes) {
    const namespace = id.slice(0,id.indexOf('/')), key = id.slice(id.indexOf('/')+1);
    const existing = content.get(id);
    if (existing) assert.ok(body.equals(Buffer.from(existing.body, 'base64')), 'conflicting Mob file ' + key);
    else resources.push({databasePath: 'adventure', kind: 'resource', namespace, key,
      mime: 'image/png', encoding: 'base64', body: body.toString('base64')});
  }
  return {byTemplate, resources};
}
