import {verifyFieldKeys} from '../m11/scope.mjs';
import {decodeEntry} from '../test-hub/field-codec.mjs';
import {stat} from 'node:fs/promises';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';

// Both a sealed product and an unsealed build input must contain the full map set.
export async function readProduct(path = 'dist/staging/adventure-island') {
  const payload = (await stat(path)).isDirectory() ? await readInstalledBundle(path) : await readPayload(path);
  verifyFieldKeys(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>e.key));
  return payload;
}

export async function readProductFields(path) {
  const {content} = await readProduct(path);
  return content.filter(e => e.namespace === 'struct.AdventureFieldPlan' && e.key !== 'bootstrap').map(decodeEntry);
}
