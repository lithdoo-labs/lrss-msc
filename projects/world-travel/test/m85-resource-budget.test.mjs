import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile}from'node:fs/promises';
import {join}from'node:path';
import {fileURLToPath}from'node:url';
import {readM85Archive}from'./m85-dr07-archive.mjs';
import {assertPublishedM85PreparedContent}from'../scripts/pwa/build-m85-prepared-content.mjs';
import {buildAdventureIslandInstallationBundle}from'../scripts/pwa/build-installation-bundle.mjs';
import {assertNoRawArchiveEntries}from'../scripts/pwa/build-staging.mjs';
import {auditPublishedSceneResources}from'../scripts/pwa/scene-resource-budget.mjs';
import {accountSceneCanvases}from'../scripts/pwa/scene-canvas-accounting.mjs';
import {auditM85RenderBudgets,ordinaryMapEnvelope}from'../scripts/pwa/mob-ordinary-publication-budget.mjs';
import {assertPublishedMobOrdinaryAttackContent}from'../scripts/pwa/read-mob-ordinary-attack-content.mjs';
import {RenderResourceService}from'../../../src/presentation/components/ms-field/src/render-resource-service.mjs';

const dist=fileURLToPath(new URL('../dist/',import.meta.url));
const {installed,artifact,payloadSha256}=await readM85Archive(process.env.M85_DR07_ARCHIVE??join(dist,'m85-dr07'));
const audit=await auditPublishedSceneResources(installed.content),ordinary=assertPublishedMobOrdinaryAttackContent(installed.content).plan;
// A replay must never overwrite the original audits, even when run against a local archive.
await mkdir(dist,{recursive:true});
const directory=await mkdtemp(join(dist,'m85-dr07-replay-'));
const write=async(name,value)=>writeFile(join(directory,name),JSON.stringify(value,null,2)+'\n');
const resources=installed.content.filter(e=>e.kind==='resource'),resourceByKey=new Map(resources.map(e=>[e.namespace+'/'+e.key,e]));
const entries=content=>content.filter(e=>e.namespace!=='resource.Presentation').map(e=>({kind:e.kind,namespace:e.namespace,key:e.key,mime:e.mime,bytes:Buffer.from(e.body,'base64')}));

