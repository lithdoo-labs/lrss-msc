import {fileURLToPath} from 'node:url';
import {sha256Hex as sha256} from '../../../src/content/identity/hash.mjs';

export const presetRoot = fileURLToPath(new URL('./', import.meta.url));
export const sourceRoot = fileURLToPath(new URL('../../world-travel/', import.meta.url));
export {sha256};
export function equipmentReference(id, avatar, locomotionActions) {
  return {id, revision: 'sha256:' + sha256(Buffer.from(JSON.stringify({avatar, locomotionActions})))};
}
