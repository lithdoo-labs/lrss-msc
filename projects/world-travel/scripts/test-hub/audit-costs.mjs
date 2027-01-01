import {victoriaRegions} from '../../systems/adventure-map/combat/mob/victoria-map-stamps.mjs';
import {victoriaMaps} from '../m11/scope.mjs';
import {installedBundleDigest,readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {ordinaryMapEnvelope} from '../pwa/mob-ordinary-publication-budget.mjs';
import {SKILL_PRELOAD_LIMITS} from '../../../../src/presentation/components/ms-skill-visual/src/skill-preload-policy.mjs';
import {HANDOFF_IMAGES} from '../../../../src/presentation/components/ms-skill-visual/src/handoff-cache.mjs';
import {ordinaryMaps} from '../m10/scope.mjs';
/** All map pairs from the final serialized hub installation. */
import {verifyFormSkills} from './verify-form-skills.mjs';
import {decodeEntry as decode} from './field-codec.mjs';
import assert from 'node:assert/strict';
import {deepMapStamps} from '../../systems/adventure-map/combat/mob/deep-map-stamps.mjs';
import {renderActions} from '../../systems/adventure-map/presentation/mob-images.mjs';
import {prepareSkillField} from '../../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {factoryMapStamps} from '../../systems/adventure-map/combat/mob/factory-map-stamps.mjs';
import {prairieMapStamps} from '../../systems/adventure-map/combat/mob/prairie-map-stamps.mjs';
import {westMapStamps} from '../../systems/adventure-map/combat/mob/west-map-stamps.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {imageAccounting, marketCosts, recordPeaks, union} from '../../../shared/avatar-presets/resource-audit.mjs';
import {expandMobFrames} from '../m11/mob-frames.mjs';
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
export async function auditHubCosts({payload,fileSha256,fileBytes,skillEnvelope,m86Map,helios=false,m10=0,m11=0}){
  const equivalent = new Map([['910000000','222000000']]);
  if (m10) assert.ok(helios);
  const added = [...ordinaryMaps(m10),...victoriaMaps(m11)];
  const regionStamps = {...Object.assign({}, ...victoriaRegions.slice(0,m11).map(r=>r.maps)), ...(m10>=2 && prairieMapStamps), ...(m10>=3 && factoryMapStamps), ...(m10>=4 && deepMapStamps)};
  const regionIds = Object.keys(regionStamps);
  for (const id of ordinaryMaps(Math.min(m10,1))) equivalent.set(id, '222000000');
  if(helios){
    for(const id of ['222020110','222020111','222020210','222020211','220000500','220000000'])equivalent.set(id,'222000000');
    for(const id of ['222020200','222020300'])equivalent.set(id,'222020100');
  }
  const west = helios ? Object.keys(westMapStamps) : [];
  const sourceId = id => west.includes(id) || regionIds.includes(id) ? '222020100' : equivalent.get(id) ?? id;
  const installationBudget = assertInstallationBudget(payload);
  payload = expandMobFrames(payload);
  const accounting = imageAccounting(payload.content);
  const {frames, render, checked, measure} = accounting;
  const defaults = render(payload.content.filter(e=>e.namespace==='struct.AdventureAvatarPlan').map(decode));
  const preview = payload.content.find(e=>e.namespace==='struct.AdventureLoadouts' && e.key==='preview');
  const fields=new Map(payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').map(e=>{const f=decode(e);return [f.mapId,f];}));assert.equal(fields.size,helios?180+added.length:123);
  // Every western template has zero MobSkill actions. Prove the full skill preload
  // matches the existing Retz envelope before accepting its source identity.
  const skills=m=>m.preparedImages.filter(r=>r.namespace==='resource.MobSkill').sort((a,b)=>id(a).localeCompare(id(b)));
  for(const mapId of west){
    const m=fields.get(mapId).mobPlan,base=fields.get(sourceId(mapId)).mobPlan;
    assert.equal(m.compatibilityStamp,westMapStamps[mapId]);
    assert.ok(m.templates.every(t=>!t.skillBindings.length&&!t.skillResources.length));
    assert.deepEqual(skills(m),skills(base));
    for(const k of ['skillPreparationResources','playerStatusResources','ordinaryPolicy','attackPolicy'])assert.deepEqual(m[k],base[k]);
  }
  // Regional attack, cast and summon frames (including unplaced guards)
  // are already in preparedImages. Check closure without charging them again.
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
  }
  for(const [mapId,reference] of equivalent){
    for(const key of ['templates','preparedImages','skillPreparationResources','playerStatusResources','attackPolicy','skillContentStamp','ordinaryPolicy'])
      assert.deepEqual(fields.get(mapId).mobPlan[key],fields.get(reference).mobPlan[key],mapId+' combat envelope '+key);
  }
  const manifests = await verifyFormSkills(payload);
  const drops = payload.content.find(e=>e.namespace==='struct.AdventureDropPlan');
  const dropImages = drops ? render(decode(drops).clips) : new Set();
  if (manifests) frames(manifests.previous);
  const players = {}, roles = {};
  const peaks = {scene:{}, manifest:{}, single:{}, skill:{}};
  for (const [role, data] of Object.entries(manifests?.byRole ?? {legacy:{frames:[], avatar:null}})) {
    // Archived packages predate form manifests. Keep their original all-player
    // scene accounting and the reviewed M86 skill costs below.
    const skills = manifests ? frames(data.frames) : new Set(payload.content
      .filter(e => e.mime === 'image/png' && ['resource.Skill','resource.Effect'].includes(e.namespace)).map(id));
    const avatar = role === 'brawler' || role === 'legacy' ? defaults : render(data.avatar);
    players[role] = union(avatar, skills);
    roles[role] = {player:measure(players[role]), skill:measure(skills)};
  }
  const owned = union(...Object.values(players));
  const current = manifests && Object.fromEntries(['images','rgba','raw'].map(metric =>
    [metric, Math.max(...Object.values(roles).map(r => r.skill[metric]))]));
  // Scene and monster dependencies are disjoint from the player sets (checked below).
  // Add their measured costs once per role without rewalking every map's textures.
  const add = (a,b) => ({images:a.images+b.images, rgba:a.rgba+b.rgba, raw:a.raw+b.raw});
  function evaluate(base, category, witness) {
    const result = {};
    for (const [role, costs] of Object.entries(roles)) {
      const cost = add(base, category === 'scene' ? costs.player : costs.skill);
      recordPeaks(result, cost, {...witness,role});
      recordPeaks(peaks[category], cost, {...witness,role});
    }
    return result;
  }
  // Ordinary casts and balls coexist. Contact protection permits only one
  // incoming hit clip. During handoff the arriving map owns its manifest only.
  function activeCosts(from, to, category) {
    const retained = union(from.active, to.skill);
    const base = measure(retained);
    const result = {};
    for (const keys of from.hits.values()) {
      const hit = keys.values().next().value ?? null;
      const extra = measure(new Set([...keys].filter(k=>!retained.has(k))));
      const costs = evaluate(add(base,extra), category, {from:from.mapId,to:to.mapId,hit});
      for (const [metric,value] of Object.entries(costs))
        if (!result[metric] || result[metric][metric]<value[metric]) result[metric] = value;
    }
    return result;
  }
  const maximum = costs => Object.fromEntries(Object.entries(costs).map(([metric,cost])=>[metric,cost[metric]]));
  const catalogs = new Map(payload.content.filter(e => e.namespace === 'struct.AdventureMobSkillPlan')
    .map(e => [e.key, decode(e)]));
  const reader = {record:async (_, namespace, key) => {
    assert.equal(namespace,'struct.AdventureMobSkillPlan');
    return {value:catalogs.get(key)};
  }};
  const maps=[];
  for(const raw of fields.values()){
    // Keep the historic comparisons above on the sealed inputs. Charge each
    // new preload against the same derived plan that gameplay actually uses.
    const f = raw.mobMotion || raw.mobFirstAttack || raw.mobPoison || raw.mobAreaBuff || raw.mobVisualSlots || raw.mobSuccessors || raw.mobGroundAttacks ||
      raw.mobPursuit || raw.mobDisplay || raw.mobAttackVisuals || raw.mobRemoval
      ? await prepareSkillField(raw,reader) : raw;
    const children = f.root.children.filter(n => n.key !== 'player:adventure');
    const whole = render({...f, root:{...f.root, children}});
    for (const key of dropImages) whole.add(key);
    const npc = new Set(f.npcPlan.resourceManifest.map(checked));
    for (const r of f.mobPlan.preparedImages) whole.add(checked(r));
    for (const key of whole) assert.ok(!owned.has(key), 'shared player/scene dependency ' + key);
    const skill = new Set(skills(f.mobPlan).map(checked));
    const active = union(skill,dropImages), hits = new Map([['none',new Set()]]);
    const plan = f.mobPlan;
    const successors = Object.values(plan.successors ?? {}).flat().map(templateId => ({templateId}));
    const possibleSources = successors.length
      ? {...plan, placements:[...plan.placements, ...successors]} : plan;
    for (const {kinds} of ordinaryMapEnvelope({mobPlan:possibleSources}).sources) {
      for (const clip of [...kinds.effect,...kinds.ball]) for (const key of frames(clip.frames)) active.add(key);
      for (const clip of kinds.hit) {
        const keys = frames(clip.frames);
        hits.set(JSON.stringify([...keys]),keys);
      }
    }
    for (const key of union(active,...hits.values())) assert.ok(whole.has(key),key);
    const mapId = f.mapId, npcCost = measure(npc);
    const reference = m86Map(sourceId(mapId));
    assert.ok(reference, mapId);
    assert.ok(npcCost.images<=384 && npcCost.rgba<=48*1024*1024);
    const map = {mapId, whole, npc, skill, active, hits, npcCost};
    const scene = maximum(evaluate(measure(whole),'scene',{a:mapId,b:mapId}));
    const skillManifest = manifests ? maximum(evaluate(measure(skill),'manifest',{mapId})) : reference.manifest;
    const activeSkill = manifests ? maximum(activeCosts(map,map,'single')) : reference.activeSkill;
    if (!manifests) {
      recordPeaks(peaks.manifest,skillManifest,{mapId});
      recordPeaks(peaks.single,activeSkill,{mapId});
    }
    maps.push({...map,scene,skillManifest,activeSkill});
  }
  const pairs=[];
  let peak=null,peakNpc=null;
  for(let i=0;i<maps.length;i++) for(let j=i;j<maps.length;j++) {
    const a=maps[i], b=maps[j], npc=measure(union(a.npc,b.npc));
    const scene=maximum(evaluate(measure(union(a.whole,b.whole)),'scene',{a:a.mapId,b:b.mapId}));
    const key=[a.mapId,b.mapId].map(sourceId).sort().join('/');
    const reviewed = skillEnvelope(key);
    assert.ok(reviewed,key);
    const left = manifests ? maximum(activeCosts(a,b,'skill')) : reviewed;
    const right = manifests ? maximum(activeCosts(b,a,'skill')) : reviewed;
    if (!manifests) recordPeaks(peaks.skill,reviewed,{a:a.mapId,b:b.mapId});
    const skill = {images:Math.max(left.images,right.images), rgba:Math.max(left.rgba,right.rgba),sourcePair:key};
    assert.ok(npc.images<=512 && npc.rgba<=64*1024*1024);
    const row={a:a.mapId,b:b.mapId,scene,npc,skill};
    pairs.push(row);
    if(!peak||scene.rgba>peak.scene.rgba)peak=row;
    if(!peakNpc||npc.rgba>peakNpc.npc.rgba)peakNpc=row;
  }
  assert.equal(pairs.length,fields.size*(fields.size+1)/2);
  const market = preview && marketCosts(accounting, maps.find(m=>m.mapId==='910000000').whole,players,decode(preview));
  const loadouts = {roles, peaks, market};
  for (const peak of [peaks.scene,market?.panel,market?.swap].filter(Boolean)) {
    assert.ok(peak.rgba.rgba<=256*1024*1024 && peak.raw.raw<=64*1024*1024, JSON.stringify(peak));
  }

  for (const category of ['manifest','single','skill']) {
    const cost = maximum(peaks[category]);
    const limit = category === 'skill' ? HANDOFF_IMAGES : SKILL_PRELOAD_LIMITS.maxResources;
    assert.ok(cost.images<=limit && cost.rgba<=SKILL_PRELOAD_LIMITS.maxBytes, JSON.stringify(peaks[category]));
  }
  return {loadouts,bundleId:payload.bundleId,sha256:fileSha256,fileBytes,installationBudget,maps:maps.map(({whole,npc,skill,active,hits,...r})=>r),pairs,
    peakScene:peak,peakNpc,issues:[],playerSkillCost:current,skillAccounting:!manifests ? 'Reviewed M86 skill envelopes.' : 'Installed role manifests and both handoff directions, including simultaneous ordinary effects, balls and one incoming hit. M86 source keys retained for comparison.',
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
  const p=await readInstalledBundle('dist/staging/adventure-island');
  const {sha256:fileSha256,fileBytes}=installedBundleDigest(p);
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
  const report=await auditHubCosts({payload:p,fileSha256,fileBytes,
    skillEnvelope:key=>{const prior=oldPair.get(key);assert.ok(prior);return {images:prior.skillImages,rgba:prior.skillRgba};},m86Map:mapId=>oldMap.get(mapId)});
  await mkdir('.work/test-hub',{recursive:true});await writeFile('.work/test-hub/costs.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({maps:report.maps.length,pairs:report.pairs.length,peakScene:report.peakScene,installation:report.installationBudget,sha256:report.sha256}));
}
