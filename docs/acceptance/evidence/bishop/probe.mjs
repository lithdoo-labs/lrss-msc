// Pinned, in-memory comparisons. No scene, storage, resource pack or network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {castTimeline} from '../../../../src/simulation/skills/cast-effects.mjs';
import {executionNodeDue} from '../../../../src/simulation/skills/skill-execution.mjs';
import {stepSummon} from '../../../../src/simulation/skills/player-summon.mjs';
import {canRepeatCommand, mageRule, skillOperation} from '../../../../src/simulation/skills/cast-admission.mjs';
import {repeatAttack} from '../../../../src/simulation/skills/skill-timing.mjs';
import {createBodyActionState, admitSkill as travelAdmit, applyAdmission, prepareBodyArrival, advanceBodyAction}
  from '../../../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';
import {admitCommand, initialSkills, stepSkills, dispelPlayer, advanceBossAreas}
  from '../../../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';
import {rayContact} from '../../../../src/simulation/skills/ray.mjs';
import {advanceProjectile, lockProjectile, launchProjectile, projectileLifetimeBound}
  from '../../../../src/simulation/skills/projectile.mjs';
import {resolveTeleport} from '../../../../src/simulation/movement/teleport.mjs';
import {isMagicSource} from '../../../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';
import {lockTargets} from '../../../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';

const {skills, actions, mobs, inferred062} = JSON.parse(readFileSync(0, 'utf8'));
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
const {skillLineCount, skillDamagePercent, elementalDamage} = await client('skills/skill-damage');
const {createSummon, SkillSummons} = await client('skills/skill-summons');
const {selectSummonTarget} = await client('skills/skill-summon-targets');
const {worldFamily, summonMovement} = await client('skills/skill-world-rules');
const {partySkillTargets, applyPartySkill} = await source('server/src/party-skills');
const HEAL=2301002, ARROW=2301005, LIGHT=2311004, DRAGON=2321003, RAY=2321007;
const point = ([x,y]) => ({x,y});
const rectangle = row => row.lt ? {...row,lt:point(row.lt),rb:point(row.rb)} : {...row};
const info = id => rectangle(skills[id].last);
const asSkill = id => ({id, actions:skills[id].actions, properties:{elemAttr:skills[id].elemAttr},
  visuals:Object.fromEntries(Object.keys(skills[id].clips).map(path=>[path,{}]))});
const poses = new Map(Object.entries(actions).map(([name,rows])=>[name,{
  duration:rows.reduce((sum,f)=>sum+Math.abs(f.delay),0),
  frames:rows.map(f=>({delay:Math.abs(f.delay),preAction:f.delay<0,alias:!!f.action})),
}]));
const origin = {x:0,y:0,facing:1,state:'ground'};
const field = Object.assign(Object.create(OfflineField.prototype), {
  combat:{weaponType:37,attacks:{},equipment:{attackSpeed:4}},
  scene:{actor:{actions:poses}}, store:{profile:{hp:100,maxHP:1000}}, hooks:{}, simulation:{...origin},
  mobs:[], byId:new Map(), changed(){},
});
const combat = field.skillCombat = new SkillAttack(field);
const tick = ms => 20*Math.ceil(ms/20);
const scale = inferred062.healScale.candidate, flight = inferred062.flightMsPerPx.candidate;
assert.deepEqual([scale,flight,inferred062.healCountFactor.candidate],[0.6,1.5,0.3]);
const timing = {};
for (const id of [HEAL,ARROW,LIGHT,RAY]) {
  const skill = asSkill(id), level = info(id);
  combat.prepare(skill, level, skills[id].rank);
  const record = combat.active = combat.prepared.get(id);
  field.attackSkill = skill;
  field.phase = 'idle';
  assert.equal(combat.actorError(record,level), null);
  field.startPose(record.action,'attack');
  const release = field.attackReleaseMs;
  timing[id] = {kind:record.spec.kind, action:record.action, speed:field.attackSpeed,
    bodyMs:field.attackDurationMs, releaseMs:release, firstStepAtOrAfterMs:Math.max(20,tick(release)),
    releaseMSC:castTimeline(actions[record.action],field.attackDurationMs).atMs,
    projectile:record.projectile, lineCount:skillLineCount(level), percentOpenMS:skillDamagePercent(skill,level)};
}
assert.deepEqual([HEAL,ARROW,LIGHT,RAY].map(id=>timing[id].releaseMs),[0,450,350,450]);
assert.deepEqual([HEAL,ARROW,LIGHT,RAY].map(id=>timing[id].releaseMSC),[0,450,350,450]);
assert.ok(executionNodeDue({nextNodeIndex:0,elapsedMs:0},[0],20,assert));
assert.equal(worldFamily(2301001),'teleport');

