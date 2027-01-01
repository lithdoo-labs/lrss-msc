import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stepMonster} from '../systems/boss-map/boss/combat.mjs';
import {evadesArmStrike,trembleCamera,trembleMs} from '../systems/boss-map/boss/altar-quake.mjs';

// Use the archived attack geometry and timings with a single placeholder frame.
for (const [id,release] of [['8800009',1660],['8800010',800]]) {
  test('altar '+id+' stays fixed and rechecks rectangle overlap once at release', async () => {
    const {mob} = JSON.parse(await readFile(new URL('../research/bosses/zakum/'+id+'.json',import.meta.url)));
    const attack = mob.attack1.info;
    assert.deepEqual([attack.type,attack.jumpAttack,attack.tremble,attack.attackAfter],[0,1,1,release]);
    const actions = {attack1:{playback:{mode:'once'},frames:[{durationMs:release+100}]}};
    const template = {info:mob.info,attacks:{attack1:attack},geometry:{attack1:[mob.attack1['0']]},idle:'stand'};
    const field = {boss:{templates:{[id]:template}}};
    for (const [height,mode,expected] of [[0,'stand',1],[0,'jump',0],[15,'fall',0],[15,'climb',0],
        [-attack.range.lt[1],'stand',0], [0,'landing',1]]) {
      const point = {worldX:0,worldY:-height};
      const target = {frame:{facing:'right',mainRect:{left:-5,right:5,top:-20,bottom:0},contactRects:[]},
        motion:{previous:point,current:point,discontinuous:false}};
      const arm = {templateId:id,part:'arm',action:'attack1',elapsedMs:release-40,hp:1,castSerial:1,
        facing:'left',worldX:0,worldY:0,spawnedAt:0,hitTimes:[release-20]};
      const hits = [],state = {seed:23};
      for (const time of [release-20,release,release+20]) {
        const grounded=mode==='stand'||(mode==='landing' && time>=release);
        state.time=time;
        stepMonster(state,arm,field,actions,{...point,grounded,medium:'land',
          ropeContact:mode==='climb'?{ropeId:1,x:0,y1:-60,y2:0}:null,
          contact:grounded?{footholdId:70}:null,mode:grounded?'stand':mode==='landing'?'fall':mode},target,false);
        assert.equal(state.trembleAt,time<release?undefined:release);
        assert.equal(state.seed,23);
        assert.deepEqual([arm.worldX,arm.worldY,arm.action],[0,0,'attack1']);
        if (arm.impact) {
          assert.equal(arm.impact.intersection.kind,'ordinary-rectangle');
          hits.push(time);
          delete arm.impact;
        }
      }
      assert.deepEqual(hits,expected?[release]:[]);
    }
  });
}

test('altar tremble and footing are independent and the camera returns to its unmodified base',()=>{
  const point={worldX:6,worldY:12},target={motion:{current:point}};
  const air={...point,grounded:false,mode:'jump',medium:'land',contact:null};
  const mob={templateId:'8800010',action:'attack1'},attack={type:0,jumpAttack:1,tremble:1};
  const state={time:800},base={cameraX:-555,cameraY:147};
  assert.equal(evadesArmStrike(state,mob,{...attack,tremble:0},air,target),true);
  assert.equal(evadesArmStrike(state,{...mob,action:'attack2'},attack,air,target),false);
  assert.equal(evadesArmStrike(state,{...mob,templateId:'8800008'},attack,air,target),false);
  assert.equal(state.trembleAt,undefined);
  assert.equal(evadesArmStrike(state,mob,{...attack,jumpAttack:0},air,target),false);
  assert.equal(trembleCamera(base,state),base);
  assert.equal(trembleCamera(base,{...state,time:829}),base);
  state.time+=30;
  const impulse=trembleCamera(base,state);
  assert.notDeepEqual(impulse,base);
  assert.deepEqual(trembleCamera(base,state),impulse);
  for(let i=1;i<=20;i++) {
    const radius=30*0.85**(i-1), low=-Math.trunc(radius), high=low+Math.trunc(2*radius);
    const pose=trembleCamera(base,{...state,time:800+i*30});
    assert.deepEqual(trembleCamera(base,{...state,time:800+i*30+29}),pose);
    for(const axis of ['cameraX','cameraY']) {
      const delta=pose[axis]-base[axis];
      assert.ok(Number.isInteger(delta) && delta>=low && delta<high);
    }
  }
  assert.equal(trembleCamera(base,{...state,time:1430}),base);
  // A new source restarts the oscillator without adding a second impulse.
  state.time=920;
  evadesArmStrike(state,mob,attack,air,target);
  assert.equal(trembleCamera(base,state),base);
  assert.equal(trembleCamera(base,{...state,time:940}),base);
  assert.deepEqual(trembleCamera(base,{...state,time:960}),trembleCamera(base,{time:960,trembleAt:920}));
  assert.equal(trembleCamera(base,{...state,time:960,phase:'victory'}),base);
  assert.equal(trembleCamera(base,{time:960}),base);
  assert.equal(trembleCamera(base,{...state,time:920+trembleMs}),base);
  assert.deepEqual(base,{cameraX:-555,cameraY:147});
});
