/** Check the installed fourth batch including encounters on the two branches. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import {readProduct} from './read-product.mjs';
import batches from './maps.json' with { type:'json' };
import { decodeEntry } from '../test-hub/field-codec.mjs';
import { prepareSkillField } from '../../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import { createMapInstanceAllocator,createMapRuntime,validateMapRuntime,
  captureSnapshot,restoreSnapshot,mobPosition } from '../../systems/adventure-map/map/map-runtime-state.mjs';
import { stepMobSimulation } from '../../systems/adventure-map/combat/mob/mob-simulation.mjs';
import { stepMobOrdinaryAttacks } from '../../systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';

const context={playerId:'player:adventure',playerSessionToken:'deep-installed',sceneEpoch:1,contextRevision:0};
const fresh=plan=>createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:17});

export function checkAttack(plan,tid,index) {
  const runtime=fresh(plan), mob=runtime.mobs.find(m=>m.templateId===tid);
  const t=plan.templates.find(t=>t.templateId===tid),def=t.ordinaryAttacks[index];
  mob.ai.attackCursor=index;
  if(t.skillBindings.length) mob.skill.ordinaryFirst=true;
  const releases=[];
  for(let age=0;age<=def.releaseAgeMs;age+=20){
    mob.ai.target={...context};
    mob.ai.aggroRemainingMs=12000;
    const origin=mobPosition(plan,mob);
    const {sp}=def.geometry;
    const point=mob.ordinaryAttack?.areas?.[0] ?? {
      worldX:origin.worldX+(sp?.[0]??-10),worldY:origin.worldY+(sp?.[1]??-10)+10,
    };
    const player={targetId:context.playerId,frame:{facing:'left',mainRect:{left:-5,top:-50,right:5,bottom:0},contactRects:[]},
      motion:{previous:point,current:point,discontinuous:false},numberAnchor:null};
    stepMobSimulation(runtime);
    const result=stepMobOrdinaryAttacks(runtime,{context,tick:runtime.simulationTimeMs/20,player,
      geometryRevision:0,ready:true,ordinaryPrepared:true,travelPending:false});
    if(!age) assert.equal(mob.action,def.action,tid);
    for (const hit of result.candidates) releases.push([age,hit.action,hit.sourceType]);
  }
  assert.deepEqual(releases,[[def.releaseAgeMs,def.action,def.sourceType]],tid);
  validateMapRuntime(runtime);
}

export async function verifyInstalledDeep(payload) {
  const entries=new Map(payload.content.map(e=>[e.namespace+'/'+e.key,e]));
  const content={async record(db,ns,key){
    assert.equal(key,'m10.deep-combat');
    return {value:decodeEntry(entries.get(ns+'/'+key))};
  }};
  const templates=new Set(),counts=[0,0,0,0],gatesSeen=new Set();
  let mobs=0,npcs=0,gates=0,peak=0;
  for(const id of batches[4]){
    const field=decodeEntry(entries.get('struct.AdventureFieldPlan/map'+id));
    const {mobPlan:plan}=await prepareSkillField(field,content);
    const r=fresh(plan);
    stepMobSimulation(r);
    validateMapRuntime(r);
    validateMapRuntime(restoreSnapshot(plan,captureSnapshot(r),{combatContext:context}).runtime);
    mobs+=r.mobs.length;
    npcs+=field.npcPlan.placements.length;
    const bytes=plan.preparedImages.reduce((n,f)=>n+4*f.width*f.height,0);
    assert.ok(bytes<=16*1024*1024 && plan.preparedImages.length<=256);
    peak=Math.max(peak,bytes);
    for(const t of plan.templates){
      if(templates.has(t.templateId)) continue;
      templates.add(t.templateId);
      for(const [index,def] of t.ordinaryAttacks.entries()){
        counts[def.sourceType]++;
        if(t.templateId==='8142000') assert.equal(def.projectile.speed,150);
        checkAttack(plan,t.templateId,index);
      }
    }
    for(const p of field.portalLogicalIndex.entries)
      if(p.enabled) assert.ok(!String(p.targetMap).startsWith('922') && String(p.targetMap)!=='220080001');
    for(const node of field.root.children.filter(n=>n.tag==='ms-reactor')){
      assert.equal(id,'220080000');
      const i=node.data.provenance.sourceOrder;
      assert.ok(!gatesSeen.has(i));
      gatesSeen.add(i);
      assert.equal(node.data.placementId,'reactor:220080000:'+i);
      assert.equal(node.data.frameIndex,0);
      assert.equal(node.data.frames.length,1);
      assert.equal(node.data.frames[0].image.resource.key,'reactor.'+(2208001+i)+'.0.0');
      assert.deepEqual([+node.attrs['world-x'],+node.attrs['world-y']],[[-289,-772],[-294,-848],[-299,-735]][i]);
      gates++;
    }
  }
  assert.deepEqual([mobs,npcs,gates,templates.size,counts],[619,6,3,23,[4,10,5,2]]);
  assert.ok(!entries.has('struct.AdventureFieldPlan/map220080001'));
  console.log({mobs,npcs,gates,templates:templates.size,counts,peak});
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  await verifyInstalledDeep(await readProduct(process.argv[2]));