const box = (left,right,top=-30,bottom=-26) => ({active:true,left,right,top,bottom});
function mob(id, body, template={}) {
  return {id, key:String(id), spawnedAt:0, active:true, alive:true, template:{info:template}, selectedSkills:[],
    x:(body.left+body.right)/2,y:(body.top+body.bottom)/2,worldX:(body.left+body.right)/2,
    worldY:(body.top+body.bottom)/2,body};
}
function select(id, targets, player=origin) {
  field.mobs = targets;
  const count = combat.impactTargets(combat.prepared.get(id),player);
  return combat.targets.slice(0,count);
}
const spec = {mode:'locked',range:300,top:-28,bottom:-28,speed:800,limit:1};
const start = {worldX:0,worldY:0};
const rays = [];
for (const id of [ARROW,RAY]) for (const facing of [1,-1]) {
  for (const [l,r,t,b,expected] of [[48,50,-30,-26,false],[49,51,-30,-26,true],[51,53,-42,-40,false],
    [51,53,-41,-39,true],[151,160,-55,-48,true],[299,301,-29,-27,true],[300,302,-29,-27,false]]) {
    const direction = facing===1 ? 'right' : 'left';
    const body = box(...(facing===1?[l,r]:[-r,-l]),t,b);
    const target = mob(1,body), player = {...origin,facing};
    const [chosen] = select(id,[target],player);
    const strip = rayContact(0,-28,direction,300,[body]);
    assert.equal(!!strip,expected);
    assert.equal(!!chosen,expected);
    const open = combat.reserveShot(combat.prepared.get(id),chosen,player);
    const lock = lockProjectile(spec,start,direction,chosen,[target]);
    const shot = launchProjectile(spec,String(id),1,direction,start,lock,[target]);
    const moved = {...target,worldX:target.worldX+40};
    const replacement = {...target,spawnedAt:1};
    const timeMs = tick(shot.flight.length*1000/spec.speed);
    const predicted062FlightMs = Math.trunc(shot.flight.length*flight);
    const done = advanceProjectile(shot,timeMs,[moved]);
    assert.equal(done.impacts.length,Number(expected));
    assert.equal(advanceProjectile(shot,timeMs,[replacement]).impacts.length,0);
    rays.push({id,direction,box:[body.left,body.right,t,b],strip:strip?.distance ?? null,
      openEnd:[open.endX,open.endY],openFlightMs:open.duration,
      mscEnd:[shot.flight.trace.end.x,shot.flight.trace.end.y],mscFlightStepMs:timeMs,
      mscImpacts:done.impacts.length,predicted062FlightMs,
      predicted062EndStepMs:tick(timing[id].releaseMs+predicted062FlightMs)});
    open.active=false;
  }
}
const overlapBound = projectileLifetimeBound(spec,20);
const slowBound = projectileLifetimeBound({...spec,speed:1000/flight},20);
assert.equal(overlapBound,340);
assert.equal(slowBound,400);
assert.ok(timing[ARROW].bodyMs-timing[ARROW].releaseMs > overlapBound);
assert.ok(timing[ARROW].bodyMs-timing[ARROW].releaseMs < slowBound);
// A new cast can settle before the original shot. This is a timing prediction,
// not a run of WT's attack transaction with a playable Bishop.
const farRay = rays.find(row=>row.id===RAY && row.direction==='right' && row.box[0]===299);
const delayedArrow = {target:farRay.box, castEndMs:timing[RAY].bodyMs,
  nextHealFirstStepMs:timing[RAY].bodyMs+timing[HEAL].firstStepAtOrAfterMs,
  arrowEndMs:timing[RAY].releaseMs+farRay.predicted062FlightMs, arrowStepMs:farRay.predicted062EndStepMs};
