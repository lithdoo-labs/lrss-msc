/** Focused M11.5+ replay for #101 and #102. Only read the selected map records.
 * Uses the installed geometry and the simulation's 20 ms input steps. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {indexPath,packPath} from '../../../../frameworks/loom-realm/apps/pwa/src/offline-format.mjs';
import {buildArrivalMovementState} from '../../../../src/simulation/map/portal.mjs';
import {createMovementStateForMap,stepMovementForMap} from '../../../../src/simulation/movement/movement-step.mjs';
import {createPlayerMovementConfig} from '../../../../src/simulation/movement/player-movement-config.mjs';
import {movementIntentFromHeld} from '../../../../src/simulation/movement/movement-intent.mjs';
import {createAutomaticPortalGate,playerInAutomaticPortal} from '../../systems/adventure-map/portal/logic/portal-automatic.mjs';
import {selectPortalTriggerCandidate} from '../../systems/adventure-map/portal/logic/portal-trigger.mjs';
import {resolvePortalDestination} from '../../systems/adventure-map/portal/logic/portal-target-resolve.mjs';
import {planCrossMapPortalArrival} from '../../systems/adventure-map/portal/logic/portal-logical-transaction.mjs';
import {worldMapCandidate} from '../../systems/adventure-map/portal/logic/world-map-travel.mjs';
import {decodeEntry} from '../test-hub/field-codec.mjs';

const dir=process.argv[2];
assert.ok(dir,'Expected M11.5 or M11.6 staging directory');
const read=path=>readFile(join(dir,path));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const launch=JSON.parse(await read('installation-launch.json'));
const bytes=await read(indexPath);
assert.equal(sha(bytes),launch.index.sha256);
const {content}=JSON.parse(bytes);
async function record(namespace,key) {
  const ref=content.find(e=>e.namespace===namespace && e.key===key);
  assert.ok(ref,'Missing '+key);
  const {pack,offset,size}=ref;
  assert.match(pack,/^[a-f0-9]{64}$/u);
  const data=await read(packPath(pack));
  assert.equal(sha(data),pack);
  const body=data.subarray(offset,offset+size);
  assert.equal('sha256:'+sha(body),ref.contentVersion);
  return decodeEntry({...ref,body:body.toString('base64')});
}
const world=await record('struct.AdventureWorldMapPlan','default');
const fields=new Map();
for(const id of ['101010102','101010103','100000000','106010000','106010100','105040000','105040300','105040301','105040302']){
  const field=await record('struct.AdventureFieldPlan','map'+id);
  assert.equal(field.mapId,id);
  fields.set(id,field);
}

const config=createPlayerMovementConfig(), attributes=Object.freeze({speed:140,jump:123});
function step(field,state,keys=[],edges={}) {
  return stepMovementForMap(state,movementIntentFromHeld(keys),field.footholdCollisionPlan,
    field.ropeCollisionPlan,config(field.movementConfig,attributes),field.mapEnvironment,edges);
}
const airborne=(field,worldX,worldY)=>createMovementStateForMap({worldX,worldY,mapEnvironment:field.mapEnvironment,segments:[]});
const grounded=state=>state.grounded;
function settle(field,state) {
  for(let i=0;i<120 && !state.grounded;i++) state=step(field,state);
  assert.ok(state.grounded,'No landing on '+field.mapId);
  return state;
}

// #101. Re-enter the trigger after leaving it vertically. The floor has no
// ladder back up. Exercise the explicit world-map escape in both directions.
function checkFalls(){
  const wood=fields.get('101010103'), index=wood.portalLogicalIndex;
  const destination=fields.get('105040300').portalLogicalIndex;
  assert.equal(destination.entries.length,23);
  assert.ok(!destination.entries.some(p=>p.name==='jumpSP'));
  for(let i=0;i<12;i++){
    const p=index.entries.find(p=>p.sourceOrder===i+2);
    assert.deepEqual([p.name,p.type,p.x,p.y,p.targetMap,p.targetName,p.enabled],
      ['goSleepy'+i,3,-542+88*i,2058,105040300,'jumpSP',false]);
    const gate=createAutomaticPortalGate();
    // The final trigger's centre lies beyond the right edge but its hitbox overlaps the map.
    let state=airborne(wood,Math.min(p.x,wood.sourceBounds.right-1),300);
    for(let pass=0;pass<2;pass++){
      let outside=false, landed=false;
      for(let tick=0;tick<160;tick++){
        state=step(wood,state,[],{jumpPressed:pass===1 && tick===0});
        if(landed) assert.ok(state.grounded,'Unexpected bounce at '+p.name);
        landed=state.grounded;
        if(!playerInAutomaticPortal(state,p)) outside=true;
        assert.equal(gate.poll(index,state),null,p.name);
        assert.equal(selectPortalTriggerCandidate(index,state,true),null,p.name);
      }
      assert.ok(outside && state.grounded && playerInAutomaticPortal(state,p),p.name);
      assert.equal(state.worldY,2075);
    }
    let from=wood;
    for(const to of [fields.get('101010102'),wood]){
      const spot=world.regions.WorldMap010.spots.find(s=>s.action.targetMapId===to.mapId);
      assert.ok(spot,'Missing escape point '+to.mapId);
      const candidate=worldMapCandidate(world,{regionId:'WorldMap010',spotId:spot.id},from.mapId);
      state=settle(to,cross(from,state,candidate,to));
      from=to;
    }
    assert.equal(state.worldY,-14);
  }
}

function cross(sourcePlan,movementState,sourcePortal,targetPlan){
  assert.equal(String(sourcePortal.targetMap),targetPlan.mapId);
  const target=resolvePortalDestination(targetPlan,sourcePortal);
  assert.ok(target.ok,target.code);
  const result=planCrossMapPortalArrival({sourcePlan,movementState,sourcePortal,targetPlan,
    targetPortal:target.portal,travelToken:1,nextSceneEpoch:1});
  assert.equal(result.fieldState.mapId,targetPlan.mapId);
  return result.movementState;
}

// #102. Approach each valid line from the air, then climb all the way to
// each exit before applying gravity. The exclusion is local to maze II.
function checkRopes(){
  const field=fields.get('105040302'), ropes=field.ropeCollisionPlan.segments;
  assert.deepEqual(ropes.map(r=>r.id),[1,2,3,4,5,7,8,9]);
  for(const r of ropes){
    const held=step(field,{...airborne(field,r.x,(r.y1+r.y2)/2),velocityY:40},['up']);
    assert.equal(held.ropeContact?.ropeId,r.id);
    for(const dir of ['up','down']){
      let state=held;
      for(let i=0;i<500 && state.ropeContact;i++) state=step(field,state,[dir]);
      assert.equal(state.ropeContact,null);
      assert.equal(state.worldY,dir==='up'?r.y1-5:r.y2+1);
      settle(field,state);
    }
  }
}

// Start once at the Henesys exit. Carry the player's position across the
// entire round trip, including the two automatic portals inside the mazes.
function roundTrip(){
  let field=fields.get('100000000');
  const exit=field.portalLogicalIndex.entries.find(p=>p.name==='east10');
  let state=settle(field,buildArrivalMovementState(exit,field.footholdCollisionPlan));
  const gate=createAutomaticPortalGate(), visited=[field.mapId];
  function drive(keys,done,{jump=false,repeat=false,automatic}={}){
    for(let tick=0;tick<1600;tick++){
      state=step(field,state,keys,{jumpPressed:jump && tick===0,jumpHeld:repeat});
      const portal=gate.poll(field.portalLogicalIndex,state);
      if(portal){
        assert.equal(portal.name,automatic,field.mapId);
        return portal;
      }
      if(done(state)) return;
    }
    assert.fail('Movement stalled on '+field.mapId+' at '+state.worldX+','+state.worldY);
  }
  function walk(x,repeat=false){
    const dir=Math.sign(x-state.worldX);
    // Release the direction before the target to allow for ground braking.
    if(Math.abs(x-state.worldX)>22) drive([dir>0?'right':'left'],s=>dir*(x-s.worldX)<=21,{repeat});
    drive([],s=>s.grounded && s.velocityX===0);
  }
  const hop=side=>drive(side?[side]:[],grounded,{jump:true});
  function climb(id,side){
    drive(['up'],s=>s.ropeContact?.ropeId===id,{jump:true});
    const rope=state.ropeContact;
    drive(['up'],s=>rope.uf?s.grounded:s.worldY===rope.y1);
    if(side) hop(side);
  }
  function enter(id,portal=selectPortalTriggerCandidate(field.portalLogicalIndex,state,true)){
    assert.ok(portal,'No portal on '+field.mapId+' at '+state.worldX+','+state.worldY);
    const next=fields.get(id);
    state=cross(field,state,portal,next);
    field=next;
    visited.push(id);
    gate.arrive(field.portalLogicalIndex,state);
    drive([],grounded);
  }

  enter('106010000');
  walk(1247); climb(1,'right'); walk(2700,true); walk(2828);
  enter('106010100');
  walk(1400,true); walk(1483); climb(9); hop('right'); walk(2059); hop('right'); walk(2990,true); walk(3109);
  enter('105040000');
  // Descend via the staggered right ledges of the dungeon entrance.
  walk(346); walk(10); walk(346); walk(28);
  enter('105040300');
  walk(1238);
  enter('105040301');
  walk(535); drive(['down'],grounded); walk(577); drive(['down'],grounded); walk(-216);
  enter('105040302',drive(['down'],()=>false,{automatic:'in00'}));

  // Release 5 above the gap, land on the platform, descend 7 and reverse.
  walk(-415);
  drive(['down'],s=>s.ropeContact?.ropeId===5);
  drive(['down'],s=>!s.ropeContact);
  drive([],grounded);
  assert.equal(state.worldY,435);
  drive(['down'],s=>s.worldY>=520);
  assert.equal(state.ropeContact?.ropeId,7);
  drive(['up'],s=>!s.ropeContact);
  drive([],grounded);
  assert.equal(state.worldY,435);
  climb(5); walk(-560);
  enter('105040301',drive(['up'],()=>false,{jump:true,automatic:'out00'}));
  walk(577); climb(3); walk(535); climb(1); walk(446);
  enter('105040300');
  walk(40,true); walk(-85);
  enter('105040000');
  walk(172); climb(6); walk(-130,true); walk(-540,true); walk(-631); climb(5,'right');
  walk(-490); climb(9); walk(-1161); climb(16); walk(-1064); climb(12);
  walk(-150); hop(); hop(); walk(-193); hop('left'); walk(-315); climb(13); walk(-1035);
  enter('106010100');
  walk(2200); hop('left'); walk(2009); climb(4); walk(1510); walk(1483); climb(9);
  for(const x of [1380,1200,1020,840,660]){walk(x); hop('left');}
  walk(-260); climb(2); walk(-109);
  enter('106010000');
  walk(1626); climb(7,'left'); walk(-40,true); walk(-169);
  enter('100000000');
  assert.equal(state.worldX,exit.x);
  return visited;
}

checkFalls();
checkRopes();
console.log({bundleId:launch.bundleId,disabledDoors:12,validRopes:8,route:roundTrip()});
