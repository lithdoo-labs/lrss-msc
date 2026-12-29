// Pinned, in-memory comparisons. No scene, storage, resource pack or network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {castTimeline} from '../../../../src/simulation/skills/cast-effects.mjs';
import {bowSpec} from '../../../../src/simulation/skills/bow.mjs';
import {planThrow, enqueueThrow, stepThrows} from '../../../../src/simulation/skills/throwing.mjs';
import {receivers as bossReceivers} from '../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs';
import {skillLimit} from '../../../../projects/boss-battle/systems/boss-map/deck.mjs';
import {resolveTargets} from '../../../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';
import {rayContact} from '../../../../src/simulation/skills/ray.mjs';

const {skills, controls, actions, weapons, ammunition, afterimage, flightFactor062, environments, mobs} =
  JSON.parse(readFileSync(0, 'utf8'));
const {argv} = process;
const pixi = 'data:text/javascript,' + encodeURIComponent(
  'class NoGraphics {constructor(){throw new Error("graphics requested")}} export {' +
  'Container Sprite Texture Text Graphics ImageSource Rectangle Assets Application BitmapText RenderTexture Matrix ColorMatrixFilter Point Mesh TilingSprite'
    .split(' ').map(name=>'NoGraphics as '+name).join(',') + '};');
registerHooks({resolve(name, ctx, next) {
  return name === 'pixi.js' ? {url:pixi, shortCircuit:true} : next(name,ctx);
}});
const source = path => import(pathToFileURL(resolve(argv[2], path+'.js')));
const client = path => source('client/src/'+path);
const {SkillAttack} = await client('skills/skill-attack');
const {OfflineField} = await client('combat/offline-field');
const {skillLineCount, skillDamagePercent} = await client('skills/skill-damage');
const {SkillCombatController} = await client('skills/skill-combat-controller');
const {SkillCosts} = await client('skills/skill-costs');
const {skillNumberDelay} = await client('combat/combat-presentation');
const weapon = await client('combat/weapon-usage');
const RAIN = 3111004, STRAFE = 3111006, PULSE = 3121003, HURRICANE = 3121004;
const ids = [RAIN, STRAFE, PULSE, HURRICANE];
const tick = t => Math.ceil(t / 20) * 20;
const frame = ([x,y]) => ({x,y});
const levels = id => {
  const level = skills[id].last;
  return level.lt ? {...level, lt:frame(level.lt), rb:frame(level.rb)} : {...level};
};
const poses = new Map(Object.entries(actions).map(([name,rows])=>[name,{
  duration:rows.reduce((sum,f)=>sum+Math.abs(f.delay),0),
  frames:rows.map(f=>({delay:Math.abs(f.delay),preAction:f.delay<0,alias:!!f.action})),
}]));
const origin = {x:0,y:0,facing:1,state:'ground'};
const bow = 1452057;
const stats = weapons[bow].info;
const eye = controls[3000002].range;
const hooks = rank => ({
  skillLevel(id) { return id === 3000002 ? rank : 0; },
  skillInfo(id,index) { assert.equal(id,3000002); return {range:eye[index-1]}; },
});
const field = Object.assign(Object.create(OfflineField.prototype), {
  combat:{weaponId:bow,weaponType:45,attacks:{},equipment:stats},
  scene:{actor:{actions:poses}}, store:{profile:{hp:100,maxHP:1000,job:312}}, hooks:hooks(8),
  simulation:{...origin}, mobs:[], byId:new Map(), changed(){},
});
const combat = field.skillCombat = new SkillAttack(field);
const reach = [0,...eye].map((_,i)=>weapon.projectileRange(45,312,hooks(i)));
assert.equal(reach.at(-1),420);
assert.equal(weapon.compatibleAmmunition(bow,ammunition.id),true);
assert.equal(weapon.compatibleAmmunition(bow,2061000),false);
const records = {}, prepared = {};
for (const id of ids) {
  const data = skills[id], level = levels(id);
  const skill = {id, actions:data.actions, properties:{weapon:data.weapon},
    visuals:Object.fromEntries(Object.keys(data.clips).map(path=>[path,{}]))};
  combat.prepare(skill, level, data.rank);
  const record = records[id] = combat.prepared.get(id);
  field.phase = 'idle';
  field.attackSkill = skill;
  const admission = {};
  for (const state of ['ground','air','swim','ladder']) {
    field.simulation.state = state;
    admission[state] = combat.actorError(record,level);
  }
  field.simulation.state = 'ground';
  assert.equal(admission.ground,null);
  assert.ok(admission.ladder);
  field.startPose(record.action,'attack');
  const lines = skillLineCount(level);
  combat.place(record,origin);
  prepared[id] = {kind:record.spec.kind, action:record.action, projectile:record.projectile,
    ammunition:record.spec.ammunition,
    costIfAmmoHook:SkillCosts.prototype.ammunitionQuantity(level,{},false),
    area:combat.usesRectangle(record), box:{...combat.body}, admission,
    lines, percent:skillDamagePercent(skill,level),
    numberOffsets:Array.from({length:lines},(_,line)=>skillNumberDelay(id,line))};
}
assert.deepEqual(ids.map(id=>prepared[id].lines),[1,4,1,1]);
assert.deepEqual(prepared[STRAFE].numberOffsets,[0,60,120,180]);
assert.deepEqual(ids.map(id=>prepared[id].action),Array(4).fill('shoot1'));
const timing = [stats.attackSpeed,weapons[1452000].info.attackSpeed,
  stats.attackSpeed + controls[3101002].last.x].map(speed=>{
  const pose = poses.get('shoot1');
  const duration = weapon.weaponActionDuration(pose,speed);
  const release = weapon.weaponActionRelease(pose,duration);
  assert.equal(release,castTimeline(actions.shoot1,duration).atMs);
  return {speed, duration, release, firstTick:tick(release), endTick:tick(duration),
    inferredRain:release+400, rainTick:tick(release+400)};
});
assert.equal(timing[0].release,450);
const receiver = (key,left,right,top=-39,bottom=-17)=>({
  key, spawnedAt:1, x:(left+right)/2, worldX:(left+right)/2, worldY:0, y:0,
  alive:true,active:true,selectedSkills:[],template:{info:{}},body:{active:true,left,right,top,bottom},
});
const select = (id,targets)=>{
  field.mobs = targets;
  const n = combat.impactTargets(records[id],origin);
  return Array.from(combat.targets).slice(0,n).map(m=>m.key);
};
const needles = [receiver('behind',-210,-209),receiver('x0',0,1),receiver('x29',29,30),
  receiver('x30',30,31),receiver('x64',64,65),receiver('x65',65,66),receiver('nearHigh',78,79,-48,-47),
  receiver('nearTop',90,91,-49,-48),receiver('farTop',410,411,-49,-48),
  receiver('above',385,386,-113,-110),receiver('maxRain',209,210),receiver('afterRain',210,211),
  receiver('rainEdge',0,1,100,101),receiver('normalEnd',419,420),receiver('afterEnd',420,421),
  receiver('pulseEnd',439,440),receiver('outside',440,441)];
