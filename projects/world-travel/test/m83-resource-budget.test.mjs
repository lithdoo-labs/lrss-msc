import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {readInstalledBundle} from '../../../tools/pwa/offline-release.mjs';
import {auditPublishedSceneResources} from '../scripts/pwa/scene-resource-budget.mjs';
import {buildAdventureIslandInstallationBundle} from '../scripts/pwa/build-installation-bundle.mjs';
import {accountSceneCanvases} from '../scripts/pwa/scene-canvas-accounting.mjs';
import {batchCanvasTiles,chooseBackCanvas} from '../../../src/presentation/components/ms-field/src/elements.mjs';
import {RenderResourceService} from '../../../src/presentation/components/ms-field/src/render-resource-service.mjs';
import {validateEffectData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';

const canonical=await readInstalledBundle(fileURLToPath(new URL('../dist/staging/adventure-island/',import.meta.url)));
const audit=await auditPublishedSceneResources(canonical.content);
const directory=new URL('../dist/m83-evidence/',import.meta.url);
await mkdir(directory,{recursive:true});

test('DR-09 all published scenes and any two owners fit the physical PNG budget',async()=>{
  assert.equal(audit.maps.length,122);assert.equal(audit.pairCount,7503);
  assert.equal(audit.preload.images,133);assert.equal(audit.preload.decodedBytes,4745736);
  assert.equal(new Set(audit.identities.map(x=>x.identity)).size,audit.identities.length);
  assert.ok(audit.maximumPair.decodedBytes<256*1024*1024);
  assert.ok(audit.publishedImageUnion.decodedBytes>256*1024*1024,'whole library is not a resident scene');
  const {skillPlan,plans,...report}=audit;
  await writeFile(new URL('scene-resource-audit.json',directory),JSON.stringify({bundleId:canonical.bundleId,...report},null,2)+'\n');
});
test('DR-09 two owners of the same scene share physical images',async()=>{
  const a=await auditPublishedSceneResources(canonical.content,{plans:[audit.plans[0],audit.plans[0]]});
  assert.equal(a.maximumPair.decodedBytes,a.maps[0].decodedBytes);
  assert.equal(a.maximumPair.images,a.maps[0].images);
});
test('DR-09 Canvas accounting covers all instances and records rejected paint ratios separately',async()=>{
  for(const paintRatio of [1,2,4]) {
    const report=accountSceneCanvases(audit.plans,audit.skillPlan,{paintRatio});
    assert.equal(report.maps.length,122);
    if(paintRatio===1)assert.deepEqual(report.rejectedMaps,[]);
    else assert.ok(report.rejectedMaps.length>0,'existing standalone Canvas ceilings are not silently relaxed');
    for(const map of report.maps) {
      const source=audit.plans.find(p=>p.mapId===map.mapId);
      assert.equal(map.groups.mobBody?.canvases??0,source.mobPlan.placements.length);
      assert.equal(map.groups.mobHandoff?.rgbaBytes??0,source.mobPlan.placements.length*300*150*4);
      assert.equal(map.groups.damageNumbers.rgbaBytes,8*128*64*4);
    }
    await writeFile(new URL(`canvas-${paintRatio}.json`,directory),JSON.stringify(report,null,2)+'\n');
  }
});
test('DR-09 existing field Canvas admission rejects oversized surfaces and unsupported ratios',()=>{
  assert.equal(chooseBackCanvas(null,2049,1,1),null);
  assert.equal(chooseBackCanvas(null,1025,1,2),null);
  assert.equal(batchCanvasTiles(10,10,5),null);
  assert.ok(chooseBackCanvas(null,2048,2048,1));
  const clip=structuredClone(audit.skillPlan.effects['5121005'].clip);
  clip.frames[0].width=8192;clip.frames[0].height=8192;
  assert.throws(()=>validateEffectData({clip}),/pixel budget/);
});
test('DR-09 runtime reserves actual PNG dimensions before decoding, even with a smaller crop hint',async()=>{
  const image=audit.identities.find(x=>x.namespace==='resource.Map'&&x.decodedBytes>16);
  const entry=canonical.content.find(x=>x.namespace===image.namespace&&x.key===image.key);
  const service=new RenderResourceService({resource:async()=>({bytes:Buffer.from(entry.body,'base64'),mime:entry.mime,contentVersion:image.contentVersion})},
    {maxDecodedBytes:image.decodedBytes-1,idleTtlMs:0});
  let decodes=0;
  const lease=service.acquire(image,{width:1,height:1,decodeBitmap:async()=>{decodes++;throw new Error('must not decode');}});
  await assert.rejects(lease.ready,/RESOURCE_LIMIT/);lease.release();
  assert.equal(decodes,0);assert.equal(service.diagnostics().bytes,0);assert.equal(service.diagnostics().refs,0);
});
test('DR-09 published scenes reject the single-scene and pair-only overflow cases',async()=>{
  await assert.rejects(auditPublishedSceneResources(canonical.content,{decodedLimit:1}),/RESOURCE_LIMIT map/);
  await assert.rejects(auditPublishedSceneResources(canonical.content,{decodedLimit:audit.maximumMap.decodedBytes}),/RESOURCE_LIMIT scene pair/);
});
test('DR-09 actual PNG bytes reject stale identities and undersized extents',async()=>{
  const image=audit.identities.find(x=>x.namespace==='resource.Map');
  const entry=canonical.content.find(x=>x.namespace===image.namespace&&x.key===image.key);
  const changed=Buffer.from(entry.body,'base64');changed[changed.length-1]^=1;
  await assert.rejects(auditPublishedSceneResources(canonical.content.map(x=>x===entry?{...x,body:changed.toString('base64')}:x)),/invalid published image/);
  const plan={mapId:'fixture',data:{width:image.width+1,height:image.height,resource:image}};
  await assert.rejects(auditPublishedSceneResources(canonical.content,{plans:[plan]}),/smaller than declared extent/);
});
test('DR-09 final assembly runs the new guard and preserves identical published payload bytes',async()=>{
  const outputFile=fileURLToPath(new URL('budget-reassembled.json',directory));
  const entries=canonical.content.filter(e=>e.namespace!=='resource.Presentation').map(e=>({kind:e.kind,namespace:e.namespace,key:e.key,mime:e.mime,bytes:Buffer.from(e.body,'base64')}));
  await buildAdventureIslandInstallationBundle({outputFile,adventureContent:async()=>({entries})});
  const actual=JSON.parse(await readFile(outputFile)),{bundleId,...expected}=canonical;
  assert.deepEqual(actual,expected);
  await writeFile(new URL('budget-reassembly.json',directory),JSON.stringify({bundleId,identicalPayload:true,content:actual.content.length,executables:actual.executables.length},null,2)+'\n');
});