assert.deepEqual([delayedArrow.castEndMs,delayedArrow.nextHealFirstStepMs,
  delayedArrow.arrowEndMs,delayedArrow.arrowStepMs],[800,820,823,840]);
const testMob = mob(1,box(249,251));
const lock = lockProjectile(spec,start,'right',testMob,[testMob]);
const shot = launchProjectile(spec,String(RAY),1,'right',start,lock,[testMob]);
// At a zero world origin the narrow Y band has midpoint -27.5, truncated to -27.
const movedX = worldX=>advanceProjectile(shot,125,[{...testMob,worldX}]).next.worldX;
const drift = {aim:lock.aim.point,at125Ms:movedX(250),at125MsWith40pxTranslation:movedX(290)};
assert.deepEqual(drift,{aim:{x:250,y:-27},at125Ms:149,at125MsWith40pxTranslation:189});

const heal = asSkill(HEAL);
const eligibility = mobs.map(row=>{
  const target = mob(row.id,box(10,20),row);
  return {id:row.id,name:row.name,undead:row.undead,holy:row.H,encounter:row.encounter,
    heal:combat.eligible(target,heal),arrow:combat.eligible(target,asSkill(ARROW)),
    openHolyOn100:elementalDamage(100,row,'h'),openHealElementOn100:elementalDamage(100,row,heal.properties.elemAttr)};
});
const bosses = eligibility.filter(v=>v.encounter);
assert.deepEqual(bosses.filter(v=>v.heal).map(v=>v.id),['8500000']);
const cases = ['6090003','5100004','8140600'];
const travel = cases.map(id=>eligibility.find(v=>v.id===id));
assert.deepEqual(travel.map(v=>v.heal),[true,false,true]);
const monsters = Array.from({length:7},(_,i)=>mob(i+1,box(10*i,10*i+4),{undead:1}));
const healTargetCount = select(HEAL,monsters).length;
assert.equal(healTargetCount,6);
const healRect = info(HEAL);
const predictedHeal = Object.fromEntries(['lt','rb'].map(k=>[k,
  Object.fromEntries(Object.entries(healRect[k]).map(([axis,v])=>[axis, Math.trunc(v*scale)]))]));
const limits = [
  [LIGHT,box(-171,-170)], [LIGHT,box(169,171)], [LIGHT,box(170,172)],
  [LIGHT,box(0,1,50,52)], [LIGHT,box(0,1,-51,-49)],
  [HEAL,box(299,301)], [HEAL,box(300,301)], [HEAL,box(0,1,-201,-200)],
  [HEAL,box(179,181)], [HEAL,box(180,181)], [HEAL,box(-181,-180)], [HEAL,box(-180,-179)],
  [HEAL,box(0,1,119,120)], [HEAL,box(0,1,120,121)], [HEAL,box(0,1,-121,-120)], [HEAL,box(0,1,-120,-119)],
].map(([id,body])=>{
  const row = info(id);
  const m = {...mob(1,body,{undead:1}),templateId:7130010};
  const rect = {left:row.lt.x,right:row.rb.x,top:row.lt.y,bottom:row.rb.y};
  const bb = area=>lockTargets({id:String(id),rect:area,maxTargets:6,originX:0,originY:0},[m]).length;
  return {id,body,open:select(id,[m]).length,bb:bb(rect),...(id===HEAL && {
    candidateBB:bb({left:predictedHeal.lt.x,top:predictedHeal.lt.y,
      right:predictedHeal.rb.x,bottom:predictedHeal.rb.y})})};
});
for (const key of ['open','bb']) assert.deepEqual(limits.map(v=>v[key]),[0,1,0,0,1,1,0,0,1,1,1,1,1,1,1,1]);
assert.deepEqual(limits.slice(-8).map(v=>v.candidateBB),[1,0,0,1,1,0,0,1]);
const amounts=[];
field.hooks.onRecovery=amount=>amounts.push(amount);
field.mobs=[];
combat.heal(info(HEAL));
combat.heal(info(HEAL));
assert.deepEqual(amounts,[900]);
field.store.profile.hp=100;
field.hooks.authoritativePartyHealing=true;
combat.heal(info(HEAL));
assert.equal(field.store.profile.hp,100);

