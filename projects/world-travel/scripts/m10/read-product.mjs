import {stat} from 'node:fs/promises';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';

// Accept a sealed staging directory or a saved build input, including M10 JSON fixtures.
export async function readProduct(path = 'dist/staging/adventure-island') {
  return (await stat(path)).isDirectory() ? readInstalledBundle(path) : readPayload(path);
}
