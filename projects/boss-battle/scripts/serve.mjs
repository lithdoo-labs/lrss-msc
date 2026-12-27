import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {productScope} from '../../../tools/pwa/product-scope.mjs';
import {previewServer, startPreview} from '../../../tools/pwa/preview.mjs';

export const prefix = productScope('boss-battle');
const staging = fileURLToPath(new URL('../dist/staging/boss-battle/', import.meta.url));
export function createGameServer(directory = staging) {
  return previewServer(directory, prefix);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // Keep the validation installations on separate origins from each other and from dist.
  const index = process.argv.indexOf('--pianus');
  if (index < 0) startPreview(createGameServer, prefix, 4175);
  else {
    const side = process.argv[index + 1];
    if (!['right', 'left'].includes(side)) throw TypeError('expected --pianus right or --pianus left');
    const candidate = resolve(staging, '../../../.work/pianus', side, 'staging/boss-battle');
    startPreview(() => createGameServer(candidate), prefix, side === 'left' ? 4816 : 4817);
  }
}
