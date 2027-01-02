import {fieldIds, victoriaMaps} from '../../../../../projects/world-travel/scripts/m11/scope.mjs';
import { paintNpcPrepared } from "../src/paint.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { NPC_RENDER_CATALOG as catalog } from '../src/render-catalog.mjs';
import { NPC_RENDER_CATALOG as victoria } from '../src/victoria-permissions.mjs';
import { validateNpcData,validateNpcAttrs,collectNpcResources,npcClipFrame,npcMapTask } from '../src/validate.mjs';
import { reserveNpcTasks,releaseNpcTasks,declareNpcTarget,npcAdmissionDiagnostics } from '../src/admission.mjs';
import { createNpcFontContext } from '../src/fonts.mjs';
import { validateWorldItemTree,validateFieldTree } from '../../ms-field/src/validate.mjs';
import { RENDER_RESOURCE_DEFAULTS } from '../../ms-field/src/render-resource-service.mjs';
import { SKILL_PRELOAD_LIMITS } from '../../ms-skill-visual/src/skill-resource-cache.mjs';

function dataFor(tid='2071000') {
  const [planStamp,p]=Object.entries(catalog.plans).find(([,p])=>p.templates.includes(tid));
  const t=catalog.templates[tid];return {formatVersion:1,presentation:{sceneEpoch:1,bodyKey:'npc:e1:v1:body'},planStamp,policyStamp:p.policyStamp,templateId:tid,
    bodyClip:{...structuredClone(t.bodyClip),flipX:false},namePlan:{...t.namePlan,demoSuffix:p.demo&&tid==='2071000'?p.demo.nameSuffix:null},
    markerClips:structuredClone(catalog.markerClips),screenPlan:structuredClone(t.screenPlan)};
}
function attrs(data,patch={}) {return {'visual-state':JSON.stringify({sequence:0,bodyPhaseMs:0,bodyFrame:0,markerSemantic:'none',markerPhaseMs:0,markerFrame:null,
  mediaPhaseMs:data.screenPlan?0:null,mediaFrame:data.screenPlan?0:null,...patch})};}
function host(data=dataFor()) {return {key:'npc:e1:v1:host',tag:'ms-world-item',attrs:{'world-x':'0','world-y':'0','stack-rank':'2',visible:'true'},
  data:{actorVisualId:'npc:e1:v1',anchor:'origin',presentation:data.presentation},children:[{key:data.presentation.bodyKey,tag:'ms-npc',attrs:attrs(data),data,children:[]}]};}

