import {stepSummon} from '../../src/simulation/skills/player-summon.mjs';
import {summonOrderKey} from '../../src/presentation/projection/player-summon.mjs';
import {stepAreas, areaRoll} from '../../src/simulation/skills/area-status.mjs';
import {areaEffects, STATUS_SLOTS} from '../../src/presentation/projection/area-effects.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {teleport} from '../../src/simulation/movement/teleport.mjs';
import {drawParticles} from '../../src/presentation/components/ms-skill-visual/src/ms-skill-visual.mjs';
import {particleBounds} from '../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {particleClip, skillTracks} from '../../src/simulation/skills/skill-particles.mjs';
import {effectOpacity} from '../../src/presentation/components/ms-skill-visual/src/effect-opacity.mjs';
import {rayDistance} from '../../src/simulation/skills/ray.mjs';
import {PlayerSkillRegistry} from '../../src/simulation/skills/skill-registry.mjs';

const floor = (id,y1,x1=-400,x2=400,y2=y1) => ({id, layer:id, platform:id, x1,x2,y1,y2});
const start = {grounded:true, mode:'stand', worldX:0,worldY:0, facing:'left', velocityX:88, velocityY:-2,
  contact:{footholdId:1}};
const land = (segments, intent={right:true}, mapEnvironment={}, state={}) =>
  teleport({...start,...state},intent,150,{footholdCollisionPlan:{segments}, mapEnvironment});

test('CMS079 book, ranks and clocks come from each reviewed skill', () => {
  const read = name => JSON.parse(readFileSync(new URL('../../projects/shared/avatar-presets/'+name+'.json',import.meta.url)));
  const {skills, hashes} = read('mage-evidence');
  assert.equal(Object.keys(hashes).length,5);
  assert.equal(Object.keys(skills).length,12);
  assert.equal(skills['2211003'].book,'221.img');
  assert.equal(skills['12111006'].book,'1211.img');
  for (const {attack,secondary,zone,teleport,summon} of read('mages')) {
    assert.equal(skills[teleport].rank,20);
    assert.equal(skills[teleport].level.range,150);
    for (const key of [attack,secondary,teleport,zone,summon].filter(Boolean)) {
      assert.ok(skills[key].sounds.Use.sha256 && skills[key].images > 0);
      if (key.startsWith('121') && key !== teleport) assert.ok(skills[key].sounds.Hit);
    }
  }
});

test('the final authored fade uses frame-local time', () => {
  const clip = {playback:{mode:'hold'},frames:[{durationMs:80},{durationMs:130}]};
  const alpha = [null,{a0:255,a1:0}];
  assert.equal(effectOpacity(clip,alpha,79),255);
  assert.equal(effectOpacity(clip,alpha,80),255);
  assert.equal(effectOpacity(clip,alpha,145),128);
  assert.equal(effectOpacity(clip,alpha,209),2);
});

test('Explosion special emits six samples per interval in an expanding, stationary field', () => {
  const clips = [580,580,350].map(durationMs => ({frames:[{durationMs}]}));
  const particles = {id:'2111002',lt:[-200,-150],rb:[200,150],clips,start:150,interval:60,count:6,duration:900};
  const tracks = skillTracks({tracks:[],particles});
  assert.equal(tracks.length,1);
  const [{clip,particle,startMs,endMs}] = tracks;
  assert.equal(startMs,150);
  assert.equal(endMs,1450);
  const {w,h,left,top} = particle.waves[0];
  assert.deepEqual([w,h,left,top],[67,50,-33,-65]);
  assert.equal(particle.waves[1].w,151);
  const cast = particleClip(clip,particle,1);
  assert.deepEqual(cast,particleClip(clip,particle,1));
  assert.notDeepEqual(cast,particleClip(clip,particle,2));
  const {sprites} = cast.particles;
  assert.equal(sprites.length,78);
  assert.equal(new Set(sprites.map(s=>s.first)).size,3);
  for (const [i,s] of sprites.entries()) {
    const wave = particle.waves[Math.floor(i/6)];
    assert.equal(s.at,60*Math.floor(i/6));
    assert.ok(s.x >= wave.left && s.x < wave.left + wave.w);
    assert.ok(s.y >= wave.top && s.y < wave.top + wave.h);
  }
  assert.throws(()=>skillTracks({tracks:[],particles:{...particles,interval:0}}));
});

