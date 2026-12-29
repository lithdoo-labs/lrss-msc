// Only evidence. Exercise the existing contracts with synthetic inputs, then
// enumerate the requested behaviour in a separate, offline expectation table.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {executionNodeDue} from '../../../../src/simulation/skills/skill-execution.mjs';
import {castTimeline} from '../../../../src/simulation/skills/cast-effects.mjs';
import {advanceBodyAction,createBodyActionState,prepareBodyArrival}
  from '../../../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';
import {applyMobCombatReaction,createMobAiState,validateMobCombatState}
  from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {admitSkill,initialSkills,stepSkills}
  from '../../../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';
import {receivers,settle} from '../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs';
import {roll} from '../../../../projects/boss-battle/systems/boss-map/boss/motion.mjs';

const {data,times} = JSON.parse(readFileSync(0,'utf8'));
const ids = {shout:'1111008',driver:'11111006',strong:'11001002',slash:'11001003',
  brandish:'11111004',blade:'11101004',panic:'11111002',combo:'11111001'};
const clock = name => times.find(t=>t.action===name && t.speed===6);
const movement = {worldX:0,worldY:0,mode:'ground',grounded:true,facing:'left',simulationTimeMs:0};

// The currently implemented persistent summon is the comparison case. No new buff installed.
function existingToggle() {
  const summon = {id:'2121005',serial:4};
  const wt = {...createBodyActionState(5),summon,castSerial:4};
  let bb = {...initialSkills(false),summon,serial:4};
  for (let i=0;i<15000;i++) {
    advanceBodyAction(wt,{deltaMs:20});
    bb=stepSkills(bb,{...movement,simulationTimeMs:i*20},5,20,[]);
  }
  const travel=prepareBodyArrival(wt,createBodyActionState(6));
  const battle=initialSkills(false,bb);
  for (const arrived of [travel,battle]) {
    assert.deepEqual(arrived.summon,summon);
    assert.notEqual(arrived.summon,summon);
  }
  return {elapsedMs:wt.elapsedMs,travel:travel.summon,battle:battle.summon};
}

// Run both WT admission checks on the same otherwise valid mobile mob.
function travelStun() {
  const template={templateId:'test',ordinaryAttacks:[],
    actions:{hit1:{frames:[{durationMs:300}],playback:{mode:'once'}}}};
  const plan={formatVersion:4,templates:[template]};
  const mob={instanceId:'test:1',templateId:'test',motion:{kind:'ground'},ordinaryAttack:null,projectile:null,
    ai:createMobAiState(),combat:{life:'alive',pose:'patrol',reactionRemainingMs:0,skillHitCount:0,
      reactionFacing:null,recoil:null}};
  const reaction={eventId:'1:1',targetInstanceId:mob.instanceId,action:'hit1',restart:true,
    direction:1,recoil:'preserve',terminal:false,clearTargetEffects:false};
  const context={playerId:'player:adventure',playerSessionToken:'test',sceneEpoch:1,contextRevision:0};
  function apply(ms) {
    const m=structuredClone(mob);
    applyMobCombatReaction(plan,m,{...reaction,stunMs:ms},1,context);
    return m;
  }
  const validate=m=>validateMobCombatState(plan,m,template,{kind:'ground'},{context});
  const valid=apply(4000);
  validate(valid);
  const ms=data.skills[ids.shout].level.time*1000;
  const errors=[];
  for (const check of [()=>apply(ms),()=>validate({...valid,combat:{...valid.combat,stunMs:ms}})]) {
    assert.throws(check,e=>{errors.push(e.message);return e.message==='number outside contract range';});
  }
  return {acceptedMs:valid.combat.stunMs,rejectedMs:ms,reaction:errors[0],snapshotField:errors[1]};
}

