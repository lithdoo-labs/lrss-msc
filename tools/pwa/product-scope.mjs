import {readFileSync} from 'node:fs';

const {products} = JSON.parse(readFileSync(new URL('../../delivery/products.json', import.meta.url)));

export function productScope(id) {
  const product = products.find(item => item.id === id);
  if (!product || !/^\/pwa\/v2\/[a-z-]+\/$/.test(product.basePath)) throw Error('Missing V2 product scope: ' + id);
  return product.basePath;
}
