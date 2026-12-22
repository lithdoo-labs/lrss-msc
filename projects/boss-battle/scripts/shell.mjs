import {productScope} from '../../../tools/pwa/product-scope.mjs';
export const BATTLE_SCOPE = productScope('boss-battle');
import {mkdir, writeFile, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {paintIcon, encodePng} from '../../../tools/pwa/product-icon.mjs';
import {startupStatusHtml} from '../../../tools/pwa/startup-status.mjs';

const theme = '#291b31';
export function indexHtml(bundle) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="${theme}"><title>Boss Battle</title><link rel="manifest" href="./manifest.json">
<link rel="icon" href="./icons/icon-192.png?v=1002357"><style>html,body{margin:0;background:${theme}}</style></head>
<body>${startupStatusHtml(bundle, 'boss-battle')}<script type="module" src="./bootstrap.js"></script></body></html>`;
}

export async function writeShell(directory, bundle) {
  const icons = [192, 512].map(size => ({src: `icons/icon-${size}.png?v=1002357`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any'}));
  await mkdir(join(directory, 'icons'), {recursive: true});
  for (const size of [192, 512]) await writeFile(join(directory, `icons/icon-${size}.png`), encodePng(size, size, paintIcon(size, 'boss-battle')));
  await writeFile(join(directory, 'manifest.json'), JSON.stringify({id: BATTLE_SCOPE, name: 'Boss Battle', short_name: 'Boss Battle',
    start_url: BATTLE_SCOPE, scope: BATTLE_SCOPE, display: 'fullscreen', background_color: theme, theme_color: theme, icons}, null, 2));
  await writeFile(join(directory, 'index.html'), indexHtml(bundle));
  await writeFile(join(directory, 'bootstrap.js'), await readFile(new URL('../../../tools/pwa/product-bootstrap.mjs', import.meta.url)));
}
