import {readFileSync} from 'node:fs';

const {products} = JSON.parse(readFileSync(new URL('../../delivery/products.json', import.meta.url)));

export function productScope(id) {
  const product = products.find(item => item.id === id);
  if (!product || product.basePath !== '/pwa/v3/' + id + '/') throw Error('Missing V3 product scope: ' + id);
  return product.basePath;
}
