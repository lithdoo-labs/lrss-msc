import test from 'node:test';
import assert from 'node:assert/strict';
import {createFlight,selectFlightGoal,renewPursuit,validateFlight,withMobPursuit,integrateFlight} from '../combat/mob/mob-flight.mjs';
import {outsidePursuit} from '../combat/mob/mob-combat-state.mjs';

const bounds={left:-4000,right:4000,top:-1000,bottom:1000};
const slope={id:4,layer:1,platform:5,x1:10,x2:310,y1:50,y2:450};
const plan={mobPursuit:1,footholdCollisionPlan:{segments:[slope]}};
const at=(worldX,worldY)=>({worldX,worldY});

const controller={...plan,mobPursuit:2};
const flight=(x=0,y=0)=>({...createFlight(42,2),...at(0,0),goalKind:'chase',remainingGoals:50,
  velocityX:0,velocityY:0,goalX:x,goalY:y,facing:'left'});
const step=(m,water=false)=>integrateFlight(m,bounds,water ? 140 : 200,
  {maxAccelerationPxPerSec2:1200},1000,water);

test('v2 flight samples the previous waypoint before arrival or target drift replaces it',()=>{
  const first=flight();
  first.goalKind='none';
  selectFlightGoal(controller,first,bounds,at(700,-250));
  assert.deepEqual([first.steerX,first.steerY],[0,1]);
  step(first);
  assert.deepEqual([first.worldX,first.worldY],[0,0.24]);
  for (const [dx,dy,x,y] of [[9,-9,0,0],[-10,-10,-1,-1],[10,10,1,1],[9.99,-10,0,-1],[80,15,1,1]]) {
    const m=flight(dx,dy);
    selectFlightGoal(controller,m,bounds,at(-600,400));
    assert.deepEqual([m.steerX,m.steerY],[x,y]);
    assert.equal(m.remainingGoals,49);
    assert.ok(m.goalX<=-481 && m.goalY>=360);
    step(m);
    assert.equal(m.velocityX,x*24);
    assert.equal(m.velocityY,y<0 ? -176 : y===0 ? 12 : 24);
    assert.equal(m.steerX,x);
    assert.equal(m.controlPhaseMs,20);
  }
});

test('v2 flight integrates independent axes, swim ascent, braking and wall clipping',()=>{
  const m=flight(500,-100);
  selectFlightGoal(controller,m,bounds,at(500,-100));
  step(m,true);
  assert.deepEqual([m.velocityX,m.velocityY,m.worldX,m.worldY,m.facing],[24,-656,0.24,-13.56,'right']);
  assert.equal(m.steerY,1);
  m.steerX=0; m.steerY=0;
  step(m,true);
  assert.deepEqual([m.velocityX,m.velocityY],[4,-624]);
  m.steerX=0; m.steerY=0; m.velocityY=50;
  step(m,true);
  assert.deepEqual([m.velocityX,m.velocityY],[0,42]);
  Object.assign(m,at(bounds.right-1,bounds.bottom-1),{velocityX:199,velocityY:199,steerX:1,steerY:1});
  step(m);
  assert.deepEqual([m.worldX,m.worldY,m.velocityX,m.velocityY],[bounds.right-1,bounds.bottom-1,200,200]);
  const base={placements:[{}],templates:[{motionKind:'free'}],motionConfig:{referenceMass:100}};
  assert.throws(()=>withMobPursuit(base,{mobPursuit:2}));
  assert.equal(withMobPursuit(base,{mobPursuit:2,movementConfig:{floatDrag1:100000}}).flightBrake,1000);
});

test('flight retains steering for 90 ms, including the 10 ms remainder in alternate intervals',()=>{
  const m=flight(500,-100);
  const sampled=[];
  for (let i=0;i<20;i++) {
    const prior=m.remainingGoals;
    selectFlightGoal(controller,m,bounds,at(m.goalX>0 ? -500 : 500,-100));
    if (prior!==m.remainingGoals) sampled.push(i*20);
    step(m,true);
    if (i===1) assert.equal(m.velocityY,-612);
  }
  assert.deepEqual(sampled,[0,100,180,280,360]);
});

test('v2 flight redirects clipped axes without spending a visit or steering early',()=>{
  for (const [x,y,vx,vy,gx,gy] of [
    [-4000,0,-200,0,-3970,75], [3999,0,200,0,3969,75],
    [0,999,0,200,50,969], [-44.8,-1000,0,-200,50,-14],
    [3999,-1000,200,-200,3969,999], [3999,999,0,-24,50,75]
  ]) {
    const m={...flight(50,75),...at(x,y),velocityX:vx,velocityY:vy,
      steerX:Math.sign(vx),steerY:1};
    const words=m.flightWords.slice();
    step(m);
    assert.deepEqual([m.goalX,m.goalY],[gx,gy]);
    assert.deepEqual([m.steerX,m.steerY,m.remainingGoals],[Math.sign(vx),1,50]);
    assert.deepEqual(m.flightWords,words);
    validateFlight(controller,m,true);
  }
});