function party(count,fullLast=false) {
  const members = Array.from({length:6},(_,i)=>i+1);
  const field = {characters:new Map()};
  for (const id of [...members,99]) {
    const profile = {maxHP:1000,hp:fullLast && id===count ? 1000 : id>count+2 && id!==99 ? 0 : 100,
      social:{party:id===99 ? null : {id:1,leaderId:1,members}}};
    const x=id===count+1 ? 300 : id===count+2 ? -301 : id===count && id!==1 ? -300 : 0;
    field.characters.set(id,{id,state:'active',field,skills:{effects:{}},skillField:{},profile,simulation:{x,y:0,facing:1}});
  }
  const world={actors:field.characters}, actor=world.actors.get(1);
  const targets=partySkillTargets(world,actor,heal,info(HEAL));
  const drafts=new Map([...world.actors].map(([id,a])=>[id,structuredClone(a.profile)]));
  const changes=applyPartySkill(world,actor,{skill:heal,info:info(HEAL),targets},drafts);
  assert.equal(changes.length,count);
  return {count,changes,openMonsterSlots:healTargetCount,inferred062NonnegativeSlots:Math.max(0,6-count)};
}
const healing = [1,2,3,4,5,6].map(count=>party(count));
assert.deepEqual(healing.map(v=>v.changes[0].hp),[900,900,900,750,600,500]);
const fullFourthMember = party(4,true);
assert.deepEqual(fullFourthMember.changes.map(change=>change.hp),[750,750,750,0]);

const dragon=skills[DRAGON];
const attack=dragon.clips['summon/attack1'].metadata.info;
const summonSkill={id:DRAGON,properties:{summon:{attack1:{info:{...attack,range:rectangle(attack.range)}}}}};
const sequences=new Map(Object.entries(dragon.clips).filter(([name])=>name.startsWith('summon/'))
  .map(([name,clip])=>[name,{name,descriptor:{durationMs:clip.totalMs}}]));
const record=createSummon(summonSkill,info(DRAGON),sequences);
assert.equal(record.movement,'follow');
assert.equal(summonMovement(2311006),'circle');
assert.deepEqual([record.info.mobCount,record.attack.mobCount],[6,3]);
const left=mob(1,box(-31,-29)), right=mob(2,box(29,31));
const ties=[-20,0,20].map(x=>({casterX:x,chosenX:selectSummonTarget(record,[left,right],{x}).x}));
assert.deepEqual(ties.map(v=>v.chosenX),[30,-30,-30]);
combat.prepareExternal(summonSkill,info(DRAGON),30);
field.mobs=monsters.slice(1);
assert.ok(combat.prepareExternalContext(summonSkill,record.info,record));
const externalCount=combat.selectExternal(summonSkill,record.info);
assert.equal(externalCount,3);
const history=[], impacts=[];
let now=0;
const system={
  scene:{simulation:{...origin}}, level:()=>30, recompute(){}, startBuff(){},
  effects:{remove(){},releaseOwner(){}},
  resources:{stop(){},playSequence(s){history.push([now,s.name]);return {remaining:s.descriptor.durationMs};}},
  hooks:{gameplay:()=>({worldSkills:()=>({mobs:[right]}),externalSkillImpact(){impacts.push(now);}})},
};
const owner=new SkillSummons(system);
owner.add(record);
owner.cast(record);
for (now=20;now<=4200;now+=20) {
  record.slot.remaining-=20;
  owner.step(20);
}
assert.equal(impacts.length,2);
owner.step(record.remainingMs);
assert.equal(owner.active(DRAGON),false);
assert.ok(!history.some(([,action])=>action==='summon/die'));
const follower=createSummon(summonSkill,info(DRAGON),sequences);
owner.move(follower,100);
owner.idle(follower);
const movement={x:follower.x,y:follower.y,action:follower.action};

