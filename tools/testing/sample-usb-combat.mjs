/** Read-only rAF sample from a USB-forwarded Chrome game tab. See docs/acceptance/combat-performance.md. */
import { writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { sampleCombatFrames, summarizeCombatFrames } from './combat-frames.mjs';

const [url, output, duration = '12000'] = process.argv.slice(2);
if (!output || !/^http:\/\/127\.0\.0\.1:\d+\/pwa\/v2\/(boss-battle|world-travel)\/$/.test(url)) {
  throw Error('Expected local game URL, output JSON path and optional duration in ms');
}
const port = Number(process.env.CDP_PORT ?? 9222);
const list = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) });
const pages = (await list.json()).filter(tab => tab.type === 'page' && tab.url === url);
if (pages.length !== 1) throw Error('Open one foreground tab at the exact game URL');
const socket = new WebSocket(pages[0].webSocketDebuggerUrl);
const signal = AbortSignal.timeout(70000);
try {
  await once(socket, 'open', { signal });
  socket.send(JSON.stringify({ id: 1, method:'Runtime.evaluate', params:{
    expression: `(${sampleCombatFrames})(${Number(duration)})`, awaitPromise:true, returnByValue:true,
  }}));
  let reply;
  do {
    const [message] = await once(socket, 'message', { signal });
    reply = JSON.parse(message.data);
  } while (reply.id !== 1);
  const error = reply.error ?? reply.result.exceptionDetails;
  if (error) throw Error(error.exception?.description ?? error.message ?? error.text);
  const run = reply.result.result.value;
  await writeFile(output, JSON.stringify(run), { flag:'wx' });
  console.log({ map:run.map, viewport:run.viewport, casts:new Set(run.samples.flatMap(s => s.casts)).size,
    overall:summarizeCombatFrames([run]), dense:summarizeCombatFrames([run], { minEnemyEffects:8 }) });
} finally {
  socket.close();
}
