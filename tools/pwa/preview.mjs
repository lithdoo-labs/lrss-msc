import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {stat, realpath} from 'node:fs/promises';
import {isAbsolute, relative, resolve} from 'node:path';

const types = {bin:'application/octet-stream', js:'text/javascript', mjs:'text/javascript',
  html:'text/html', png:'image/png', json:'application/json'};

export function previewServer(directory, prefix) {
  const root = resolve(directory);
  return createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (path === '/') return res.writeHead(302, {location: prefix}).end();
      if (/^\/(lrss|play)(\/|$)/.test(path)) {
        return res.writeHead(410, {'content-type':'text/plain; charset=utf-8'}).end('Retired prototype. Open / for the original game.');
      }
      if (!path.startsWith(prefix)) return res.writeHead(404).end();
      const name = decodeURIComponent(path.slice(prefix.length)) || 'index.html';
      const file = await realpath(resolve(root, name));
      const inside = relative(root, file);
      if (!inside || inside.startsWith('..') || isAbsolute(inside)) return res.writeHead(404).end();
      const info = await stat(file);
      const type = types[name.split('.').at(-1)];
      if (!info.isFile() || typeof type !== 'string') return res.writeHead(404).end();
      // The installer rejects non-public launch, index, pack and shell responses.
      const cache = name === 'service-worker.js' ? 'no-store' : 'no-cache';
      res.writeHead(200, {'content-type':type, 'content-length':info.size, 'cache-control':cache});
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
}

export function startPreview(createGameServer, prefix, defaultPort) {
  const index = process.argv.indexOf('--port');
  const port = index < 0 ? defaultPort : Number(process.argv[index + 1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw TypeError('invalid port');
  createGameServer().listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + prefix));
}
