import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {normalizeBackdropOrigins} from '../scripts/m9/build-corridor.mjs';
import {ordinaryMaps,installedStage} from '../scripts/m10/scope.mjs';
import {decodeEntry} from '../scripts/test-hub/field-codec.mjs';
import {townMapStamps} from '../systems/adventure-map/combat/mob/town-map-stamps.mjs';
import {buildRopeCollisionPlan} from '../systems/adventure-map/content-build/rope-collision-plan-build.mjs';
import {SOURCE_PRESENT} from '../../../src/content/map/status.mjs';
import {groundColumns,drawGroundAreas,groundAreaStep,intersectsGroundAreas} from '../../../src/simulation/contact/ground-areas.mjs';

import {summonTemplates} from '../systems/adventure-map/combat/mob/summon-templates.mjs';
import {verifyInstalledDeep} from '../scripts/m10/verify-deep-installed.mjs';
import {verifyInstalledFactory} from '../scripts/m10/verify-factory.mjs';
import {deepMapStamps} from '../systems/adventure-map/combat/mob/deep-map-stamps.mjs';
import {factoryMapStamps} from '../systems/adventure-map/combat/mob/factory-map-stamps.mjs';
import {prairieMapStamps} from '../systems/adventure-map/combat/mob/prairie-map-stamps.mjs';

test('installed hub has the reviewed map set and runs the encounters for its stage',async t=>{
  if (!process.env.TEST_HUB_BUNDLE) return t.skip('requires installed hub');
  const payload=JSON.parse(await readFile(process.env.TEST_HUB_BUNDLE));
  const fields=payload.content.filter(e=>e.namespace==='struct.AdventureFieldPlan');
  if (fields.length===124) return t.skip('classic package predates the Helios hub');
  const stage=installedStage(fields.map(e=>e.key));
  for (const field of fields) {
    const {mapId}=decodeEntry(field);
    if (field.key==='bootstrap') assert.equal(mapId,'910000000');
    else assert.equal(field.key,'map'+mapId);
  }
  if (stage>=3) await verifyInstalledFactory(payload);
  if (stage===4) await verifyInstalledDeep(payload);
});

test('M10.2 preserves duplicate summon slots and rejects ambiguous numeric keys',()=>{
  const read = sourceFields=>summonTemplates({family:'summon',sourceFields:{limit:3,...sourceFields}});
  assert.deepEqual(read({0:4230116}),['4230116']);
  assert.deepEqual(read({1:5100000,0:5100000}),['5100000','5100000']);
  assert.deepEqual(read({2:4230116,1:5100000,0:4230116}),['4230116','5100000','4230116']);
  for(const bad of [{},{1:4230116},{0:4230116,'01':5100000},{0:4230116,limit:0},{0:'4230116'},{0:-1}])
    assert.throws(()=>read(bad));
});

test('M10.2 excludes only the exact reversed rung, leaving adjacent climbable geometry',()=>{
  const source={groupFileKey:'map.221040000.jsonl',contentVersion:'sha256:'+'a'.repeat(64)};
  const reversed={id:2,sourceOrder:1,stableId:'second',x:-2312,y1:763,y2:761,l:1,uf:0,page:6};
  const adjacent={id:10,sourceOrder:9,stableId:'tenth',x:-2313,y1:448,y2:747,l:1,uf:1,page:6};
  const build=row=>buildRopeCollisionPlan('221040000',[row,adjacent],SOURCE_PRESENT,source);
  assert.deepEqual(build(reversed).segments,[adjacent]);
  assert.throws(()=>build({...reversed,x:-2313}),/y1/);
});

test('M10.1–4 match each reviewed map batch and preserve stage zero',async () => {
  const reference = await readFile(new URL('../design/references/M10-ORDINARY-MAPS.csv',import.meta.url),'utf8');
  const town = reference.split(/\r?\n/u).filter(r => r.startsWith('1,')).map(r => r.split(',')[1]);
  assert.equal(town.length,21);
  assert.deepEqual(ordinaryMaps(1),town);
  assert.deepEqual(Object.keys(townMapStamps),town.toSorted());
  assert.deepEqual(ordinaryMaps(),[]);
  const prairie=reference.split(/\r?\n/u).filter(r=>r.startsWith('2,')).map(r=>r.split(',')[1]);
  assert.equal(prairie.length,21);
  assert.deepEqual(ordinaryMaps(2),[...town,...prairie]);
  assert.deepEqual(Object.keys(prairieMapStamps),prairie.toSorted());
  const factory=reference.split(/\r?\n/u).filter(r=>r.startsWith('3,')).map(r=>r.split(',')[1]);
  assert.equal(factory.length,25);
  assert.deepEqual(ordinaryMaps(3),[...town,...prairie,...factory]);
  assert.deepEqual(Object.keys(factoryMapStamps),factory.toSorted());
  const deep=reference.split(/\r?\n/u).filter(r=>r.startsWith('4,')).map(r=>r.split(',')[1]);
  assert.equal(deep.length,24);
  assert.deepEqual(ordinaryMaps(4),[...town,...prairie,...factory,...deep]);
  assert.deepEqual(Object.keys(deepMapStamps),deep.toSorted());
  assert.throws(() => ordinaryMaps(5));
  const route = JSON.parse(await readFile(new URL('../design/references/M9-HELIOS-ROUTE.json',import.meta.url)));
  const legacy = await readFile(new URL('../scripts/wz_fsdb/village-walk-map-ids.txt',import.meta.url),'utf8');
  const base = ['bootstrap','map910000000',...[...legacy.trim().split(/\s+/u),...route.east,...route.west].map(id => 'map'+id)];
  const keys = [...base,...town.map(id => 'map'+id)];
  assert.equal(installedStage(base),0);
  assert.equal(installedStage(keys),1);
  const expanded=[...keys,...prairie.map(id=>'map'+id)];
  assert.equal(installedStage(expanded),2);
  const full=[...expanded,...factory.map(id=>'map'+id)];
  assert.equal(installedStage(full),3);
  const complete=[...full,...deep.map(id=>'map'+id)];
  assert.equal(installedStage(complete),4);
  assert.throws(()=>installedStage(complete.slice(0,-1)));
  assert.throws(()=>installedStage(complete.with(-1,'map220080001')));
  assert.throws(()=>installedStage([...complete,'map220000111']));
  assert.throws(()=>installedStage(full.slice(0,-1)));
  assert.throws(()=>installedStage(full.with(-1,'map220040000')));
  assert.throws(()=>installedStage(full.with(-1,'map922000020')));
  assert.throws(()=>installedStage(expanded.slice(0,-1)));
  assert.throws(()=>installedStage(expanded.with(-1,'map221023401')));
  assert.throws(() => installedStage(keys.slice(0,-1)));
  assert.throws(() => installedStage(keys.with(-1,'map220080001')));
  assert.throws(() => installedStage(keys.with(0,'map221023425')));
});

