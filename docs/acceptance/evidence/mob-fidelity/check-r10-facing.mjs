// #17 and #22-25. WT installed fields with changing/fixed facings, no game launch.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapRuntime,createMapInstanceAllocator,mobPosition,validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {combatMobFacing,ordinaryAttackFacing,mobOrdinaryGeometryReaches} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {groundColumns} from '../../../../src/simulation/contact/ground-areas.mjs';

const {content}=await readInstalledBundle(process.argv[2]);
const entries=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
const read=(ns,key)=>decodeEntry(entries.get(ns+'/'+key));
const reader={record:async(_,ns,key)=>({value:read(ns,key)})};
const context={playerId:'player:adventure',playerSessionToken:'direction',sceneEpoch:1,contextRevision:0};
for (const [map,id,type,distances] of [
  ['211010000','5130104',0,[20,100,170]], // shared rectangle / turn / out
  ['220060400','8160000',0,[100,134,250]], // two overlapping definitions
  ['101030106','5150001',1,[2,60]],       // strip origin at the foot X
  ['105090310','6230600',2,[2,140]],      // strip only on the far side
  ['220070301','8143000',3,[40,350]],     // one asymmetric grid
  ['230040000','8140555',0,[40]],         // noFlip body and logical facing
]) {
  const {mobPlan:plan}=await prepareAdventureField(read('struct.AdventureFieldPlan','map'+map),reader);
  assert.equal(plan.mobPursuit,2);
  const t=plan.templates.find(t=>t.templateId===id);
  for (const [index,a] of t.ordinaryAttacks.entries()) for (const distance of distances) {
    assert.equal(a.sourceType,type);
    const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:17});
    const m=runtime.mobs.find(m=>m.templateId===id);
    for(let i=0;m.action==='regen' && i<100;i++) stepMobSimulation(runtime);
    Object.assign(m.ai,{target:{...context},aggroRemainingMs:12000,attackCursor:index});
    if(t.skillBindings?.length){
      m.skill.cooldownMs=t.skillBindings[0].cooldownMs;
      m.skill.ordinaryFirst=true;
      if(t.skillBindings.length>1) {
        m.skill.cursor=0;
        m.skill.extraCooldowns=t.skillBindings.slice(1).map(b=>b.cooldownMs);
      }
    }
    const p=plan.placements.find(p=>p.placementId===m.placementId);
    const prior=combatMobFacing(t,p,m);
    const other=prior==='left'?'right':'left', sign=prior==='left'?1:-1;
    const {worldX:x,worldY:y}=mobPosition(plan,m);
    const pt={worldX:x+sign*distance,worldY:y+(a.geometry.sp?.[1]??-10)+5};
    const mainRect={left:-5,right:5,top:-10,bottom:0};
    const frame={mainRect,facing:'left',contactRects:[]};
    const player={targetId:context.playerId,frame,motion:{previous:pt,current:pt,discontinuous:false},numberAnchor:null};
    const result=stepMobOrdinaryAttacks(runtime,{context,tick:runtime.simulationTimeMs/20,geometryRevision:0,
      ready:true,ordinaryPrepared:true,travelPending:false,player});
    const start=result.starts.find(s=>s.sourceInstanceId===m.instanceId);
    let expected;
    if (type===0) {
      const near=distance-5;
      expected=near>=-a.geometry.lt[0]?undefined :
        t.mirroring==='fixed'|| near>=a.geometry.rb[0]?other:prior;
    } else if (type===1) expected=distance===2?prior:other;
    else if (type===2) expected=distance===2?undefined:other;
    else expected=distance===40?prior:undefined;
    assert.equal(start?.facing,expected,id+'/'+index+' at '+distance);
    assert.equal(m.ordinaryAttack?.facing,expected);
    if (expected) assert.equal(m.ordinaryAttack.actionIndex,index);
    if (type===3 && expected) {
      const points=groundColumns(plan.footholdCollisionPlan.segments,x,y,a.geometry,sign,'first');
      assert.ok(m.ordinaryAttack.areas.every(b=>points.some(p=>p?.worldX===b.worldX && p.worldY===b.worldY)));
    }
    if (type===0 && distance===100 && id==='5130104') {
      const rect={left:pt.worldX-5,right:pt.worldX+5,top:pt.worldY-10,bottom:pt.worldY};
      assert.equal(ordinaryAttackFacing(a,{worldX:x,worldY:y},prior,rect,false),null);
    }
    validateMapRuntime(runtime);
    console.log(id,index,distance,prior,start?.facing??'miss');
  }
}

// Scan each distinct installed template once. Mirror both the target box
// and the current facing. This is an eligibility check, before AI or RNG.
const templates=new Map();
for (const entry of content) if (entry.namespace==='struct.AdventureFieldPlan' && entry.key.startsWith('map')) {
  const field=decodeEntry(entry);
  for (const t of [...field.mobPlan.templates,...(field.mobSuccessors??[]).flatMap(b=>b.templates)])
    if (!templates.has(t.templateId)) templates.set(t.templateId,t);
}
const origin={worldX:0,worldY:0};
const stats=Array.from({length:4},()=>({total:0,retain:0,turn:0,onlyOpposite:0}));
for (const t of templates.values()) for (const a of t.ordinaryAttacks??[]) {
  if (t.mirroring==='fixed') continue; // logical direction tested in the real runtime above
  let retain=false,turn=false,onlyOpposite=false;
  for (const x of [1,2,5,10,20,40,60,80,100,125,150,200,250,300,350,400,500,600])
    for (const y of [-200,-120,-80,-40,-20,-10,0,20,40,80]) {
      const box={left:x-5,right:x+5,top:y-5,bottom:y+5};
      const mirror={...box,left:-box.right,right:-box.left};
      const ahead=mobOrdinaryGeometryReaches(a,origin,'left',box,true);
      const behind=mobOrdinaryGeometryReaches(a,origin,'right',box,true);
      const left=ordinaryAttackFacing(a,origin,'left',box,true);
      const right=ordinaryAttackFacing(a,origin,'right',mirror,true);
      assert.equal(left,ahead?'left':behind&&a.sourceType!==3?'right':null);
      assert.equal(right,left===null?null:left==='left'?'right':'left');
      retain ||= ahead && behind;
      turn ||= left==='right';
      onlyOpposite ||= !ahead && behind;
    }
  const s=stats[a.sourceType];
  s.total++; s.retain+=Number(retain); s.turn+=Number(turn); s.onlyOpposite+=Number(onlyOpposite);
}
console.log(templates.size,stats);