test('all reviewed World Travel and Boss Battle NPCs validate with restricted render permissions',()=>{
  for(const tid of Object.keys(catalog.templates)){const d=dataFor(tid);validateNpcData(d);validateNpcAttrs(attrs(d),d);assert.ok(collectNpcResources(d).length<=256);}
  // The shared catalog covers all World Travel regions and Boss Battle.
  // Victoria reuses 32 existing templates and contributes 230 new ones.
  const plans=Object.values(catalog.plans);
  assert.equal(Object.keys(victoria.plans).length,victoriaMaps.length);
  assert.equal(Object.keys(victoria.templates).length,230);
  assert.equal(plans.length,fieldIds.length+2);
  assert.equal(new Set(plans.map(p=>p.mapId)).size,plans.length);
  assert.equal(Object.keys(catalog.templates).length,224+2+230);
  for(const id of ['9310070','9310071','9310072','9310073','9310074']) assert.equal(catalog.templates[id],undefined);
  for(const [tid,mapId] of Object.entries({
    1010100:'100000000',1092014:'120000000',
    2040029:'220050000',2040051:'220050300',2041021:'220050300',
    2041023:'220050300',2041024:'220080000',2041026:'220070000',
  })) assert.equal(npcMapTask(dataFor(tid)).mapId,mapId);
  assert.equal(npcMapTask(dataFor('2030010')).mapId,'280030000');
  assert.equal(npcMapTask(dataFor('2041025')).mapId,'220080001');
  assert.equal(catalog.templates['2012023'],undefined);
  assert.ok(Object.isFrozen(catalog));assert.ok(Object.isFrozen(catalog.templates['2071000'].bodyClip.frames));
});
test('closed NPC data rejects invented key/version/origin/duration, unknown fields, missing name, changed policy or template',()=>{
  const original=dataFor();
  for(const change of [d=>d.extra=true,d=>d.templateId='2012023',d=>d.bodyClip.frames[0].resource.key='npc/2071000/info/default',
    d=>d.bodyClip.frames[0].resource.contentVersion='sha256:'+'0'.repeat(64),d=>d.bodyClip.frames[0].origin[0]++,
    d=>d.bodyClip.frames[0].delayMs++,d=>d.namePlan.sourceName='replacement',d=>d.screenPlan={},d=>d.policyStamp='sha256:'+'0'.repeat(64)]) {
    const d=structuredClone(original);change(d);assert.throws(()=>validateNpcData(d));
  }
});
test('visual-state is closed, cumulative and bounded; none/media/semantic/frame combinations reject instead of clamping',()=>{
  const d=dataFor();assert.equal(validateNpcAttrs(attrs(d,{markerSemantic:'available',markerPhaseMs:149,markerFrame:0}),d).markerFrame,0);
  assert.equal(validateNpcAttrs(attrs(d,{markerSemantic:'available',markerPhaseMs:150,markerFrame:1}),d).markerFrame,1);
  for(const patch of [{bodyFrame:1,bodyPhaseMs:0},{markerSemantic:'ready',markerFrame:null},{markerSemantic:'available',markerPhaseMs:150,markerFrame:0},
    {markerSemantic:'none',markerPhaseMs:1},{markerSemantic:'9'},{mediaFrame:0,mediaPhaseMs:0},{sequence:-1},{extra:true}])assert.throws(()=>validateNpcAttrs(attrs(d,patch),d));
  assert.throws(()=>validateNpcAttrs({'visual-state':' '.repeat(513)},d));assert.throws(()=>validateNpcAttrs({...attrs(d),facing:'left'},d));
});
test('Field whole tree accepts exactly one origin NPC body and enforces bidirectional identity, children, actor and rank uniqueness',()=>{
  const n=host();assert.equal(validateWorldItemTree(n).ok,true);
  const root={key:'root',tag:'ms-scene-view',attrs:{'camera-x':'0','camera-y':'0',visible:'true'},data:{mapId:'222000000',pixelSnap:'round'},children:[n]};
  assert.equal(validateFieldTree(root).ok,true);
  for(const change of [n=>n.data.anchor='feet',n=>n.data.presentation={sceneEpoch:2,bodyKey:n.children[0].key},n=>n.children.push(n.children[0]),
    n=>n.children[0].children.push({}),n=>n.children[0].attrs.extra='x']){const broken=structuredClone(n);change(broken);assert.equal(validateWorldItemTree(broken).ok,false);}
  assert.equal(validateFieldTree({...root,children:[n,n]}).ok,false);
});
const ref=n=>({resource:{namespace:'resource.Npc',key:'npc/test/'+n,contentVersion:'sha256:'+'a'.repeat(64)},width:1,height:1});
const task=(mapId,epoch=1,resources=[ref(1)])=>({id:'npc-resources',mapId,sceneEpoch:epoch,planStamp:'sha256:'+mapId.padEnd(64,'0'),resources});
test('one explicit map task coalesces actor duplicates and reserves source plus exactly one declared target',()=>{
  const client={},source={},target={},third={},a=task('222000000'),b=task('200000000',2,[ref(1),ref(2)]);
  assert.equal(reserveNpcTasks(client,source,[a,a],a.mapId).images,1);
  assert.throws(()=>reserveNpcTasks(client,target,[b],b.mapId),/undeclared/);
  const cancel=declareNpcTarget(client,source,b);assert.equal(reserveNpcTasks(client,target,[b],b.mapId).images,2);
  assert.equal(npcAdmissionDiagnostics(client).domains,2);assert.equal(npcAdmissionDiagnostics(client).images,2);
  assert.throws(()=>reserveNpcTasks(client,third,[task('230000000',3)],'230000000'));
  assert.throws(()=>declareNpcTarget(client,source,b));
  releaseNpcTasks(client,target);cancel();releaseNpcTasks(client,source);assert.equal(npcAdmissionDiagnostics(client).domains,0);
});
test('NPC single/handoff count and byte admission are atomic and leave global/skill budgets unchanged',()=>{
  const client={},source={},target={},a=task('222000000',1,Array.from({length:300},(_,i)=>ref(i)));
  reserveNpcTasks(client,source,[a],a.mapId);const before=npcAdmissionDiagnostics(client);
  assert.throws(()=>reserveNpcTasks(client,source,[task(a.mapId,1,Array.from({length:385},(_,i)=>ref(i)))],a.mapId));
  assert.deepEqual(npcAdmissionDiagnostics(client),before);
  const b=task('200000000',2,Array.from({length:300},(_,i)=>ref(i+300))),cancel=declareNpcTarget(client,source,b);
  assert.throws(()=>reserveNpcTasks(client,target,[b],b.mapId),/handoff/);assert.deepEqual(npcAdmissionDiagnostics(client),{...before,targetDeclared:true});
  cancel();releaseNpcTasks(client,source);
  const huge=task(a.mapId,1,[{...ref(0),width:4096,height:4096}]);assert.throws(()=>reserveNpcTasks(client,source,[huge],a.mapId),/single/);
  assert.equal(RENDER_RESOURCE_DEFAULTS.maxDecodedBytes,256*1024*1024);assert.equal(RENDER_RESOURCE_DEFAULTS.maxRawBytes,64*1024*1024);
  assert.equal(SKILL_PRELOAD_LIMITS.maxResources,320);assert.equal(SKILL_PRELOAD_LIMITS.maxBytes,32*1024*1024);
});

