import {batchEffectSlots} from '../../src/presentation/projection/effect-batch.mjs';
import {summarizeAreaFrames} from '../../tools/testing/area-frames.mjs';
import {particleBounds,validateEffectAttrs,validateEffectData} from '../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {mistLayout,mistClip} from '../../src/presentation/projection/mist-layout.mjs';
import {stepSummon} from '../../src/simulation/skills/player-summon.mjs';
import {summonOrderKey} from '../../src/presentation/projection/player-summon.mjs';
import {stepAreas, areaRoll} from '../../src/simulation/skills/area-status.mjs';
import {areaEffects, STATUS_SLOTS} from '../../src/presentation/projection/area-effects.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {resolveTeleport, teleport} from '../../src/simulation/movement/teleport.mjs';
import {MsEffect,drawParticles,effectBounds} from '../../src/presentation/components/ms-skill-visual/src/ms-skill-visual.mjs';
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
  assert.equal(Object.keys(skills).length,18);
  assert.equal(skills['2211003'].book,'221.img');
  assert.equal(skills['12111006'].book,'1211.img');
  for (const {attack,secondary,zone,teleport,summon,summonBindings} of read('mages')) {
    assert.equal(skills[teleport].rank,20);
    assert.equal(skills[teleport].level.range,150);
    for (const key of [attack,secondary,teleport,zone,summon,...Object.values(summonBindings ?? {})].filter(Boolean)) {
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

test('horizontal movement uses a real foothold, lower ties, open endpoints, bounds and a live anchor', () => {
  for (const y of [79,80,81,-80,-81]) {
    const landing = land([floor(1,0,-400,0),floor(2,y,150)],{up:true,right:true});
    if (Math.abs(y)>=80) {assert.equal(landing,null); continue;}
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
    assert.equal(result?.movement.worldY, distance>150 && sign<0 ? undefined : sign*distance);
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

test('lightning uses widening 20px strips, ignores the near gap and excludes the far endpoint', () => {
  const box=(left,right,top=-50,bottom=-10)=>({left,right,top,bottom});
  const cast=(...boxes)=>rayDistance(0,-28,'right',300,boxes);
  assert.equal(cast(box(180,210),box(30,90),box(20,35)),50);
  assert.equal(cast(box(-30,-5),box(301,330),box(1,3,-27)),Infinity);
  assert.equal(cast(box(300,330)),Infinity);
  assert.equal(rayDistance(0,-28,'left',300,[box(-60,-30),box(5,15)]),50);
  assert.equal(cast(box(10,30)),Infinity);
  assert.equal(cast(box(151,160,-55,-48)),150);
  assert.equal(cast(box(299,311)),290);
});

import {projectileLifetimeBound, launchProjectile, advanceProjectile, projectileFrame} from '../../src/simulation/skills/projectile.mjs';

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
  const target = {key:'a',spawnedAt:1,worldX:295,worldY:0,body:{left:295,right:296,top:-30,bottom:-10}};
  const shot = launchProjectile(spec,'2111006',3,'right',{worldX:0,worldY:0},{key:'a',spawnedAt:1},[target]);
  const step = advanceProjectile(shot,300,[target]);
  assert.equal(projectileFrame(step.next,300).elapsedMs,0);
  assert.equal(advanceProjectile(step.next,100,[target]).impacts.length,1);
  const outOfRange = {...target,worldX:306,body:{...target.body,left:301,right:311}};
  assert.equal(lockProjectile(spec,{worldX:0,worldY:0},'right',target,[outOfRange]),null);
  assert.equal(advanceProjectile(step.next,100,[outOfRange]).impacts.length,1);
  for (const other of [{...target,key:'b'},{...target,spawnedAt:2}]) {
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

test('MG6 first check, simultaneous expiry and refresh, independent poison and concurrent areas', () => {
  assert.equal(runArea(2480).state.statuses.length,0);
  const first = runArea(2500).state;
  assert.equal(first.statuses[0].remainingMs,2000);
  assert.equal(stepAreas(first,{delta:0,receivers:[]}).state,first);
  assert.deepEqual(runArea(4500).pulses,[[3500,fog.id,1],[4500,fog.id,1]]);
  const mixed = stepAreas(first,{receivers:[target],impacts:[poison],roll:()=>0}).state;
  assert.equal(mixed.statuses.length,2);
  assert.deepEqual(runArea(1000,{initial:mixed}).pulses,[[980,fog.id,1],[1000,poison.id,1]]);
  const replaced = stepAreas(mixed,{receivers:[target],placement:{...fog,serial:3}}).state;
  assert.deepEqual(replaced.statuses.map(s=>s.id),[fog.id,poison.id]);
  assert.deepEqual(replaced.zones.map(z=>[z.serial,z.ageMs,z.lane]),[[fog.serial,2540,0],[3,0,1]]);
  const refreshed = stepAreas(replaced,{receivers:[target],impacts:[{...poison,serial:4}],roll:()=>0}).state;
  assert.equal(refreshed.statuses.length,2);
  assert.equal(refreshed.statuses[1].ageMs,40);
  assert.equal(refreshed.statuses[1].remainingMs,40000);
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
  assert.equal(visuals.filter(r=>!r.target).length,1);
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

test('062 summon clock gates starts strictly, keeps time across movement and does not consume empty searches',()=>{
  const receivers = [victim('live',65)];
  const run = summonTicks(null,508,{receivers});
  assert.deepEqual(run.strikes.map(s=>(s.tick-1)*20),[4100,7120,10140]);
  const waiting = summonTicks(null,165).entity;
  const attack = stepSummon(waiting,{...summer,receivers}).entity;
  assert.equal(attack.action,'attack1');
  const moved = {...summer,player:{...summer.player,worldX:214},receivers:[victim('near',180)]};
  const relocated = stepSummon(attack,moved).entity;
  assert.equal(relocated.worldX,150);
  assert.equal(relocated.round,1);
  assert.equal(summonTicks(relocated,149,moved).entity.round,1);
  assert.equal(summonTicks(relocated,150,moved).entity.round,2);
  assert.deepEqual(stepSummon(waiting,{...summer,receivers}).entity,attack);
});

test('MG7 mirrored selection caps both sides before comparing, locks three, then rechecks without retargeting',()=>{
  const left = [victim('d',-90),victim('b',-68),victim('a',-68),victim('c',-75)];
  const right = [victim('x',25),victim('y',44),victim('z',55)];
  const receivers = [...left,...right,right[0],{...victim('immune',30),invincible:true}];
  const entered = summonTicks(null,151,{receivers}).entity;
  assert.equal(entered.action,'stand');
  // Four left and three right tie after the three-target cap.
  assert.equal(stepSummon(entered,{...summer,receivers}).entity.facing,'right');
  const locked = stepSummon(entered,{...summer,receivers:[...left,...right.slice(0,2)]}).entity;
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
  assert.equal(summonTicks(hit.entity,96,{receivers}).entity.round,1);
  assert.equal(summonTicks(hit.entity,97,{receivers}).entity.round,2);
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

const fogFrames = [900,700,750,800,650,720,680,640,780,700,650].map((durationMs,i)=>({
  durationMs, width:64, height:48, origin:[32,24],
  resource:{namespace:'resource.Skill',key:'mist/'+i,contentVersion:'sha256:'+'1'.repeat(64)}
}));
const fogSource = {frames:fogFrames,sourceFacing:'left',playback:{mode:'hold'}};

test('Mist batch preserves independent opacity envelopes, geometry and clip identity on replay',()=>{
  const clip = mistClip(fogSource,fog.spec,fog);
  assert.equal(mistClip(fogSource,fog.spec,{...fog,ageMs:320}),clip);
  assert.equal(mistClip(fogSource,fog.spec,{...fog,serial:3}).particles.serial,3);
  validateEffectData({clip});
  const bounds = particleBounds(clip), ops=[];
  const context = {drawImage(...args){ops.push([this.globalAlpha,...args]);}};
  for (const elapsed of [0,450,900,1799,1800,39980]) {
    ops.length=0;
    drawParticles(context,clip,bounds,elapsed,fogFrames);
    assert.equal(ops.length,22); // measured layout only, never a logic target cap
    assert.equal(context.globalAlpha,1);
    for (const [i,[opacity,bitmap,,,,,x,y]] of ops.entries()) {
      const f = fogFrames[i%11];
      assert.equal(bitmap,f);
      const t=(elapsed+i*317)%(f.durationMs*2);
      const expected = effectOpacity({frames:[f,f]},[{a0:128,a1:255},{a0:255,a1:128}],t);
      assert.equal(Math.round(opacity*255),expected);
      assert.ok(x>=0 && y>=0 && x+f.width<=bounds.width && y+f.height<=bounds.height);
    }
  }
  const invalid = structuredClone(clip);
  invalid.particles.sprites[0].phaseMs = -1;
  assert.throws(()=>validateEffectData({clip:invalid}), /mist phase/);
});

test('Mist uses cast order across lanes and restores the original particles when coverage expires',()=>{
  const zone = (serial,lane,worldX,worldY) => ({...fog,serial,lane,origin:{worldX,worldY},ageMs:20});
  const a = zone(8,4,0,0), b = zone(9,0,200,0), c = zone(10,1,200,0);
  const project = zones => areaEffects({zones,statuses:[]}).map(row=>mistClip(fogSource,fog.spec,row,zones));
  const [full,half,hidden] = project([a,b,c]);
  assert.equal(full.particles.sprites.length,22);
  assert.equal(hidden,null);
  assert.deepEqual(half.particles.sprites,full.particles.sprites.filter(p=>p.x>=0));
  assert.equal(project([a,b,c].map(z=>({...z,ageMs:40})))[1],half);
  const [restored,stillHidden] = project([b,c]);
  assert.deepEqual(restored.particles.sprites,full.particles.sprites);
  assert.equal(stillHidden,null);
  assert.equal(project([c])[0].particles.serial,10);
  assert.equal(project([a,zone(11,0,0,150)])[1].particles.sprites.length,11);
  assert.equal(project([a,zone(12,0,0,-300)])[1].particles.sprites.length,22);
  assert.equal(project([a,zone(13,0,400,0)])[1].particles.sprites.length,22);
  assert.equal(project([{...a,id:'12111005'},c])[1].particles.sprites.length,22);
  const trail = Array.from({length:21},(_,i)=>zone(i,i,i*20,0));
  const points = project(trail).flatMap((clip,i)=>clip?.particles.sprites.map(p=>p.x+i*20) ?? []);
  assert.ok(Math.max(...points)>500, 'small steps must not hide the entire leading edge');
});

test('Flame Gear shares only exact anchors and retains the oldest live lane, independent of lane order',()=>{
  const zone = (serial,lane,worldX,worldY) => ({id:'12111005',serial,lane,origin:{worldX,worldY},ageMs:5000-serial*100});
  const a=zone(10,5,-12,30), b=zone(11,0,-12,30), c=zone(12,1,-11,30), d=zone(13,2,-12,31);
  const zones=[a,b,c,d,{...b,id:'2111003',serial:14}];
  const project = zones=>areaEffects({zones,statuses:[{id:b.id,serial:b.serial,key:'mob',ageMs:200}]})
    .map(r=>[r.serial,r.lane,r.ageMs,r.target]);
  assert.deepEqual(project(zones),[[10,5,4000,undefined],[12,1,3800,undefined],[13,2,3700,undefined],
    [14,0,3900,undefined],[11,0,200,'mob']]);
  assert.deepEqual(project(zones.slice(1))[0],[11,0,3900,undefined]);
});

test('effect observation includes every frame origin, facing and batch offset',()=>{
  const clip = {sourceFacing:'left',frames:[
    {origin:[2,8],width:10,height:12},{origin:[5,3],width:6,height:10}
  ]};
  assert.deepEqual(effectBounds(clip,'left'),{left:-5,top:-8,width:13,height:15});
  assert.deepEqual(effectBounds(clip,'right',[[0,20],[30,0]]),{left:-8,top:-8,width:43,height:35});
});

test('effects skip offscreen ticks, resize the probe and resume at the current clock',async()=>{
  const previous = globalThis.IntersectionObserver;
  let callback, observed;
  globalThis.IntersectionObserver = class {
    constructor(fn) { callback = fn; }
    observe(probe) { observed = probe; }
    unobserve(probe) { assert.equal(observed,probe); observed = null; }
  };
  try {
    const attrs = {'elapsed-ms':'20','frame-index':'0','world-x':'0','world-y':'0','stack-rank':'1',visible:'true',facing:'left'};
    const painted = [];
    const node = Object.assign(new MsEffect(),{
      _connected:true, _canvas:{style:{}},
      ownerDocument:{createElement:()=>({style:{},getRootNode:()=>({host:node}),remove(){}})}, shadowRoot:{append(){}},
      _resources:{acquire:()=>({bitmap:{}}),unpin(){},close(){}},
      _owner:{cache:new Map(fogFrames.map(f=>[f.resource,{bitmap:{}}])),resourceKey:r=>r},
      getAttribute:k=>attrs[k]??null, setAttribute:(k,v)=>{attrs[k]=v}, removeAttribute:k=>delete attrs[k],
      _draw:()=>painted.push(attrs['elapsed-ms']),
    });
    const clip = mistClip(fogSource,fog.spec,fog);
    node.receiveRenderData({clip:{...clip,particles:{...clip.particles,sprites:clip.particles.sprites.slice(0,1)}}});
    await Promise.resolve();
    const target=observed;
    assert.equal(attrs['data-render-state'],'ready',attrs['data-render-error']);
    callback([{target,isIntersecting:false}]);
    attrs['elapsed-ms']='10200';
    node.attributeChangedCallback('elapsed-ms','20','10200');
    attrs['frame-index']='3';
    node.attributeChangedCallback('frame-index','0','3');
    node.receiveRenderData({clip});
    await Promise.resolve();
    assert.deepEqual(painted,['20']);
    assert.ok(observed.style.cssText.includes('width:'+particleBounds(clip).width+'px'));
    callback([{target,isIntersecting:false},{target,isIntersecting:true}]);
    await Promise.resolve();
    assert.deepEqual(painted,['20','10200']);
    node.receiveRenderData({clip:fogSource});
    await Promise.resolve();
    callback([{target,isIntersecting:false}]);
    attrs['elapsed-ms']='10500';
    attrs['frame-index']='4';
    node.attributeChangedCallback('frame-index','3','4');
    await Promise.resolve();
    assert.equal(painted.length,3);
    callback([{target,isIntersecting:true}]);
    await Promise.resolve();
    assert.deepEqual(painted,['20','10200','10200','10500']);
    callback([{target,isIntersecting:false}]);
    node.receiveRenderData({clip:fogSource,presentation:{sceneEpoch:2,effectKey:'next'}});
    await Promise.resolve();
    assert.equal(painted.length,5,'prepare the first frame of a new binding');
    assert.notEqual(observed,target);
    callback([{target,isIntersecting:false}]);
    assert.equal(node._offscreen,false,'ignore a retired probe');
    attrs.visible='false';
    node.attributeChangedCallback('visible','true','false');
    assert.equal(observed,null);
    attrs.visible='true';
    node.attributeChangedCallback('visible','false','true');
    await Promise.resolve();
    assert.ok(observed);
    const last=observed;
    node.disconnectedCallback();
    assert.equal(observed,null);
    callback([{target:last,isIntersecting:false}]);
    assert.equal(node._offscreen,false);
  } finally {
    if (previous === undefined) delete globalThis.IntersectionObserver;
    else globalThis.IntersectionObserver = previous;
  }
});

test('062 column reconstruction is deterministic and accepts only explicit positive factors',()=>{
  // Synthetic factors exercise the loop, not a claim about the original constants.
  const spec={...fog.spec,columns:{insetFactor:.5,stepFactor:1}};
  const make=serial=>mistLayout(fogFrames,spec,serial,{worldX:-100,worldY:-170});
  const sprites=make(1);
  assert.deepEqual(sprites,make(1));
  assert.notDeepEqual(sprites,make(2));
  const xs=[...new Set(sprites.map(s=>s.x))];
  assert.equal(xs[0],-200);
  assert.ok(xs.length>=8 && xs.length<=12);
  assert.ok(xs.slice(1).every((x,i)=>x-xs[i]>=35 && x-xs[i]<=54));
  assert.ok(sprites.every(t=>t.x<200 && t.y>=-150 && t.y<150 && t.first>=0 && t.first<11));
  assert.ok(sprites.some(s=>sprites.filter(t=>t.first===s.first).length>2));
  assert.throws(()=>mistLayout(fogFrames,{...spec,columns:{}},2,fog.origin),/factors/);
  assert.throws(()=>mistLayout(fogFrames,{...spec,columns:{insetFactor:.5,stepFactor:.001}},2,fog.origin),/step|budget/);
});

test('Only bounded ordinary clips can request a fixed effect surface',()=>{
  const clip={...fogSource,fixedSurface:true,frames:[{...fogFrames[0],width:438,height:309}]};
  validateEffectData({clip});
  assert.throws(()=>validateEffectData({clip:{...clip,frames:[{...clip.frames[0],width:439}]}}),/fixed effect/);
});

test('Adjacent group preserves draw order, offsets, frame and facing splits and distant fallbacks',()=>{
  const make=(x,y,frame='0',facing='left')=>({attrs:{set:{visible:'true','world-x':String(x),'world-y':String(y),
    'frame-index':frame,'elapsed-ms':'0','stack-rank':'1',opacity:'255',facing}}});
  const rows=[make(123,44), make(90,55),make(112,48),make(112,48,'1'),make(112,48,'1','right')];
  batchEffectSlots(rows,fogFrames);
  const attrs=rows[0].attrs.set;
  const accepted=validateEffectAttrs(attrs,{clip:fogSource});
  assert.deepEqual(accepted.instances,[[33,0],[0,11],[22,4]]);
  assert.deepEqual([attrs['world-x'],attrs['world-y']],['90','44']);
  assert.deepEqual(rows.map(r=>r.attrs.set.visible),['true','false','false','true','true']);
  assert.throws(()=>validateEffectAttrs({...attrs,instances:'[[490,12]]'},{clip:fogSource}),/instance x/);
  const fading=[make(0,0),make(1,0)];
  for (const p of fading) p.attrs.set.opacity='128';
  batchEffectSlots(fading,fogFrames);
  assert.ok(fading.every(r=>r.attrs.set.visible==='true' && r.attrs.set.instances==='[]'));
  const far=[make(0,0),make(500,0)];
  batchEffectSlots(far,fogFrames);
  assert.ok(far.every(r=>r.attrs.set.visible==='true' && r.attrs.set.instances==='[]'));
});

test('Grouped hits mirror each frame around its own anchor and clear unused padding',()=>{
  const transforms=[], draws=[], clears=[];
  const ctx={setTransform(...v){transforms.push(v)},clearRect(...v){clears.push(v)},
    drawImage(...v){draws.push([transforms.at(-1),...v.slice(1)])}};
  const canvas={width:0,height:0,getContext:()=>ctx,style:{}};
  const node=Object.assign(Object.create(MsEffect.prototype),{_canvas:canvas});
  const frame={width:50,height:24,origin:[8,16],sourceX:3,sourceY:6};
  const selection={frame,facing:'right',sourceFacing:'left',instances:[[40,3],[0,6]]};
  const bitmap={width:64,height:32};
  node._draw(selection,bitmap);
  assert.deepEqual(draws,[
    [[-1,0,0,1,90,3],3,6,50,24,0,0,50,24],
    [[-1,0,0,1,50,6],3,6,50,24,0,0,50,24]]);
  assert.equal(ctx.globalCompositeOperation,'source-over');
  assert.equal(canvas.style.left,'-42px');
  node._draw({...selection,facing:'left',instances:[[1,2],[0,0]]},bitmap);
  assert.deepEqual(clears,[[0,0,128,64]]);
  assert.deepEqual(draws[2][0],[1,0,0,1,1,2]);
  assert.equal(canvas.style.left,'-8px');
  node._draw({...selection,instances:null},bitmap);
  assert.equal(ctx.globalCompositeOperation,'copy');
  assert.equal(canvas.width,50);
});

test('CSS opacity changes preserve the current paint and pending lease',()=>{
  const node=Object.assign(Object.create(MsEffect.prototype),{_canvas:{style:{}},_kind:'effect',
    _data:{clip:fogSource},getAttribute:()=> '128', _opacityChanges:0});
  node.attributeChangedCallback('opacity','255','128');
  assert.equal(+node._canvas.style.opacity,128/255);
  assert.equal(node._opacityChanges,1);
});

test('Area timing refuses to pair a missing jump with a later duplicate',()=>{
  const frames = [0,1,2,3,4,5,6].map(i=>({t:i*20,x:i<2 || i>=5 ? 0 : 150,
    east:i===1 || i===4,flash:i===2 || i===5,age:i*20}));
  const valid=summarizeAreaFrames({frames});
  assert.equal(valid.matchedFlashes,true);
  assert.deepEqual(valid.delays,[20,20]);
  assert.deepEqual(valid.mist,{wallMs:120,simulationMs:120});
  const missed=summarizeAreaFrames({frames:frames.map((f,i)=>({...f,x:i===5?150:0}))});
  assert.equal(missed.matched,false);
  assert.equal(missed.p95,null);
  assert.equal(missed.matchedFlashes,false);
});

import {impactAnchor, impactBatch, advanceEffect, castPlacement, castTrack, effectInstance, effectSlots, castPose, castTimeline, impactMetadata, visibleAge} from '../../src/simulation/skills/cast-effects.mjs';

test('teleport lower tie, second downward search and successful landings gate only the next 600ms', () => {
  const segments = [floor(3,-40),floor(2,40)];
  assert.equal(land(segments).movement.worldY,40);
  assert.equal(land([floor(1,0),floor(2,200)],{down:true}).movement.worldY,200);
  assert.equal(land([floor(1,0),floor(2,200),floor(3,80)],{down:true}).movement.worldY,80);
  assert.equal(land([floor(1,0),floor(2,300)],{down:true}),null);
  const first = land([floor(1,0)],{right:true},{},{simulationTimeMs:1000});
  assert.equal(first.readyAt,1600);
  const back = simulationTimeMs => teleport({...first.movement,simulationTimeMs},{left:true},150,
    {footholdCollisionPlan:{segments:[floor(1,0)]}},first.readyAt);
  assert.equal(back(1580),null);
  assert.equal(back(1600).movement.worldX,0);
});

test('Explosion runs both full actions and captures the attack position independently of the next pose', () => {
  const id = '2111002', phase = {action:'alert5',durationMs:900};
  const rows = [-300,300,300].map(delay=>({delay}));
  const {body,atMs} = castTimeline(rows,900,phase);
  assert.deepEqual([atMs,body.durationMs],[1200,1800]);
  assert.equal(castTimeline(rows,786,{...phase,durationMs:675}).atMs,937);
  const defs = {[id]:{nodes:[{atMs}],body}};
  const track = castTrack({id,branch:'effect',startMs:0,endMs:980},defs);
  const particles = castTrack({id,startMs:150,endMs:1450,particle:{}},defs);
  const prepare = castTrack({id,branch:'prepare',startMs:0,endMs:915},defs);
  assert.deepEqual(castPose('magic3',899,phase),{action:'alert5',elapsedMs:899});
  assert.deepEqual(castPose('magic3',900,phase),{action:'magic3',elapsedMs:0});
  assert.equal(castPose('magic3',907,phase).elapsedMs,7);
  assert.equal(visibleAge(prepare,914),914);
  assert.equal(visibleAge(track,900),0);
  const launch = {worldX:31,worldY:57,facing:'left'};
  const moved = {worldX:103,worldY:22,facing:'right'};
  const row = advanceEffect({id,elapsedMs:880,prepare:phase,facing:'right'},20,launch);
  const next = advanceEffect(row,160,moved);
  assert.deepEqual(castPlacement(track,next,moved),{origin:{worldX:31,worldY:57},facing:'left'});
  assert.equal(castPlacement(prepare,next,moved).facing,'right');
  assert.equal(castPlacement({},next,moved).origin,moved);
  assert.equal(castPlacement({},next,moved).facing,'left');
  assert.equal(visibleAge(particles,1049),null);
  assert.equal(visibleAge(particles,1050),0);
  assert.equal(visibleAge(particles,2350),null);
  assert.equal(visibleAge(track,1880),null);
  assert.equal(effectSlots(particles,defs).length,1);
});

test('independent cast copies survive overlap and compact after expiry, including twelve Fire Pillar hits', () => {
  const id = '12111006';
  const slots = effectSlots({id,startMs:0,endMs:960},{[id]:{body:{durationMs:840}}});
  const rows = [{id,elapsedMs:860,facing:'left'},{id,elapsedMs:20,facing:'right'}];
  assert.deepEqual(slots.map(t=>effectInstance(t,rows)),rows);
  rows[0].elapsedMs=960;
  assert.deepEqual(slots.map(t=>effectInstance(t,rows)),[rows[1],undefined]);
  const hits = effectSlots({id:'hit12101006',slots:6,startMs:0,endMs:2070},{'12101006':{body:{durationMs:1200}}});
  assert.equal(hits.length,12);
  const events = hits.map(({id,lane,copy})=>({id,lane,elapsedMs:copy ? 20 : 1220}));
  assert.deepEqual(hits.map(t=>effectInstance(t,events)),events);
});

test('Fire Poison Combination follows the original parent in wind-up and flight without re-aiming',()=>{
  const spec = {mode:'locked',limit:1,range:300,speed:800,top:-28,bottom:-28};
  const origin = {worldX:0,worldY:0};
  for (const dir of [1,-1]) {
    const facing = dir===1?'right':'left';
    const target = (x,y=0) => ({key:'a',spawnedAt:1,worldX:dir*x,worldY:y,
      body:{left:dir*x-5,right:dir*x+5,top:y-60,bottom:y-28}});
    const lock = lockProjectile(spec,origin,facing,{key:'a',spawnedAt:1},[target(250)]);
    const fire = t => launchProjectile(spec,'2111006',3,facing,origin,lock,[t]);
    const shot = fire(target(270,-10));
    assert.deepEqual([shot.worldX,shot.worldY],[70*dir,-38]);
    const half = advanceProjectile(shot,125,[target(290,-15)]).next;
    assert.deepEqual([half.worldX,half.worldY],[190*dir,-43]);
    const bystander = {...target(250),key:'b'};
    const end = advanceProjectile(half,125,[bystander,target(-10)]);
    assert.deepEqual(end.impacts.map(t=>t.key),['a']);
    assert.equal(end.next,null);
    assert.deepEqual(advanceProjectile(half,125,[bystander]).impacts,[]);
    const lost = advanceProjectile(shot,20,[bystander]).next;
    assert.equal(lost?.lock ?? null,null);
    if (lost) assert.deepEqual(advanceProjectile(lost,250,[target(250)]).impacts,[]);
    const frame = {...target(270,-10),body:target(220).body};
    assert.equal(advanceProjectile(shot,20,[frame]).next.worldX,86*dir);
  }
});

test('single-target projectiles reach a locked slope target in both directions without retargeting', () => {
  const spec = {mode:'locked',limit:1,range:300,speed:800,top:-28,bottom:-28};
  for (const facing of ['left','right']) {
    const left = facing==='left' ? -160 : 151;
    const target = {key:'a',spawnedAt:2,worldX:left,worldY:-48,body:{left,right:left+9,top:-55,bottom:-48}};
    const shot = launchProjectile(spec,'2111006',1,facing,{worldX:0,worldY:0},{key:'a',spawnedAt:2},[target]);
    const next = advanceProjectile(shot,100,[target]).next;
    assert.ok(next.worldY < -28);
    assert.equal(advanceProjectile(next,200,[target]).impacts.length,1);
    assert.deepEqual(advanceProjectile(next,200,[{...target,spawnedAt:3}]).impacts,[]);
    assert.equal(advanceProjectile(next,200,[{...target,body:{...target.body,top:0,bottom:50}}]).impacts.length,1);
  }
});

test('freeze qualification uses the monster template only, preserving the two-second status clock', () => {
  for (const [id,boss,expected] of [[8143000,false,false],[5100000,false,false],['3210200',false,true],[100100,false,true],[3210200,true,false]]) {
    const mob = {hp:25};
    applyFreeze(mob,2000,boss,id);
    assert.deepEqual(mob,expected ? {hp:25,freezeMs:2000} : {hp:25});
  }
});

test('impact anchors preserve local precision and a cue batch belongs to one cast node', () => {
  const body = {left:-7, right:8, top:-33, bottom:0};
  assert.deepEqual(impactAnchor(body,'hit'), {x:0.5,y:-16.5});
  assert.deepEqual(impactAnchor(body,'status'), {x:0.5,y:-33});
  assert.equal(impactBatch(1), impactBatch(1,0));
  assert.notEqual(impactBatch(1,1), impactBatch(1,0));
  assert.notEqual(impactBatch(1,0), impactBatch(2,0));
  assert.equal(projectileLifetimeBound({mode:'locked', range:300,speed:800},20),340);
  assert.equal(projectileLifetimeBound({mode:'piercing', range:400,speed:800},20),500);
});

import {directedTrace} from '../../src/simulation/movement/directed-trace.mjs';
import {upwardCandidate} from '../../src/simulation/movement/teleport.mjs';
import {lockProjectile} from '../../src/simulation/skills/projectile.mjs';
import {summonPriority} from '../../src/simulation/skills/player-summon.mjs';

test('R2 directed terrain probes separate the reverse upward query, corners and projectile clipping',()=>{
  const a = {id:1,x1:-10,y1:-70,x2:0,y2:-70,next:2};
  const b = {id:2,x1:0,y1:-70,x2:10,y2:-70,prev:1};
  const {trace,y} = upwardCandidate(0,0,-140,[a,b]);
  assert.equal(y,-140);
  assert.deepEqual(trace.end,{x:0,y:-70});
  assert.equal(upwardCandidate(0,0,-140,[a]).y,0);
  assert.equal(directedTrace(trace.intended,trace.start,[a,b]).clipped,false);
  assert.equal(directedTrace({x:-6,y:-70},{x:6,y:-70},[a]).clipped,false);
  const spec = {mode:'locked',limit:1,range:300,speed:800,top:-28,bottom:-28};
  const origin = {worldX:0,worldY:0};
  for (const dir of [1,-1]) {
    const facing = dir > 0 ? 'right' : 'left';
    const left = dir > 0 ? 151 : -160;
    const t = {key:'t',spawnedAt:9,worldX:left,worldY:-48,body:{left,right:left+9,top:-55,bottom:-48}};
    const aim = lockProjectile(spec,origin,facing,{key:'t',spawnedAt:9},[t]);
    assert.deepEqual(aim.aim.point,{x:155*dir,y:-48});
    const shoot = (segments,lock=aim) => launchProjectile(spec,'2111006',4,facing,origin,lock,[t],segments);
    const shot = shoot();
    assert.equal(shot.worldX,50*dir);
    assert.equal(advanceProjectile(shot,120,[t]).impacts.length,0);
    assert.equal(advanceProjectile(shot,140,[t]).impacts.length,1);
    const wall = x => ({x1:x*dir,x2:x*dir,y1:-28+dir*60,y2:-28-dir*60});
    const clipped = shoot([wall(90),wall(20)]);
    assert.equal(clipped.flight.trace.start.x,0);
    assert.equal(clipped.flight.trace.end.x,20*dir);
    assert.equal(clipped.lock,null);
    assert.ok(advanceProjectile(clipped,20,[t]).next);
    assert.deepEqual(advanceProjectile(clipped,100,[t]),{next:null,impacts:[]});
    const empty = shoot([],null);
    assert.equal(empty.flight.trace.end.x,300*dir);
    assert.deepEqual(advanceProjectile(empty,320,[t]),{next:null,impacts:[]});
  }
});

test('R3 summoned priority is exact, capped before scoring, and independent of ordinary poison',()=>{
  assert.equal(summonPriority('2121003'),summonPriority(2121003));
  assert.throws(()=>summonPriority('2121003x'));
  const pick = receivers => stepSummon(summonTicks(null,151).entity,
    {...summer,spec:{...summer.spec,priority:2121003},receivers}).entity.facing;
  const three = [victim('x',25),victim('y',44),victim('z',55)];
  const match = {...victim('p',-95),statusSourceId:2121003};
  assert.equal(pick([match,...three]),'left');
  assert.equal(pick([{...match,statusSourceId:2111003},...three]),'right');
  assert.equal(pick([match,...three,victim('a',-10),victim('b',-20),victim('c',-30)]),'right');
  const data = {branch:'hit',pos:3,repeat:1,hitAfter:720};
  assert.deepEqual(impactMetadata(data),{...data,anchorBasis:'main-rect-center'});
  assert.equal(impactMetadata({branch:'mob',pos:2}).anchorBasis,'main-rect-top');
  assert.deepEqual(impactAnchor({left:-3,right:7,top:-51,bottom:1},'hit','right'),{x:-2,y:-25});
});

test('R5 renewal failure pays the old pulse and removes only the expiring source',()=>{
  for (const id of ['2111003','12111005']) {
    const initial = stepAreas(null,{receivers:[],placement:{...fog,id}}).state;
    const checks = [];
    const {state,pulses} = runArea(4500,{initial,roll:(source,t,check)=>{
      checks.push([source.id,t.key,check]);
      return check === 2500 ? 0 : 99;
    }});
    assert.deepEqual(checks,[[id,'arm',2500],[id,'arm',4500]]);
    assert.deepEqual(pulses,[[3500,id,1],[4500,id,1]]);
    assert.deepEqual(state.statuses,[]);
  }
  const mob = {};
  applyFreeze(mob,2000,false,3210200);
  advanceFreeze(mob,1980);
  assert.equal(mob.freezeMs,20);
  advanceFreeze(mob,20);
  assert.equal(advanceFreeze(mob,2000),false);
});

import {canStartMagic, mageRule, magicStartDenied, validateMageBindings, canRepeatCommand, controlDenial, skillOperation} from '../../src/simulation/skills/cast-admission.mjs';
import {attachedEffectOrderKey, playerWorldOrderKey, compareWorldOrder, staticWorldOrderKey} from '../../src/content/map/world-order.mjs';
import {tileSortKey} from '../../src/content/map/depth.mjs';

test('062 spell starts require support, including charge and summon, without limiting teleport', () => {
  for (const id of ['2111002','2111003','2111006','2211002','2211003','2121005']) {
    assert.equal(canStartMagic(id,true),true);
    assert.equal(canStartMagic(id,false),false);
    assert.equal(canStartMagic(id,false,true),id !== '2121005');
  }
  for (const id of ['12101006','12111006']) assert.equal(canStartMagic(id,false),true);
});

test('OpenMS area start requires physical support, including the held key path', () => {
  for (const pose of ['jump','fall','climb','swim']) {
    const state = {mode:pose,grounded:false,medium:pose==='swim'?'water':'land'};
    assert.ok(magicStartDenied('12111005',state));
    assert.ok(magicStartDenied('12111005',state,pose));
  }
  assert.ok(magicStartDenied('12111005',{grounded:false},'stand'));
  assert.equal(magicStartDenied('12111005',start,'stand'),null);
  assert.equal(magicStartDenied('12111005',start),null);
});

test('all eighteen controls resolve their recorded family and the four manual teleport paths', () => {
  const controls = JSON.parse(readFileSync(new URL('../../projects/shared/avatar-presets/mages.json',import.meta.url)));
  const ids = ['2201002','2101002','12101003','2301001'];
  const field = {footholdCollisionPlan:{segments:[floor(1,0)]}};
  assert.deepEqual(controls.map(x=>x.teleport).sort(),ids.sort());
  for (const role of controls) {
    const commands = new Map([
      ['leftBumper',{kind:'attack',skillId:role.attack}], ['rightBumper',{kind:'attack',skillId:role.secondary}],
      ['north',{kind:role.summon?'summon':'attack',skillId:role.summon ?? role.zone}],
      ['east',{kind:'teleport',skillId:role.teleport}],
    ]);
    validateMageBindings(commands);
    if (role.summonBindings) {
      for (const [button,skillId] of Object.entries(role.summonBindings)) commands.set(button,{kind:'attack',skillId});
      validateMageBindings(commands,true);
      assert.throws(()=>validateMageBindings(commands),/Invalid bishop spell pair/);
    }
    for (const cmd of commands.values()) assert.equal(mageRule(cmd.skillId).role, role.id);
    assert.equal(mageRule(role.teleport).start,'landing');
    const airborne = {...start,mode:'jump',grounded:false};
    const right = {right:true};
    assert.equal(resolveTeleport(airborne,right,150,field).reason,'unsupported');
    assert.equal(teleport(airborne,right,150,field),null);
    assert.equal(resolveTeleport(start,{},150,field).reason,'no-direction');
    assert.equal(resolveTeleport(start,right,150,field,10).reason,'reuse');
    assert.equal(resolveTeleport(start,right,150,{...field,mapEnvironment:{fieldLimit:2}}).reason,'field-limit');
    assert.equal(teleport(start,right,150,field).movement.worldX,150);
    commands.set('east',{kind:'teleport',skillId:'12101001'});
    assert.throws(()=>validateMageBindings(commands),/Invalid mage binding/);
  }
});

test('Explosion sparks clear upper-layer tiles with the 062 depth, ordinary casts stay attached', () => {
  const player = playerWorldOrderKey({layer:0,zM:0});
  const tile = staticWorldOrderKey({sortKey:tileSortKey(0,7,0),sourceOrder:0,tieKey:0,stableId:'tile'});
  const options = {castSerial:1,relation:'after'};
  const sparks = attachedEffectOrderKey(player,{...options,skillId:'2111002',particle:true});
  assert.equal(sparks.primary >>> 0,0xc00614a4);
  assert.equal(attachedEffectOrderKey(player,{...options,skillId:'2111002'}).primary,player.primary);
  assert.equal(attachedEffectOrderKey(player,{...options,skillId:'2111003',particle:true}).primary,player.primary);
  assert.ok(compareWorldOrder(sparks,tile)>0);
  assert.ok(compareWorldOrder(attachedEffectOrderKey(player,options),tile)<0);
});

for (const [id,chance,interval] of [['12111005',80,1440],['2111003',70,1500]]) {
  const skill = {...fog,id,spec:{...fog.spec,chance,lt:[-200,id==='2111003'?-150:-250],rb:[200,id==='2111003'?150:30]}};
  const place = (serial,worldX=0,worldY=0)=>({...skill,serial,origin:{worldX,worldY}});

  test(id+' staggered casts reproduce the single-area checks, misses and damage sequence',()=>{
    const replay = (copies,offset)=>{
      const checks=[],hits=[];
      // World Travel keys include the incarnation, Boss Battle supplies spawnedAt.
      const receivers=[target,{key:'travel',body:target.body}];
      let state;
      for(let ms=0;ms<40000;ms+=20) {
        const i=ms/interval;
        const placement=Number.isInteger(i)&&i<copies ? place(i+1,i*offset) : null;
        const tick=stepAreas(state,{receivers,placement,roll:(z,t,age)=>{
          checks.push([ms,t.key,z.serial,age]);
          return ms===2500 ? 99 : areaRoll(z,t,age);
        }});
        state=tick.state;
        for(const batch of tick.pulses) hits.push([ms,batch.serial,batch.targets.map(t=>t.key)]);
      }
      return {checks,hits};
    };
    const single=replay(1,0);
    assert.equal(single.checks.length,38);
    assert.deepEqual(replay(20,0),single);
    assert.deepEqual(replay(20,1),single);
  });

  test(id+' shares failed checks across movement and permits a new incarnation on its own schedule',()=>{
    const checks=[],hits=[];
    let state;
    for(let ms=0;ms<=6500;ms+=20) {
      const x=ms<3000?0:ms<3500?800:300;
      const body={...target.body,left:x-10,right:x+10};
      const receivers=[{...target,hitBoxes:[body,body]},
        {...target,key:'respawn',spawnedAt:ms<3000?1:2,body},
        {...target,key:'other',body:{...target.body,left:310,right:330}}];
      const placement=ms===0?place(1):ms===1000?place(2,300):null;
      const tick=stepAreas(state,{receivers,placement,roll:(z,t)=>{
        checks.push([ms,t.key,z.serial]);
        return ms===2500 ? 99 : 0;
      }});
      state=tick.state;
      for(const b of tick.pulses) for(const t of b.targets) if(t.key===target.key)hits.push([ms,b.serial]);
    }
    assert.deepEqual(checks.filter(c=>c[1]==='arm'),[[2500,'arm',1],[4500,'arm',2],[6500,'arm',2]]);
    for(const key of ['respawn','other'])assert.deepEqual(checks.filter(c=>c[1]===key&&c[0]>2500),
      [[3500,key,2],[5500,key,2]]);
    assert.deepEqual(hits,[[5500,2],[6500,2]]);
  });

  test(id+' overlapping floors keep independent targets and one shared check per monster',()=>{
    const checks=[];
    let state;
    const upper={left:0,right:10,top:-310,bottom:-300},lower={...upper,top:0,bottom:10};
    const receivers=[{key:'up',body:upper},{key:'down',body:lower},{key:'both',hitBoxes:[upper,lower]}];
    for(let ms=0;ms<=5500;ms+=20) {
      const placement=ms===0?place(1):ms===1000?place(2,0,-300):null;
      state=stepAreas(state,{receivers,placement,roll:(z,t)=>{checks.push([ms,t.key]);return 0}}).state;
    }
    for(const key of ['up','down','both'])assert.deepEqual(checks.filter(c=>c[1]===key).map(c=>c[0]),
      key==='up'?[3500,5500]:[2500,4500]);
  });
}

test('each persistent cast has a stable lane and clock, without double ticking overlapping targets', () => {
  for (const id of ['2111003','12111005']) {
    const first = {...fog,id};
    const second = {...first,serial:2,origin:{worldX:100,worldY:0}};
    const initial = stepAreas(null,{receivers:[],placement:first}).state;
    const before = runArea(980,{initial}).state;
    const two = stepAreas(before,{receivers:[],placement:second}).state;
    const live = runArea(4500,{initial:two});
    assert.deepEqual(live.pulses,[[2500,id,1],[3500,id,1],[4500,id,1]]);
    assert.deepEqual(areaEffects(live.state).filter(x=>!x.target).map(r=>[r.lane,r.ageMs,r.origin.worldX]),
      [[0,5500,0],[1,4500,100]]);
    const tail = runArea(39000,{initial:two}).state;
    assert.deepEqual(tail.zones.map(z=>[z.serial,z.ageMs,z.lane]),[[2,39000,1]]);
    assert.equal(runArea(1000,{initial:tail}).state,null);
    const slots = effectSlots({id:'tile'+id+'/0',slots:1},{[id]:{zone:first.spec,body:{durationMs:900}}});
    assert.equal(slots.length,45);
    assert.equal(slots.at(-1).lane,44);
  }
});

test('manual summon cancellation, repeated attacks and control compatibility remain distinct', () => {
  const summon = {kind:'summon',skillId:'2121005'};
  const live = {id:'2121005',serial:1};
  assert.equal(skillOperation(summon,null),'summon');
  assert.equal(skillOperation(summon,live),'dismiss');
  assert.equal(controlDenial(summon,false,{summon:live}),'control');
  assert.equal(controlDenial(summon,false,{summon:live,dismissWhenSealed:true}),null);
  assert.equal(controlDenial(summon,false,{dismissWhenSealed:true}),'control');
  assert.equal(canRepeatCommand(summon),false);
  assert.equal(canRepeatCommand({kind:'teleport'}),false);
  assert.equal(canRepeatCommand({kind:'attack',skillId:'12111005'}),true);
  assert.equal(magicStartDenied('12101006',{mode:'swim',medium:'water',grounded:false},'swim'),'ground-only');
  assert.equal(magicStartDenied('12101006',{mode:'swim',medium:'water',grounded:false}),null);
});

test('sparse effect batches skip hidden slots without crossing a track boundary', () => {
  const row = x => ({attrs:{set:{visible:'true',opacity:'255',facing:'left',
    'world-x':String(x),'world-y':'5','frame-index':'0'}}});
  const patches = [row(1),row(12),null,row(30),row(50)];
  batchEffectSlots(patches,[{width:16,height:16}],1,4);
  assert.deepEqual(JSON.parse(patches[1].attrs.set.instances),[[0,0],[18,0]]);
  assert.deepEqual(patches[3].attrs.set,{visible:'false'});
  assert.deepEqual(patches[0],row(1));
  assert.deepEqual(patches[4],row(50));
});
