import test from 'node:test';
import assert from 'node:assert/strict';
import {traceMobJump} from '../../src/simulation/movement/mob-jump.mjs';
import {advanceJump, groundMobPosition, patrolJump, pursuitJump, validateGroundMotion}
  from '../../projects/world-travel/systems/adventure-map/combat/mob/mob-jump.mjs';

const start = {x:0, y:0, jumpSpeed:555, gravityAcc:2000, fallSpeed:670, vx:125,
  bounds: {left:-250, right:250, top:-200, bottom:200}};
const floor = {id:1, x1:-100, x2:100, y1:0, y2:0};
const trace = (segments, patch) => traceMobJump({...start, segments, ...patch});

test('mob hop lands by swept support, independent of sprite delay', () => {
  const {path, supportId} = trace([floor], {vx:0});
  assert.equal(supportId, 1);
  assert.equal(path.length, 29);
  assert.ok(path.slice(1, -1).every(point => point.y < 0));
  assert.ok(Math.abs(path.at(-1).y) < 1e-7);
  assert.deepEqual(trace([floor], {vx:0}).path, path);
});

test('mob jump crosses a gap and lands on the first descending slope in either direction', () => {
  const ramp = {id:2, x1:40, x2:120, y1:10, y2:50};
  const below = {...floor, id:3, y1:65, y2:65};
  for (const sign of [-1, 1]) {
    const slope = sign === 1 ? ramp : {...ramp, x1:-120, x2:-40, y1:50, y2:10};
    const result = trace([below, {...floor, x1:-10, x2:10}, slope], {vx:sign * 125});
    assert.equal(result.supportId, 2);
    const {x, y} = result.path.at(-1);
    assert.ok(Math.abs(y - (10 + (Math.abs(x) - 40) / 2)) < 1e-7);
  }
});

test('mob jump preflight rejects a wall, ceiling, out-of-bounds arc or missing landing', () => {
  assert.equal(trace([{id:2, x1:20, x2:20, y1:-100, y2:0}, floor]), null);
  assert.equal(trace([{id:3, x1:60, x2:-60, y1:-30, y2:-30}, floor]), null);
  assert.equal(trace([floor], {bounds:{...start.bounds, top:-30}}), null);
  assert.equal(trace([{...floor, x2:10}]), null);
  assert.throws(() => trace([floor], {gravityAcc:0}), /jump parameters/);
});

test('a wall joint allows takeoff back along its connected floor only', () => {
  const left = {id:2,x1:-100,x2:-100,y1:-100,y2:0};
  const right = {id:3,x1:100,x2:100,y1:0,y2:-100};
  const ground = {...floor,prev:2,next:3};
  for (const sign of [-1,1]) {
    const inward = {x:sign*100,vx:-sign*125};
    assert.equal(trace([left,ground,right],inward).supportId,ground.id);
    assert.equal(trace([left,ground,right,{...floor,x1:-220,x2:220}],{...inward,vx:sign*125}),null);
    assert.equal(trace([left,floor,right],inward),null);
  }
});

function walkingFixture() {
  const template = {templateId:'small', actions:{jump:{}}};
  const plan = {
    mapId:'220010000', templates:[template], footholdCollisionPlan:{segments:[{...floor,layer:0,platform:1}]},
    routes:[{routeId:'ground',lengthPx:200,segments:[{supportId:1,left:-100,right:100,startDistancePx:0}]}],
    worldBounds:start.bounds, ordinaryPolicy:{chaseStopDistancePx:16},
    mobJump:{walkSpeed:125,jumpSpeed:555,gravityAcc:2000,fallSpeed:670,patrolPeriodTicks:100,patrolDrawCount:5},
  };
  const mob = {templateId:'small', combat:{pose:'patrol',life:'alive'}, ai:{target:null},
    motion:{kind:'ground',routeId:'ground',distancePx:100,direction:1},action:'move'};
  return {plan,mob,p:{sourceOrder:4,routeId:'ground'}};
}

