// Installed only in World Travel releases that include packed Mob frames.
// This function is shipped verbatim as a classic presentation script. Keep
// its dependencies local so it can run before any component is registered.
export function installMobFrameDirectory(groups) {
  const slices = new Map();
  for (const [key, contentVersion, frames] of groups) {
    const pack = {key, contentVersion, namespace:'resource.MobFrames'};
    let offset = 0;
    for (const [, image, length, version, width, height] of frames) {
      const start = offset;
      offset += length;
      if (slices.has(image)) throw new Error('Duplicate Mob frame ' + image);
      slices.set(image, {
        ...pack, version,
        async extract(result, signal) {
          if (signal?.aborted) throw new DOMException('Mob frame cancelled', 'AbortError');
          if (result.mime !== 'application/vnd.world-travel.mob-frames' ||
              result.contentVersion !== contentVersion || result.bytes.byteLength !== offset) {
            throw new Error('Mob frame group mismatch ' + key);
          }
          const raw = result.bytes instanceof ArrayBuffer ? new Uint8Array(result.bytes) : result.bytes;
          // Do not retain the backing group in the logical image cache.
          const bytes = new Uint8Array(raw.subarray(start, start + length));
          const view = new DataView(bytes.buffer);
          if (view.getUint32(16) !== width || view.getUint32(20) !== height) {
            throw new Error('Mob frame dimensions changed ' + image);
          }
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          if (signal?.aborted) throw new DOMException('Mob frame cancelled', 'AbortError');
          const hash = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
          if ('sha256:' + hash !== version) throw new Error('Mob frame digest mismatch ' + image);
          return {bytes, mime:'image/png', contentVersion:version};
        },
      });
    }
  }
  Object.defineProperty(globalThis, Symbol.for('adventure-island.resource-slices.v1'), {
    value(namespace, key, version) {
      if (namespace !== 'resource.Mob') return;
      const slice = slices.get(key);
      if (slice && slice.version === version) return slice;
    },
  });
}
