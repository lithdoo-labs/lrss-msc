import {readPayload} from '../../../tools/pwa/payload-records.mjs';
import {unpackField} from '../systems/adventure-map/map/field-record.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fieldPlanRecordKeyForMap} from '../systems/adventure-map/map/field-plan-keys.mjs';
import {prepareSkillMap} from '../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {validateFieldPlan} from '../systems/adventure-map/map/field-plan-model.mjs';
import {prepareNpcMapPlan} from '../systems/adventure-map/npc/npc-plan.mjs';
import {applyMovementToFieldState} from '../systems/adventure-map/avatar/movement-field-projection.mjs';
import {playerDynamicOrderKey} from '../systems/adventure-map/presentation/field/world-depth-plan.mjs';
import {createMovementStateForMap} from '../../../src/simulation/movement/movement-step.mjs';
import {compareWorldOrder} from '../../../src/content/map/world-order.mjs';
import {npcBodyData} from '../systems/adventure-map/npc/npc-projection.mjs';
import {validateNpcData} from '../../../src/presentation/components/ms-npc/src/validate.mjs';
import {collectRenderResources} from '../../../src/presentation/components/ms-field/src/render-preparation.mjs';
import {avatarVisualItems,avatarVisualRects} from '../../../src/presentation/components/ms-avatar/src/visual-geometry.mjs';
import {composeInternalPaintPlan} from '../../../src/presentation/components/ms-avatar/src/compose-internal-plan.mjs';
import {connectHubField} from '../scripts/test-hub/build.mjs';
import {prepareCrossMapPortalCommit} from '../systems/adventure-map/portal/host/portal-runtime-bridge.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {reviewedBytes} from '../scripts/source-build/reviewed.mjs';
let pixels;
const verifyPixels=()=>pixels??=promisify(execFile)(process.env.PYTHON??'python',['scripts/test-hub/verify-pixels.py']).then(r=>JSON.parse(r.stdout));
const json=async p=>JSON.parse(await readFile(p,'utf8')),sha=b=>createHash('sha256').update(b).digest('hex');
const route=await json('content/test-hub/routes.json'),raw=await json('content/test-hub/free-market-source.json'),field=await json('content/test-hub/free-market-field.json');
const ids=new Set(['910000000',...route.links.map(l=>l.mapId)]);
test('bootstrap ownership follows the initial map; legacy packages keep their original keys',()=>{
 assert.equal(fieldPlanRecordKeyForMap('910000000','910000000'),'bootstrap');
 assert.equal(fieldPlanRecordKeyForMap('222000000','910000000'),'map222000000');
 assert.equal(fieldPlanRecordKeyForMap('222000000'),'bootstrap');
 assert.equal(fieldPlanRecordKeyForMap('200000000','910000000'),'map200000000');
 assert.throws(()=>fieldPlanRecordKeyForMap('222000000','invalid'));
});
test('five exact links are reciprocal; the Aquarium market00 route is preserved',()=>{
 const hub=connectHubField(field,route,ids);
 assert.deepEqual(route.links.map(l=>[l.hubPortal,l.mapId,l.portal]),[
  ['in01','200000000','market00'],['in02','211000100','market00'],['in03','230000000','market01'],
  ['in04','220000000','market00'],['in05','221000000','market00'],
 ]);
 assert.deepEqual(hub.portalLogicalIndex.entries.filter(p=>p.enabled && p.name.startsWith('in')).map(p=>p.name),
   ['in01','in02','in03','in04','in05']);
 for(const link of route.links){const source={mapId:link.mapId,hash:'sha256:source',portalLogicalIndex:{mapId:link.mapId,formatVersion:1,entries:[
  {name:link.portal,type:7,x:0,y:0,targetMap:999999999,targetName:'',enabled:false},
  {name:'unrelated',type:1,x:4,y:4,targetMap:230000002,targetName:'out01',enabled:true}]}};
  const city=connectHubField(source,route,ids),a=hub.portalLogicalIndex.entries.find(p=>p.name===link.hubPortal),b=city.portalLogicalIndex.entries[0];
  assert.ok(a.enabled && b.enabled);
  assert.equal(a.targetMap,Number(link.mapId));assert.equal(a.targetName,link.portal);assert.equal(b.targetMap,910000000);assert.equal(b.targetName,link.hubPortal);
  assert.deepEqual(city.portalLogicalIndex.entries[1],source.portalLogicalIndex.entries[1]);
 }
 const legacy=connectHubField(field,route,new Set([route.initialMapId,...route.links.slice(0,3).map(l=>l.mapId)]));
 for(const name of ['in04','in05'])assert.deepEqual(legacy.portalLogicalIndex.entries.find(p=>p.name===name),
   field.portalLogicalIndex.entries.find(p=>p.name===name));
});
test('Free Market removes only the five framed portraits and out00, preserving physics and combat',async()=>{
 const prepared={...field,mobPlan:await prepareSkillMap(field.mobPlan),npcPlan:await prepareNpcMapPlan(field.npcPlan)};validateFieldPlan(prepared);
 const portraits=new Set(['9310070','9310071','9310072','9310073','9310074']);
 const retained=raw.placements.filter(p=>!portraits.has(p.fields.id));
 assert.equal(retained.length,6);
 assert.deepEqual(prepared.npcPlan.placements.map(p=>[p.sourceIndex,p.templateId]),retained.map(p=>[p.sourceIndex,p.fields.id]));
 assert.deepEqual(Object.keys(prepared.worldDepthPlan.npcOrderKeys),retained.map(p=>'npc:910000000:life:'+p.sourceIndex));
 assert.ok(!prepared.npcPlan.resourceManifest.some(r=>portraits.has(r.key.split('/')[1])));
 assert.equal(raw.placements.length,11);assert.equal(raw.sourcePortalCount,46);
 assert.equal(prepared.mapEnvironment.fieldLimit,232);assert.equal(prepared.ropeCollisionPlan.segments.length,2);assert.equal(prepared.mobPlan.templates.length,0);
 assert.equal(prepared.mobPlan.formatVersion,5);assert.ok(!prepared.portalLogicalIndex.entries.some(p=>p.name==='out00'));
 assert.ok(!prepared.root.children.some(n=>n.tag==='ms-portal-visual'&&n.data.provenance.sourceOrder===37));
 assert.ok(!collectRenderResources(prepared).some(d=>d.resource.key.startsWith('obj/signboard/market/potal0/')));
 assert.ok(!collectRenderResources(prepared).some(d=>d.resource.key.startsWith('obj/acc1/grassySoil/market/55/')));
});
test('Free Market local player draws above each NPC on the same foothold',()=>{
 for(const npc of field.npcPlan.placements){
  const movement=createMovementStateForMap({worldX:npc.worldX,worldY:npc.worldY,
   mapEnvironment:field.mapEnvironment,segments:field.footholdCollisionPlan.segments});
  const {player}=applyMovementToFieldState(field.fieldState,movement);
  assert.deepEqual([player.layer,player.zM],[npc.layer,npc.platform],npc.placementId);
  const owner=playerDynamicOrderKey(player,field.worldDepthPlan);
  const body=field.worldDepthPlan.npcOrderKeys[npc.placementId];
  assert.ok(compareWorldOrder(owner,body)>0,npc.placementId);
  assert.equal(owner.primary-body.primary,2);
 }
});
test('all new NPC data is statically admitted; empty TV name remains source-empty and renders no name',()=>{
 for(const [i,p] of field.npcPlan.placements.entries())validateNpcData(npcBodyData(field.npcPlan,p,{sceneEpoch:1,bodyKey:`npc:e1:v${i+1}:body`}));
 const tv=field.npcPlan.templates.find(t=>t.templateId==='9250025');assert.equal(tv.namePlan.sourceName,null);assert.equal(tv.namePlan.sourceFunc,null);
 assert.equal(raw.templates.find(t=>t.templateId==='9250025').name.name,'');assert.equal(tv.screenPlan.media.frames.length,135);
});
test('every exported NPC source PNG matches its original pixels descriptor, dimensions and version',async()=>{
 assert.equal((await verifyPixels()).npcFrames,raw.templates.reduce((sum,t)=>sum+t.stand.length,0));
});
test('oversized background pieces reconstruct every original RGBA pixel without resizing or missing seams',async()=>{
 const p=await verifyPixels();assert.equal(p.backgroundReconstructed,true);assert.deepEqual(p.sourceSize,[2493,340]);
});
test('all adopted Free Market inputs match the recorded admission bytes',async()=>{
 const a=await json('content/test-hub/admission.json');for(const [file,key] of [['free-market-source.json','sourceSha256'],['free-market-plan.json','npcPlanSha256'],
  ['free-market-mob-plan.json','mobPlanSha256'],['free-market-field.json','fieldSha256'],['back-layout.json','backLayoutSha256'],['routes.json','routesSha256']])
  assert.equal(sha(reviewedBytes(await readFile('content/test-hub/'+file),a[key],'content/test-hub/'+file)),a[key]);
});
test('installed avatar mirrors every moved action frame and equipment layer at the actor origin',{
 skip:!process.env.TEST_HUB_BUNDLE&&'set TEST_HUB_BUNDLE to the built hub installation'
},async()=>{
 const payload=await readPayload(process.env.TEST_HUB_BUNDLE);
 const entry=payload.content.find(e=>e.namespace==='struct.AdventureFieldPlan'&&e.key==='bootstrap');
 const hub=await unpackField(JSON.parse(Buffer.from(entry.body,'base64')));
 const player=hub.root.children.find(n=>n.key===hub.fieldState.player.nodeKey);
 const avatar=player.children.find(n=>n.tag==='ms-avatar');
 const clips=Object.fromEntries(avatar.children.map(n=>[n.attrs.name,n.data.clip]));
 const plan=composeInternalPaintPlan(avatar.data,clips);
 const moved={};
 for(const [name,action] of Object.entries(plan.actions)){
  for(const [i,frame] of action.frames.entries()){
   if(frame.move?.[0]) (moved[name]??=[]).push(i);
   const face=frame.showFace===false?[]:plan.expression?.frames[0].layers;
   const {layout,positioned}=avatarVisualItems(frame,plan.zOrder,face);
   const left=avatarVisualRects(frame,layout,positioned,'left');
   const right=avatarVisualRects(frame,layout,positioned,'right');
   assert.ok(left.length>0,name+'/'+i);
   assert.deepEqual(right,left.map(r=>({left:-r.right||0,right:-r.left||0,top:r.top,bottom:r.bottom})),name+'/'+i);
  }
 }
 assert.deepEqual(moved.somersault,[1,2,3,4,5,6,7]);
 assert.deepEqual(moved.dragonstrike,Array.from({length:12},(_,i)=>i));
});
test('the actual target reader reaches the published village record when Free Market owns bootstrap',{
 skip:!process.env.TEST_HUB_BUNDLE&&'set TEST_HUB_BUNDLE to the built hub installation'
},async()=>{
 const payload=await readPayload(process.env.TEST_HUB_BUNDLE),byId=new Map(payload.content.map(e=>[e.namespace+'/'+e.key,e])),reads=[];
 const value=(ns,key)=>{const e=byId.get(ns+'/'+key);assert.ok(e,ns+'/'+key);return JSON.parse(Buffer.from(e.body,'base64'));};
 const hub=await unpackField(value('struct.AdventureFieldPlan','bootstrap'));assert.equal(hub.mapId,'910000000');assert.equal(value('struct.AdventureFieldPlan','map222000000').mapId,'222000000');
 const content={record:async(_,ns,key)=>{reads.push([ns,key]);return {value:value(ns,key)};}};
 const result=await prepareCrossMapPortalCommit({scope:{content},signal:new AbortController().signal,sourcePlan:hub,
  fieldState:hub.fieldState,movementState:{},sourcePortal:{...hub.portalLogicalIndex.entries.find(p=>p.name==='in01'),enabled:true,targetMap:222000000,targetName:'in00'},
  viewport:{width:1000,height:700},travelToken:1,sceneEpoch:0,deferCommit:true,bootstrapMapId:'910000000'});
 assert.equal(result.ok,true);assert.equal(result.ticket.targetPlan.mapId,'222000000');
 const look=value('struct.AdventureInitialAvatar','default');
 assert.deepEqual(look.parts,await json('content/initial-avatar.json'));
 assert.deepEqual(look.transparent,{weapon:1702190});
 const expected=new Set(Object.entries(look.parts).filter(([slot])=>!(slot in look.transparent))
   .map(([slot,id])=>slot+'/'+String(id).padStart(8,'0')));
 for(const plan of [hub,result.ticket.targetPlan]){
   const host=plan.root.children.find(n=>n.key===plan.fieldState.player.nodeKey);
   const avatar=host.children.find(n=>n.tag==='ms-avatar');
   const pages=Object.values(avatar.data.sprites.pages);
   assert.deepEqual(new Set(pages.map(p=>p.resource.key.split('/').slice(1,3).join('/'))),expected);
   for(const page of pages)assert.ok(byId.has('resource.Avatar/'+page.resource.key));
   assert.ok(avatar.data.expressions.default && avatar.data.expressions.hit);
   assert.ok(avatar.children.some(n=>n.attrs.name==='dragonstrike'));
 }
 assert.ok(reads.some(([ns,key])=>ns==='struct.AdventureFieldPlan'&&key==='map222000000'));
 assert.ok(!reads.some(([ns,key])=>ns==='struct.AdventureFieldPlan'&&key==='bootstrap'));
});

