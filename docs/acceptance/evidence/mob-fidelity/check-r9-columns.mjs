// #02, #04, #25. Two WT maps, the altar and both fish. No game launch.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {mobFootholdOrder} from '../../../../src/simulation/contact/mob-foothold-order.mjs';
import {groundColumns,intersectsGroundAreas} from '../../../../src/simulation/contact/ground-areas.mjs';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapInstanceAllocator,createMapRuntime,mobPosition} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {caveColumns} from '../../../../projects/boss-battle/scripts/pianus.mjs';

const original=JSON.parse(execFileSync(process.env.PYTHON??'python',['-B','-X','utf8',
  fileURLToPath(new URL('probe-r9-columns.py',import.meta.url))],{encoding:'utf8'}));
const stats = () => ({columns:0,multiple:0,changed:0});
function verifyMap(id,segments) {
  assert.deepEqual(segments.map(s=>[s.id,s.x1,s.y1,s.x2,s.y2]),original[id]);
  const visit=mobFootholdOrder(segments);
  const ids=visit.map(s=>s.id);
  assert.deepEqual([...ids].sort((a,b)=>a-b),segments.map(s=>s.id));
  assert.deepEqual(mobFootholdOrder(structuredClone(segments)).map(s=>s.id),ids);
  assert.ok(visit.every(s=>segments.includes(s)));
  assert.deepEqual(mobFootholdOrder(Object.freeze(segments.slice(0,4))),segments.slice(0,4));
  console.log(id,'initial visits',ids.slice(0,10).join(','));
}
function compare(summary,segments,x,y,grid,dir=1) {
  const before=groundColumns(segments,x,y,grid,dir);
  const after=groundColumns(segments,x,y,grid,dir,'first');
  for (const [i,h] of after.entries()) {
    summary.columns++;
    if (!h) {assert.equal(before[i],null); continue;}
    const heights=mobFootholdOrder(segments)
      .filter(s=>s.x1<s.x2 && s.x1<=h.worldX && h.worldX<=s.x2)
      .map(s=>s.y1+Math.trunc((h.worldX-s.x1)*(s.y2-s.y1)/(s.x2-s.x1))).filter(v=>Math.abs(y-v)<=100);
    assert.equal(h.worldY,heights[0]);
    if (new Set(heights).size>1) summary.multiple++;
    if (before[i].worldY!==h.worldY) {
      summary.changed++;
      // A 1px slice on the outside of the translated hit box distinguishes the two choices.
      const top=h.worldY<before[i].worldY?h.worldY+grid.lt[1]:h.worldY+grid.rb[1]-1;
      const left=h.worldX+(dir===1?grid.lt[0]:-grid.rb[0]);
      const player={left,right:left+1,top,bottom:top+1};
      const facing=dir===1?'left':'right';
      assert.ok(intersectsGroundAreas([h],grid,facing,player));
      assert.ok(!intersectsGroundAreas([before[i]],grid,facing,player));
    }
  }
  return after;
}
async function world(path) {
  const {content}=await readInstalledBundle(path);
  const records=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
  const read=(ns,key)=>decodeEntry(records.get(ns+'/'+key));
  const reader={record:async (_,ns,key)=>({value:read(ns,key)})};
  const context={playerId:'player:adventure',playerSessionToken:'grid',sceneEpoch:1,contextRevision:0};
  const total=stats();
  for (const [map,id] of [['220070301','8143000'],['220070400','8170000']]) {
    const {mobPlan:plan}=await prepareAdventureField(read('struct.AdventureFieldPlan','map'+map),reader);
    const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:17});
    const segments=plan.footholdCollisionPlan.segments;
    verifyMap(map,segments);
    const attack=plan.templates.find(t=>t.templateId===id).ordinaryAttacks.find(a=>a.sourceType===3);
    for(const mob of runtime.mobs.filter(m=>m.templateId===id)) {
      const {worldX:x,worldY:y}=mobPosition(plan,mob);
      for(const dir of [-1,1]) compare(total,segments,x,y,attack.geometry,dir);
    }
  }
  console.log('WT',total);
  assert.deepEqual(total,{columns:288,multiple:24,changed:7});
}
async function boss(path) {
  const {content}=JSON.parse(await readFile(path,'utf8'));
  for(const id of ['230040420','280030000']) {
    const e=content.find(e=>e.namespace==='struct.BossBattleField'&&e.key==='map'+id);
    const field=JSON.parse(Buffer.from(e.body,'base64'));
    const {segments}=field.footholdCollisionPlan;
    verifyMap(id,segments);
    const total=stats();
    for (const slot of field.boss.slots) {
      for (const a of Object.values(field.boss.templates[slot.templateId].attacks)) {
        if(a.type!==3) continue;
        const first=compare(total,segments,slot.x,slot.y,a.range);
        if(id==='230040420') {
          assert.deepEqual(a.ground,caveColumns(segments,field.root.data.bounds.sourceBounds,slot.x,slot.y,a.range));
        } else {
          assert.deepEqual(a.ground,first);
          assert.deepEqual(first.map(p=>p?.worldY??null),[null,-210,-210,-217,-215,-229,-219,-212,-215,-213,-316,-210]);
        }
      }
    }
    console.log(id,total);
    assert.deepEqual(total,id==='230040420'?{columns:24,multiple:9,changed:3}:{columns:48,multiple:20,changed:12});
  }
}
await boss(process.argv[3]);
await world(process.argv[2]);