test('batched particles keep per-frame origins, spawn order, late seeks and tails', () => {
  const frames = [[150,5,8],[70,8,3],[100,2,0]].map(([durationMs,x,y])=>
    ({durationMs,width:10,height:12,origin:[x,y]}));
  const sprites = [{at:0,x:-4,y:8,first:0,end:2},{at:60,x:11,y:1,first:2,end:3}];
  const clip = {frames,particles:{serial:1,sprites}};
  const box = particleBounds(clip);
  assert.deepEqual(box,{left:-12,top:0,width:31,height:17});
  function paint(time) {
    const draws = [];
    const next = drawParticles({drawImage:(id,sx,sy,w,h,x,y)=>draws.push([id,x,y])},clip,box,time,[0,1,2]);
    return [next,draws];
  }
  assert.deepEqual(paint(0),[60,[[0,3,0]]]);
  assert.deepEqual(paint(150),[160,[[1,0,5],[2,21,1]]]);
  assert.deepEqual(paint(160),[220,[[1,0,5]]]);
  assert.deepEqual(paint(220),[Infinity,[]]);
  assert.deepEqual(paint(80),[150,[[0,3,0],[2,21,1]]]);
  sprites[1].x = 9000;
  assert.throws(()=>particleBounds(clip),/budget/);
  sprites[1].end = 4;
  assert.throws(()=>particleBounds(clip),/particle end/);
});

test('horizontal movement uses a real foothold, stable ties, endpoints, bounds and a live anchor', () => {
  for (const y of [79,80,81,-80,-81]) {
    const landing = land([floor(1,0,-400,0),floor(2,y,150)],{up:true,right:true});
    if (Math.abs(y)>80) {assert.equal(landing,null); continue;}
    const {movement}=landing;
    assert.equal('origins' in landing,false);
    assert.deepEqual(movement.contact,{layer:2,platform:2,footholdId:2});
    assert.equal(movement.velocityX,0);assert.equal(movement.velocityY,0);
  }
  assert.equal(land([floor(1,0,-400,0),floor(2,0,150,150,100),floor(3,5,100,400,35)]).movement.worldY,10);
  assert.equal(land([floor(2,60),floor(3,-60)]).movement.layer,2);
  assert.equal(land([floor(1,0,-400,160)]),null);
  assert.equal(land([floor(1,0)],{left:true}).movement.worldX,-150);
});

test('vertical movement prefers the farthest valid platform, rejects invalid states without effects', () => {
  for (const sign of [-1,1]) for (const distance of [149,150,151]) {
    const intent = {up:sign<0,down:sign>0};
    const result=land([floor(1,0),floor(2,sign*distance),floor(3,-sign*90)],intent);
    assert.equal(result?.movement.worldY, distance>150 ? undefined : sign*distance);
    assert.equal(land([floor(2,sign*60),floor(3,sign*140)],intent).movement.layer,3);
  }
  for (const intent of [{},{up:true,down:true},{left:true,right:true}]) assert.equal(land([floor(1,0)],intent),null);
  for (const environment of [{fieldLimit:2},{swim:1}]) assert.equal(land([floor(1,0)],undefined,environment),null);
  for (const state of [{grounded:false},{mode:'jump'},{mode:'climb'},{mode:'swim'},{seat:{}}])
    assert.equal(land([floor(1,0)],undefined,{},state),null);
  assert.equal(land([]),null);
});

test('teleport needs no attack definition and cannot shadow an attack or bind an invalid distance', () => {
  const registry = new PlayerSkillRegistry();
  const bind = range => registry.bindSet({version:1,id:'mage',revision:'one',attacks:[],
    forms:{normal:{bindings:{east:'2201002',north:null}}},teleport:{id:'2201002',range,rank:20}},
    {buttons:['east','north'],actionsByForm:{normal:['stand']}});
  assert.deepEqual(bind(150).command('normal','east'),{kind:'teleport',skillId:'2201002',range:150});
  assert.equal(bind(150).command('normal','north').kind,'blocked');
  assert.throws(()=>bind(0));
});

