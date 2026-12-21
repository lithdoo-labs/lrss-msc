import {collectRenderResources} from './render-preparation.mjs';

/** Check exact resource revisions before publishing. Decoding remains owned by the renderer. */
export async function verifyRenderResources(data, readResource, {signal, assertCurrent} = {}) {
  const resources = collectRenderResources(data);
  const check = () => { signal?.throwIfAborted(); assertCurrent?.(); };
  check();
  const batchSize = 8;
  for (let i = 0; i < resources.length; i += batchSize) {
    await Promise.all(resources.slice(i, i + batchSize).map(async ({resource}) => {
      const found = await readResource(resource, {signal});
      if (found?.contentVersion !== resource.contentVersion) throw new Error('Changed scene resource ' + resource.key);
    }));
    check();
  }
}
