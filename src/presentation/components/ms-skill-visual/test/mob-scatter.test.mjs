import assert from 'node:assert/strict';
import test from 'node:test';
import {mobScatterClip,mobScatterTiming} from '../../../projection/mob-scatter.mjs';
import {MsEffect,drawParticles,effectBounds} from '../src/ms-skill-visual.mjs';
import {particleBounds,validateEffectData,validateEffectAttrs} from '../src/validate.mjs';

const source = {sourceFacing:'left',playback:{mode:'hold'}};
const frame = i => ({durationMs:100,width:31,height:30,origin:[15,15],
  resource:{namespace:'resource.Mob',key:'mob/4240000/attack1/effect/'+i,contentVersion:'sha256:'+'ab'.repeat(32)}});
const spec = {delay:1000,start:150,duration:500,interval:90,count:25,x:105,y:130,fall:400,
  lt:[-250,-160],rb:[250,0],variants:[4,4,4]};
const clip = {...source,frames:Array.from({length:12},(_,i)=>frame(i))};

test('Mob scatter schedules relative to the cast, keeps exact ages, drifts and stops at the source frame end',()=>{
  for (const size of [3,4]) {
    const layout = {...spec,variants:[size,size,size]};
    const body = {...clip,frames:clip.frames.slice(0,3*size)};
    const last = 1420 + size * 100;
    assert.deepEqual(mobScatterTiming(layout,body.frames),{startMs:1150,endMs:last});
    const rendered = mobScatterClip(body,layout,42);
    validateEffectData({clip:rendered});
    assert.deepEqual(rendered,mobScatterClip(body,layout,42));
    assert.notDeepEqual(rendered,mobScatterClip(body,layout,43));
    const {sprites} = rendered.particles, box = particleBounds(rendered);
    assert.equal(sprites.length,100);
    assert.deepEqual(sprites.map(s=>s.at),[1150,1240,1330,1420].flatMap(n=>Array(25).fill(n)));
    assert.equal(new Set(sprites.map(s=>s.first)).size,3);
    assert.ok(sprites.every(s=>s.end-s.first===size && s.first%size===0 &&
      s.x>=-250 && s.x<250 && s.y>=-160 && s.y<0));
    const draw = elapsed => {
      const points = [];
      const context = {drawImage(bitmap,sx,sy,w,h,x,y) {
        assert.ok(x>=0 && y>=0 && x+w<=box.width && y+h<=box.height);
        points.push({bitmap,x:x+box.left+15,y:y+box.top+15,alpha:this.globalAlpha});
      }};
      const next = drawParticles(context,rendered,box,elapsed,body.frames.map((_,i)=>i));
      if (points.length) {
        assert.equal(next,elapsed+1);
        assert.equal(context.globalAlpha,1);
      }
      return points;
    };
    assert.equal(draw(1140).length,0);
    assert.ok(sprites.every(s=>s.travelMs>=250 && s.travelMs<=549 && s.driftY>=114 && s.driftY<=146));
    assert.ok(new Set(sprites.map(s=>s.travelMs)).size>40);
    assert.ok(sprites.every(s=>s.alpha>=128 && s.alpha<=191));
    assert.ok(new Set(sprites.map(s=>s.alpha)).size>30);
    const {x,y,first,travelMs,driftY,alpha}=sprites[0];
    assert.deepEqual(draw(1160)[0],{bitmap:first,x:x+Math.trunc(-1050/travelMs),
      y:y+Math.trunc(driftY*10/travelMs),alpha:alpha/255});
    assert.deepEqual(draw(1420).map(p=>p.alpha),sprites.map(s=>s.alpha/255));
    for (const bad of [{driftY:147},{travelMs:249},{driftY:undefined},{alpha:127},{alpha:192}]) {
      assert.throws(()=>particleBounds({...rendered,particles:{...rendered.particles,
        sprites:[{...sprites[0],...bad}]}}),/particle/);
    }
    assert.equal(draw(1240).length,50);
    assert.equal(draw(1340).length,75);
    assert.equal(draw(1420).length,100);
    assert.equal(draw(last-1).length,25);
    assert.equal(draw(last).length,0);
    const cut = mobScatterClip(body,{...layout,duration:240},42);
    assert.deepEqual(cut.particles.sprites,sprites.slice(0,50));
    const mirror = MsEffect.prototype._particlePlacement.call({_particleBox:box,_data:{clip:rendered}},
      {facing:'right',sourceFacing:'left'});
    assert.equal(mirror.left,-box.left-box.width);
    assert.equal(mirror.mirror,true);
    assert.throws(()=>particleBounds({...rendered,particles:{...rendered.particles,
      sprites:sprites.map(({travelMs,driftY,alpha,...s})=>s),motion:{dx:8192,dy:5,durationMs:10}}}),/budget/);
  }
  assert.throws(()=>mobScatterTiming({...spec,count:65},clip.frames),/window/);
  assert.throws(()=>mobScatterTiming({...spec,variants:[4,4]},clip.frames),/frame/);
});

test('Mob ball rotation uses the original odd-width anchor and mirrors angular direction',()=>{
  const data = {clip:{...source,playback:{mode:'loop'},rotatePeriod:200,frames:[frame(0)]}};
  validateEffectData(data);
  for (const facing of ['left','right']) {
    assert.deepEqual(effectBounds(data.clip,facing),{left:-22,top:-22,width:44,height:44});
    for (const age of [0,50,100,200,250]) {
      const style = {};
      MsEffect.prototype._rotateEffect.call({_data:data,_canvas:{style},
        getAttribute:name=>name==='facing'?facing:String(age)});
      assert.equal(style.transformOrigin,facing==='left'?'15px 15px':'16px 15px');
      assert.equal(style.rotate,(facing==='left'?-1:1)*(age%200)/200+'turn');
    }
  }
  assert.throws(()=>validateEffectData({clip:{...data.clip,frames:[{...frame(0),origin:[14,15]}]}}),/centered/);
  for (const phase of [NaN,1,-.6]) {
    assert.throws(()=>validateEffectData({clip:{...data.clip,rotateStartTurns:phase}}),/phase/);
  }
});

test('Mob auxiliary scale follows the active source frame, with a separate bound for player skills',()=>{
  const frames = [{...frame(0),resource:{...frame(0).resource,namespace:'resource.Effect',key:'mob/8800000/attack1/effect0/1'}},
    frame(1)];
  const check = (index,scale) => validateEffectAttrs({'frame-index':String(index),'elapsed-ms':'0',
    'world-x':'0','world-y':'0','stack-rank':'1','scale-percent':scale,visible:'true',facing:'left'},{clip:{frames}});
  check(0,'400');
  assert.throws(()=>check(0,'401'),/scale/);
  assert.throws(()=>check(1,'301'),/scale/);
  check(1,'300');
});
