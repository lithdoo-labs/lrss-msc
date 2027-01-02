import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {readReleaseIndex} from '../../../../tools/pwa/offline-release.mjs';
import {verifyFieldKeys} from '../m11/scope.mjs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {productScope} from '../../../../tools/pwa/product-scope.mjs';
import {previewServer, startPreview} from '../../../../tools/pwa/preview.mjs';

export const prefix = productScope('world-travel');
export const staging = fileURLToPath(new URL('../../dist/staging/adventure-island/', import.meta.url));
export async function verifyPreview(directory = staging) {
  const index = await readReleaseIndex(path => readFile(join(directory, path)));
  return verifyFieldKeys(index.content.filter(e => e.namespace === 'struct.AdventureFieldPlan').map(e => e.key));
}
export function createGameServer(directory = staging) {
  return previewServer(directory, prefix);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await verifyPreview();
  startPreview(createGameServer, prefix, 4173);
}
