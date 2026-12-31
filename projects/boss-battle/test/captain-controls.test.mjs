import test from 'node:test';
import assert from 'node:assert/strict';
import {GRENADE,BATTLESHIP} from '../../../src/simulation/skills/captain.mjs';
import {createMapInput} from '../systems/boss-map/map-input.mjs';
import {admitCommand,dispelPlayer,initialSkills,stepSkills,updateGrenadeHold} from '../systems/boss-map/skill/skill-runtime.mjs';

const grenade = {id:GRENADE,action:'dash',body:{durationMs:300},area:{lt:[-50,-50],rb:[50,20]},
  level:{mobCount:6},nodes:[{atMs:0,operation:'release'}]};
const field = {skillSet:{definitions:{[GRENADE]:grenade},tracks:[{id:BATTLESHIP,endMs:990},{id:'special'+GRENADE,endMs:1020}]},
  footholdCollisionPlan:{segments:[{id:1,x1:-800,y1:100,x2:800,y2:100}]}};
const player = {worldX:0,worldY:100,grounded:true,facing:'right',simulationTimeMs:0};
test('East can wait through tick drains for its matching Up, but not another snapshot or pause',()=>{
  const input = createMapInput();
  const skills = {activeCast:{chargeMs:40}};
  const start = () => {
    input.state(['east'],true);
    input.press({button:'east',action:'down'},true,'3221001');
    input.consume(skills);
    input.state([],true);
    for (let i=0;i<4;i++) input.consume(skills);
    assert.equal(input.eastPending,true);
    assert.equal(input.eastReleased,false);
  };
  start();
  input.press({button:'east',action:'up'},true,'3221001');
  assert.equal(input.eastPending,false);
  assert.equal(input.eastReleased,true);
  input.consume({});
  start();
  input.state(['right'],true);
  assert.equal(input.eastPending,false);
  assert.equal(input.eastCancelled,true);
  input.consume({});
  assert.equal(input.eastCancelled,false);
  start();
  input.pause();
  assert.equal(input.eastPending,false);
});

const arm = {kind:'enter',skillId:BATTLESHIP,target:'armed'};
const disarm = {kind:'cancel',skillId:BATTLESHIP};
const charge = {kind:'attack',skillId:GRENADE,definition:grenade};
const press = (s,cmd,m=player,canCast=true) => admitCommand(s,cmd,m,{field,canCast});

test('Captain blur before the first tick drops only the unpaired grenade press',()=>{
  for (const skill of [GRENADE,'4211006','4111002']) {
    const input=createMapInput();
    input.state(['east','north'],true);
    input.press({button:'north',action:'down'},true,skill);
    input.press({button:'east',action:'down'},true,skill===GRENADE?BATTLESHIP:'4001003');
    input.state([],true);
    assert.deepEqual(input.presses,['north','east']);
    input.state([],true);
    assert.deepEqual(input.presses,skill===GRENADE?['east']:['north','east']);
    input.press({button:'north',action:'up'},true,skill);
    assert.equal(input.northReleased,false);
  }
});

test('Captain cancellation survives input clear and expires only when consumed',()=>{
  for (const interruption of ['pause','blur']) {
    const input=createMapInput();
    input.state(['north'],true);
    input.press({button:'north',action:'down'},true,GRENADE);
    input.consume();
    if (interruption==='pause') input.pause();
    input.state([],true);
    if (interruption==='blur') {
      assert.equal(input.northPending,true);
      assert.equal(input.northCancelled,false);
      input.state([],true);
    }
    input.clear();
    assert.equal(input.northPending,false);
    assert.equal(input.northCancelled,true);
    input.state(['north'],true);
    input.press({button:'north',action:'down'},true,GRENADE);
    assert.equal(input.northCancelled,true);
    assert.deepEqual(input.presses,['north']);
    input.consume();
    assert.equal(input.northCancelled,false);
    assert.deepEqual(input.presses,[]);
  }
});

