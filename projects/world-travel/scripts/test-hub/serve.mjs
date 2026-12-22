import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {productScope} from '../../../../tools/pwa/product-scope.mjs';
import {previewServer, startPreview} from '../../../../tools/pwa/preview.mjs';

export const prefix = productScope('world-travel');
const staging = fileURLToPath(new URL('../../dist/staging/adventure-island/', import.meta.url));
export function createGameServer(directory = staging) {
  return previewServer(directory, prefix);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  startPreview(createGameServer, prefix, 4173);
}
