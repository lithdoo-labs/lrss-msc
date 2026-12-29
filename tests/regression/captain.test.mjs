import test from 'node:test';
import assert from 'node:assert/strict';
import {PlayerSkillRegistry} from '../../src/simulation/skills/skill-registry.mjs';
import {canRepeatCommand} from '../../src/simulation/skills/cast-admission.mjs';
import {planThrow,enqueueThrow,stepThrows} from '../../src/simulation/skills/throwing.mjs';
import {CAPTAIN_SHOTS, BATTLESHIP, GRENADE, launchGrenade, stepGrenade} from '../../src/simulation/skills/captain.mjs';

const origin = {worldX:0,worldY:0};

function bind(north='inherit', dash=true) {
  const registry = new PlayerSkillRegistry();
  const revision = 'test';
  const attacks = [['5201004','fake'],['5210000','triplefire'],[GRENADE,'dash'],
    ['5221007','cannon','armed'],['5221008','torpedo','armed']].map(([id, action, form='normal'])=>{
    registry.register({id, action, form, revision,version:1,nodes:[{atMs:0,operation:'release'}]});
    return {id,form,revision};
  });
  const normal = {bindings:{east:BATTLESHIP,north:GRENADE,leftBumper:'5201004',rightBumper:'5210000'}};
  const armed = {enterSkill:BATTLESHIP,morphId:'1932000',
    bindings:{east:'cancel',north,leftBumper:'5221007',rightBumper:'5221008'}};
  return registry.bindSet({version:1,id:'captain',revision,forms:{armed,normal},attacks},
    {buttons:Object.keys(normal.bindings),actionsByForm:{normal:['dash','fake','triplefire'],
      armed:['cannon','torpedo',...(dash?['dash']:[])]}});
}

test('Captain inherits North explicitly in either manifest order and never auto-repeats X or V',()=>{
  const bound = bind();
  assert.equal(bound.formForMorph('1932000'),'armed');
  const get = bound.command;
  assert.equal(get('armed','north').definition,get('normal','north').definition);
  for (const form of ['normal','armed']) {
    assert.equal(get(form,'east').kind,form==='normal'?'enter':'cancel');
    assert.equal(get(form,'north').skillId,GRENADE);
    for (const button of ['north','east']) assert.equal(canRepeatCommand(get(form,button)),false);
    for (const button of ['leftBumper','rightBumper']) assert.equal(canRepeatCommand(get(form,button)),true);
  }
  assert.throws(()=>bind(GRENADE),/INVALID_SKILL_BINDINGS/);
  assert.throws(()=>bind('inherit',false),/MISSING_SKILL_ACTION/);
});

function target(x,key=String(x)) {
  const body = {left:x,right:x+1,top:-28,bottom:-27};
  return {key,spawnedAt:1,worldX:x,worldY:0,body,hitBoxes:[body,body]};
}

for (const [id,first,spacing] of [['5210000',90,240],['5221007',180,120]]) {
  const spec = CAPTAIN_SHOTS[id];
  test(id+' fires on its own clock, settles one locked batch and never emits claw cues',()=>{
    const candidates = [target(320),target(230)];
    const row = planThrow(id,spec,origin,'right',candidates,false,0,{remainingMs:1});
    assert.deepEqual(row.locks.map(l=>l.key),['230']);
    assert.equal(row.count,id==='5210000'?3:4);
    const times = [],impacts = [];
    let current = enqueueThrow(null,row,8,first);
    for (let ms=10;current && ms<2000;ms+=10) {
      const {next,impacts:due} = stepThrows(current,10,candidates);
      current = next;
      assert.equal(next?.cues.length ?? 0,0);
      for (const shot of next?.shots ?? []) if (!shot.elapsedMs) times.push(ms);
      impacts.push(...due);
    }
    assert.deepEqual(times,Array.from({length:row.count},(_,i)=>first+spacing*i));
    assert.equal(current,null);
    assert.equal(impacts.length,1);
    assert.equal(impacts[0].row.count,row.count);
    assert.equal(impacts[0].locks.length,1);
    assert.equal(impacts[0].row.serial,8);
  });
  test(id+' takes a near target on the firing axis, mirrors range, ignores the back and allows empty fire',()=>{
    for(const facing of ['left','right']) {
      const x = u=>facing==='right'?u:-u-1;
      for(const distance of [-5,0,1,20,40,64,spec.range-1,spec.range]) {
        const row = planThrow(id,spec,origin,facing,[target(x(distance))]);
        assert.equal(row.locks.length,Number(distance>=0 && distance<spec.range));
        assert.equal(row.melee,undefined);
        assert.ok(facing==='right'?row.end.x>=row.startX:row.end.x<=row.startX);
      }
      const empty = planThrow(id,spec,origin,facing,[]);
      const {next,impacts}=stepThrows(enqueueThrow(null,empty,1,first),first+40,[]);
      assert.equal(next.shots.length,1);
      assert.deepEqual(impacts,[]);
    }
  });
}

test('Torpedo hits each body once, at most six, including between player and muzzle',()=>{
  const id = '5221008', pool = [9,10,40,80,100,180,200,300,400].map(x=>target(x));
  const plan = planThrow(id,CAPTAIN_SHOTS[id],origin,'right',pool);
  assert.equal(plan.count,1);
  assert.deepEqual(plan.locks.map(l=>l.key),['10','40','80','100','180','200']);
  const first = stepThrows(enqueueThrow(null,plan,7,600),600,pool);
  assert.equal(first.impacts[0].locks[0].key,'10');
  const last = stepThrows(first.next,600,pool);
  assert.equal(last.impacts[0].locks.length,5);
  assert.equal(last.next,null);
});

const floor = {id:1,x1:-1200,x2:1200,y1:0,y2:0};
function fly(time, water, facing, deltas) {
  let shot=launchGrenade(origin,facing,time,123), i=0;
  while (shot && i<400) {
    const {next,impact} = stepGrenade(Object.freeze(shot),deltas[i++%deltas.length],[floor],water);
    if (impact) {
      assert.equal(next,null);
      assert.equal(impact.worldY,0);
      assert.equal(impact.serial,123);
      return impact.worldX;
    }
    shot=next;
  }
  assert.fail('missed floor');
}

test('V clamps charge, mirrors motion and keeps 30 ms physics in both 20 ms and batched ticks',()=>{
  for(const water of [true,false]) {
    const flights = [0,30,250,500,1000,1500].map(ms=>{
      const x = fly(ms,water,'right',[20]);
      assert.equal(fly(ms,()=>water,'right',[100,10,70]),x);
      assert.equal(fly(ms,water,'left',[30]),-x);
      return x;
    });
    assert.deepEqual(flights,water?[1,1,11,27,95,95]:[4,4,36,108,380,380]);
  }
});

test('V sweeps a wall and slope, expires without an invented floor, and can retry without side effects',()=>{
  const shot = Object.freeze(launchGrenade(origin,'right',1000,5));
  const wall = {x1:12,y1:0,x2:12,y2:-100};
  const hit = stepGrenade(shot,40,[wall,floor],false);
  assert.equal(hit.impact.worldX,12);
  assert.deepEqual(stepGrenade(shot,40,[wall,floor],false),hit);
  const slope = {x1:0,x2:1000,y1:0,y2:500};
  const {impact} = stepGrenade(shot,3000,[slope]);
  assert.ok(Math.abs(impact.worldY-impact.worldX*0.5)<=1);
  assert.deepEqual(stepGrenade(shot,7000,[]),{next:null,impact:null});
});
