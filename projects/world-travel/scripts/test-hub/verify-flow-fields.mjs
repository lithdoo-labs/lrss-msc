/** Source/content regression: verify the shipped roots, not only executable freshness. */
import {installedAvatar} from './initial-avatar.mjs';
import {decodeEntry as decode} from './field-codec.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {backgroundPool} from '../m11/installation-content.mjs';
import {buildVictoria} from '../m11/build-victoria.mjs';
import {victoriaMaps, verifyFieldKeys} from '../m11/scope.mjs';
import {checkScope} from '../m10/scope.mjs';
import {buildCorridor} from '../m9/build-corridor.mjs';
import {refreshFlowField,FLOW_FIELD_COUNTS} from './refresh-flow-fields.mjs';
import {connectHubField} from './build.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
/** Compare every installed field against the source inputs from this build. */
export async function verifyFlowFields(payload,{victoriaRoot,base,gameRoot=process.cwd(),heliosRoot}={}){
  const root=resolve(gameRoot),old=new Map(base.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));
  const fields=new Map(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));
  const route=JSON.parse(await readFile(resolve(root,'content/test-hub/routes.json'),'utf8')),ids=new Set(fields.keys()),maps=[];let legacyFlow1=0;
  const {fields:corridor,catalog,prairieCatalog,factoryCatalog,deepCatalog}=await buildCorridor(heliosRoot,[...old.values(),fields.get('910000000')]);
  assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan'&&e.key==='m10.prairie-combat')),prairieCatalog);
  assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan'&&e.key==='m10.factory-combat')),factoryCatalog);
  assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan'&&e.key==='m10.deep-combat')),deepCatalog);
  assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan'&&e.key==='m9.west-combat')),catalog);
  verifyFieldKeys(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>e.key));
  const extra = new Set(victoriaMaps);
  const prior = [...fields.values()].filter(f=>!extra.has(f.mapId));
  checkScope(prior);
  const rebuilt = await buildVictoria(victoriaRoot,[...old.values(),fields.get('910000000'),...corridor]);
  for (const {key,catalog} of rebuilt.regions)
    assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan' && e.key===key)),catalog);
  corridor.push(...rebuilt.fields);
  const avatar = await installedAvatar(payload, root);
  const pool = backgroundPool(payload.content);
  assert.deepEqual(pool.redundant,[]);
  assert.ok(!payload.content.some(e=>e.namespace==='struct.AdventureMapSimulationPlan'));
  const expectedField = field => {
    const linked = connectHubField(field,route,ids);
    return pool.project(avatar.dress(linked));
  };
  const hub = expectedField(JSON.parse(await readFile(resolve(root,'content/test-hub/free-market-field.json'))));
  assert.deepEqual(fields.get(hub.mapId), hub);
  assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureFieldPlan'&&e.key==='bootstrap')), hub);
  for(const expected of corridor) {
    const plan = expectedField(expected);
    // Negative zero in a hidden NPC's origin serializes as zero in the installed record.
    const wire = JSON.parse(JSON.stringify(plan));
    assert.deepEqual(fields.get(expected.mapId),wire,'stale installed field '+expected.mapId);
  }
  for(const [id,previous]of old){
   const current=fields.get(id);assert.deepEqual(current.mobPlan,previous.mobPlan);assert.deepEqual(current.npcPlan,previous.npcPlan);
   if(Object.hasOwn(FLOW_FIELD_COUNTS,id)){
    assert.deepEqual(current,expectedField(await refreshFlowField(previous,{gameRoot:root})),'stale generated flow field '+id);
    const nodes=current.root.children.filter(n=>n.data?.source?.policy==='obj-flow-reference-v1');assert.equal(nodes.length,FLOW_FIELD_COUNTS[id]);
    maps.push({mapId:id,previousFieldHash:previous.hash,fieldHash:current.hash,objects:nodes.map(n=>({key:n.key,source:n.data.source,layout:n.data.layout,frames:n.data.frames.map(f=>f.frame)}))});
   }else if(id!=='222020100')assert.deepEqual(current.root,expectedField(previous).root,'unrelated static map changed '+id);
   for(const node of previous.root.children.filter(n=>n.data?.source?.flow===1)){
    const actual=current.root.children.find(n=>n.key===node.key);assert.ok(actual);
    // Restored paint units consume ranks; all legacy content/anchors/order keys
    // remain exact. The rebuilt WorldDepthPlan independently validates ordering.
    assert.deepEqual({...actual,attrs:{...actual.attrs,'stack-rank':node.attrs['stack-rank']}},node,'legacy flow1 changed');legacyFlow1++;
   }
  }
  assert.equal(legacyFlow1,100);
  const oldResources=new Set(base.content.filter(e=>e.kind==='resource').map(e=>e.namespace+'/'+e.key));
  for(const d of collectRenderResources(fields.get('910000000')))oldResources.add(d.resource.namespace+'/'+d.resource.key);
  for(const field of corridor)for(const d of collectRenderResources(field))oldResources.add(d.resource.namespace+'/'+d.resource.key);
  const nonFlowMapResources=new Set();
  const flowKeys=new Set();
  for(const [id,field]of fields){
   const isFlow=Object.hasOwn(FLOW_FIELD_COUNTS,id);
   for(const node of field.root.children){
    const target=isFlow&&node.data?.source?.policy==='obj-flow-reference-v1'?flowKeys:nonFlowMapResources;
    for(const d of collectRenderResources(node))target.add(d.resource.namespace+'/'+d.resource.key);
   }
  }
  const flowOnlyKeys=new Set([...flowKeys].filter(k=>!nonFlowMapResources.has(k)));
  const added=payload.content.filter(e=>e.kind==='resource'&&e.namespace==='resource.Map'&&!oldResources.has(e.namespace+'/'+e.key));
  const flowPngs=payload.content.filter(e=>e.kind==='resource'&&flowOnlyKeys.has(e.namespace+'/'+e.key));
  assert.ok(added.every(e=>flowOnlyKeys.has(e.namespace+'/'+e.key)),'unexpected added resource.Map entries');
  assert.equal(flowPngs.length,12);const addedBytes=flowPngs.reduce((n,e)=>n+Buffer.from(e.body,'base64').length,0);assert.equal(addedBytes,38397);
  assert.ok(flowPngs.every(e=>/^obj\/acc5\/aquaRoad\/fish\/[03]\/[0-5]$/u.test(e.key)));
  return {policy:'obj-flow-reference-v1',base:base.bundleId??'source-built M87 package',legacyFlow1,unchangedStaticMaps:old.size-3,maps,
   addedPngs:flowPngs.map(e=>({key:e.key,sha256:sha(Buffer.from(e.body,'base64'))})),addedPngBytes:addedBytes};
}
