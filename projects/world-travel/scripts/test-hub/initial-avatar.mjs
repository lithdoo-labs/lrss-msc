/** Overlay the Travel outfit only after the reviewed map and combat inputs are assembled. */
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {projectionHash} from '../../../../src/content/identity/hash.mjs';
import {buildPlayerAvatarSubtree} from '../../../../src/presentation/components/ms-field/src/avatar-field-projection.mjs';
import {buildCanonicalAdventureAvatarContent} from '../pwa/read-adventure-fsdb.mjs';

const appearance = 'struct.AdventureInitialAvatar';
const isAvatar = e => ['resource.Avatar', 'struct.AdventureAvatarPlan', 'struct.avatar.Part',
  'struct.avatar.DrawOrder', 'struct.avatar.LayerSlot', 'group.avatar.PartFrame', 'group.avatar.Resource'].includes(e.namespace);

export async function buildInitialAvatar({gameRoot, parser, wzRoot, out}) {
  const dir = await mkdtemp(join(out, 'travel-avatar-'));
  try {
    await promisify(execFile)(process.env.PYTHON ?? 'python', ['-B', '-X', 'utf8',
      join(gameRoot, 'scripts/test-hub/extract-avatar.py'), parser, wzRoot, dir]);
    const selection = JSON.parse(await readFile(join(dir, 'avatar.json')));
    // Both knuckle presets share the same outfit and authored attack redirects.
    const additionalActions = ['straight','somersault','backspin','doubleupper','dash','screw','eburster','eorb','wave'];
    const {entries, plan, feedbackPlans} = await buildCanonicalAdventureAvatarContent({gameRoot:dir, parts:selection.keys, additionalActions});
    const records = entries.map(({kind, namespace, key, mime, bytes}) => ({
      databasePath:'adventure', kind, namespace, key, mime, encoding:'base64', body:bytes.toString('base64'),
    }));
    records.push({databasePath:'adventure', kind:'record', namespace:appearance, key:'default',
      mime:'application/json; charset=utf-8', encoding:'base64', body:Buffer.from(JSON.stringify(selection)).toString('base64')});
    return {selection, records, ...projector(plan, feedbackPlans)};
  } finally {
    await rm(dir, {recursive:true, force:true});
  }
}

function projector(plan, feedbackPlans) {
  const stamp = projectionHash({plan, feedbackPlans});
  return {dress(field) {
    const player = field.fieldState.player;
    const host = field.root.children.find(node => node.key === player.nodeKey);
    assert.equal(host.children.filter(n => n.tag === 'ms-avatar').length, 1, field.mapId);
    const node = buildPlayerAvatarSubtree(player, plan, feedbackPlans);
    const children = host.children.map(child => child.tag === 'ms-avatar' ? node : child);
    const root = {...field.root, children:field.root.children.map(n => n === host ? {...host, children} : n)};
    return {...field, root, hash:projectionHash({sourceFieldHash:field.hash, avatar:stamp})};
  }};
}

export function installAvatar(content, avatar) {
  for (const [key, entry] of content) if (isAvatar(entry)) content.delete(key);
  for (const entry of avatar.records) content.set(entry.namespace + '/' + entry.key, entry);
}

export async function installedAvatar(payload, gameRoot) {
  const read = entry => JSON.parse(Buffer.from(entry.body, 'base64'));
  const selection = read(payload.content.find(e => e.namespace === appearance && e.key === 'default'));
  assert.deepEqual(selection.parts, JSON.parse(await readFile(join(gameRoot, 'content/initial-avatar.json'))));
  const keys = payload.content.filter(e => e.namespace === 'struct.avatar.Part').map(e => e.key);
  assert.deepEqual(keys.sort(), [...selection.keys].sort());
  const plans = new Map(payload.content.filter(e => e.namespace === 'struct.AdventureAvatarPlan').map(e => [e.key, read(e)]));
  return projector(plans.get('bootstrap'), {hit:plans.get('feedback.hit')});
}