const durations=Object.fromEntries([...sequences].map(([k,v])=>[k.split('/')[1],v.descriptor.durationMs]));
const segments=[{id:1,x1:-500,x2:500,y1:0,y2:0,layer:1,platform:1}];
const player={worldX:64,worldY:0,footholdId:1,layer:1,platform:1,facing:'right'};
const toggle={id:String(DRAGON),serial:1};
const input={toggle,spec:{...attack,durations,priority:0},player,segments,receivers:[left,right]};
const starts=[], strikes=[];
let entity;
for (let ms=0;ms<=7100;ms+=20) {
  const step=stepSummon(entity,input);
  entity=step.entity;
  if (entity.action==='attack1' && !entity.elapsedMs) starts.push(ms);
  if (step.strike) strikes.push({ms,facing:entity.facing,round:step.strike.round});
  if (ms===4000) {
    const canceled=stepSummon(entity,{...input,toggle:null});
    assert.ok(!canceled.strike && canceled.entity.action==='die');
    const replaced=stepSummon(entity,{...input,receivers:[left,{...right,spawnedAt:5}]});
    assert.ok(!replaced.strike);
  }
}
assert.deepEqual(starts,[3020,6040]);
assert.deepEqual(strikes.map(v=>v.ms),[4020,7040]);
const exit=stepSummon(entity,{...input,toggle:null}).entity;
let exitAge=0, dying=exit;
while (dying && exitAge<2000) {
  dying=stepSummon(dying,{...input,toggle:null}).entity;
  exitAge+=20;
}
assert.equal(exitAge,900);

// Single-command fixture like WT's MG7 test. No production bindings, flight or scene.
// The accepted toggle is owned by the player, the entity by the map.
function probeManualSummon() {
  const {id} = toggle, action = dragon.actions[0], bodyMs = poses.get(action).duration;
  const clip = {frames:actions[action].map(f=>({durationMs:Math.abs(f.delay)}))};
  const binding = {north:id,east:null,leftBumper:null,rightBumper:null};
  const plan = {stamp:'bishop-probe',forms:{normal:{bindings:binding,actions:{[action]:clip}}},
    attacks:{[id]:{level:dragon.rank,summon:true}},effects:{[id]:{durationMs:bodyMs,tracks:[]}},
    specs:{[id]:{action,form:'normal',nodes:[0],extraReuseMs:0}}};
  const press = {plan,button:'north',locomotion:'stand',facing:'right'};
  const wt = createBodyActionState(1);
  applyAdmission(wt,travelAdmit(wt,press),plan);
  assert.deepEqual(wt.summon,toggle);
  assert.equal(travelAdmit(wt,{...press,repeat:true}).accepted,false);
  const command = {kind:'summon',skillId:id,definition:{id,action,body:{durationMs:bodyMs},
    level:{mobCount:attack.mobCount},area:attack.range,nodes:[{atMs:0,operation:'summon'}],summon:input.spec}};
  const movement = {...player,mode:'stand',grounded:true,simulationTimeMs:0,contact:{footholdId:1}};
  const field = {mapId:'200090010',footholdCollisionPlan:{segments}};
  let bb = admitCommand(initialSkills(),command,movement,{field,canCast:true});
  assert.deepEqual(bb.summon,toggle);
  assert.equal(canRepeatCommand(command),false);
  // Use the real BB summon/target pipeline. Keep the targets alive and damage deterministic.
  const definitions = {[id]:command.definition}, bbStrikes = [];
  const combat = ()=>({receivers:input.receivers,evaluate:()=>3000});
  const settle = (skills,request)=>{
    assert.equal(request.id,id);
    assert.equal(request.targets.length,1);
    assert.deepEqual(request.targets[0].damage,[3000]);
    bbStrikes.push(request.atMs);
    return skills;
  };
  const stepBB = (state,ms)=>advanceBossAreas(state,definitions,[],combat,1,ms,settle,field,movement);
  bb = stepBB(bb,0);
  let active = stepSummon(null,{...input,toggle:wt.summon}).entity;
  const samples = [], requests = [];
  let lastStrikeMs = 0;
  for (let ms=20; ms<=180000; ms+=20) {
    advanceBodyAction(wt,{deltaMs:20});
    bb = stepSkills(bb,movement,1,20,requests);
    bb = stepBB(bb,ms);
    const next = stepSummon(active,{...input,toggle:wt.summon});
    active = next.entity;
    if (next.strike) lastStrikeMs = ms;
    if ([600,720,159980,160000,160020,180000].includes(ms)) {
      assert.deepEqual(wt.summon,toggle);
      assert.deepEqual(bb.summon,toggle);
      assert.equal(active.serial,toggle.serial);
      samples.push({ms,wt:wt.summon.serial,bb:bb.summon.serial,action:active.action,round:active.round});
    }
  }
  assert.ok(lastStrikeMs>dragon.last.time*1000);
  assert.equal(bbStrikes.length,59);
  assert.equal(bbStrikes.at(-1),lastStrikeMs);
  assert.equal(requests.length,0);
  const arrivalWT = prepareBodyArrival(wt,createBodyActionState(2));
  const arrivalBB = initialSkills(null,bb);
  for (const arrival of [arrivalWT,arrivalBB]) {
    assert.deepEqual(arrival.summon,toggle);
    assert.ok(!arrival.companion && !arrival.activeCast);
  }
  const off = travelAdmit(arrivalWT,press);
  assert.equal(off.kind,'dismiss');
  assert.equal(skillOperation(command,arrivalBB.summon),'dismiss');
  applyAdmission(arrivalWT,off,plan);
  assert.equal(arrivalWT.summon,null);
  assert.deepEqual(wt.summon,toggle);
  const dying = stepSummon(active,{...input,toggle:arrivalWT.summon});
  assert.ok(!dying.strike && dying.entity.action==='die');
  applyAdmission(arrivalWT,travelAdmit(arrivalWT,press),plan);
  const renewed = stepSummon(dying.entity,{...input,toggle:arrivalWT.summon}).entity;
  assert.deepEqual([renewed.action,renewed.round,renewed.serial],['summoned',0,2]);
  // The generic repeat helper knows only buttons. Both hosts reset on a binding change.
  const held = repeatAttack('leftBumper',['north'],['leftBumper','north'],key=>key==='leftBumper');
  const dispelled = dispelPlayer(arrivalBB,{[id]:command.definition});
  assert.equal(held,'leftBumper');
  assert.equal(dispelled.summon,null);
  assert.equal(mageRule(id).role,'bishop');
  return {samples,lastStrikeMs,bbRounds:bbStrikes.length,bbLastStrikeMs:bbStrikes.at(-1),
    departureSerial:wt.summon.serial,afterCancel:dying.entity.action,
    renewedSerial:renewed.serial,heldWithoutReset:held,bbDispelClearsSummon:!dispelled.summon};
}
const manualSummon = probeManualSummon();