test('lightning ray uses the nearest intersected edge of a receiver once, in either direction', () => {
  const box=(left,right,top=-50,bottom=-10)=>({left,right,top,bottom});
  const cast=(...boxes)=>rayDistance(0,-28,'right',300,boxes);
  assert.equal(cast(box(180,210),box(30,90),box(20,35)),20);
  assert.equal(cast(box(-30,-5),box(301,330),box(1,3,-27)),Infinity);
  assert.equal(cast(box(300,330)),300);
  assert.equal(rayDistance(0,-28,'left',300,[box(-60,-30),box(5,15)]),30);
});

import {launchProjectile, advanceProjectile, projectileFrame} from '../../src/simulation/skills/projectile.mjs';

test('MG5 swept fireball preserves travel order across ticks, overlapping boxes and the sixth receiver', () => {
  const spec = {mode:'piercing',limit:6,range:400,speed:800,top:-60,bottom:0};
  for (const dir of [1,-1]) {
    const origin = {worldX:9,worldY:90}, facing = dir===1 ? 'right' : 'left';
    const launch = launchProjectile(spec,'12111006',2,facing,origin);
    const pool = Array.from({length:7}, (_,i) => {
      const left = 9 + dir * (13 + 21*i);
      const rect = {left,right:left+1,top:45,bottom:51};
      return {key:i,hitBoxes:[rect,rect]};
    }).reverse();
    const first = advanceProjectile(launch,20,pool);
    assert.deepEqual(first.impacts.map(i=>i.key),[0]);
    assert.deepEqual(advanceProjectile(launch,20,pool),first);
    const frame = projectileFrame(first.next,720);
    assert.deepEqual(frame,{worldX:9+dir*16,worldY:60,facing,elapsedMs:20});
    const last = advanceProjectile(first.next,220,pool);
    assert.deepEqual(last.impacts.map(i=>i.key),[1,2,3,4,5]);
    assert.equal(last.next,null);
    assert.equal(advanceProjectile(launch,500,[]).next,null);
    assert.equal(advanceProjectile(launch,499,[]).next.distance,399.2);
  }
});

test('MG5 single locked shot ignores a replacement spawn and cannot extend its range', () => {
  const spec = {mode:'locked',limit:1,range:300,speed:800,top:-28,bottom:-28};
  const shot = launchProjectile(spec,'2111006',3,'right',{worldX:0,worldY:0},{key:'a',spawnedAt:1});
  const target = {key:'a',spawnedAt:1,body:{left:281,right:282,top:-30,bottom:-10}};
  const step = advanceProjectile(shot,300,[target]);
  assert.equal(projectileFrame(step.next,300).elapsedMs,0);
  assert.equal(advanceProjectile(step.next,100,[target]).impacts.length,1);
  for (const other of [{...target,key:'b'},{...target,spawnedAt:2},{...target,body:{...target.body,left:301,right:311}}]) {
    assert.deepEqual(advanceProjectile(step.next,100,[other]),{next:null,impacts:[]});
  }
});

import {advanceFreeze,applyFreeze} from '../../src/simulation/skills/freeze.mjs';

test('MG5 freezes refresh on a positive hit, leave other clocks alone and exclude bosses',()=>{
  const receiver = {stunMs:400};
  applyFreeze(receiver,2000,true);
  assert.equal(advanceFreeze(receiver,20),false);
  applyFreeze(receiver,2000,false);
  assert.equal(advanceFreeze(receiver,1500),true);
  applyFreeze(receiver,2000,false);
  assert.deepEqual(receiver,{stunMs:400,freezeMs:2000});
  assert.equal(advanceFreeze(receiver,2000),true);
  assert.deepEqual(receiver,{stunMs:400});
});

const fog = {id:'2111003',serial:1,origin:{worldX:0,worldY:0},facing:'left',
  spec:{chance:70,variants:11,lt:[-200,-150],rb:[200,150],durationMs:40000}};
const target = {key:'arm',spawnedAt:1,body:{left:-15,right:15,top:-50,bottom:0}};
const poison = {...fog,id:'2111006',serial:2,key:target.key,spawnedAt:1};
function runArea(ms, options = {}) {
  let state = options.initial ?? stepAreas(null,{receivers:[],placement:fog}).state;
  const pulses = [];
  for (let t=20; t<=ms; t+=20) {
    const next = stepAreas(state,{receivers:[target],roll:()=>0,...options});
    state = next.state;
    for (const batch of next.pulses) pulses.push([t,batch.id,batch.targets.length]);
  }
  return {state,pulses};
}

