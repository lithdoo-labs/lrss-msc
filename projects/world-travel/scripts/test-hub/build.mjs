import {installTravelSettings} from './settings-content.mjs';
import {withSimulationConfig} from '../../../shared/game-flow/simulation-config.node.mjs';
import {packMobFrames} from '../m11/mob-frames.mjs';
import {buildWorldMapContent} from './world-map-content.mjs';
import {installAvatar} from './initial-avatar.mjs';
import {compressFields} from './field-codec.mjs';
import {registerAudio, verifyAudio} from './audio-content.mjs';
import {verifyCorridorPermissions} from '../m9/render-permissions.mjs';
import {buildVictoria,verifyVictoriaPermissions} from '../m11/build-victoria.mjs';
import {compactInstallation} from '../m11/installation-content.mjs';
import {verifyFieldKeys} from '../m11/scope.mjs';
import {checkScope} from '../m10/scope.mjs';
import {buildCorridor} from '../m9/build-corridor.mjs';
/** Current playable PWA: accepted M87 content plus the source-backed Free Market test hub. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {projectionHash} from '../../../../src/content/identity/hash.mjs';
import {validateFieldPlan} from '../../systems/adventure-map/map/field-plan-model.mjs';
import {prepareAdventureField} from '../../systems/adventure-map/map/prepare-field-content.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';
import {CONTENT_SCRIPT_SOURCE_BINDINGS,bundleExecutableSource,assertExecutableGraph} from '../pwa/build-installation-bundle.mjs';
import {assertPublishableBundleContent} from '../pwa/build-staging.mjs';
import {assertInstallationBudget} from '../pwa/assert-installation-budget.mjs';
import {refreshFlowField} from './refresh-flow-fields.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),decode=e=>JSON.parse(Buffer.from(e.body,'base64'));
const record=(namespace,key,value)=>({databasePath:'adventure',kind:'record',namespace,key,mime:'application/json; charset=utf-8',encoding:'base64',body:Buffer.from(JSON.stringify(value)).toString('base64')});
export function connectHubField(field,route,publishedMapIds){
  const entries=field.portalLogicalIndex.entries.map(p=>{
    const link=route.links.find(l=>publishedMapIds.has(l.mapId) &&
      (field.mapId===route.initialMapId ? l.hubPortal===p.name : l.mapId===field.mapId && l.portal===p.name));
    const next=link?{...p,targetMap:Number(field.mapId===route.initialMapId?link.mapId:route.initialMapId),targetName:field.mapId===route.initialMapId?link.portal:link.hubPortal}:p;
    return field.mapId===route.initialMapId?{...next,enabled:next.type!==0&&next.targetName!==''&&publishedMapIds.has(String(next.targetMap))}:link?{...next,enabled:true}:next;
  });
  if(JSON.stringify(entries)===JSON.stringify(field.portalLogicalIndex.entries))return field;
  return {...field,portalLogicalIndex:{...field.portalLogicalIndex,entries},hash:projectionHash({sourceFieldHash:field.hash,route,entries})};
}
/** Compose the complete product from the admitted source inputs. */
export async function buildTestHubPayload({victoriaRoot,base,gameRoot,heliosRoot,avatar,formSkills,worldMapSource,audio,compress,reportDir}){
  assert.ok(victoriaRoot && heliosRoot && base, 'Missing World Travel region inputs');
  const root=resolve(gameRoot),read=path=>readFile(resolve(root,path));
  const gameEntryText=await withSimulationConfig(root,base.gameEntryText);
  const admission=JSON.parse(await read('content/test-hub/admission.json'));
  for(const [path,key] of [['free-market-source.json','sourceSha256'],['free-market-plan.json','npcPlanSha256'],['free-market-mob-plan.json','mobPlanSha256'],
   ['free-market-field.json','fieldSha256'],['back-layout.json','backLayoutSha256'],['routes.json','routesSha256']])
   assert.equal(sha(await read('content/test-hub/'+path)),admission[key],path);
  const route=JSON.parse(await read('content/test-hub/routes.json'));
  const content=new Map(base.content.map(e=>[e.namespace+'/'+e.key,e]));
  const fields=[];for(const e of base.content.filter(e=>e.namespace==='struct.AdventureFieldPlan'))fields.push(await refreshFlowField(decode(e),{gameRoot:root}));
  const free=JSON.parse(await read('content/test-hub/free-market-field.json'));fields.push(free);
  const ids=new Set(fields.map(f=>f.mapId));assert.equal(ids.size,fields.length);
  const put=e=>content.set(e.namespace+'/'+e.key,e);
  const sourceRoots = new Map();
  const {fields:corridor,catalog,prairieCatalog,factoryCatalog,deepCatalog}=await buildCorridor(heliosRoot,fields);
  put(record('struct.AdventureMobSkillPlan','m9.west-combat',catalog));
  put(record('struct.AdventureMobSkillPlan','m10.prairie-combat',prairieCatalog));
  put(record('struct.AdventureMobSkillPlan','m10.factory-combat',factoryCatalog));
  put(record('struct.AdventureMobSkillPlan','m10.deep-combat',deepCatalog));
  await verifyCorridorPermissions(corridor);
  const append = async (batch, source) => {
    for(const field of batch){
      const id=field.mapId;
      sourceRoots.set(id,source);
      if(id==='222020100'){
        fields[fields.findIndex(f=>f.mapId===id)]=field;
        continue;
      }
      assert.ok(!ids.has(id));
      fields.push(field);
      ids.add(id);
      put(record('struct.AdventureNpcMapPlan','map'+id,field.npcPlan));
      put(record('struct.AdventureMapSimulationPlan','map.'+id,field.mobPlan));
      const path='content/[FSDB]adventure/[struct]map.Map/map.'+id+'.json';
      put(record('struct.map.Map','map.'+id,JSON.parse(await readFile(resolve(source,path)))));
    }
  };
  await append(corridor,heliosRoot);
  checkScope(fields);
  const victoria = await buildVictoria(victoriaRoot, fields);
  await verifyVictoriaPermissions(victoria.fields);
  for (const {key,catalog} of victoria.regions) put(record('struct.AdventureMobSkillPlan',key,catalog));
  await append(victoria.fields,victoriaRoot);
  verifyFieldKeys(['bootstrap', ...fields.map(f=>'map'+f.mapId)]);
  if (avatar) installAvatar(content, avatar);
  const skillStamp = formSkills?.(content,record);
  for (const [i, field] of fields.entries()) {
   const linked = connectHubField(field,route,ids);
   const connected = avatar ? avatar.dress(linked) : linked;
   fields[i] = connected;
   put(record('struct.AdventureFieldPlan','map'+field.mapId,connected));
   if(field.mapId===route.initialMapId)put(record('struct.AdventureFieldPlan','bootstrap',connected));}
  put(record('struct.AdventureNpcMapPlan','map'+free.mapId,free.npcPlan));
  put(record('struct.AdventureMapSimulationPlan','map.'+free.mapId,free.mobPlan));
  put(record('struct.map.Map','map.'+free.mapId,JSON.parse(await read('content/[FSDB]adventure/[struct]map.Map/map.'+free.mapId+'.json'))));
  for(const field of fields)for(const d of [...collectRenderResources(field),
    ...field.mobPlan.preparedImages.map(({width,height,...resource})=>({resource,width,height}))]){
   const r=d.resource,key=r.namespace+'/'+r.key;if(content.has(key)){assert.equal('sha256:'+sha(Buffer.from(content.get(key).body,'base64')),r.contentVersion,key);continue;}
   assert.ok(['resource.Map','resource.Npc','resource.Mob','resource.MobSkill'].includes(r.namespace),'unknown extra resource '+key);
   const png=await readFile(resolve(sourceRoots.get(field.mapId) ?? root,'content/[FSDB]adventure/[resource]'+r.namespace.slice('resource.'.length)+'/'+r.key+'.png'));
   assert.equal('sha256:'+sha(png),r.contentVersion,key);assert.equal(png.readUInt32BE(16),d.width);assert.equal(png.readUInt32BE(20),d.height);
   put({databasePath:'adventure',kind:'resource',namespace:r.namespace,key:r.key,mime:'image/png',encoding:'base64',body:png.toString('base64')});
  }
  // Boss consumes source keys before World Travel canonicalizes duplicate backgrounds.
  const omittedBackgrounds = [];
  const backgrounds = [...content].filter(([,e])=>e.namespace==='resource.Map' && e.key.startsWith('back/'));
  const saved = compactInstallation(content,fields);
  for (const [id,entry] of backgrounds) if (!content.has(id)) omittedBackgrounds.push(entry);
  if (reportDir) await writeFile(resolve(reportDir,'installation-dedup.json'),JSON.stringify(saved,null,2));
  for(const [id,path] of Object.entries(CONTENT_SCRIPT_SOURCE_BINDINGS)){
   const [kind,namespace,key]=id.split('\0');put({databasePath:'adventure',kind,namespace,key,mime:'text/javascript; charset=utf-8',encoding:'base64',body:(await read(path)).toString('base64')});}
  const executables=[];for(const e of base.executables){const source=e.logicalModule==='subsystems/adventure-map.mjs'?await bundleExecutableSource(root,resolve(root,'systems/adventure-map/subsystem.mjs'),e.logicalModule):e.source;
   executables.push({...e,source,contentVersion:'sha256:'+sha(source)});}assertExecutableGraph(executables);
  const {bundleId,...inherited}=base,payload={...inherited,gameEntryText,presentation:JSON.parse(await read('presentation.json')),executables,
   content:[...content.values()].sort((a,b)=>a.namespace<b.namespace?-1:a.namespace>b.namespace?1:a.key<b.key?-1:a.key>b.key?1:0)};
  const reader={record:async(_,ns,key)=>{const e=content.get(ns+'/'+key);assert.ok(e,'missing Content '+ns+'/'+key);return {value:decode(e)};}};
  for(const id of ids){const f=await prepareAdventureField(decode(content.get('struct.AdventureFieldPlan/map'+id)),reader);validateFieldPlan(f);}
  const hub=decode(content.get('struct.AdventureFieldPlan/bootstrap'));
  for(const link of route.links){
    const a=hub.portalLogicalIndex.entries.find(p=>p.name===link.hubPortal);
    const city=decode(content.get('struct.AdventureFieldPlan/map'+link.mapId));
    const b=city.portalLogicalIndex.entries.find(p=>p.name===link.portal);
    assert.deepEqual([a.enabled,a.targetMap,a.targetName],[true,Number(link.mapId),link.portal]);
    assert.deepEqual([b.enabled,b.targetMap,b.targetName],[true,Number(route.initialMapId),link.hubPortal]);
  }
  if (audio) {
    assert.ok(compress, 'Full hub audio requires compressed fields');
    for (const entry of await audio(fields)) {
      assert.ok(!content.has(entry.namespace+'/'+entry.key), 'Duplicate audio entry '+entry.key);
      put(entry);
    }
    registerAudio(payload.presentation);
    payload.content = [...content.values()].sort((a,b)=>a.namespace<b.namespace?-1:a.namespace>b.namespace?1:a.key<b.key?-1:a.key>b.key?1:0);
  }
  if (formSkills) {
    const worldMap = buildWorldMapContent(worldMapSource, fields);
    if (reportDir) await writeFile(resolve(reportDir, 'world-map-destinations.json'), JSON.stringify(worldMap.report, null, 2));
    await installTravelSettings(payload, root, hub, formSkills, record, worldMap);
  }
  if (compress) {
    const stats = compressFields(payload.content, Boolean(audio),skillStamp);
    if (reportDir) await writeFile(resolve(reportDir,'field-codec-audit.json'),JSON.stringify(stats,null,2));
  }
  if (audio) {
    const stats = await verifyAudio(payload, root);
    if (reportDir) await writeFile(resolve(reportDir,'audio-budget.json'),JSON.stringify(stats,null,2));
  }
  const logicalPayload = {...payload, presentation:structuredClone(payload.presentation),
    content:payload.content.concat(omittedBackgrounds)};
  const packing = packMobFrames(payload);
  assertPublishableBundleContent(payload);
  const budget = assertInstallationBudget(payload);
  if (reportDir) await writeFile(resolve(reportDir,'mob-frames.json'),JSON.stringify(packing,null,2));
  return {payload, logicalPayload, packing, ...budget, initialMapId:route.initialMapId, maps:ids.size};
}