test('installed market gates resolve both ways through bootstrap and the city records',{
 skip:!process.env.TEST_HUB_BUNDLE&&'set TEST_HUB_BUNDLE to the built hub installation'
},async()=>{
 const payload=await readPayload(process.env.TEST_HUB_BUNDLE);
 const records=new Map(payload.content.map(e=>[e.namespace+'/'+e.key,e]));
 const content={record:async(_,ns,key)=>{
  const e=records.get(ns+'/'+key);
  assert.ok(e,ns+'/'+key);
  return {value:JSON.parse(Buffer.from(e.body,'base64'))};
 }};
 const field=async key=>unpackField((await content.record(null,'struct.AdventureFieldPlan',key)).value);
 const hub=await field('bootstrap');
 assert.deepEqual(hub,await field('map910000000'));
 const links=payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan').length===124?route.links.slice(0,3):route.links;
 let token=0;
 for(const link of links){
  const city=await field('map'+link.mapId);
  if(city.mapId==='230000000'){
   const other=city.portalLogicalIndex.entries.find(p=>p.name==='market00');
   assert.deepEqual([other.enabled,other.targetMap,other.targetName],[true,230000002,'out01']);
  }
  for(const [f,name,to,dest] of [[hub,link.hubPortal,city,link.portal],[city,link.portal,hub,link.hubPortal]]){
   const p=f.portalLogicalIndex.entries.find(p=>p.name===name);
   assert.deepEqual([p.enabled,p.type,p.targetMap,p.targetName],[true,f===hub?1:f.mapId==='200000000'?8:7,Number(to.mapId),dest]);
   const prepared=await prepareCrossMapPortalCommit({scope:{content},signal:new AbortController().signal,
     sourcePlan:f,sourcePortal:p,fieldState:f.fieldState,movementState:{},viewport:{width:1000,height:700},
     travelToken:++token,sceneEpoch:0,deferCommit:true,bootstrapMapId:hub.mapId});
   assert.ok(prepared.ok,f.mapId+' '+name+' '+prepared.code);
   assert.equal(prepared.ticket.targetPlan.mapId,to.mapId);
   assert.equal(prepared.ticket.targetPortal.name,dest);
  }
 }
});