test('Captain keeps a release candidate across ticks only until the next snapshot or pause',()=>{
  for (const interruption of ['up','snapshot','pause']) {
    const input=createMapInput();
    input.state(['north'],true);
    input.press({button:'north',action:'down'},true,GRENADE);
    let state=press(initialSkills({}),charge);
    input.consume();
    const drain=time=>{
      state=updateGrenadeHold(state,grenade,{...player,simulationTimeMs:time},
        input.held.includes('north'),input.northReleased,true,input.northPending);
      input.consume();
    };
    input.state([],true);
    drain(420);
    drain(440);
    assert.equal(state.chargeStartedAt,undefined);
    assert.equal(state.pendingChargeAt,0);
    assert.equal(state.grenades,undefined);
    if (interruption==='snapshot') input.state([],true);
    if (interruption==='pause') input.pause();
    input.press({button:'north',action:'up'},true,GRENADE);
    drain(460);
    assert.equal(state.pendingChargeAt,undefined);
    if (interruption==='up') {
      assert.equal(state.grenades.length,1);
      assert.equal(state.grenades[0].vx,276);
      input.press({button:'north',action:'up'},true,GRENADE);
      assert.equal(input.northReleased,false);
    } else assert.equal(state.grenades,undefined);
  }
});

test('Captain V accepts a down/up pair between ticks and drops a hold on focus loss or travel',()=>{
  const input=createMapInput();
  input.state(['north'],true);
  input.press({button:'north',action:'down'},true,GRENADE);
  input.press({button:'north',action:'down',repeat:true},true,GRENADE);
  input.state([],true);
  assert.deepEqual(input.presses,['north']);
  assert.equal(input.northReleased,false);
  const pending=press(initialSkills({}),charge);
  assert.equal(pending.chargeStartedAt,0);
  assert.equal(updateGrenadeHold(pending,grenade,player,false,false,true).chargeStartedAt,undefined);
  input.press({button:'north',action:'up'},true,GRENADE);
  const tap=updateGrenadeHold(pending,grenade,player,false,input.northReleased,true);
  assert.equal(tap.grenades.length,1);
  assert.equal(tap.grenades[0].vx,18);
  const committed=[];
  stepSkills(tap,player,9,300,committed,null,player,field);
  assert.deepEqual(committed.map(row=>[row.id,row.targets.length]),[[GRENADE,0]]);
  input.pause();
  assert.equal(input.northReleased,false);
  assert.deepEqual(input.presses,[]);
  const deck=press(pending,arm);
  const next=initialSkills({},deck);
  assert.equal(next.form,'armed');
  assert.equal(next.chargeStartedAt,undefined);
  assert.equal(initialSkills({},tap).grenades,undefined);
});

test('Captain manual toggle preserves the charge and flight through dispel and a midair dismount',()=>{
  const base=initialSkills({}),air={...player,grounded:false};
  assert.equal(press(base,arm,air),base);
  assert.equal(press(base,arm,player,false),base);
  const armed=press(press(base,charge),arm);
  assert.equal(armed.form,'armed');
  assert.equal(dispelPlayer(armed,{}),armed);
  assert.equal(press(armed,charge),armed);
  const turn={...player,simulationTimeMs:1500,facing:'left'};
  assert.equal(updateGrenadeHold(armed,grenade,turn,true,false,true),armed);
  const shot=updateGrenadeHold(armed,grenade,turn,false,true,true);
  assert.equal(shot.grenades[0].vx,-600);
  const hits=[];
  const ready=stepSkills(shot,turn,3,300,hits,null,turn,field);
  assert.equal(ready.activeCast,null);
  assert.deepEqual(hits,[]);
  const off=press(ready,disarm,air,false);
  assert.equal(off.form,'normal');
  assert.equal(off.grenades,ready.grenades);
  const tap=updateGrenadeHold(press(off,charge),grenade,player,false,true,true);
  assert.equal(tap.grenades.length,2);
  const occupied={...tap,activeCast:null,effects:Array.from({length:6},(_,lane)=>({id:'special'+GRENADE,lane}))};
  assert.equal(press(occupied,charge),occupied);
  const combat={receivers:Array.from({length:8},(_,i)=>({key:'target'+i,active:true,alive:true,worldX:i,
    body:{left:i-5,right:i+5,top:50,bottom:100},spawnedAt:2})),evaluate:()=>123};
  const done=stepSkills(tap,player,3,400,hits,combat,player,field);
  assert.equal(done.grenades,undefined);
  assert.deepEqual(hits.map(r=>[r.serial,r.targets.length]),[[1,0],[2,6]]);
  assert.ok(hits[0].originX<-300 && hits[1].originX>0);
  assert.deepEqual(done.effects.map(e=>[e.id,e.lane]),[['special'+GRENADE,0],['special'+GRENADE,1]]);
  assert.ok(hits[1].targets.every(t=>t.spawnedAt===2 && t.damage.length===1 && t.damage[0]===123));
});