const seven = Array.from({length:7},(_,idx)=>receiver('m'+idx,90+idx*14,93+idx*14));
const packed = ids.map(id=>select(id,seven));
assert.deepEqual(packed.map(group=>group.length),[6,1,6,1]);
const grouped = ids.map(id=>({id, selected:select(id,needles)}));
const invalid = [ {...receiver('dead',100,101),alive:false},
  {...receiver('locked',100,101),selectedSkills:[1]},
  {...receiver('invincible',100,101),template:{info:{invincible:1}}}];
for (const id of ids) assert.deepEqual(select(id,invalid),[]);
const index = records[STRAFE];
combat.use.projectileId = ammunition.id;
const shot = combat.reserveShot(index,receiver('sample',250,270),origin);
const traces = [];
const sink = {resources:{phasePath:(_,path)=>path, sequence:(_,path)=>path,
  playSequence(path,subject,opts){ traces.push({path,delay:opts.delayMs,spread:opts.spreadY,duration:opts.durationMs}); return true; }}};
SkillCombatController.prototype.projectile.call({system:sink,projectileOptions:{}},shot);
assert.deepEqual(traces.map(t=>t.delay),[0,0,0,0]);
const volley = {start:[shot.startX,shot.startY],end:[shot.endX,shot.endY],duration:shot.duration,traces};

