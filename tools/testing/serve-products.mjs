/** Serve the two staged PWAs under their release scopes, sharing a single origin. */
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createGameServer as worldServer, prefix as worldScope} from '../../projects/world-travel/scripts/test-hub/serve.mjs';
import {createGameServer as bossServer, prefix as battleScope} from '../../projects/boss-battle/scripts/serve.mjs';

export function productHandler() {
  const worldRoot = process.env.GAME_STAGING_DIR
    ? resolve('projects/world-travel', process.env.GAME_STAGING_DIR) : undefined;
  const travel = worldServer(worldRoot).listeners('request')[0];
  const battle = bossServer().listeners('request')[0];
  return (request, response) => request.url.startsWith(battleScope)
    ? battle(request, response) : travel(request, response);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.argv[2] ?? 43183);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new TypeError('Invalid port');
  createServer(productHandler()).listen(port, '127.0.0.1', () => {
    for (const scope of [worldScope, battleScope]) {
      console.log('http://127.0.0.1:' + port + scope);
    }
  });
}
