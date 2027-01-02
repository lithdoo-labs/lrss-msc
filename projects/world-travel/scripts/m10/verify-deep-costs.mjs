/** Distinguish a real portal transition from arbitrary co-residency of two scenes. */
import assert from 'node:assert/strict';
import {installedBundleDigest, readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {verifyFieldKeys} from '../m11/scope.mjs';
import { readFile } from 'node:fs/promises';
import { collectRenderResources } from '../../../../src/presentation/rendering/render-preparation.mjs';
import { decodeEntry } from '../test-hub/field-codec.mjs';
import batches from './maps.json' with {type:'json'};

const payload=await readInstalledBundle(process.argv[2] ?? 'dist/staging/adventure-island');
const costs=JSON.parse(await readFile(process.argv[3] ?? '.work/source-build/out/hub-costs.json'));
assert.equal(costs.bundleId, payload.bundleId);
assert.equal(costs.sha256,installedBundleDigest(payload).sha256);
assert.deepEqual(costs.issues,[]);
const records=payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan');
const {maps,pairs}=verifyFieldKeys(records.map(e=>e.key));
assert.equal(costs.pairs.length,pairs);
const fields=new Map(records.filter(e=>e.key!=='bootstrap').map(e=>[e.key.slice(3),decodeEntry(e)]));
const deep=new Set(batches[4]), links=new Set();
const key=(a,b)=>[a,b].sort().join('/');
for (const [id,field] of fields) for (const p of field.portalLogicalIndex.entries) {
  const to=String(p.targetMap);
  if (p.enabled && id!==to && (deep.has(id)||deep.has(to))) links.add(key(id,to));
}
const involved=costs.pairs.filter(p=>deep.has(p.a)||deep.has(p.b));
const linked=involved.filter(p=>links.has(key(p.a,p.b)));
assert.equal(involved.length,(maps-deep.size)*deep.size+deep.size*(deep.size+1)/2);
assert.equal(links.size,25);
assert.equal(linked.length,links.size);
const maxima=rows=>Object.fromEntries(['scene','npc','skill'].map(k=>{
  const p=rows.reduce((a,b)=>a[k].rgba>=b[k].rgba?a:b);
  return [k,{pair:[p.a,p.b],bytes:p[k].rgba,images:p[k].images}];
}));
const peak=maxima(linked);
const [from,to]=peak.scene.pair.map(id=>fields.get(id));
const door=from.portalLogicalIndex.entries.find(p=>p.enabled&&String(p.targetMap)===to.mapId);
const images=new Map();
for (const f of [from,to]) {
  for (const {resource,width,height} of collectRenderResources(f))
    images.set(resource.namespace+'/'+resource.key,width*height*4);
  for (const r of f.mobPlan.preparedImages) images.set(r.namespace+'/'+r.key,r.width*r.height*4);
}
console.log(JSON.stringify({all:maxima(costs.pairs),involved:involved.length,deep:maxima(involved),
  linked:linked.length,peak,door:{name:door.name,x:door.x,y:door.y,target:door.targetName},
  largestFieldImages:[...images].sort((a,b)=>b[1]-a[1]).slice(0,10)},null,2));