// Use the real hold controller, faking resource sinks, combat and cost commits only.
function runHold(step, len, end, failAt=Infinity) {
  let now=0, checks=0;
  const shots=[], phases=[], published=[], calls=[];
  const test = {simulation:{state:'ground'},blocksMovement:false,phase:'idle',
    skillAttackError(){return null;},skillCombat:{
      prepared:combat.prepared,use:{},begin(){},impact(){shots.push(now);},
    }};
  const system = {hit(){}, store:field.store, scene:{simulation:test.simulation}, hooks:{gameplay:()=>test},
    resources:{phasePath:(_,path)=>path,sequence:(_,path)=>path,
      playSequence(path,_,opts){phases.push([now,path,opts.loop]);return {path};},
      sound(_,key){calls.push(key);},stop(){},stopSound(){}},
    costs:{consume(){return ++checks===failAt ? 'insufficient' : null;}},
    publishCast(){published.push(now);}};
  const ctrl = new SkillCombatController(system);
  ctrl.cast(records[HURRICANE].skill,records[HURRICANE].info,30);
  assert.equal(test.simulation.movementLocked,true);
  for(now=step;now<=len;now+=step) ctrl.step(step);
  now=len;
  if (end==='release') assert.equal(ctrl.release(HURRICANE),true);
  else if (end==='ladder') test.simulation.state='ladder';
  else if (end==='death') test.dead=true;
  ctrl.step(step);
  assert.equal(ctrl.held,null);
  assert.equal(test.simulation.movementLocked,false);
  return {step,len,end,checks,shots,published,phases,calls,exitPhase:test.phase};
}
const holds = [runHold(20,100,'release'),runHold(20,1000,'release'),runHold(30,600,'release'),
  runHold(16,480,'release'),runHold(20,320,'ladder'),runHold(20,320,'death'),runHold(20,420,'cost',3)];
assert.deepEqual(holds[0].shots,[]);
assert.deepEqual(holds[1].shots,[120,240,360,480,600,720,840,960]);
assert.deepEqual(holds[1].published,[120]);
assert.deepEqual(holds[3].shots,[112,224,336,448]);
assert.deepEqual(holds[6].shots,[120,240]);
assert.ok(holds.slice(4).every(h=>!h.phases.some(p=>p[1]==='keydownend')));

// Inject bow data into MSC's existing pure projectile selector. This is a comparison,
// not a registered preset or game simulation. Check both facings and the stepper's gaps.
const distance = Math.min(65,-afterimage[0].swingT1.lt[0]);
assert.equal(distance,30);
assert.equal(flightFactor062,1.5);
const melee = [...weapon.MELEE_ACTIONS[stats.attack],'proneStab'].map(action=>({action,...afterimage[0][action]}));
const spec = (id,start)=>({melee, mode:id===PULSE?'pierce':'single', y:-28,start,
  actions:['shoot1'],range:skills[id].last.range??reach.at(-1),top:-48,bottom:-7,
  limit:skills[id].last.mobCount??1,count:skillLineCount(skills[id].last)});
const at = {worldX:0,worldY:0};
function predict(id,list,facing='right',start=distance) {
  const plan = planThrow(String(id),spec(id,start),at,facing,list);
  return {action:plan.action,keys:plan.locks.map(r=>r.key),timers:plan.locks.map(r=>r.dueMs)};
}
const mirror = r=>({...r,x:-r.x,worldX:-r.worldX,body:{...r.body,left:-r.body.right,right:-r.body.left}});
const boundaries = needles.map(m=>{
  const b=m.body;
  const open = Object.fromEntries(ids.map(id=>[id,select(id,[m]).length]));
  const candidate = {};
  for(const id of [STRAFE,PULSE]) {
    const value=predict(id,[m]);
    assert.deepEqual(value,predict(id,[mirror(m)],'left'));
    candidate[id]=value.keys.length?value.action:'miss';
  }
  return {key:m.key,left:b.left,right:b.right,top:b.top,bottom:b.bottom,
    openRain:open[RAIN], openStrafe:open[STRAFE], openPulse:open[PULSE],openHurricane:open[HURRICANE],
    strip30:rayContact(0,-28,'right',420,[b],30)?.distance??null,
    strip65:rayContact(0,-28,'right',420,[b],65)?.distance??null,
    bowStrafe:candidate[STRAFE],bowPulse:candidate[PULSE]};
});
const aim=receiver('test',250,270);
const plan=planThrow(String(STRAFE),spec(STRAFE,distance),at,'right',[aim]);
// Preserve the pre-bow throwing comparison independently of today's skill timing table.
const legacyQueue=enqueueThrow(null,{...plan,intervalMs:120},1,timing[0].release);
const unchanged=stepThrows(legacyQueue,timing[0].release+60,[aim]);
const oldCues=unchanged.next.cues.map(c=>c.clip);
const salvo=prepared[STRAFE].numberOffsets.map((dt,i)=>({
  index:i,launch:timing[0].release+dt,spread:7*(2*i+1-plan.count),
  due:timing[0].release+dt+plan.locks[0].dueMs,stepDue:tick(timing[0].release+dt+plan.locks[0].dueMs)}));
