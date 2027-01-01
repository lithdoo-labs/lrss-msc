import {installTravelSettings} from './settings-content.mjs';
import {withSimulationConfig} from '../../../shared/game-flow/simulation-config.node.mjs';
import {prepareMobAdditions} from './mob-additions.mjs';
import {bundleJsonChunks} from '../../../../tools/pwa/payload-records.mjs';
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
import {readReviewedBaseline} from './reviewed-baseline.mjs';
/** Current playable PWA: accepted M87 content plus the source-backed Free Market test hub. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const productRoot=fileURLToPath(new URL('../../',import.meta.url));
import {createHash} from 'node:crypto';
import {projectionHash} from '../../../../src/content/identity/hash.mjs';
import {validateFieldPlan} from '../../systems/adventure-map/map/field-plan-model.mjs';
import {prepareAdventureField} from '../../systems/adventure-map/map/prepare-field-content.mjs';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';
import {CONTENT_SCRIPT_SOURCE_BINDINGS,bundleExecutableSource,assertExecutableGraph} from '../pwa/build-installation-bundle.mjs';
import {buildAdventureIslandPwaStaging,assertPublishableBundleContent} from '../pwa/build-staging.mjs';
import {assertInstallationBudget} from '../pwa/assert-installation-budget.mjs';
import {refreshFlowField} from './refresh-flow-fields.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),decode=e=>JSON.parse(Buffer.from(e.body,'base64'));
export const BASELINE_SHA='0e01d7899b1f0e016ae00c40e509090b25803a241fc35a152f5561d933ede8b3';
const record=(namespace,key,value)=>({databasePath:'adventure',kind:'record',namespace,key,mime:'application/json; charset=utf-8',encoding:'base64',body:Buffer.from(JSON.stringify(value)).toString('base64')});
/** Historical base: the frozen accepted M87 package, identified by its SHA-256. */
async function frozenBase(){ return readReviewedBaseline(); }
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
/**
 * Compose the playable hub payload on top of the accepted M87 content.
 *
 * `base` is that M87 package: the frozen reviewed package by default, or the
 * package the from-source pipeline assembled in the same run. `gameRoot` is
 * where the content, the classic scripts and the production subsystem are read
 * from; the from-source pipeline passes its isolated source view.
 */
export async function buildTestHubPayload({m10=0,m11=0,victoriaRoot,outputFile='dist/adventure-island-installation-bundle.json',base,gameRoot=process.cwd(),heliosRoot,avatar,formSkills,worldMapSource,audio,compress=Boolean(audio),reportDir}={}){
  base??=await frozenBase();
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
  const ids=new Set(fields.map(f=>f.mapId));assert.equal(ids.size,123);
  const put=e=>content.set(e.namespace+'/'+e.key,e);
  const sourceRoots = new Map();
  if (m11) assert.ok(m10===4 && victoriaRoot && heliosRoot, 'Missing M11 inputs');
  if(heliosRoot){
    const {fields:corridor,catalog,prairieCatalog,factoryCatalog,deepCatalog}=await buildCorridor(heliosRoot,fields,m10);
    put(record('struct.AdventureMobSkillPlan','m9.west-combat',catalog));
    if(m10>=2) put(record('struct.AdventureMobSkillPlan','m10.prairie-combat',prairieCatalog));
    if(m10>=3) put(record('struct.AdventureMobSkillPlan','m10.factory-combat',factoryCatalog));
    if(m10>=4) put(record('struct.AdventureMobSkillPlan','m10.deep-combat',deepCatalog));
    await verifyCorridorPermissions(corridor,m10);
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
    checkScope(fields,m10);
    if (m11) {
      const victoria = await buildVictoria(victoriaRoot, fields, m11);
      await verifyVictoriaPermissions(victoria.fields);
      for (const {key,catalog} of victoria.regions) put(record('struct.AdventureMobSkillPlan',key,catalog));
      await append(victoria.fields,victoriaRoot);
      verifyFieldKeys(['bootstrap', ...fields.map(f=>'map'+f.mapId)],m11);
    }
  }
  if (avatar) installAvatar(content, avatar);
  const skillStamp = formSkills?.(content,record);
  const additions = await prepareMobAdditions({gameRoot:root, heliosRoot, victoriaRoot, fields, content});
  for (const resource of additions.resources) {
    const previous = content.get(resource.namespace + '/' + resource.key);
    if (previous) assert.equal(previous.body, resource.body, 'conflicting Mob image ' + resource.key);
    else put(resource);
  }
  for (const [i, field] of fields.entries()) {
   const linked = connectHubField(field,route,ids);
   const connected = additions.apply(avatar ? avatar.dress(linked) : linked);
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
  if (m11 >= 5) {
    const backgrounds = [...content].filter(([,e])=>e.namespace==='resource.Map' && e.key.startsWith('back/'));
    const saved = compactInstallation(content,fields);
    for (const [id,entry] of backgrounds) if (!content.has(id)) omittedBackgrounds.push(entry);
    if (reportDir) await writeFile(resolve(reportDir,'installation-dedup.json'),JSON.stringify(saved,null,2));
  }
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
    // The historical 123-map hub predates the tower corridor and both cities.
    if(!heliosRoot && !ids.has(link.mapId)){
      assert.ok(['220000000','221000000'].includes(link.mapId) && a.enabled===false);
      continue;
    }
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
  if (m11) {
    const logicalPayload = {...payload, presentation:structuredClone(payload.presentation),
      content:payload.content.concat(omittedBackgrounds)};
    const packing = packMobFrames(payload);
    assertPublishableBundleContent(payload);
    const budget = assertInstallationBudget(payload);
    if (reportDir) await writeFile(resolve(reportDir,'mob-frames.json'),JSON.stringify(packing,null,2));
    return {payload, logicalPayload, packing, ...budget, initialMapId:route.initialMapId, maps:ids.size, baselineSha256:BASELINE_SHA};
  }
  assertPublishableBundleContent(payload);const budget=assertInstallationBudget(payload);
  const output=resolve(outputFile),allowed=[resolve(productRoot,'dist'),resolve(productRoot,'.work')];assert.ok(allowed.some(p=>output.startsWith(p+'\\')||output.startsWith(p+'/')),'output must stay in dist or .work');
  await mkdir(dirname(output),{recursive:true});await writeFile(output,bundleJsonChunks(payload));
  return {outputFile:output,...budget,initialMapId:route.initialMapId,maps:ids.size,baselineSha256:BASELINE_SHA};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  if(process.argv.includes('--payload-only')){const i=process.argv.indexOf('--output');console.log(JSON.stringify(await buildTestHubPayload(i>=0?{outputFile:process.argv[i+1]}:{})));}
  else console.log(JSON.stringify(await buildAdventureIslandPwaStaging({runPayloadBuilder:buildTestHubPayload})));
}
