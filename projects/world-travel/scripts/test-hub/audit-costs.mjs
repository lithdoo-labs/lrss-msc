import {readInstallation} from '../../../../tools/pwa/offline-release.mjs';
import {ordinaryMaps} from '../m10/scope.mjs';
/** All map pairs from the final serialized hub installation. */
import {verifyFormSkills} from './verify-form-skills.mjs';
import {decodeEntry as decode} from './field-codec.mjs';
import assert from 'node:assert/strict';
import {deepMapStamps} from '../../systems/adventure-map/combat/mob/deep-map-stamps.mjs';
import {renderActions} from '../../systems/adventure-map/presentation/mob-images.mjs';
import {factoryMapStamps} from '../../systems/adventure-map/combat/mob/factory-map-stamps.mjs';
import {prairieMapStamps} from '../../systems/adventure-map/combat/mob/prairie-map-stamps.mjs';
import {westMapStamps} from '../../systems/adventure-map/combat/mob/west-map-stamps.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {collectRenderResources} from '../../../../src/presentation/rendering/render-preparation.mjs';
import {assertInstallationBudget} from '../pwa/assert-installation-budget.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex'),id=e=>e.namespace+'/'+e.key;
/** Identity of the reviewed M8.6 budget report (design/references/M8.6-DR07-FINAL.json). */
export const M86_BUDGET_SHA256='b87e38fe8681031c5e520b8f982c8720d9cdf16012070091a8e29974bfa7ab38';
/**
 * Measure the hub installation against the reviewed M8.6 envelopes.
 *
 * `skillEnvelope(a,b)` returns the reviewed skill images/RGBA of a map pair,
 * `m86Map(mapId)` the reviewed per-map manifest and active-skill envelope. The
 * historical CLI reads both from the frozen reports; the from-source pipeline
 * reads them from the committed M8.6 report after the source-built package
 * reproduced its scene closures.
 */