function fakeFonts({failAll=false,missingGlyph=false,wide=false,hold=null,onlyFace=null}={}) {
  const added=new Set(),attempts=[],canvases=[];
  const document={fonts:{add:f=>added.add(f),delete:f=>added.delete(f)}};
  const createCanvas=()=>{const c={width:0,height:0},ctx={measureText:text=>({width:wide?999:text.length*10,actualBoundingBoxAscent:9,actualBoundingBoxDescent:2}),fillRect(){},fillText(){}};
    c.getContext=()=>ctx;canvases.push(c);return c;};
  const font=createNpcFontContext(document,{loadFace:async(family,local)=>{attempts.push(local);if(hold)await hold;if(failAll||local==='Microsoft YaHei'||(onlyFace&&local!==onlyFace))throw Error('missing');return {family,local};},
    createCanvas,glyphAvailable:()=>!missingGlyph});return {font,added,attempts,canvases};
}
test('font selection uses explicit local load order once per Frame; same text shares a bounded reference-counted raster',async()=>{
  const f=fakeFonts(),name=dataFor().namePlan;
  const a=await f.font.acquire(name),b=await f.font.acquire(name);assert.equal(a.canvas,b.canvas);assert.equal(f.font.diagnostics().refs,2);
  assert.deepEqual(f.attempts,['Microsoft YaHei','PingFang SC']);assert.equal(f.font.diagnostics().face,'PingFang SC');
  assert.ok(a.width<=512&&a.height<=64);a.release();a.release();b.release();assert.equal(f.font.diagnostics().refs,0);
  const c=await f.font.acquire(name);assert.deepEqual(f.attempts,['Microsoft YaHei','PingFang SC']);c.release();f.font.close();assert.equal(f.added.size,0);assert.equal(f.font.diagnostics().bytes,0);
});
test('missing all explicit fonts, missing glyphs and oversized metrics fail; hidden/absent name does not load fonts',async()=>{
  for(const config of [{failAll:true},{missingGlyph:true},{wide:true}]){const f=fakeFonts(config);await assert.rejects(f.font.acquire(dataFor().namePlan),/NPC_FONT_UNAVAILABLE/);assert.equal(f.font.diagnostics().refs,0);f.font.close();}
  const f=fakeFonts({failAll:true});assert.equal((await f.font.acquire({...dataFor().namePlan,hideName:true})).canvas,null);
  assert.equal((await f.font.acquire(dataFor('9250023').namePlan)).canvas,null);assert.deepEqual(f.attempts,[]);f.font.close();
});