// BB admission and release code on a minimal injected sword definition. No actual
// loadout, damage classification or scene. The MSC cursor is checked separately.
function releaseSample(action,scenario) {
  const {releaseRatioMs:atMs,lockMs,firstTickMs}=clock(action);
  const spec={id:ids.panic,action,body:{durationMs:lockMs},nodes:[{atMs}],
    level:{...data.skills[ids.panic].level,mobCount:1},effectEndMs:data.skills[ids.panic].sequences['finish/8'].ms,
    area:{lt:[-100,-95],rb:[-47,2]}};
  const target={key:'part',spawnedAt:1,active:true,alive:true,worldX:-80,worldY:0,
    hitBoxes:[{left:-85,right:-75,top:-30,bottom:-10}]};
  const combat={receivers:scenario==='empty' ? [] : [target],evaluate:()=>scenario==='miss' ? 0 : 100};
  let state=admitSkill(initialSkills(false),spec,movement,0,combat.receivers);
  const initial=state.activeCast.locked.length;
  const events=[];
  const cursor={nextNodeIndex:0,elapsedMs:0};
  let mscTick;
  for (let t=20;t<=lockMs;t+=20) {
    if (scenario==='lost' && t===firstTickMs) target.spawnedAt++;
    if (mscTick===undefined && executionNodeDue(cursor,[atMs],t,assert.ok)) mscTick=t;
    cursor.elapsedMs=t;
    const requests=[];
    state=stepSkills(state,{...movement,simulationTimeMs:t-20},5,20,requests,combat);
    for (const r of requests) events.push({at:r.atMs,tick:t,targets:r.targets.length,
      damage:r.targets.flatMap(v=>v.damage),stillLocked:!!state.activeCast});
  }
  assert.equal(mscTick,firstTickMs);
  assert.equal(initial,scenario==='empty'?0:1);
  const damage=scenario==='hit' ? [100] : scenario==='miss' ? [0] : [];
  assert.deepEqual(events,[{at:atMs,tick:firstTickMs,targets:damage.length,damage,stillLocked:true}]);
  assert.equal(state.activeCast,null);
  return {action,scenario,initial,mscTick,bb:events[0],unlock:lockMs};
}

// An isolated battle settlement. No resource reads or installed loadout.
// The scene has separate RNG streams and no Pianus damage-source filter.
function battleShout(facing) {
  const {level,sequences}=data.skills[ids.shout];
  const spec={id:ids.shout,action:'alert3',level,area:{lt:level.lt,rb:level.rb},
    body:shoutClock.body,nodes:[{atMs:shoutClock.atMs}],effectEndMs:sequences.effect.ms,
    stun:{chance:level.prop,durationMs:level.time*1000}};
  const glyphs=['1','Miss'].map(symbol=>{
    const variant=symbol==='1'?1:0;
    return {symbol,variant,width:12,height:16,originX:6,resource:{namespace:'resource.Effect',
      key:'basic/NoViolet'+variant+'/'+symbol,contentVersion:'sha256:'+'0'.repeat(64)}};
  });
  const frame={lt:[-6,-30],rb:[6,0],head:[0,-30]};
  const template={info:{pushed:2},geometry:{stand:[frame],hit1:[frame]}};
  const plan={event:{kind:'sequence'},damage:{min:1,max:1},templates:{test:template},
    numbers:Array(6).fill(null),glyphs};
  const field={sceneEpoch:5,boss:plan};
  const mobs=[-30,30,-60,60,-90,90,120].map((x,i)=>({
    templateId:'test',key:['pass','fail','core','fixedSummon','lethal','immune','outsideLimit'][i],
    part:i===2?'core':'summon',worldX:x,worldY:0,action:'stand',frameIndex:0,facing:'left',
    spawnedAt:1,hp:i===4?1:10,impact:{},body:{left:x-6,right:x+6,top:-30,bottom:0},
    ...(i===3 && {capabilities:{control:false}}),...(i===5 && {immunity:{id:140,until:5000}})}));
  const state={seed:6992,streams:{},time:0,mobs,numbers:[]};
  const rng=structuredClone(state);
  const rolls=[roll(rng,100),roll(rng,100)];
  assert.deepEqual(rolls,[94,95]);
  const actor={...movement,facing};
  let skills=admitSkill(initialSkills(false),spec,actor,0,receivers(state,plan).receivers);
  const requests=[];
  for (let t=20;t<=1500;t+=20) {
    state.time=t;
    skills=stepSkills(skills,{...actor,simulationTimeMs:t-20},5,20,requests,
      {...receivers(state,plan),submit:request=>settle(state,request,field)});
  }
  assert.equal(skills.activeCast,null);
  assert.equal(skills.selfStunMs,0);
  assert.equal(requests.length,1);
  const [request]=requests;
  assert.equal(request.atMs,1000);
  assert.deepEqual(request.targets.map(t=>t.key),mobs.slice(0,6).map(m=>m.key));
  assert.deepEqual(mobs.map(m=>m.hp),[9,9,9,9,0,10,10]);
  assert.deepEqual(mobs.map(m=>m.stunnedUntil??null),[11000,null,null,null,null,null,null]);
  assert.equal(state.streams.control.cursor,2);
  assert.equal(mobs[0].impact,null);
  assert.equal(mobs[0].assaultAt,1000);
  assert.ok(mobs.every(m=>!m.push));
  assert.equal(state.numbers.length,6);
  // One-target scenes can have three number slots. Work on a discarded copy:
  // the local settlement mutates HP before failing the damage-lane check.
  const driver={id:ids.driver,serial:2,epoch:5,targets:[{key:mobs[1].key,hit:true,damage:[1,1,1,1]}]};
  let laneError;
  assert.throws(()=>settle(structuredClone(state),driver,{...field,boss:{...plan,numbers:[0,0,0]}}),
    e=>{laneError=e.message;return laneError==='skill exceeds available damage lanes';});
  return {facing,atMs:request.atMs,rolls,controlDraws:state.streams.control.cursor,
    targets:request.targets.map(({key,damage})=>({key,damage:damage[0]})),
    stunnedUntil:mobs[0].stunnedUntil,numberCount:state.numbers.length,laneError};
}

