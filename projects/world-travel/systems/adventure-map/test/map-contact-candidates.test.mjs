import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMapSimulationPlan} from '../content-build/map-simulation-plan-build.mjs';
import {createMapInstanceAllocator,createMapRuntime} from '../map/map-runtime-state.mjs';
import {contactMobPositions,buildMapContactTickInput} from '../combat/contact/contact-runtime.mjs';
import {contactPairIntersection} from '../combat/contact/contact-geometry.mjs';
import {mapContactCandidates} from '../combat/contact/map-contact-candidates.mjs';
import {planInput} from './mob-plan-fixture.mjs';

const point=(worldX,worldY)=>({worldX,worldY});
function fixture(){
  const input=planInput();
  for(const source of input.templateSources){
    source.record.info.bodyAttack=1;
    for(const frame of source.frames){
      frame.properties.rect={'2':{lt:[21,-12],rb:[30,-5]}};
    }
  }
  return createMapRuntime(buildMapSimulationPlan(input),createMapInstanceAllocator());
}
function actor(current,previous=current,discontinuous=false){
  return {frame:{mainRect:{left:-1,top:-1,right:1,bottom:1},contactRects:[],facing:'left'},
    motion:{current,previous,discontinuous}};
}
test('Map contact filtering preserves exact swept hits, mirrored extra rectangles and their ordering',()=>{
  const runtime=fixture(),previousMobs=contactMobPositions(runtime);
  const state={nextTick:1,geometryRevision:0,sceneEpoch:2};
  const kinds=new Set();
  function compare(player){
    const old=buildMapContactTickInput({runtime,state,previousMobs,player}).candidates;
    const current=mapContactCandidates(runtime,runtime.mobs.length,previousMobs,player,2);
    const hits=rows=>rows.flatMap(c=>{
      const hit=c.frame.eligible && contactPairIntersection(player.frame,player.motion,c.frame,c.motion);
      if(!hit)return [];
      kinds.add(hit.kind);
      return [[c,hit]];
    });
    assert.deepEqual(hits(current),hits(old));
    return current;
  }
  assert.deepEqual(compare(actor(point(-500,-500))),[]);
  for(const x of [-20,-14,0,9,10,24.5,25,30,35,45,50,55,60,78]){
    for(const y of [0,2,40,43,45,51])compare(actor(point(x,y)));
  }
  assert.deepEqual(kinds,new Set(['main','extra']));
  assert.ok(compare(actor(point(120,40),point(-100,40))).length);
  assert.equal(compare(actor(point(120,40),point(-100,40),true)).length,0);
  previousMobs.set(runtime.mobs[0].instanceId,point(-110,50));
  assert.ok(compare(actor(point(-85,40))).length);
  previousMobs.clear();
  assert.equal(compare(actor(point(-85,40))).length,0);
  assert.equal(compare(actor(point(25,40)))[0].motion.discontinuous,true);
});

test('Map contact filtering holds the pre-attack roster and excludes inactive bodies',()=>{
  const draft=fixture(),previous=contactMobPositions(draft);
  const nearAll=actor(point(100,80),point(-100,-30));
  const candidates=n=>mapContactCandidates(draft,n,previous,nearAll,9);
  assert.deepEqual(candidates(2).map(c=>c.instanceId),draft.mobs.slice(0,2).map(m=>m.instanceId));
  assert.equal(candidates(3).length,3);
  draft.mobs[1].combat.life='dying';
  assert.equal(candidates(3).length,2);
  assert.throws(()=>candidates(129),/limit/);
});