test('patrol hops are deterministic per placement, interruptible and independent of pursuit', () => {
  const {plan,mob,p} = walkingFixture();
  const times = Array.from({length:4000},(_,i)=>i*20);
  const launches = source => times.filter(ms=>patrolJump(plan,mob,source,ms)!==undefined);
  const a = launches(p);
  assert.ok(a.length && a[0]>=1000 && a.every((ms,i)=>!i || ms-a[i-1]>=2000));
  assert.notDeepEqual(launches({...p,sourceOrder:5}),a);
  assert.deepEqual(launches(p),a);
  for (const combat of [{freezeMs:40},{stunMs:20},{pose:'hit'},{pose:'skill'},{recoil:{}}]) {
    assert.equal(patrolJump(plan,{...mob,combat:{...mob.combat,...combat}},p,a[0]),undefined);
  }
  assert.equal(patrolJump(plan,{...mob,ai:{target:{}}},p,a[0]),undefined);
  const direction = patrolJump(plan,mob,p,a[0]);
  for (let i=0;i<28;i++) advanceJump(plan,mob,direction);
  assert.equal(mob.action,'stand');
  assert.equal(mob.motion.jumped,undefined);
});

test('raised target must be within reach and above the stopping distance', () => {
  const {plan,mob} = walkingFixture();
  const aim = (x,y) => pursuitJump(plan,mob,{worldX:x,worldY:y});
  assert.equal(aim(0,-16),undefined);
  assert.equal(aim(0,-17),0);
  assert.equal(aim(40,-60),1);
  assert.equal(aim(-40,-60),-1);
  assert.equal(aim(0,-78),undefined);
  assert.equal(aim(70,-40),undefined);
  mob.ai.target={};
  for (let i=0;i<28;i++) advanceJump(plan,mob,0);
  assert.equal(aim(0,-17),undefined);
});

test('WT can join a second approved route, but cannot jump into a foreign depth band', () => {
  const template = {templateId:'fixture', actions:{jump:{}}};
  const placement = {routeId:'left', depthAnchor:{layer:1, platform:7}};
  const fixtures = platform => {
    const segments = [{...floor,x2:10,layer:1,platform:7},{...floor,id:2,x1:40,layer:1,platform}];
    const routes = segments.map((s,i) => ({routeId:i?'right':'left', lengthPx:s.x2-s.x1,
      segments:[{supportId:s.id, left:s.x1, right:s.x2, startDistancePx:0}]}));
    return {routes, templates:[template], footholdCollisionPlan:{segments}, worldBounds:start.bounds,
      ordinaryPolicy:{chaseStopDistancePx:16}, mobJump:{walkSpeed:125,jumpSpeed:555,gravityAcc:2000,fallSpeed:670}};
  };
  const plan = fixtures(7), mob = {templateId:'fixture', combat:{pose:'patrol',life:'alive'},
    motion:{kind:'ground',direction:1,routeId:'left',distancePx:100},action:'move'};
  const target = {worldX:95,worldY:0};
  assert.equal(pursuitJump(fixtures(8),mob,target),undefined);
  assert.equal(pursuitJump(plan,mob,target),1);
  for (let i=0;i<28;i++) {
    advanceJump(plan,mob,1);
    validateGroundMotion(plan,placement,template,mob.motion,mob);
  }
  assert.equal(mob.motion.routeId,'right');
  assert.equal(mob.motion.air,undefined);
  const landing = groundMobPosition(plan,mob.motion);
  assert.ok(landing.worldX > 69 && landing.worldX < 70);
  assert.equal(landing.supportId,2);
  assert.throws(() => validateGroundMotion(fixtures(8),placement,template,mob.motion,mob), /foreign jump/);
  delete mob.motion.jumped;
  const restored = structuredClone(mob.motion);
  validateGroundMotion(plan,placement,template,restored,mob);
  delete restored.crossings;
  assert.throws(() => validateGroundMotion(plan,placement,template,restored,mob));
  restored.crossings = [{routeId:'left', distancePx:10, direction:1}];
  assert.throws(() => validateGroundMotion(plan,placement,template,restored,mob), /unreachable/);
  assert.equal(pursuitJump(plan,mob,{worldX:0,worldY:0}),-1);
  for (let i=0;i<28;i++) advanceJump(plan,mob,-1);
  assert.equal(mob.motion.routeId,'left');
  assert.ok(!Object.hasOwn(mob.motion,'crossings'));
  validateGroundMotion(plan,placement,template,mob.motion,mob);
});
