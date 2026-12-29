// Headless experiments with the pinned OpenMS methods. No game runtime is patched.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rayContact} from '../../../../src/simulation/skills/ray.mjs';
import {isMagicSource} from '../../../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';
import {attackNumberJitter} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-random.mjs';

const data=JSON.parse(readFileSync(0,'utf8'));
const skills={...data.references,...data.skills};
const pixi='Container Sprite Texture Text Graphics ImageSource Rectangle Assets Application BitmapText RenderTexture Matrix ColorMatrixFilter Point Mesh TilingSprite';
const stub='data:text/javascript,'+encodeURIComponent('class Blocked {constructor(){throw Error("unexpected graphics")}} export {'+
  pixi.split(' ').map(k=>'Blocked as '+k).join(',')+'};');
registerHooks({resolve(name,ctx,next){return name==='pixi.js'?{url:stub,shortCircuit:true}:next(name,ctx);}});
const mod=name=>import(pathToFileURL(resolve(process.argv[2],'client/src/skills',name+'.js')));
const {SkillAttack}=await mod('skill-attack');
const {SkillSystem}=await mod('skill-system');
const {SkillStateController}=await mod('skill-state-controller');
const {SkillCombatController}=await mod('skill-combat-controller');
const {TemporaryStats,temporaryState}=await mod('temporary-stats');
const {COMBAT_SKILLS}=await mod('skill-combat-rules');
const {SkillDamage,skillDamagePercent}=await mod('skill-damage');
const {projectileTargetDistance}=await mod('../combat/weapon-usage');
const {statusFamily,createMobSkillStatus,applySkillStatus,stepMobSkillStatus,hasMobStatus}=await mod('../combat/mob-skill-status');
const make=(Type,props)=>Object.assign(Object.create(Type.prototype),props);
const magnet=1221001,group=1001005,blow=1211002,advanced=1220010,blast=1221009;
const charges=[1211004,1211006,1211008,1221004];
const skill=id=>({id,actions:Object.values(skills[id].action??{}),properties:{},classification:{hooks:[]}});
const level=id=>skills[id]?.level;
const learned=id=>skills[id]?.rank??0;
function chargeStates() {
  const effects=new TemporaryStats();
  const actions=[];
  const system=make(SkillSystem,{effects,states:new Map(charges.map(id=>[id,temporaryState('skill',id)])),
    catalog:Object.fromEntries(charges.map(id=>[id,skill(id)])),store:{profile:{skills:{},equipment:[{slot:-11,id:1322052}]}},
    hooks:{startAction(name){actions.push(name);}},recompute(){effects.recompute();}});
  const ctl=system.stateController=make(SkillStateController,{system,eventVisuals:new Map(),syncVitals(){}});
  const equipment=[];
  for(const item of [1322052,1302059]) {
    system.store.profile.equipment[0].id=item;
    const permitted=charges.concat([1211003,1211005,1211007,1221003]).filter(id=>
      !ctl.admissionError(skill(id),level(id)));
    equipment.push({item,permitted});
  }
  assert.deepEqual(equipment.map(e=>e.permitted),[charges,[1211003,1211005,1211007,1221003]]);
  system.store.profile.equipment[0].id=1322052;
  const rows=[];
  for (const id of charges) {
    ctl.cast(skill(id),level(id),learned(id));
    assert.equal(effects.count,1);
    assert.equal(effects.derived.charge,id);
    const ms=system.states.get(id).remaining;
    assert.equal(ms,level(id).time*1000);
    system.advanceTimers(ms-1);
    assert.equal(effects.derived.charge,id);
    rows.push({id,ms,lastMs:system.states.get(id).remaining,action:actions.at(-1)});
  }
  system.advanceTimers(1);
  assert.ok(!effects.derived.charge);
  return {equipment,rows,expired:!effects.derived.charge};
}
function holding(ms,interruption) {
  const phases=[],accepted=[];
  let paid=0,casts=0;
  const field={simulation:{},blocksMovement:false,skillCombat:{prepared:new Map([[magnet,{action:'dash'}]])},
    skillAttackError(){return null;},beginSkillAttack(s,info,cb,age){accepted.push(age);}};
  const ignore={handles:()=>false,step(){}};
  const controller=make(SkillCombatController,{system:{hooks:{gameplay:()=>field},resources:{stop(){},stopSound(){},sound(){}},
    costs:{consume(){paid++;return false;},error(){return null;}},publishCast(){casts++;}},
    targets:ignore,ballistics:ignore,copyProjectile(){},playPhase(name){phases.push(name);}});
  controller.cast(skill(magnet),level(magnet),30);
  assert.equal(field.simulation.movementLocked,true);
  if(interruption==='ladder')field.simulation.state='ladder';
  if(interruption==='death')field.dead=true;
  controller.step(ms);
  assert.equal(paid,0);
  const held=!!controller.held;
  const released=controller.release(magnet);
  assert.equal(controller.release(magnet),false);
  assert.deepEqual([paid,casts,accepted.length],Array(3).fill(interruption?0:1));
  assert.equal(field.simulation.movementLocked,false);
  return {ms,interruption,held,released,accepted,paid,casts,phases};
}
function scene(id,xs,opts={}) {
  const facing=opts.facing??1;
  const origin={x:0,y:100,facing};
  const mobs=xs.map((d,i)=>{
    const x=d*facing;
    return {alive:true,active:true,x,y:82,previousX:x,previousY:82,delta:{x:0,y:0},selectedSkills:[],
      template:{info:{level:1,boss:i===opts.boss}},movement:i===opts.fixed?'stationary-special':'walk',
      pendingAttack:{},action:'stand',frame:0,actions:{stand:{frames:[{body:{left:-6,top:-20,right:6,bottom:0}}]}},
      body:{active:true,left:x-6,right:x+6,top:62,bottom:82},sweptBody:{active:false},
      foothold:{x1:-500,y1:82,x2:500,y2:82,tx:1,dx:1000,dy:0}};
  });
  const rolls=[],feedback=[],hits=[],cancel=[];
  const field={simulation:origin,mobs,combat:{weaponType:32,defaultAction:'swingO1'},store:{profile:{job:122}},
    hooks:{onMagnetResult(m,ok){feedback.push([mobs.indexOf(m),ok]);},
      skillLevel:key=>key===advanced?(opts.passive??10):learned(key),skillInfo:level,
      cancelSkillFamily(name){cancel.push(name);}},
    damageGenerator:{next(){const n=opts.rolls?.[rolls.length]??0;rolls.push(n);return n;}},
    damageTarget(){throw Error('Unexpected HP damage');}};
  const a=new SkillAttack(field);
  a.onHit=(_,m)=>hits.push(mobs.indexOf(m));
  const record=a.active={skill:skill(id),spec:COMBAT_SKILLS.get(id),info:level(id),rank:learned(id),
    rectangle:id===magnet?null:{left:-77,right:0,top:-61,bottom:-9},finalCandidates:[]};
  return {a,record,origin,mobs,rolls,feedback,hits,cancel};
}
function pull(facing,age) {
  const xs=[40,80,110,145,190,240,340,390,405,-90];
  const {a,mobs,rolls,feedback,hits}=scene(magnet,xs,{facing,rolls:[94,95,0,10,30,60],boss:3,fixed:4});
  a.chargeMs=age;
  a.impact();
  const positions=mobs.map(m=>m.x*facing);
  assert.deepEqual(feedback,[[1,true],[2,false],[3,false],[4,true],[5,true],[6,true]]);
  assert.deepEqual(rolls,[94,95,0,10,30]);
  assert.deepEqual(positions,[40,50,110,145,190,50,50,390,405,-90]);
  return {facing,age,xs,rolls,feedback,hits,positions,interrupted:mobs.map(m=>!m.pendingAttack)};
}
function boundaries() {
  const rows=[];
  for (const sign of [1,-1]) for (const [d,y] of [[30,0],[44,0],[45,0],[50,0],[59,0],[60,0],[85,25],[85,26],[140,42],[390,0],[405,0],[406,0],[-100,0]]) {
    const body={active:true,left:d*sign-6,right:d*sign+6,top:62+y,bottom:82+y};
    const reference=projectileTargetDistance(body,{x:0,y:100,facing:sign},400,65);
    const actual=rayContact(0,72,sign>0?'right':'left',400,[body],65)?.distance??Infinity;
    assert.equal(actual,reference);
    const start50=rayContact(0,72,sign>0?'right':'left',400,[body],50)?.distance??null;
    rows.push({sign,d,y,start50,openms65:Number.isFinite(actual)?actual:null});
  }
  return rows;
}
function selection() {
  const results=[];
  for(const id of [group,blow]) for(const xs of [[110],[50,110,155,156],[50,75,85,95,105,115,125]]) {
    const {a,record,origin}=scene(id,xs);
    const n=a.impactTargets(record,origin);
    results.push({id,xs,n});
  }
  const mode=[0,1,10].flatMap(passive=>[0,1].map(count=>{
    const {a,record,cancel}=scene(blow,[50],{passive});
    assert.ok(a.comboStateError(record.skill,{charge:0}));
    assert.equal(a.comboStateError(record.skill,{charge:1211004}),null);
    a.finishImpact(record,count);
    assert.equal(cancel.includes('charge'),passive===0);
    return {passive,count,cancelled:cancel.includes('charge')};
  }));
  assert.deepEqual(results.map(r=>r.n),[0,3,6,0,1,2]);
  return {results,mode};
}
function stun(roll,boss) {
  const info={boss,level:1};
  const mob={template:{info},skillStatus:createMobSkillStatus(info),pendingAttack:{},state:'attack',alive:true};
  let draws=0;
  assert.equal(statusFamily(blow),'stun');
  const applied=applySkillStatus(mob,skill(blow),level(blow),{generator:{next(){draws++;return roll;}}});
  stepMobSkillStatus(mob,3999);
  const before=hasMobStatus(mob,'stun');
  stepMobSkillStatus(mob,1);
  const after=hasMobStatus(mob,'stun');
  assert.deepEqual([applied,before,after],[!boss&&roll<90,!boss&&roll<90,false]);
  return {roll,boss,draws,applied,before,after};
}
function matchup() {
  const skillsDamage=make(SkillDamage,{hooks:{skillLevel:learned,skillInfo:level}});
  const rows=[];
  for(const [i,charge] of charges.entries()) for(const rating of [0,1,2,3]) {
    const elemAttr='FILH'[i]+rating;
    const factor=skillsDamage.element(skill(blast),100,createMobSkillStatus({elemAttr}).projected,{temporary:{charge},stats:{}});
    assert.ok(Math.abs(factor-level(charge).damage*[1,0,0.5,1.5][rating])<1e-6);
    rows.push({charge,elemAttr,factor:Math.round(factor*10)/10});
  }
  return {rows,basePercent:skillDamagePercent(skill(blow),level(blow))};
}
function baseline() {
  const damageIds=[group,1001004,blow,blast];
  const physical=damageIds.filter(id=>!isMagicSource(String(id)));
  assert.deepEqual(physical,damageIds);
  let ordinaryMax200=false;
  try {attackNumberJitter('1:1',201);} catch {ordinaryMax200=true;}
  assert.ok(ordinaryMax200);
  return {physical,ordinaryMax200};
}
console.log(JSON.stringify({
  states:chargeStates(),hold:[0,100,1000,2000,10000].map(n=>holding(n)).concat(holding(300,'ladder'),holding(300,'death')),
  pulls:[1,-1].flatMap(s=>[30,1000].map(n=>pull(s,n))),boundaries:boundaries(),selection:selection(),
  stun:[stun(89,false),stun(90,false),stun(0,true)],elements:matchup(),baseline:baseline()
},null,2));
