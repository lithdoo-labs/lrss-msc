// #09. Only the reviewed ordinary clips with a missing delay, plus one live body.
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareSkillField} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {createMapRuntime,createMapInstanceAllocator,mobPosition,validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {finishMobOrdinaryOccupancy} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';

const {content}=await readInstalledBundle(process.argv[2]);
const entries=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
const reader={record:async(_,ns,key)=>({value:decodeEntry(entries.get(ns+'/'+key))})};
const counts={body:0,effect:0,hit:0,ball:0}, seen=new Set();
let clips=0;
const tracks=a=>({body:a.body,...a.clips});
for(const entry of content) if(entry.namespace==='struct.AdventureFieldPlan' && entry.key.startsWith('map')) {
  const field=decodeEntry(entry);
  const sources=[...field.mobPlan.templates,...(field.mobSuccessors??[]).flatMap(b=>b.templates)];
  const affected=sources.filter(t=>!seen.has(t.templateId) && t.ordinaryAttacks?.some(a=>
    Object.values(tracks(a)).some(c=>c.frames.some(f=>f.sourceDelay===null))));
  if (!affected.length) continue;
  const {mobPlan:plan}=await prepareSkillField(field,reader);
  assert.equal(plan.mobDisplay,2);
  assert.notEqual(plan.compatibilityStamp,field.mobPlan.compatibilityStamp);
  for(const raw of affected) {
    const t=plan.templates.find(t=>t.templateId===raw.templateId);
    seen.add(t.templateId);
    for(const [i,source] of raw.ordinaryAttacks.entries()) {
      const a=t.ordinaryAttacks[i];
      for(const k of ['action','releaseAgeMs','attackAfterMs','effectStartAgeMs','projectile','geometry'])
        assert.deepEqual(a[k],source[k]);
      for (const [kind,clip] of Object.entries(tracks(source))) {
        const actual=tracks(a)[kind];
        if (!clip.frames.some(f=>f.sourceDelay===null)) {
          assert.deepEqual(actual,clip);
          continue;
        }
        clips++;
        const expected=clip.frames.map(f=>{
          if (f.sourceDelay!==null) return f;
          assert.equal(f.durationMs,100);
          counts[kind]++;
          return {...f,durationMs:120};
        });
        assert.deepEqual(actual.frames,expected);
        assert.equal(actual.durationMs,expected.reduce((sum,f)=>sum+f.durationMs,0));
        if(kind==='body') {
          assert.equal(t.templateId,'4230200');
          assert.deepEqual(t.actions.attack1.frames.map(f=>f.durationMs),Array(12).fill(120));
          assert.deepEqual([a.bodyDurationMs,a.bodyExitAgeMs,a.releaseAgeMs],[1440,1440,600]);
          checkBluePuffer(plan);
        }
      }
    }
  }
}
assert.deepEqual([seen.size,clips,counts],[33,43,{body:8,effect:18,hit:75,ball:27}]);
console.log(seen.size,clips,counts,'4230200 release and exit OK');

function checkBluePuffer(plan) {
  const context={playerId:'player:adventure',playerSessionToken:'frame',sceneEpoch:1,contextRevision:0};
  const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:17});
  const mob=runtime.mobs.find(m=>m.templateId==='4230200');
  Object.assign(mob.ai,{target:{...context},aggroRemainingMs:12000});
  mob.motion.facing='left';
  const {worldX,worldY}=mobPosition(plan,mob);
  const point={worldX:worldX-30,worldY};
  const player={targetId:context.playerId,frame:{facing:'right',mainRect:{left:-5,top:-50,right:5,bottom:0},contactRects:[]},
    motion:{previous:point,current:point,discontinuous:false},numberAnchor:null};
  const releases=[];
  for(let ms=0;ms<=1440;ms+=20) {
    if(ms) stepMobSimulation(runtime);
    const {candidates}=stepMobOrdinaryAttacks(runtime,{context,tick:ms/20,player,geometryRevision:0,
      ready:true,ordinaryPrepared:true,travelPending:false});
    if(candidates.some(c=>c.sourceInstanceId===mob.instanceId)) releases.push(ms);
    finishMobOrdinaryOccupancy(plan,mob);
    assert.equal(mob.action,ms<1440?'attack1':'fly');
    validateMapRuntime(runtime);
  }
  assert.deepEqual(releases,[600]);
}