test('flight samples terrain distance and height, spends visits only on goal changes',()=>{
  const m={...createFlight(42),...at(-200,-100)};
  assert.ok(selectFlightGoal(plan,m,bounds));
  const first=structuredClone(m);
  assert.equal(m.goalKind,'roam');
  assert.equal(m.goalGroup,0);
  assert.ok(m.goalX>=10 && m.goalX<310);
  const height=m.goalY-50-(m.goalX-10)*4/3;
  assert.ok(height>=-51 && height<11);
  assert.ok(m.remainingGoals>=41 && m.remainingGoals<=66);
  for (let i=0;i<251;i++) selectFlightGoal(plan,m,bounds);
  assert.deepEqual(m,first);
  const groupStream=m.flightWords.slice(3,6);
  m.worldX=m.goalX-11;
  m.worldY=m.goalY;
  selectFlightGoal(plan,m,bounds);
  assert.equal(m.remainingGoals,first.remainingGoals-1);
  assert.deepEqual(m.flightWords.slice(3,6),groupStream);
  m.worldX=m.goalX+11;
  m.worldY=m.goalY;
  selectFlightGoal(plan,m,bounds);
  assert.equal(m.remainingGoals,first.remainingGoals-1);
  m.remainingGoals=0;
  m.worldX=m.goalX;
  selectFlightGoal(plan,m,bounds);
  assert.notDeepEqual(m.flightWords.slice(3,6),groupStream);
  assert.throws(()=>validateFlight(plan,{...m,goalGroup:1},null));
  assert.throws(()=>validateFlight(plan,{...m,flightWords:[0]},null));
  assert.throws(()=>validateFlight(plan,{...m,remainingGoals:67},null));
});

test('v2 roaming uses nested first appearance only on a new group draw and retains saved indices',()=>{
  const segments=[
    {id:3,layer:3,platform:10,x1:200,x2:300,y1:0,y2:0},
    {id:1,layer:3,platform:25,x1:400,x2:900,y1:0,y2:0},
    {id:2,layer:2,platform:12,x1:0,x2:100,y1:0,y2:0}
  ];
  const field=Object.freeze({mobPursuit:2,footholdCollisionPlan:{segments}});
  const legacy={...field,mobPursuit:1};
  const drawn=new Set();
  for (let seed=1;seed<=24;seed++) {
    const old={...createFlight(seed),...at(0,0)};
    const next={...createFlight(seed,2),...at(0,0)};
    selectFlightGoal(legacy,old,bounds);
    selectFlightGoal(field,next,bounds);
    drawn.add(old.goalGroup);
    // Numeric order 12,10,25. Directory order 25,10,12, including the
    // later segment of layer 3 before advancing to layer 2.
    assert.equal(next.goalGroup,[2,1,0][old.goalGroup]);
    assert.deepEqual(next.flightWords,old.flightWords);
    const saved={...old,controlPhaseMs:0,...at(old.goalX,old.goalY)};
    validateFlight(field,saved,null);
    selectFlightGoal(field,saved,bounds);
    assert.equal(saved.goalGroup,old.goalGroup);
    assert.equal(saved.remainingGoals,old.remainingGoals-1);
    assert.deepEqual(saved.flightWords.slice(0,6),old.flightWords.slice(0,6));
    const start=[0,200,400][saved.goalGroup];
    assert.ok(saved.goalX>=start && saved.goalX<start+(saved.goalGroup===2 ? 500 : 100));
  }
  assert.equal(drawn.size,3);
  assert.deepEqual(segments.map(s=>s.id),[3,1,2]);
});

test('flight target offsets, half-open drift edges, renewal and terminal draw use independent streams',()=>{
  const motion={...createFlight(7130020),kind:'free',...at(0,0)}, mob={motion,ai:{}};
  const lease=renewPursuit(mob,true);
  assert.ok(lease>=180020 && lease<=240000 && lease%20===0);
  const target=at(800,200);
  assert.ok(selectFlightGoal(plan,motion,bounds,target));
  assert.ok(motion.goalX>=680 && motion.goalX<=919);
  assert.ok(motion.goalY>=160 && motion.goalY<=239);
  const remaining=motion.remainingGoals, rng=motion.flightWords.slice();
  assert.ok(remaining>=59 && remaining<=118);
  selectFlightGoal(plan,motion,bounds,at(motion.goalX-150,motion.goalY+149));
  assert.deepEqual(motion.flightWords,rng);
  selectFlightGoal(plan,motion,bounds,at(motion.goalX+150,motion.goalY));
  assert.equal(motion.remainingGoals,remaining-1);
  assert.deepEqual(motion.flightWords.slice(12),rng.slice(12));
  assert.deepEqual(motion.flightWords.slice(0,6),rng.slice(0,6));
  const previous=motion.flightWords.slice();
  renewPursuit(mob,false);
  assert.equal(motion.remainingGoals,remaining-1);
  assert.deepEqual(motion.flightWords.slice(3),previous.slice(3));
  assert.notDeepEqual(motion.flightWords.slice(0,3),previous.slice(0,3));
  motion.remainingGoals=1;
  assert.equal(selectFlightGoal(plan,motion,bounds,at(0,0)),false);
});

test('pursuit differentiates fixed, ground and free controllers while old maps retain admission',()=>{
  const legacy={placements:[{}],ordinaryPolicy:{}}, source=at(0,0);
  assert.equal(withMobPursuit(legacy,{}),legacy);
  assert.throws(()=>withMobPursuit(legacy,{mobPursuit:3}),/unsupported/);
  const current=withMobPursuit(legacy,{mobPursuit:1});
  const fixed={motion:{kind:'stationary'}};
  assert.equal(outsidePursuit(current,fixed,source,at(-1000,-600)),false);
  assert.equal(outsidePursuit(current,fixed,source,at(999,599)),false);
  assert.equal(outsidePursuit(current,fixed,source,at(1000,0)),true);
  assert.equal(outsidePursuit(current,fixed,source,at(0,600)),true);
  for (const kind of ['free','ground']) {
    const m={motion:{kind}};
    assert.equal(outsidePursuit(current,m,source,at(1001,601)),false);
    assert.equal(outsidePursuit(legacy,m,source,at(601,0)),true);
  }
});