assert.equal(unchanged.next.shots.length,1);
assert.equal(salvo[1].launch,510);
const liveSpec=bowSpec(String(STRAFE),skills[STRAFE].last,reach.at(-1),melee);
const livePlan=planThrow(String(STRAFE),liveSpec,at,'right',[aim]);
const liveQueue=enqueueThrow(null,livePlan,1,timing[0].release);
for (const {index,launch} of salvo) {
  const live=stepThrows(liveQueue,launch,[aim]).next;
  assert.deepEqual(live.shots.map(s=>s.elapsedMs),salvo.slice(0,index+1).map(s=>launch-s.launch));
  assert.deepEqual(live.cues.map(c=>c.clip),['bowAttack',...Array(index+1).fill('bowAttack2')]);
}
const near=receiver('touch',30,31);
const zero=planThrow(String(HURRICANE),spec(HURRICANE,distance),at,'right',[near]);
const atZero=stepThrows(enqueueThrow(null,zero,2,0),20,[near]);
const duration=Math.trunc(flightFactor062*(reach.at(-1)-distance));
const deck = {mapId:'200090010',mapEnvironment:environments.arenas['200090010']};
const existingDeck = {raw:deck.mapEnvironment.fieldLimit, rush:skillLimit(deck,'1321003'),
  pulse:skillLimit(deck,String(PULSE))};
// Supplied damage samples exercise the current Boss Battle receiver contract, not a damage formula.
const artificial = [aim,{...receiver('boss',90,110),boss:true},{...receiver('still',80,100),stationary:true}];
const locked = artificial.map(t=>({key:t.key,spawnedAt:t.spawnedAt,distance:t.worldX}));
const resolveCurrent = (id, live, lines, n)=>resolveTargets(
  {id:String(id),range:440,originX:0,serial:1,facing:'right',lines},live,()=>n,locked);
const respawn = artificial.map(t=>({...t,spawnedAt:2}));
const altar = mobs.filter(row=>row.group==='zakum' && !row.id.startsWith('880'));
const bb = bossReceivers({time:0,mobs:altar.map(row=>({
  hp:1,body:{},templateId:row.id,part:'summon',
}))},{damage:{min:2000,max:4000}});
const flags = bb.receivers.map((target,i)=>({
  templateId:target.templateId, receiverBoss:target.boss, wzBoss:altar[i].boss===1,
}));
const physicalAgainst = Object.fromEntries([140,141].map(id=>[id,
  bb.canDamage({magic:false},{immunity:{id,until:20}})]));
assert.deepEqual(flags.filter(t=>t.receiverBoss!==t.wzBoss).map(t=>t.templateId).sort(),['6300004','6400004']);
assert.deepEqual(physicalAgainst,{140:false,141:true});
const existingReceiver = {flags, physicalAgainst, rush:resolveCurrent(1321003,artificial,1,1),
  pulse:resolveCurrent(PULSE,artificial,1,1),
  expiredLocks:resolveCurrent(STRAFE,respawn,4,1).length,
  miss:resolveCurrent(1321003,artificial,1,0).map(t=>t.pushX)};
assert.deepEqual(existingReceiver.rush.map(t=>t.pushX),[180,0,0]);
assert.equal(existingReceiver.expiredLocks,0);
assert.equal(existingDeck.pulse & 2,0);
assert.ok(existingReceiver.pulse[0].pushX > 0);
assert.deepEqual(existingReceiver.pulse.slice(1).map(r=>r.pushX),[0,0]);
const candidate = {distance, salvo, onTick510WithUnchangedThrowing:{oldCues,arrows:unchanged.next.shots.length},
  immediatePulseAtBoundary:{due:zero.locks[0]?.dueMs,impacts:atZero.impacts.length},
  projectileLifeFullRangeMs:duration,peakFlyingAt120ms:Math.ceil(duration/120),
  pulse:predict(PULSE,[aim,receiver('far',390,410)]),bit2Arenas:Object.keys(environments.arenas).filter(k=>environments.arenas[k].bit2)};
assert.deepEqual(candidate.bit2Arenas,['200090010']);
process.stdout.write(JSON.stringify({openms:{reach,prepared,timing,packed,grouped,volley,holds},existingDeck,existingReceiver,candidate,boundaries}));