test('Android resolves the same Noto SC face by its explicit PostScript name after desktop names fail',async()=>{
  const f=fakeFonts({onlyFace:'NotoSansCJKsc-Regular'}),raster=await f.font.acquire(dataFor().namePlan);
  assert.deepEqual(f.attempts,['Microsoft YaHei','PingFang SC','Noto Sans CJK SC','NotoSansCJKsc-Regular']);
  assert.equal(f.font.diagnostics().face,'NotoSansCJKsc-Regular');
  assert.ok(raster.width<=512&&raster.height<=64);raster.release();f.font.close();
  for(const config of [{missingGlyph:true},{wide:true}]){
    const failed=fakeFonts({...config,onlyFace:'NotoSansCJKsc-Regular'});
    await assert.rejects(failed.font.acquire(dataFor().namePlan),/NPC_FONT_UNAVAILABLE/);
    assert.equal(failed.font.diagnostics().refs,0);failed.font.close();
  }
});
test('a font finishing after Frame close is discarded and never leaves a font or raster reference',async()=>{
  let release;const gate=new Promise(r=>release=r),f=fakeFonts({hold:gate});const pending=f.font.acquire(dataFor().namePlan);
  f.font.close();release();await assert.rejects(pending,/NPC_FONT_UNAVAILABLE/);assert.equal(f.added.size,0);assert.equal(f.font.diagnostics().refs,0);
});

test('actor tasks reuse immutable declarations but distinct lists still undergo conflict checks', () => {
  const a = npcMapTask(dataFor()), b = npcMapTask(dataFor());
  assert.equal(a.resources, b.resources);
  assert.ok(Object.isFrozen(a.resources) && Object.isFrozen(a.resources[0].resource));
  const client = {}, owner = {};
  const accepted = reserveNpcTasks(client, owner, [a, b], a.mapId);
  assert.equal(accepted.images, a.resources.length);
  const first = a.resources[0];
  const conflict = {...b, resources: [{...first, width: first.width + 1}]};
  assert.throws(() => reserveNpcTasks(client, owner, [a, conflict], a.mapId), /conflicting dimensions/);
  assert.throws(() => reserveNpcTasks(client, owner, [a, {...b, sceneEpoch: 9}], a.mapId), /mixed/);
  releaseNpcTasks(client, owner);
});

test('an NPC body tick retains the name canvas and clears a disappearing marker', () => {
  const d = dataFor();
  const s = validateNpcAttrs(attrs(d), d);
  const bitmaps = new Map(collectNpcResources(d).map(({resource: r}) =>
    [[r.namespace, r.key, r.contentVersion].join('/'), {}]));
  const layers = {};
  for (const key of ['media', 'body', 'marker', 'banner', 'name']) {
    layers[key] = {style: {}, hidden: true, paints: 0, getContext: () => ({
      setTransform() {}, clearRect() {}, save() {}, translate() {}, scale() {}, restore() {},
      drawImage() { layers[key].paints++; },
    })};
  }
  const input = {data: d, state: s, layers, bitmaps, ratio: 1, text: {canvas: {}, width: 40, height: 20}};
  paintNpcPrepared(input);
  layers.marker.hidden = false;
  layers.marker.width = 10;
  paintNpcPrepared({...input, previous: {...s, bodyFrame: 1, markerSemantic: 'available'}});
  assert.equal(layers.body.paints, 2);
  assert.equal(layers.name.paints, 1);
  assert.equal(layers.marker.hidden, true);
  assert.equal(layers.marker.width, 0);
  paintNpcPrepared({...input, ratio: 2});
  assert.equal(layers.name.paints, 2);
});