test('only the original reversed control room rung is excluded, preserving source identity',() => {
  const reversed = {id:1,sourceOrder:0,stableId:'first',x:218,y1:-23,y2:-55,l:1,uf:0,page:5};
  const regular = {id:2,sourceOrder:1,stableId:'second',x:217,y1:-51,y2:86,l:1,uf:1,page:5};
  const source = {groupFileKey:'map.222020400.jsonl',contentVersion:'sha256:'+'a'.repeat(64)};
  const build = (id,row) => buildRopeCollisionPlan(id,[row,regular],SOURCE_PRESENT,source);
  const plan = build('222020400',reversed);
  assert.deepEqual(plan.segments,[regular]);
  assert.deepEqual(plan.source,source);
  assert.throws(() => build('222020300',reversed),/y1/);
  assert.throws(() => build('222020400',{...reversed,x:219}),/y1/);
});

test('M10.4 areas follow the cast foot and facing, retain holes and never draw twice',() => {
  const range = {lt:[-33,-109],rb:[44,4],start:-5,areaCount:9,attackCount:3};
  const floors = [
    {x1:-1000,x2:1000,y1:400,y2:400}, {x1:-80,x2:80,y1:60,y2:60},
    {x1:-80,x2:80,y1:0,y2:0},
  ];
  const left = groundColumns(floors,0,0,range);
  const right = groundColumns(floors,0,0,range,-1);
  assert.deepEqual(left.filter(Boolean),[{worldX:-39,worldY:0},{worldX:38,worldY:0}]);
  assert.deepEqual(groundColumns(floors,0,0,range,1,'first').filter(Boolean),
    [{worldX:-39,worldY:60},{worldX:38,worldY:60}]);
  assert.deepEqual(right,left.map(a => a && {...a,worldX:-a.worldX}));
  const draws=[];
  assert.deepEqual(drawGroundAreas(left,3,n => {draws.push(n); return 0;}),[]);
  assert.deepEqual(draws,[9,8,7]);
  assert.equal(drawGroundAreas(left,9,() => 0).length,2);
  assert.ok(left[4] && left[5]);
  const areas = drawGroundAreas(left,2,() => 4);
  const box = {left:-5,right:12,top:-20,bottom:0};
  assert.equal(intersectsGroundAreas(areas,range,'left',box),true);
  assert.equal(intersectsGroundAreas(areas,range,'right',{...box,top:4,bottom:12}),false);
  assert.equal(intersectsGroundAreas(areas,range,'left',{...box,left:100,right:130}),false);
  assert.throws(() => drawGroundAreas(left,10,() => 0));
  assert.throws(() => drawGroundAreas(left,3,n => n));
});

test('short and long warnings both resolve once at the source attack time',() => {
  for (const [hit,warning,expected] of [[520,780,26],[1080,720,54]]) {
    const effects = Array.from({length:60},(_,i) => groundAreaStep((i+1)*20,20,hit,warning));
    assert.deepEqual(effects.flatMap((item,i) => item.release ? [i+1] : []),[expected]);
    assert.equal(effects.findIndex(item => item.finished)+1,Math.max(hit,warning)/20);
  }
});

test('backdrop origins on exact negative tile multiples survive strict JSON replay',()=>{
  const back = (x,y)=>({tag:'ms-map-back',data:{layout:{tileOriginX:x,tileOriginY:y}}});
  const source={root:{children:[back(-800%400,-301),back(17,-160%80),back(-17,5)]}};
  const result=normalizeBackdropOrigins(source);
  assert.ok(Object.is(source.root.children[0].data.layout.tileOriginX,-0));
  assert.deepEqual(result,JSON.parse(JSON.stringify(source)));
  assert.equal(JSON.stringify(result),JSON.stringify(source));
  assert.equal(result.root.children[2],source.root.children[2]);
  assert.equal(normalizeBackdropOrigins(result),result);
});
