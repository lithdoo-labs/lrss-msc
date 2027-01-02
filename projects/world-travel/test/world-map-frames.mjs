import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {decodePng} from '../../../src/presentation/components/ms-field/test/png-decode.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// SHA-256 of the RGBA pixels read directly from CMS079, independent of PNG compression.
const pixels = {
  'WorldMap010/base': '538c70fbfe8f4381cae9371c38f790b48cbd1c198479c0d4a9fd3629a602e7bb',
  'WorldMap011/base': '07f421b77cc17ef7af3907ee864a80172e0448e959f7f5cb309a2876764fc7f6',
  'WorldMap012/base': '7e60b0dba80ffa23a32b214cbdf7d74165d1a63443e7e39987b637c5be663a3f',
  'WorldMap020/base': 'a1c1f14022134b3c688fae51284d1e66520167ee09ed363555d602e3e05f4b08',
  'WorldMap030/base': '1369ba330d1575d6e57c5af3df74535c4eae37039a32d727b660787be43a5080',
  'WorldMap031/base': '56a04a4220ed6c7267d9f6e55ef2ceb95dcd4304bc699374f073447d9062511a',
  'WorldMap040/base': 'd07e843afc6791f2a04d3414c74a50829676237ef65b855fdfceab6909465668',
  'curPos/0': 'c0d1c449b5153683d6f07acd0692acb6d49d9ac2bcaa14c1dc825fb17fa9689c',
  'mapImage/0': '576313f472ca5443c99c30e55941afe7f8642e1801c07ee5e4666e93f3f58709',
  'mapImage/1': '0bcebc37dd73f37679b654f76dafdf49a4250e9a27e0b8241917064edfa2e906',
  'mapImage/2': 'd52c291b776b9253e8edddc47b976bf41fa0a1ac8c575bd64c9dbf3d0fb78870',
  'mapImage/3': 'f6b4eb342e97f10ea7acb2fd30951a2b33a51b5067ff3c3f21d5ff5c37384046',
};

export function verifyFrames({plan, resources}) {
  assert.deepEqual(resources.map(e => e.key), Object.keys(pixels));
  const verify = (frame, key, width, height, origin, delayMs) => {
    const entry = resources.find(e => e.key === key);
    assert.deepEqual([entry.databasePath, entry.kind, entry.namespace, entry.mime, entry.encoding],
      ['adventure', 'resource', 'resource.WorldMap', 'image/png', 'base64']);
    const bytes = Buffer.from(entry.body, 'base64');
    const image = decodePng(bytes);
    assert.deepEqual([image.width, image.height, sha(image.rgba)], [width, height, pixels[key]], key);
    assert.deepEqual([frame.width, frame.height, frame.origin, frame.delayMs], [width, height, origin, delayMs]);
    assert.deepEqual(frame.resource, {namespace: entry.namespace, key, contentVersion: 'sha256:' + sha(bytes)});
  };
  for (const [id, {background}] of Object.entries(plan.regions)) {
    const underground = id === 'WorldMap012';
    verify(background, id + '/base', 640, underground ? 469 : 470, [320, underground ? 236 : 235]);
  }
  for (const [i, size] of [20, 14, 20, 13].entries()) {
    const offset = [9, 6, 9, 6][i];
    verify(plan.mapImage[i], 'mapImage/' + i, size, size, [offset, offset]);
    verify(plan.curPos[i], 'curPos/0', 17, 35, [9, 42 - 2 * i], 180);
  }
}
