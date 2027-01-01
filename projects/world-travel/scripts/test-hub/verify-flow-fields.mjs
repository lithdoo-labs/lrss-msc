/** Source/content regression: verify the shipped roots, not only executable freshness. */
import {installedAvatar} from './initial-avatar.mjs';
import {prepareMobAdditions} from './mob-additions.mjs';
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
import {connectHubField,BASELINE_SHA} from './build.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
/**
 * `base` is the accepted M87 package the hub was composed on: the frozen
 * reviewed package by default, or the package the from-source pipeline
 * assembled in the same run. `gameRoot` is where the routes and the flow-map
 * source are read from.
 */
export async function verifyFlowFields(payload,{m10=0,m11=0,victoriaRoot,base,gameRoot=process.cwd(),heliosRoot}={}){
  if(base===undefined){const bytes=await readFile('.work/m87-dr07/final-v2/staging/installation-bundle.json');assert.equal(sha(bytes),BASELINE_SHA);base=JSON.parse(bytes);}
  const root=resolve(gameRoot),old=new Map(base.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));
  const fields=new Map(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));
  const route=JSON.parse(await readFile(resolve(root,'content/test-hub/routes.json'),'utf8')),ids=new Set(fields.keys()),maps=[];let legacyFlow1=0;
  const {fields:corridor,catalog,prairieCatalog,factoryCatalog,deepCatalog}=heliosRoot ? await buildCorridor(heliosRoot,[...old.values(),fields.get('910000000')],m10) : {fields:[]};
  if(m10>=2)assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan'&&e.key==='m10.prairie-combat')),prairieCatalog);
  if(m10>=3)assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan'&&e.key==='m10.factory-combat')),factoryCatalog);
  if(m10>=4)assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan'&&e.key==='m10.deep-combat')),deepCatalog);
  if(heliosRoot)assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan'&&e.key==='m9.west-combat')),catalog);
  if (m11) {
    assert.ok(m10===4 && heliosRoot && victoriaRoot);
    verifyFieldKeys(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>e.key),m11);
    const extra = new Set(victoriaMaps(m11));
    const prior = [...fields.values()].filter(f=>!extra.has(f.mapId));
    checkScope(prior,m10);
    const rebuilt = await buildVictoria(victoriaRoot,[...old.values(),fields.get('910000000'),...corridor],m11);
    for (const {key,catalog} of rebuilt.regions)
      assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureMobSkillPlan' && e.key===key)),catalog);
    corridor.push(...rebuilt.fields);
  } else if (heliosRoot) checkScope([...fields.values()],m10);
  else assert.equal(fields.size,123);
  const avatar = heliosRoot ? await installedAvatar(payload, root) : null;
  const pool=m11>=5 ? backgroundPool(payload.content) : null;
  if (pool) {
    assert.deepEqual(pool.redundant,[]);
    assert.ok(!payload.content.some(e=>e.namespace==='struct.AdventureMapSimulationPlan'));
  }
  const content = new Map(payload.content.map(e => [e.namespace + '/' + e.key, e]));
  const additions = await prepareMobAdditions({gameRoot:root, heliosRoot, victoriaRoot, fields:[...old.values(), ...corridor], content});
  for (const image of additions.resources) {
    assert.equal(content.get(image.namespace + '/' + image.key)?.body, image.body, 'stale Mob image ' + image.key);
  }
  const expectedField = field => {
    const linked = connectHubField(field,route,ids);
    const plan=additions.apply(avatar ? avatar.dress(linked) : linked);
    return pool ? pool.project(plan) : plan;
  };
  if (avatar) {
    const hub = expectedField(JSON.parse(await readFile(resolve(root,'content/test-hub/free-market-field.json'))));
    assert.deepEqual(fields.get(hub.mapId), hub);
    assert.deepEqual(decode(payload.content.find(e=>e.namespace==='struct.AdventureFieldPlan'&&e.key==='bootstrap')), hub);
  }
  for(const expected of corridor) {
    const plan = expectedField(expected);
    // Negative zero in a hidden NPC's origin serializes as zero in the installed record.
    const wire = m11 ? JSON.parse(JSON.stringify(plan)) : plan;
    assert.deepEqual(fields.get(expected.mapId),wire,'stale installed field '+expected.mapId);
  }
  for(const [id,previous]of old){
   const current=fields.get(id);assert.deepEqual(current.mobPlan,previous.mobPlan);assert.deepEqual(current.npcPlan,previous.npcPlan);
   if(Object.hasOwn(FLOW_FIELD_COUNTS,id)){
    assert.deepEqual(current,expectedField(await refreshFlowField(previous,{gameRoot:root})),'stale generated flow field '+id);
    const nodes=current.root.children.filter(n=>n.data?.source?.policy==='obj-flow-reference-v1');assert.equal(nodes.length,FLOW_FIELD_COUNTS[id]);
    maps.push({mapId:id,previousFieldHash:previous.hash,fieldHash:current.hash,objects:nodes.map(n=>({key:n.key,source:n.data.source,layout:n.data.layout,frames:n.data.frames.map(f=>f.frame)}))});
   }else if(!(heliosRoot && id==='222020100')){
    const expected = expectedField(previous);
    assert.deepEqual(current.root,expected.root,'unrelated static map changed '+id);
    for (const key of ['mobMotion','mobFirstAttack','mobPoison','mobSuccessors','mobGroundAttacks','mobAreaBuff','mobVisualSlots',
      'mobPursuit','mobDisplay','mobAttackVisuals','mobRemoval']) {
      assert.deepEqual(current[key],expected[key],'stale '+key+' '+id);
    }
   }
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
  return {policy:'obj-flow-reference-v1',base:base.bundleId??'source-built M87 package',legacyFlow1,unchangedStaticMaps:old.size-(heliosRoot?3:2),maps,
   addedPngs:flowPngs.map(e=>({key:e.key,sha256:sha(Buffer.from(e.body,'base64'))})),addedPngBytes:addedBytes};
}
