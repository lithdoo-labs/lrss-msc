/** Add reviewed CMS079 actions after the frozen M8/M86 inputs have been admitted. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {contentVersionOf, projectionHash} from '../../../../src/content/identity/hash.mjs';
import {deriveContactFrame} from '../../../../src/simulation/contact/contact-plan.mjs';
import {deriveMobAttack} from '../../systems/adventure-map/combat/mob/mob-attack-plan.mjs';
import {mobMotionStamps, mobFirstAttackIds} from '../../systems/adventure-map/combat/mob/mob-motion-stamps.mjs';

const heliosMotionIds = [
  '2230103', '2230104', '3000005', '3110101', '3210203', '3230103', '3230302', '4230116',
  '4230118', '4230119', '4230120', '4230121', '4240000', '8160000', '8170000',
];
const victoriaMotionIds = [
  '0210100', '1210100', '1210101', '1210102', '1210103', '2220100', '2230100', '2230101',
  '2230102', '2230131', '3210100', '3210800', '3230100', '3230101', '3230102', '4090000',
  '4230100', '4230101', '4230102', '4230103', '4230104', '4230125', '4230126', '4230400',
  '6130101', '6230100', '6300005', '9300274', '9400614', '9400615', '9400617', '9400619',
  '9400622', '9400655', '9400656',
];
const actions = new Map(Object.keys(mobMotionStamps).map(key => key.split('/')));

async function readAction(read, source, action, resources) {
  const templateId = source.mobId;
  const bytes = await read('[group]mob.ActionFrame/mob.' + templateId + '.jsonl');
  const rows = bytes.toString().trim().split(/\r?\n/u).map(JSON.parse)
    .filter(row => row.action === action).sort((a,b) => Number(a.frame) - Number(b.frame));
  assert.ok(rows.length && source.actions.includes(action), templateId + '/' + action);
  if (action === 'jump') {
    assert.ok(source.actions.includes('move') && !source.actions.includes('fly'), 'jump requires ground movement ' + templateId);
    assert.equal(rows.length, 1, 'unreviewed multi-frame jump ' + templateId);
  }
  const frames = [];
  for (const row of rows) {
    const {resource:key, width, height, properties} = row;
    assert.equal(key, 'mob/' + source.artworkId + '/' + action + '/' + row.frame);
    const png = await read('[resource]Mob/' + key + '.png');
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', key);
    assert.equal(png.readUInt32BE(16), width, key);
    assert.equal(png.readUInt32BE(20), height, key);
    const resource = {namespace:'resource.Mob', key, contentVersion:contentVersionOf(png)};
    frames.push({durationMs:properties.delay ?? null, width, height, origin:properties.origin, resource});
    const entry = {databasePath:'adventure', kind:'resource', namespace:resource.namespace, key,
      mime:'image/png', encoding:'base64', body:png.toString('base64')};
    if (resources.has(key)) assert.deepEqual(resources.get(key), entry, key);
    else resources.set(key, entry);
  }
  const mode = action === 'regen' ? 'once' : frames.some(f => f.durationMs === null) ? 'freeze-first' : 'loop';
  const clip = {sourceFacing:'left', playback:{mode}, frames};
  const contact = rows.map(row => deriveContactFrame(row, {mob:true}));
  if (action === 'jump') assert.ok(contact[0].mainRect, 'missing jump body ' + templateId);
  const alpha = deriveMobAttack(source, rows, {[action]:clip}).alpha[action];
  return {templateId, action, clip, contact, alpha};
}

export async function prepareMobMotion(gameRoot, heliosRoot, wanted, victoriaRoot) {
  const byTemplate = new Map(), resources = new Map(), proactive = new Set();
  for (const templateId of new Set([...actions.keys(), ...mobFirstAttackIds])) {
    if (wanted && !wanted.has(templateId)) continue;
    const root = victoriaMotionIds.includes(templateId) ? victoriaRoot :
      heliosMotionIds.includes(templateId) ? heliosRoot : gameRoot;
    if (!root) {
      assert.ok(!wanted, 'Missing regional Mob source for ' + templateId);
      continue;
    }
    const read = path => readFile(resolve(root, 'content/[FSDB]adventure', path));
    const source = JSON.parse(await read('[struct]mob.Mob/mob.' + templateId + '.json'));
    assert.equal(source.mobId, templateId);
    assert.equal(source.info.firstAttack === 1, mobFirstAttackIds.includes(templateId), 'firstAttack ' + templateId);
    if (source.info.firstAttack === 1) proactive.add(templateId);
    const action = actions.get(templateId);
    if (!action) continue;
    const row = await readAction(read, source, action, resources);
    const key = templateId + '/' + action;
    assert.equal(projectionHash(row), mobMotionStamps[key], 'Unreviewed Mob motion ' + key);
    byTemplate.set(templateId, row);
  }
  return {byTemplate, resources:[...resources.values()], proactive};
}