test('MG6 first check, simultaneous expiry and refresh, independent poison and area replacement', () => {
  assert.equal(runArea(2480).state.statuses.length,0);
  const first = runArea(2500).state;
  assert.equal(first.statuses[0].remainingMs,2000);
  assert.equal(stepAreas(first,{delta:0,receivers:[]}).state,first);
  assert.deepEqual(runArea(4500).pulses,[[3500,fog.id,1],[4500,fog.id,1]]);
  const mixed = stepAreas(first,{receivers:[target],impacts:[poison],roll:()=>0}).state;
  assert.equal(mixed.statuses.length,2);
  assert.deepEqual(runArea(1000,{initial:mixed}).pulses,[[980,fog.id,1],[1000,poison.id,1]]);
  const replaced = stepAreas(mixed,{receivers:[target],placement:{...fog,serial:3}}).state;
  assert.deepEqual(replaced.statuses.map(s=>s.id),[poison.id]);
  const refreshed = stepAreas(replaced,{receivers:[target],impacts:[{...poison,serial:4}],roll:()=>0}).state;
  assert.equal(refreshed.statuses.length,1);
  assert.equal(refreshed.statuses[0].ageMs,40);
  assert.equal(refreshed.statuses[0].remainingMs,40000);
  const closed = runArea(40000);
  assert.equal(closed.state,null);
  assert.equal(closed.pulses.at(-1)[0],39500);
  const shot = stepAreas(null,{receivers:[target],impacts:[poison],roll:()=>0});
  const elapsed = runArea(40000,{initial:shot.state});
  assert.equal(elapsed.pulses.length,40);
  assert.equal(elapsed.state,null);
});

test('MG6 leaving, reentering, immunity and same-slot respawn use current live boxes', () => {
  const outside = {...target,body:{...target.body,left:200,right:240}};
  const first = runArea(2500).state;
  const left = runArea(2000,{initial:first,receivers:[outside]});
  assert.equal(left.pulses.length,2);
  assert.equal(left.state.statuses.length,0);
  assert.deepEqual(runArea(3000,{initial:left.state}).pulses,[[3000,fog.id,1]]);
  for (const receiver of [{...target,spawnedAt:2},{...target,invincible:true},{...target,allowedSkills:['other']}]) {
    assert.equal(runArea(1000,{initial:first,receivers:[receiver]}).pulses.length,0);
  }
  assert.equal(runArea(1000,{initial:first,receivers:[]}).state.statuses.length,0);
});

test('MG6 keyed rolls replay boundaries and keep checks independent of tile, box and slot counts', () => {
  for (const chance of [0,70,80,100]) {
    const source = {...fog,spec:{...fog.spec,chance}};
    for (const roll of [0,69,70,79,80,99]) {
      const initial = stepAreas(null,{receivers:[],placement:source}).state;
      assert.equal(runArea(2500,{initial,roll:()=>roll}).state.statuses.length,Number(roll < chance));
    }
  }
  const receivers=Array.from({length:30},(_,i)=>({...target,key:'mob'+i,hitBoxes:[target.body,target.body]}));
  const replay = rows => runArea(2500,{receivers:rows,roll:areaRoll}).state.statuses.map(s=>s.key).sort();
  assert.deepEqual(replay(receivers),replay([...receivers].reverse()));
  let rolls = 0;
  const {state,pulses} = runArea(3500,{receivers,roll:()=>{rolls++;return 0;}});
  assert.equal(rolls,30);
  assert.deepEqual(pulses,[[3500,fog.id,30]]);
  const visuals = areaEffects(state);
  assert.equal(visuals.filter(r=>!r.target).length,22);
  assert.equal(visuals.filter(r=>r.target).length,STATUS_SLOTS);
  const later = areaEffects(runArea(400,{initial:state,receivers}).state);
  assert.equal(new Set([...visuals,...later].filter(r=>r.target).map(r=>r.target)).size,30);
});

const beast = {id:'2121005',serial:2};
const summer = {toggle:beast,mapId:'200090010',segments:[floor(1,0),floor(2,-160),floor(19,95)],
  player:{worldX:64,worldY:0,layer:1,footholdId:1,facing:'right'},receivers:[],
  spec:{durations:{summoned:1800,stand:1080,move:1080,attack1:2250,die:1440},
    attackAfter:1080,range:{lt:[-200,-150],rb:[0,30]},mobCount:3}};