export async function auditHubCosts({payload,fileSha256,fileBytes,skillEnvelope,m86Map,helios=false,m10=0}){
  const equivalent = new Map([['910000000','222000000']]);
  if (m10) assert.ok(helios);
  const added = ordinaryMaps(m10);
  const regionalSkills = new Map();
  const regionStamps = {...(m10>=2 && prairieMapStamps), ...(m10>=3 && factoryMapStamps), ...(m10>=4 && deepMapStamps)};
  const regionIds = Object.keys(regionStamps);
  for (const id of ordinaryMaps(Math.min(m10,1))) equivalent.set(id, '222000000');
  if(helios){
    for(const id of ['222020110','222020111','222020210','222020211','220000500','220000000'])equivalent.set(id,'222000000');
    for(const id of ['222020200','222020300'])equivalent.set(id,'222020100');
  }
  const west = helios ? Object.keys(westMapStamps) : [];
  const sourceId = id => west.includes(id) || regionIds.includes(id) ? '222020100' : equivalent.get(id) ?? id;
  const images=new Map(payload.content.filter(e=>e.mime==='image/png').map(e=>{const b=Buffer.from(e.body,'base64');return [id(e),{width:b.readUInt32BE(16),height:b.readUInt32BE(20),raw:b.length,version:'sha256:'+sha(b)}];}));
  const player=new Set(payload.content.filter(e=>e.mime==='image/png'&&['resource.Skill','resource.Effect'].includes(e.namespace)).map(id));
  for(const e of payload.content.filter(e=>e.namespace==='struct.AdventureAvatarPlan'))for(const d of collectRenderResources(decode(e)))player.add(id(d.resource));
  for (const e of payload.content.filter(e=>e.namespace==='struct.AdventureLoadouts' && e.key==='dragon-knight'))
    for (const d of collectRenderResources(decode(e))) player.add(id(d.resource));
  const fields=new Map(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));assert.equal(fields.size,helios?180+added.length:123);
  // Every western template has zero MobSkill actions. Prove the full skill preload
  // matches the existing Retz envelope before reusing its skill-only pair costs.
  const skills=m=>m.preparedImages.filter(r=>r.namespace==='resource.MobSkill').sort((a,b)=>id(a).localeCompare(id(b)));
  for(const mapId of west){
    const m=fields.get(mapId).mobPlan,base=fields.get(sourceId(mapId)).mobPlan;
    assert.equal(m.compatibilityStamp,westMapStamps[mapId]);
    assert.ok(m.templates.every(t=>!t.skillBindings.length&&!t.skillResources.length));
    assert.deepEqual(skills(m),skills(base));
    for(const k of ['skillPreparationResources','playerStatusResources','ordinaryPolicy','attackPolicy'])assert.deepEqual(m[k],base[k]);
  }
  // Retz supplies the shared status preload. Add the union of all regional
  // attack, cast and summon frames, including guards without native placements.
  for(const mapId of regionIds){
    const m=fields.get(mapId).mobPlan,base=fields.get(sourceId(mapId)).mobPlan;
    assert.equal(m.compatibilityStamp,regionStamps[mapId]);
    for(const k of ['skillPreparationResources','playerStatusResources','ordinaryPolicy','attackPolicy'])assert.deepEqual(m[k],base[k]);
    const resources=new Set(m.templates.flatMap(t=>[
      ...t.auxiliaryResources, ...t.skillResources,
      ...t.skillBindings.flatMap(b=>renderActions(t)[b.action].frames.map(f=>f.resource)),
    ]).map(id));
    const prepared=new Set(m.preparedImages.map(id));
    for(const key of resources) assert.ok(prepared.has(key),key);
    regionalSkills.set(mapId,resources);
  }
  for(const [mapId,reference] of equivalent){
    for(const key of ['templates','preparedImages','skillPreparationResources','playerStatusResources','attackPolicy','skillContentStamp','ordinaryPolicy'])
      assert.deepEqual(fields.get(mapId).mobPlan[key],fields.get(reference).mobPlan[key],mapId+' combat envelope '+key);
  }
  const measure=set=>{let rgba=0,raw=0;for(const key of set){const i=images.get(key);assert.ok(i,key);rgba+=i.width*i.height*4;raw+=i.raw;}return {images:set.size,rgba,raw};};
  // The reviewed monster envelopes include the same player manifest exactly once.
  // Replace that component for each individual scene and overlap, including all three forms.
  const manifests = await verifyFormSkills(payload);
  function playerCost(frames) {
    for (const {resource,width,height} of frames) {
      const png=images.get(id(resource));
      assert.equal(png.version,resource.contentVersion);
      assert.equal(png.width,width);
      assert.equal(png.height,height);
    }
    return measure(new Set(frames.map(f=>id(f.resource))));
  }
  const previous = manifests && playerCost(manifests.previous), current = manifests && playerCost(manifests.current);
  // Only the equipped role crosses a portal. Budget the larger value in each dimension.
  for (const frames of manifests?.variants ?? []) {
    const cost = playerCost(frames);
    for (const k of Object.keys(current)) current[k] = Math.max(current[k],cost[k]);
  }
  function replacePlayer(cost) {
    if (!current) return cost;
    const result={...cost};
    for (const k of ['images','raw','rgba','declarations']) if (k in cost) {
      const field=k==='declarations'?'images':k;
      result[k]+=current[field]-previous[field];
    }
    return result;
  }
  function withPrairie(cost,...mapIds) {
    const extra=measure(new Set(mapIds.flatMap(k=>[...regionalSkills.get(k)??[]])));
    const result={...replacePlayer(cost)};
    for(const k of ['images','raw','rgba','declarations']) if(k in result)result[k]+=extra[k==='declarations'?'images':k];
    return result;
  }
  const maps=[];for(const f of fields.values()){
    const whole=new Set(player),npc=new Set(f.npcPlan.resourceManifest.map(id));
    for(const r of [...collectRenderResources(f).map(d=>d.resource),...f.mobPlan.preparedImages]){assert.equal(images.get(id(r))?.version,r.contentVersion,id(r));whole.add(id(r));}
    const n=measure(npc),w=measure(whole),baseline=m86Map(sourceId(f.mapId));assert.ok(baseline);
    const prior={manifest:withPrairie(baseline.manifest,f.mapId),activeSkill:withPrairie(baseline.activeSkill,f.mapId)};
    assert.ok(n.images<=384&&n.rgba<=48*1024*1024);
    assert.ok(prior.manifest.images<=256&&prior.manifest.rgba<=32*1024*1024);assert.ok(prior.activeSkill.images<=256&&prior.activeSkill.rgba<=32*1024*1024);
    assert.ok(w.rgba<=256*1024*1024&&w.raw<=64*1024*1024);maps.push({mapId:f.mapId,whole,npc,scene:w,npcCost:n,skillManifest:prior.manifest,activeSkill:prior.activeSkill});
  }
  const pairs=[];let peak=null,peakNpc=null;for(let i=0;i<maps.length;i++)for(let j=i;j<maps.length;j++){
    const a=maps[i],b=maps[j],scene=measure(new Set([...a.whole,...b.whole])),npc=measure(new Set([...a.npc,...b.npc]));
    const key=[a.mapId,b.mapId].map(sourceId).sort().join('/'),skill=withPrairie(skillEnvelope(key),a.mapId,b.mapId);assert.ok(skill,key);
    assert.ok(scene.rgba<=256*1024*1024&&scene.raw<=64*1024*1024);assert.ok(npc.images<=512&&npc.rgba<=64*1024*1024);assert.ok(skill.images<=320&&skill.rgba<=32*1024*1024);
    const row={a:a.mapId,b:b.mapId,scene,npc,skill:{images:skill.images,rgba:skill.rgba,sourcePair:key}};pairs.push(row);if(!peak||scene.rgba>peak.scene.rgba)peak=row;if(!peakNpc||npc.rgba>peakNpc.npc.rgba)peakNpc=row;
  }assert.equal(pairs.length,fields.size*(fields.size+1)/2);
  return {bundleId:payload.bundleId,sha256:fileSha256,fileBytes,installationBudget:assertInstallationBudget(payload),maps:maps.map(({whole,npc,skill,...r})=>r),pairs,
    peakScene:peak,peakNpc,issues:[],playerSkillCost:current,skillAccounting:current?'Replaced the M86 player manifest with all Travel forms in each audited monster envelope. Added the union of prairie cast and auxiliary resources when present.':'Skill envelopes are the reviewed M8.6 pair values, inherited only after the source-built package reproduced every M8.6 scene closure; the empty Free Market has the identical combat/resource envelope as empty 222000000. Scene and NPC costs are reconstructed from the final PNGs.',
    canvas:'Existing M87 per-Canvas gates retained; the static 2493x340 Back is losslessly split into 1247x340 + 1246x340; exact reconstruction tested. Higher-DPR refusals retained.'};
}
/** Read the reviewed envelopes from the committed M8.6 budget report. */
export async function readReviewedEnvelopes(path='design/references/M8.6-DR07-FINAL.json'){
  const text=await readFile(path,'utf8');assert.equal(sha(text.replace(/\r\n/gu,'\n')),M86_BUDGET_SHA256,'reviewed M8.6 budget report');
  const report=JSON.parse(text),columns=report.pairColumns;
  const skill=new Map(report.pairs.map(row=>[[row[0],row[1]].sort().join('/'),{images:row[columns.indexOf('skillImages')],rgba:row[columns.indexOf('skillRGBA')]}]));
  const scene=new Map(report.pairs.map(row=>[[row[0],row[1]].sort().join('/'),row[columns.indexOf('rgba')]]));
  const maps=new Map(report.maps.map(m=>[m.mapId,m]));
  return {skillEnvelope:key=>skill.get(key),scenePair:(a,b)=>scene.get([a,b].sort().join('/')),m86Map:mapId=>maps.get(mapId)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const bytes=await readInstallation('dist/staging/adventure-island'),p=JSON.parse(bytes);
  const oldRecord=JSON.parse(await readFile('design/references/M8.7-DR07-PUBLICATION-COSTS-VERIFICATION.json'));
  const oldCostPath='.work/m87-dr07/final-v2/costs.json',oldCostBytes=await readFile(oldCostPath);assert.equal(sha(oldCostBytes),oldRecord.artifacts[oldCostPath].sha256);
  const previous=JSON.parse(oldCostBytes),oldPair=new Map(previous.pairs.map(r=>[[r.a,r.b].sort().join('/'),r]));
  const m86Bytes=await readFile('.work/m8.6-dr07/audit-cXHyo6/M8.6-DR07-FINAL.json');assert.equal(sha(m86Bytes),M86_BUDGET_SHA256);
  const oldMap=new Map(JSON.parse(m86Bytes).maps.map(m=>[m.mapId,m]));
  const baseBytes=await readFile('.work/m87-dr07/final-v2/staging/installation-bundle.json');assert.equal(sha(baseBytes),oldRecord.installation.sha256);
  const oldFields=JSON.parse(baseBytes).content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(decode),fields=new Map(p.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));
  for(const f of oldFields)assert.deepEqual(fields.get(f.mapId).mobPlan,f.mobPlan,'existing combat plan changed');
  const free=fields.get('910000000').mobPlan,village=fields.get('222000000').mobPlan;
  for(const k of ['templates','placements','preparedImages','skillPreparationResources','playerStatusResources','attackPolicy','skillContentStamp','ordinaryPolicy'])assert.deepEqual(free[k],village[k],'empty hub combat envelope '+k);
  const report=await auditHubCosts({payload:p,fileSha256:sha(bytes),fileBytes:bytes.length,
    skillEnvelope:key=>{const prior=oldPair.get(key);assert.ok(prior);return {images:prior.skillImages,rgba:prior.skillRgba};},m86Map:mapId=>oldMap.get(mapId)});
  await mkdir('.work/test-hub',{recursive:true});await writeFile('.work/test-hub/costs.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({maps:report.maps.length,pairs:report.pairs.length,peakScene:report.peakScene,installation:report.installationBudget,sha256:report.sha256}));
}
