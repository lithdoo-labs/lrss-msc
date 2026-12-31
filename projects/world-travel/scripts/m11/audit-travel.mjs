/** Replay each admitted fixed door against the installed collision plans. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';
import {expandMobFrames} from './mob-frames.mjs';
import {decodeEntry} from '../test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../systems/adventure-map/map/prepare-field-content.mjs';
import {planCrossMapPortalCommit, planSameMapPortalCommit} from '../../systems/adventure-map/portal/host/portal-transaction.mjs';
import {landing} from '../test-hub/world-map-destinations.mjs';
import {directionTable} from '../../systems/game-settings/map-router/world-map-navigation.mjs';
import {createAutomaticPortalGate} from '../../systems/adventure-map/portal/logic/portal-automatic.mjs';
import {installedBatch,victoriaMaps} from './scope.mjs';

function reachable(start, edges) {
  const seen = new Set(start);
  for (const id of seen) for (const target of edges.get(id) ?? []) seen.add(target);
  return seen;
}

export function checkDirections(regions) {
  let pairs=0;
  for(const [name,{spots}] of Object.entries(regions)){
    const edges=new Map([...directionTable(spots)].map(([k,row])=>[k,Object.values(row)]));
    assert.equal(edges.size,spots.length);
    for(const {id} of spots){
      const reached=reachable([id],edges);
      assert.equal(reached.size,spots.length,name+'/'+id);
      pairs+=reached.size-1;
    }
  }
  return pairs;
}

function checkAutomatic(portal, mapId){
  const index={mapId,entries:[portal]}, at={worldX:portal.x,worldY:portal.y};
  const away={...at,worldX:at.worldX+100000};
  const gate=createAutomaticPortalGate();
  assert.equal(gate.poll(index,at),portal);
  assert.equal(gate.poll(index,at),null);
  gate.arrive(index,at);
  assert.equal(gate.poll(index,at),null);
  assert.equal(gate.poll(index,away),null);
  assert.equal(gate.poll(index,at,true),null);
  assert.equal(gate.poll(index,at),portal);
}

async function reviewedDoors(stage){
  const doors=new Map();
  for(const file of ['PORTAL-PROBES','SAME-MAP-PORTALS']){
    const text=await readFile(new URL('../../design/references/M11-'+file+'.csv',import.meta.url),'utf8');
    for(const row of text.trim().split(/\r?\n/u).slice(1)){
      const [n,id,,index,name,type,x,y,target,,to,order,tx,ty]=row.split(',');
      if(Number(n)>stage)continue;
      const key=id+'/'+index;
      assert.ok(!doors.has(key),key);
      doors.set(key,{id,index:+index,name,type:+type,x:+x,y:+y,target,to,order:order===''?null:+order,tx:+tx,ty:+ty});
    }
  }
  return doors;
}

// Cumulative counts from the reviewed delivery plan and the two portal CSVs.
// The 12 goSleepy entries count towards source doors, never enabled triggers.
export function assertTravelScope(report) {
  const expected = [
    [147,7118,76,0,0,22,25,0,0],
    [184,8672,243,1662,38,98,95,0,0],
    [210,11402,345,4412,60,350,152,29,0],
    [226,13754,352,5464,130,412,152,30,0],
    [266,15400,398,6974,130,514,156,40,12],
    [284,16874,449,7211,226,550,179,40,12],
  ];
  const {points,pairs,counts,stage,quarantined,doors} = report;
  const {npc,mobs,reactors,cross,same,automatic} = counts;
  assert.deepEqual([points,pairs,npc,mobs,reactors,cross,same,automatic,quarantined.length],
    expected[stage-1], 'M11.'+stage+' travel scope');
  assert.equal(doors.length, cross+same-quarantined.length);
  for (const key of ['unreachable','noReturn','unstable']) assert.deepEqual(report[key],[],key);
}

export async function auditTravel(content) {
  const entries=content.filter(e=>e.namespace==='struct.AdventureFieldPlan');
  const stage=installedBatch(entries.map(e=>e.key));
  assert.ok(stage);
  const ids=victoriaMaps(stage);
  const fields=new Map(entries.filter(e=>ids.includes(e.key.slice(3))).map(e=>[e.key.slice(3),decodeEntry(e)]));
  const index=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
  const reader={record:async (_,namespace,key)=>({value:decodeEntry(index.get(namespace+'/'+key))})};
  for (const [id,field] of fields) fields.set(id,await prepareAdventureField(field,reader));
  const {regions}=decodeEntry(content.find(e=>e.namespace==='struct.AdventureWorldMapPlan'));
  const pairs=checkDirections(regions);
  const expected=await reviewedDoors(stage);
  const forward=new Map(ids.map(id=>[id,new Set()])), reverse=new Map(ids.map(id=>[id,new Set()]));
  const doors=[],quarantined=[];
  const counts={npc:0,mobs:0,reactors:0,cross:0,same:0,automatic:0};
  for(const [id,field] of fields){
    counts.npc+=field.npcPlan.placements.length;
    counts.mobs+=field.mobPlan.placements.length;
    counts.reactors+=field.root.children.filter(n=>n.tag==='ms-reactor').length;
    for(const p of field.portalLogicalIndex.entries){
      const key=id+'/'+p.sourceOrder, row=expected.get(key);
      if(!row){assert.equal(p.enabled,false,key); continue}
      expected.delete(key);
      const target=String(p.targetMap);
      assert.deepEqual([p.name,p.type,p.x,p.y,target,p.targetName],[row.name,row.type,row.x,row.y,row.target,row.to],key);
      counts[target===id?'same':'cross']++;
      if(row.order===null){
        assert.equal(id,'101010103');
        assert.equal(p.targetName,'jumpSP');
        assert.equal(p.enabled,false,key);
        quarantined.push(key);
        continue;
      }
      assert.equal(p.enabled,true,key);
      const next=fields.get(target);
      const matches=next.portalLogicalIndex.entries.filter(q=>q.name===p.targetName);
      assert.equal(matches.length,1,key);
      const [q]=matches;
      assert.deepEqual([q.sourceOrder,q.x,q.y],[row.order,row.tx,row.ty],key);
      const input={sourcePlan:field,activePlan:field,targetPlan:next,sourcePortal:p,targetPortal:q,
        movementState:{facing:'right'},fieldState:field.fieldState,viewport:{width:1000,height:700},
        travelToken:1,nextSceneEpoch:1};
      const commit=target===id ? planSameMapPortalCommit(input) : planCrossMapPortalCommit(input);
      assert.equal(commit.fieldState.mapId,target,key);
      assert.equal(commit.movementState.worldX,q.x,key);
      assert.equal(commit.renderReplace,target!==id,key);
      forward.get(id).add(target);
      reverse.get(target).add(id);
      if(p.type===3){checkAutomatic(p,id);counts.automatic++}
      doors.push({key,target,order:q.sourceOrder,landing:landing(next,q) ?? null});
    }
  }
  assert.equal(expected.size,0);
  const points=Object.values(regions).flatMap(r=>r.spots);
  const roots=points.map(p=>p.action.targetMapId).filter(id=>fields.has(id));
  const entered=reachable(roots,forward), returned=reachable(roots,reverse);
  const unreachable=ids.filter(id=>!entered.has(id));
  const noReturn=ids.filter(id=>!returned.has(id));
  return {stage,pairs,points:points.length,fields:ids.length,counts,quarantined,unreachable,noReturn,
    unstable:doors.filter(d=>!d.landing).map(d=>d.key),doors};
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const {content}=expandMobFrames(await readPayload(resolve(process.argv[2])));
  const report=await auditTravel(content);
  await writeFile(resolve(process.argv[3]),JSON.stringify(report,null,2));
  const {doors,...summary}=report;
  console.log(summary);
  assertTravelScope(report);
}