const victim = (key,x)=>({key,spawnedAt:1,body:{left:x-1,right:x+1,top:-50,bottom:0}});
function summonTicks(entity,n,options={}) {
  const strikes = [];
  const inputs = {...summer,...options};
  for (let i=1;i<=n;i++) {
    const step = stepSummon(entity,inputs);
    if (step.strike) strikes.push({...step.strike,tick:i});
    entity = step.entity;
  }
  return {entity,strikes};
}

test('MG8 a summon at the follow offset idles even when fractional coordinates cross a power of two',()=>{
  for (const [worldX,facing] of [[449.2,'left'],[-449.2,'right']]) {
    const player = {...summer.player,worldX,facing};
    const options = {player,segments:[floor(1,0,-800,800)]};
    const idle = summonTicks(null,100,options).entity;
    assert.equal(idle.action,'stand');
    const moving = summonTicks(idle,1,{...options,player:{...player,worldX:worldX*0.99}}).entity;
    assert.equal(moving.action,'move');
    assert.notEqual(moving.worldX,idle.worldX);
  }
});

test('MG7 mirrored selection scores every instance, locks three, then rechecks without retargeting',()=>{
  const left = [victim('d',-90),victim('b',-68),victim('a',-68),victim('c',-75)];
  const right = [victim('x',25),victim('y',44),victim('z',55)];
  const receivers = [...left,...right,right[0],{...victim('immune',30),invincible:true}];
  const entered = summonTicks(null,90,{receivers}).entity;
  assert.equal(entered.action,'summoned');
  const locked = stepSummon(entered,{...summer,receivers}).entity;
  assert.equal(locked.action,'attack1');
  assert.equal(locked.facing,'left');
  assert.deepEqual(locked.targets.map(t=>t.key),['a','b','c']);
  assert.equal(stepSummon(entered,{...summer,receivers:[...left.slice(0,3),...right]}).entity.facing,'right');
  const last = summonTicks(locked,53,{receivers});
  assert.equal(last.strikes.length,0);
  assert.equal(last.entity.elapsedMs,1060);
  const changes = [left[2],{...left[1],spawnedAt:2},victim('c',-201),left[0]];
  const hit = stepSummon(last.entity,{...summer,receivers:changes});
  assert.deepEqual(hit.strike.targets.map(t=>t.key),['a']);
  assert.equal(stepSummon(last.entity,{...summer,receivers:[]}).strike,null);
  assert.equal(summonTicks(hit.entity,58,{receivers}).entity.round,1);
  assert.equal(summonTicks(hit.entity,59,{receivers}).entity.round,2);
  for (const tick of [52,53]) {
    const before = summonTicks(locked,tick,{receivers}).entity;
    const cancel = stepSummon(before,{...summer,receivers,toggle:null});
    assert.equal(cancel.entity.action,'die');
    assert.ok(!cancel.strike);
    assert.deepEqual(cancel.entity.targets,[]);
    assert.equal(summonTicks(cancel.entity,72,{toggle:null,receivers}).entity,null);
    const revived = stepSummon(cancel.entity,{...summer,toggle:{...beast,serial:3}}).entity;
    assert.deepEqual([revived.action,revived.round,revived.serial],['summoned',0,3]);
  }
});

test('MG7 follows for over 180 s, repositions on valid support and never enters the sealed hold',()=>{
  const receivers = [victim('one',65)];
  const live = summonTicks(null,9300,{receivers});
  assert.ok(live.strikes.at(-1).tick > 9000);
  assert.equal(new Set(live.strikes.map(s=>s.round)).size,live.strikes.length);
  const start = summonTicks(null,91).entity;
  const move = (entity,player) => stepSummon(entity,{...summer,player:{...summer.player,...player}}).entity;
  const walking = move(start,{worldX:84});
  assert.equal(walking.action,'move');
  assert.equal(walking.worldX,3);
  const teleported = move(walking,{worldX:234});
  assert.equal(teleported.worldX,170);
  const above = move(teleported,{layer:2,footholdId:2,worldY:-160});
  assert.equal(above.worldY,-160);
  assert.notEqual(summonOrderKey(start).primary,summonOrderKey(above).primary);
  assert.equal(move(null,{footholdId:19}),null);
  assert.equal(move(null,{footholdId:null}),null);
  assert.equal(move(null,{}).action,'summoned');
});
