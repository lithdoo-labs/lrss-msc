import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {collectRenderResources} from '../../../src/presentation/rendering/render-preparation.mjs';

export const imageId = ref => ref.namespace + '/' + ref.key;
export const union = (...groups) => new Set(groups.flatMap(group => [...group]));

// Charge once per installed resource identity. Equal bytes under different keys
// can still occupy separate cache entries. Use PNG dimensions, not clip crops.
export function imageAccounting(content) {
  const images = new Map();
  for (const entry of content) {
    if (entry.mime !== 'image/png') continue;
    const bytes = Buffer.from(entry.body, 'base64');
    const version = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    const key = imageId(entry);
    assert.ok(!images.has(key), key);
    images.set(key, {version, width, height, raw:bytes.length, rgba:4*width*height});
  }
  function checked(ref) {
    const key = imageId(ref);
    assert.equal(images.get(key)?.version, ref.contentVersion, key);
    return key;
  }
  function frames(resources) {
    return new Set(resources.map(({resource, width, height}) => {
      const key = checked(resource);
      const png = images.get(key);
      assert.equal(png.width, width, key);
      assert.equal(png.height, height, key);
      return key;
    }));
  }
  function measure(keys) {
    let rgba = 0, raw = 0;
    for (const key of keys) {
      const image = images.get(key);
      assert.ok(image, key);
      rgba += image.rgba;
      raw += image.raw;
    }
    return {images:keys.size, rgba, raw};
  }
  return {checked, frames, measure, render:data => new Set(collectRenderResources(data).map(d => checked(d.resource)))};
}

// The largest count, decoded size and PNG size need not have the same witness.
export function recordPeaks(peaks, value, witness) {
  for (const metric of ['images','rgba','raw']) {
    if (!peaks[metric] || value[metric] > peaks[metric][metric]) peaks[metric] = {...witness, ...value};
  }
}

export function marketCosts({measure, render}, scene, players, previews) {
  const panel = {}, swap = {};
  const ids = Object.keys(players);
  assert.deepEqual(Object.keys(previews).sort(), [...ids].sort());
  const menus = Object.fromEntries(ids.map(id => [id, render(previews[id])]));
  for (const active of ids) {
    for (const next of ids) {
      recordPeaks(panel, measure(union(scene, players[active], menus[next])), {active, next});
      if (active !== next) recordPeaks(swap, measure(union(scene, players[active], players[next])), {active, next});
    }
  }
  return {panel, swap};
}
