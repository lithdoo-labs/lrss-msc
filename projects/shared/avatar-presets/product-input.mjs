/** The report declares inputs relative to World Travel, independent of cwd and staging layout. */
import assert from 'node:assert/strict';
import {readFile, realpath} from 'node:fs/promises';
import {isAbsolute, relative, resolve, sep} from 'node:path';
import {sha256Hex} from '../../../src/content/identity/hash.mjs';
import {validateWorldOrderKey} from '../../../src/content/map/world-order.mjs';
import {validateWorldItemTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {readPayload} from '../../../tools/pwa/payload-records.mjs';

async function readDeclared(root, path, digest, label) {
  assert.ok(typeof path === 'string' && !/[\\:\0]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..'), label + ' requires a relative path');
  const file = await realpath(resolve(root, path));
  const local = relative(root, file);
  assert.ok(local && local !== '..' && !local.startsWith('..' + sep) && !isAbsolute(local), label + ' outside World Travel');
  const bytes = await readFile(file);
  assert.equal(sha256Hex(bytes), digest, label + ' changed after admission');
  return {file, bytes};
}

function validateInitialDisplay(npc, plan) {
  assert.equal(npc?.sceneEpoch, 1, 'missing or invalid NPC scene');
  assert.equal(npc.planStamp, plan.compatibilityStamp, 'NPC plan mismatch');
  const visible = plan.placements.filter(p => !p.hidden);
  assert.ok(Array.isArray(npc.nodes) && Array.isArray(npc.orderKeys), 'missing NPC display data');
  assert.equal(npc.nodes.length, visible.length, 'NPC count mismatch');
  assert.equal(npc.orderKeys.length, visible.length, 'NPC order count mismatch');
  assert.equal(new Set(npc.nodes.map(n => n.key)).size, visible.length, 'duplicate NPC host');
  npc.nodes.forEach((host, i) => {
    const checked = validateWorldItemTree(host);
    assert.ok(checked.ok, 'invalid NPC display: ' + checked.detail);
    const body = host.children[0];
    assert.equal(body.tag, 'ms-npc');
    assert.equal(body.data.planStamp, npc.planStamp);
    assert.equal(body.data.templateId, visible[i].templateId);
    assert.equal(body.data.presentation.sceneEpoch, npc.sceneEpoch);
    assert.equal(JSON.parse(body.attrs['visual-state']).sequence, 0);
    assert.equal(npc.orderKeys[i].key, host.key, 'NPC host mismatch');
    assert.equal(validateWorldOrderKey(npc.orderKeys[i].orderKey).stableOwnerId, visible[i].placementId, 'NPC placement mismatch');
  });
}

export async function readProductInput({sourceRoot, sourceReport, useBossSource = false}) {
  const source = JSON.parse(await readFile(sourceReport, 'utf8'));
  assert.equal(source.formatVersion, 1, 'unsupported source-build format');
  assert.equal(source.route, 'wz-source');
  assert.equal(source.steps['source-view-from-wz']?.identical, true);
  assert.deepEqual(source.admission.differences, []);
  assert.deepEqual(source.admission.outsideScope, []);
  const product = source.steps.product;
  assert.equal(product?.deterministic, true, 'a complete, deterministic World Travel build is required');
  assert.equal(product.pathBase, 'world-travel-root', 'unknown World Travel path base');
  assert.equal(product.freeMarket?.formatVersion, 1, 'missing or unsupported Free Market input');
  const root = await realpath(sourceRoot);
  const {freeMarket} = product;
  const input = JSON.parse((await readDeclared(root, freeMarket.path, freeMarket.sha256, 'Free Market input')).bytes);
  assert.equal(input.formatVersion, freeMarket.formatVersion, 'Free Market version mismatch');
  assert.equal(input.payloadSha256, product.payloadSha256, 'Free Market payload mismatch');
  assert.match(source.steps['source-view']?.stamp, /^[a-f0-9]{64}$/, 'missing source view stamp');
  assert.equal(input.viewStamp, source.steps['source-view'].stamp, 'Free Market source view mismatch');
  assert.equal(sha256Hex(input.fieldJson), freeMarket.fieldSha256, 'reviewed Free Market source changed');
  const original = JSON.parse(input.fieldJson);
  validateInitialDisplay(input.npc, original.npcPlan);
  const declared = await readDeclared(root, product.payloadPath, product.payloadSha256, 'source payload');
  let payload;
  if (useBossSource && source.m11?.batch) {
    const {bossSource} = product;
    assert.equal(bossSource?.formatVersion, 1, 'missing or unsupported Boss source input');
    payload = JSON.parse((await readDeclared(root, bossSource.path, bossSource.sha256, 'Boss source input')).bytes);
    assert.equal(payload.formatVersion, bossSource.formatVersion, 'Boss source version mismatch');
    assert.equal(payload.payloadSha256, product.payloadSha256, 'Boss source payload mismatch');
  } else {
    payload = await readPayload(declared.file, declared.bytes);
  }
  assert.ok(Array.isArray(payload.content), 'missing shared source content');
  return {source, payload, fieldInput: {original, fieldSha256: freeMarket.fieldSha256, npc: input.npc}};
}