// This is a requirements matrix, not a test of an installed character.
const shouldersAndEast = active => active ? [ids.blade,ids.brandish,ids.driver] : [ids.slash,ids.strong,ids.shout];
const labels = ['leftBumper','rightBumper','east','north'];
const grid = [null,...Array.from({length:11},(_,i)=>i)].map(n=>{
  const active=n!==null;
  const north=!active?'activate':n===0?'dismiss':ids.panic;
  const commands=Object.fromEntries(labels.map((k,i)=>[k,[...shouldersAndEast(active),north][i]]));
  const finish=n>0?'finish/'+n:null;
  if (finish) assert.ok(data.skills[ids.panic].sequences[finish]);
  return {active,orbs:n??0,commands,finish,afterNorth:{active:!active,orbs:0},
    changesAt:n>0?'release':'admission'};
});
assert.equal(data.skills[ids.combo].level.x,5);
assert.equal(data.skills['11110005'].level.x,10);
assert.equal(grid.length,12);
assert.equal(new Set(grid.flatMap(r=>Object.values(r.commands)).filter(id=>/^\d+$/.test(id))).size,7);
assert.equal(grid.filter(r=>r.finish).length,10);
assert.deepEqual(grid.map(r=>r.commands.east),[ids.shout,...Array(11).fill(ids.driver)]);
const samples=['swingT1','stabO1'].flatMap(action=>['hit','miss','empty','lost'].map(s=>releaseSample(action,s)));
const shoutClock=castTimeline(data.body.alert3,clock('alert3').lockMs);
assert.equal(shoutClock.atMs,1000);
const expectedPanic=samples.map(({action,scenario,mscTick})=>({action,scenario,tick:mscTick,
  before:grid[9].commands,finish:grid[9].finish,after:grid[0].commands,orbs:0}));
console.log(JSON.stringify({baseline:{summon:existingToggle(),travelStun:travelStun(),shoutClock,
  syntheticRelease:samples,battleShout:['left','right'].map(battleShout)},productExpectations:{grid,expectedPanic}}));