const state={...player,grounded:true,mode:'stand',contact:{footholdId:1}};
const arena={footholdCollisionPlan:{segments}};
const teleport=(at,readyAt=0,mapEnvironment={})=>resolveTeleport(state,{right:true},info(2301001).range,
  {...arena,mapEnvironment},readyAt,at);
const travelCases=[teleport(0),teleport(599,600),teleport(600,600),teleport(600,0,{swim:true}),teleport(600,0,{fieldLimit:2})]
  .map(r=>r.reason ?? [r.movement.worldX,r.readyAt]);
assert.deepEqual(travelCases,[[214,600],'reuse',[214,1200],'field-limit','field-limit']);
const missingPianus=[HEAL,ARROW,LIGHT,DRAGON,RAY].filter(id=>{
  try { isMagicSource(String(id)); return false; }
  catch(e) { assert.match(e.message,/Missing Boss Battle damage source/); return true; }
});
assert.deepEqual(missingPianus,[]);
// 062 hypothesis only. A 50 ms offset separates targets, not lines on a single target.
const offsets = (base,count)=>Array.from({length:count},(_,i)=>base+50*i);
const predicted062 = {inferred062,predictedHeal,slowBound,delayedArrow,deadlinesFromActionMs:{
  light:offsets(timing[LIGHT].releaseMs,6),soloHeal:offsets(timing[HEAL].releaseMs,5),
  dragon:offsets(attack.attackAfter,attack.mobCount)}};
process.stdout.write(JSON.stringify({timing,predicted062,overlapBound,drift,rays,limits,
  heal:{offlineRecovery:amounts,party:healing,fullFourthMember,travel,bosses},
  dragon:{ties,externalCount,manualSummon,openMS:{posesThrough4200:history.filter(([ms])=>ms<=4200),impacts,movement},
    mscStationary:{starts,strikes,exitAge}},travelCases,missingPianus}));
