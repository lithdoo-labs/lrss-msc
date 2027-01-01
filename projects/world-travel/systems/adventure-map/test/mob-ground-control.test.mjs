import test from 'node:test';
import assert from 'node:assert/strict';
import {aboveOtherGroup,advanceControl,createGoalWords,drawControl,drawWalkPatrol,renewPursuit,validateControlPhase} from '../combat/mob/mob-flight.mjs';
import {chaseControl,patrolControl} from '../combat/mob/mob-jump.mjs';

const routeId='ground';
const plan={mapId:'101030001',mobPursuit:2,templates:[],ordinaryPolicy:{chaseStopDistancePx:16},
  worldBounds:{left:0,right:400,top:-200,bottom:200},
  mobJump:{walkSpeed:125,jumpSpeed:555,gravityAcc:2000,fallSpeed:670},
  routes:[{routeId,lengthPx:400,segments:[{left:0,right:400,startDistancePx:0,supportId:1}]}],
  footholdCollisionPlan:{segments:[
    {id:1,layer:0,platform:10,x1:0,y1:100,x2:400,y2:100},
    {id:2,layer:0,platform:20,x1:50,y1:0,x2:120,y2:0},
    {id:3,layer:0,platform:20,x1:250,y1:0,x2:190,y2:0}
  ]}};
const template={templateId:'2230102',actions:{jump:{}}};
plan.templates.push(template);
const create=seed=>({templateId:template.templateId,combat:{pose:'patrol'},
  motion:{kind:'ground',distancePx:115,direction:1,routeId},
  ai:{controlPhaseMs:0,controlTicks:0,heading:1,leaseWords:createGoalWords(seed,2)}});

test('higher group uses a strict interval across all its segments, including reversed ones',()=>{
  const goal={worldY:0};
  for(const [worldX,accepted] of [[49,false],[50,false],[51,true],[155,true],[249,true],[250,false],[251,false]]) {
    assert.equal(aboveOtherGroup(plan,{worldX,worldY:1},10,goal,20),accepted);
  }
  const p={worldX:100,worldY:0};
  assert.equal(aboveOtherGroup(plan,p,10,goal,20),false);
  assert.equal(aboveOtherGroup(plan,p,20,{worldY:-1},20),false);
  assert.equal(aboveOtherGroup(plan,p,10,{worldY:-1},99),false);
});

test('the 90 ms control budget conserves time and rejects impossible stored remainders',()=>{
  const state={controlPhaseMs:0};
  let count=0;
  for(let i=0;i<450;i++) {
    if (advanceControl(state,20)) count++;
    validateControlPhase(state);
  }
  assert.equal(count,100);
  assert.equal(state.controlPhaseMs,0);
  for(const phase of [-10,90,1,NaN]) assert.throws(()=>validateControlPhase({controlPhaseMs:phase}));
});

test('walk-only patrol consumes the separate +0x2ac stream only on renewal',()=>{
  const mob=create(73), t={actions:{}};
  const expected=structuredClone(mob.ai);
  const duration=Math.floor((1000+drawWalkPatrol(expected,2000))/90), heading=drawWalkPatrol(expected,3)-1;
  patrolControl(plan,mob,t);
  assert.equal(mob.ai.heading,heading);
  assert.equal(mob.ai.controlTicks,duration-1);
  for(let i=1;i<Math.ceil(duration*90/20);i++) patrolControl(plan,mob,t);
  assert.deepEqual(mob.ai.leaseWords,expected.leaseWords);
  patrolControl(plan,mob,t);
  assert.notDeepEqual(mob.ai.leaseWords.slice(3),expected.leaseWords.slice(3));
  assert.deepEqual(mob.ai.leaseWords.slice(0,3),expected.leaseWords.slice(0,3));
});

test('jump patrol, lease and chase duration advance the same +0x250 stream, preserving retries',()=>{
  const mob=create(73), previous=mob.ai.leaseWords, before=previous.slice();
  const expected=structuredClone(mob.ai);
  const jump=drawControl(expected,5)===0;
  if (!jump) { drawControl(expected,2000); drawControl(expected,3); }
  patrolControl(plan,mob,template);
  assert.deepEqual(previous,before);
  assert.deepEqual(mob.ai.leaseWords,expected.leaseWords);
  assert.notDeepEqual(mob.ai.leaseWords.slice(0,3),before.slice(0,3));
  const draw=drawControl(expected,60000);
  assert.equal(renewPursuit(mob,true),180020+Math.floor(draw/20)*20);
  const ticks=Math.floor((800+drawControl(expected,400))/90)-1;
  chaseControl(plan,mob,{worldX:155,worldY:100,supportId:1},template);
  assert.equal(mob.ai.controlTicks,ticks);
  assert.deepEqual(mob.ai.leaseWords,expected.leaseWords);
  assert.deepEqual(mob.ai.leaseWords.slice(3),before.slice(3));
});

test('a blocked jump request ends this control sample before rerolling or trying another jump',()=>{
  const blocked={...plan,worldBounds:{...plan.worldBounds,top:80}};
  for(const chase of [false,true]) {
    const mob=create(1), expected=structuredClone(mob.ai);
    assert.equal(drawControl(expected,chase?3:5),0);
    if(chase) mob.ai.controlTicks=7;
    const control=()=>chase ? chaseControl(blocked,mob,{worldX:120,worldY:0,supportId:2},template)
      : patrolControl(blocked,mob,template);
    assert.equal(control(),undefined);
    assert.equal(mob.ai.controlTicks,0);
    assert.equal(mob.ai.heading,chase?0:1);
    for(let i=1;i<5;i++) assert.equal(control(),undefined);
    assert.deepEqual(mob.ai.leaseWords,expected.leaseWords);
    assert.equal(control(),undefined);
    assert.ok(mob.ai.controlTicks>0);
  }
});

test('pursuit preserves a near heading and requires an outstanding count to roll the higher-group jump',()=>{
  for(const [dx,expected] of [[-99,1],[-100,-1],[100,1]]) {
    const mob=create(7);
    const player={supportId:2,worldX:115+dx,worldY:0};
    const words=structuredClone(mob.ai);
    drawControl(words,400);
    assert.equal(chaseControl(plan,mob,player,template),undefined);
    assert.equal(mob.ai.heading,expected);
    assert.deepEqual(mob.ai.leaseWords,words.leaseWords);
    mob.combat.freezeMs=100;
    const before=structuredClone(mob);
    chaseControl(plan,mob,player,template);
    assert.deepEqual(mob,before);
  }
});