test('M85 publication uses map v4, ordinary v1/player v2 and exact reviewed ordinary closure, excluding MobSkill',()=>{
  assert.equal(installed.bundleId,artifact.bundleId);
  assert.equal(audit.plans.length,122);assert.ok(audit.plans.every(p=>p.mobPlan.formatVersion===4));
  assert.equal(audit.attackPlan.formatVersion,2);assert.equal(audit.attackPlan.policy.id,'m85-player-attack-v3');
  assert.equal(audit.attackPlan.policy.outcome.snapshotVersion,4);assert.equal(ordinary.formatVersion,1);
  const attacks=ordinary.templates.flatMap(t=>t.ordinaryAttacks),clips=attacks.flatMap(a=>Object.values(a.clips));
  assert.equal(attacks.length,35);assert.equal(attacks.flatMap(a=>[a.body,...Object.values(a.clips)]).flatMap(c=>c.frames).filter(f=>f.sourceDelay===null).length,40);
  assert.equal(clips.flatMap(c=>c.frames).length,160);assert.equal(new Set(clips.flatMap(c=>c.frames.map(f=>f.resource.key))).size,144);
  assert.equal(resources.filter(e=>e.namespace==='resource.Mob').length,1768);
  for(const e of installed.content){assert.doesNotMatch(e.namespace+'/'+e.key,/MobSkill/iu);
    if(e.namespace==='resource.Mob')assert.doesNotMatch(e.key,/\/(skill[1-9][0-9]*|regen|jump|chase)\//u);}
  for(const p of audit.plans)assert.equal(p.mobPlan.ordinaryContentStamp,ordinary.compatibilityStamp);
});

test('M85 frozen v1 payload preserves the published executables and rebuilds map plans from archived source bytes',async()=>{
  const rebuilt=await assertPublishedM85PreparedContent({formatVersion:1,entries:installed.content});
  const maps=new Map(rebuilt.maps.map(plan=>[plan.mapId,plan]));
  for(const field of audit.plans)assert.deepEqual(field.mobPlan,maps.get(field.mapId));
  await write('final-byte-validation.json',{artifact,archivedPayloadIdentical:true,payloadSha256,archivedV1IdentityValidated:true,
    content:installed.content.length,mapPlans:audit.plans.length,ordinaryStamp:ordinary.compatibilityStamp,playerAttackStamp:audit.attackPlan.compatibilityStamp,
    executables:installed.executables.map(({logicalModule,contentVersion,source})=>({logicalModule,contentVersion,bytes:Buffer.byteLength(source)}))});
});

test('M85 all 122 image closures and 7503 two-scene physical unions fit unchanged decoded/raw budgets',async()=>{
  assert.equal(audit.pairCount,7503);assert.equal(audit.preload.images,186);assert.equal(audit.mobTemplates.length,68);
  assert.ok(audit.maximumPair.decodedBytes<=256*1024*1024);assert.ok(audit.maximumRawPair.rawBytes<=64*1024*1024);
  assert.ok(audit.publishedImageUnion.decodedBytes>256*1024*1024,'whole library is not an active scene');
  assert.ok(audit.mobTemplates.every(t=>t.images<=256&&t.decodedBytes<=16*1024*1024&&t.dataBytes<=256*1024));
  const {skillPlan,attackPlan,plans,renderBudgets,...report}=audit;await write('scene-resource-audit.json',{artifact,...report});
});

test('M85 two owners of the same map share the complete body and auxiliary image union',async()=>{
  const plan=audit.plans.find(p=>p.mobPlan.templates.some(t=>t.auxiliaryResources.length));
  const same=await auditPublishedSceneResources(installed.content,{plans:[plan,plan]});
  assert.equal(same.pairCount,3);assert.equal(same.maximumPair.images,same.maps[0].images);assert.equal(same.maximumPair.decodedBytes,same.maps[0].decodedBytes);
});

test('M85 Canvas envelopes count capable source/ball stages, one player hit, handoff/preparation/scratch and every scene pair',async()=>{
  const scenarios=[];
  for(const viewport of [{width:800,height:600},{width:1280,height:720}])for(const paintRatio of [1,2,4]){
    const report=accountSceneCanvases(audit.plans,audit.skillPlan,{viewport,paintRatio,attackPlan:audit.attackPlan});
    assert.equal(report.maps.length,122);assert.equal(report.pairCount,7503);
    if(paintRatio===1){assert.deepEqual(report.rejectedMaps,[]);assert.equal(report.rejectedPairCount,0);}else assert.ok(report.rejectedMaps.length>0);
    for(const map of report.maps){
      const plan=audit.plans.find(p=>p.mapId===map.mapId),o=ordinaryMapEnvelope(plan),g=map.groups;
      assert.equal(g.ordinarySourceEffect?.canvases??0,2*o.effects);assert.equal(g.ordinaryBall?.canvases??0,2*o.balls);assert.equal(g.ordinaryPlayerHit?.canvases??0,2*o.hits);
      assert.equal(g.ordinarySourceEffect?.rgbaBytes??0,o.sources.reduce((n,s)=>n+2*s.effectPixels*4,0));
      assert.equal(g.ordinaryBall?.rgbaBytes??0,o.sources.reduce((n,s)=>n+2*s.ballPixels*4,0));assert.equal(g.ordinaryPlayerHit?.rgbaBytes??0,2*o.hitPixels*4);
      assert.equal(g.mobHandoff?.canvases??0,plan.mobPlan.placements.length);assert.ok(map.preparationRgbaBytes>=map.retainedRgbaBytes);
      const templates=new Map(plan.mobPlan.templates.map(t=>[t.templateId,t]));
      assert.equal(g.mobBody?.rgbaBytes??0,plan.mobPlan.placements.reduce((n,p)=>n+4*Math.max(...Object.values(templates.get(p.templateId).actions).flatMap(a=>a.frames.map(f=>f.width*f.height))),0));
      assert.equal(g.outgoingDamageNumbers.preparationRgbaBytes,8*300*150*4);
    }
    for(const pair of report.pairs)assert.equal(pair.rejected,pair.maps.some(id=>report.rejectedMaps.includes(id)));
    scenarios.push(report);
  }
  await write('canvas-accounting.json',{artifact,scenarios});
});

test('M85 rank/data/active-cache envelopes qualify 122 maps and 7503 pairs without raising limits',async()=>{
  const r=audit.renderBudgets;assert.equal(r.maps.length,122);assert.equal(r.pairCount,7503);assert.ok(r.numberPeaks.joint<=8);
  for(const map of r.maps){assert.ok(map.rank.dynamicNodes<=1024);assert.ok(map.rank.maximumRank<=2147483646);
    assert.equal(map.rank.endpointScenarios,2);assert.ok(map.activeSkillCache.images<=256);assert.ok(map.activeSkillCache.decodedBytes<=32*1024*1024);
    assert.ok(map.ordinary.total<=2*map.population+1);}
  for(const t of r.templates){assert.ok(t.bodyDataBytes<=262144);assert.ok(Object.values(t.clipDataBytes).every(n=>n<=262144));}
  for(const pair of r.pairs){const maps=pair.maps.map(id=>r.maps.find(m=>m.mapId===id));
    assert.equal(pair.maximumIndependentSceneRank,Math.max(...maps.map(m=>m.rank.maximumRank)));}
  await write('render-budget-audit.json',{artifact,...r});
});

test('M85 lowered rank, node, effect-data, cache and joint-number limits all reject instead of dropping a unit',()=>{
  const manifest=audit.preload;assert.ok(manifest.images>1);
  const frames=[...new Map([...Object.values(audit.skillPlan.morph.actions).flatMap(c=>c.frames),
    ...Object.values(audit.skillPlan.effects).flatMap(c=>c.clip.frames),...Object.values(audit.skillPlan.transformEffects).flatMap(c=>c.clip.frames),
    ...audit.skillPlan.damageGlyphs,...audit.attackPlan.glyphs,...Object.values(audit.attackPlan.skills).flatMap(s=>Object.values(s.effects).flatMap(e=>e.clip.frames))]
    .map(f=>[f.resource.namespace+'\0'+f.resource.key+'\0'+f.resource.contentVersion,{resource:f.resource,width:f.width,height:f.height}])).values()];
  for(const limits of [{stackRankMax:1},{maxDynamics:1},{effectDataLimit:1},{sharedResourceLimit:1},{sharedByteLimit:1},{sceneNumberLimit:1}])
    assert.throws(()=>auditM85RenderBudgets(audit.plans.slice(0,1),audit.skillPlan,audit.attackPlan,frames,limits),/RESOURCE_LIMIT/);
});

test('M85 final source checks reject absent auxiliary, corrupt ordinary PNG and forbidden skill resource',()=>{
  const aux=resources.find(e=>e.namespace==='resource.Mob'&&e.key.includes('/ball/'));
  assert.throws(()=>assertPublishedMobOrdinaryAttackContent(installed.content.filter(e=>e!==aux)),/missing/);
  const wrong=Buffer.from(aux.body,'base64');wrong[wrong.length-1]^=1;
  assert.throws(()=>assertPublishedMobOrdinaryAttackContent(installed.content.map(e=>e===aux?{...e,body:wrong.toString('base64')}:e)),/source|version|mismatch/);
  assert.throws(()=>assertPublishedMobOrdinaryAttackContent([...installed.content,{...aux,key:'mob/3230200/skill1/0'}]),/unreviewed|outside/);
});

test('M85 single-scene and pair-only decoded overflow reject, and final PNG corruption cannot change a stamped image',async()=>{
  await assert.rejects(auditPublishedSceneResources(installed.content,{decodedLimit:1}),/RESOURCE_LIMIT map/);
  await assert.rejects(auditPublishedSceneResources(installed.content,{decodedLimit:audit.maximumMap.decodedBytes}),/RESOURCE_LIMIT scene pair/);
  const image=resources.find(e=>e.namespace==='resource.Map'),changed=Buffer.from(image.body,'base64');changed[changed.length-1]^=1;
  await assert.rejects(auditPublishedSceneResources(installed.content.map(e=>e===image?{...e,body:changed.toString('base64')}:e)),/invalid published image/);
});

test('M85 actual ordinary PNG header rejects before decode, two owners share its bitmap and final release reclaims it',async()=>{
  const image=audit.identities.find(e=>e.namespace==='resource.Mob'&&e.key.includes('/ball/')),entry=resourceByKey.get(image.namespace+'/'+image.key);
  let decodes=0;const bitmap={width:image.width,height:image.height,closed:0,close(){this.closed++;}};
  const service=new RenderResourceService({resource:async()=>({bytes:Buffer.from(entry.body,'base64'),mime:'image/png',contentVersion:image.contentVersion})},{maxDecodedBytes:1});
  const hint={decodeBitmap:async()=>{decodes++;return bitmap;}},denied=service.acquire(image,hint);
  await assert.rejects(denied.ready,/RESOURCE_LIMIT/);denied.release();assert.equal(decodes,0);assert.equal(service.bytes,0);
  service.configure({maxDecodedBytes:image.decodedBytes*2});const a=service.acquire(image,hint),b=service.acquire(image,hint);
  assert.equal(await a.ready,await b.ready);assert.equal(decodes,1);a.release();assert.equal(bitmap.closed,0);
  b.release();service.configure({idleTtlMs:0});assert.equal(bitmap.closed,1);assert.equal(service.bytes,0);assert.equal(service.diagnostics().refs,0);
});

test('M85 cancellation during ordinary decode rejects the late image and returns its reservation',async()=>{
  const image=audit.identities.find(e=>e.namespace==='resource.Mob'&&e.key.includes('/effect/')),entry=resourceByKey.get(image.namespace+'/'+image.key);
  let entered,release;const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r),bitmap={width:image.width,height:image.height,closed:0,close(){this.closed++;}};
  const service=new RenderResourceService({resource:async()=>({bytes:Buffer.from(entry.body,'base64'),mime:'image/png',contentVersion:image.contentVersion})},{idleTtlMs:0});
  const lease=service.acquire(image,{decodeBitmap:async()=>{entered();await gate;return bitmap;}}),rejected=assert.rejects(lease.ready,{name:'AbortError'});
  await started;lease.release();release();await rejected;assert.equal(bitmap.closed,1);assert.equal(service.bytes,0);assert.equal(service.diagnostics().entries,0);
});

test('M85 source-location labels remain allowed while raw archive identities/MIME/magic are rejected',()=>{
  assertNoRawArchiveEntries(installed);
  assert.ok(installed.executables.some(e=>e.source.includes('Mob.wz')));
  const base={kind:'resource',namespace:'resource.Mob',key:'mob/1/attack1/ball/0',mime:'image/png',body:Buffer.from('PNG').toString('base64')};
  for(const entry of [{...base,key:'Mob.wz'},{...base,mime:'application/octet-stream'},{...base,body:Buffer.from('PKG1raw').toString('base64')}])
    assert.throws(()=>assertNoRawArchiveEntries({content:[entry]}),/raw WZ|archive/);
});

test('M85 rejected final assembly preserves an existing output file',async()=>{
  const outputFile=join(directory,'rejected.json');await writeFile(outputFile,'unchanged');
  const aux=resources.find(e=>e.namespace==='resource.Mob'&&e.key.includes('/ball/'));
  await assert.rejects(buildAdventureIslandInstallationBundle({outputFile,adventureContent:async()=>({entries:entries(installed.content.filter(e=>e!==aux))})}),/missing/);
  assert.equal(await readFile(outputFile,'utf8'),'unchanged');
});
