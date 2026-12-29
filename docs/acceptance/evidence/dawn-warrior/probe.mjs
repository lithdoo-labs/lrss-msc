// Read-only comparisons. Stub graphics, damage rolls and field outputs, and run the pinned methods.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {PlayerSkillRegistry} from '../../../../src/simulation/skills/skill-registry.mjs';
import {canRepeatCommand} from '../../../../src/simulation/skills/cast-admission.mjs';
import {rayContact} from '../../../../src/simulation/skills/ray.mjs';
import {attackNumberJitter} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-random.mjs';
import {lockTargets,resolveTargets} from '../../../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';
import {isMagicSource} from '../../../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';

const data = JSON.parse(readFileSync(0,'utf8'));
const noPixi = 'data:text/javascript,' + encodeURIComponent(
  'class Blocked {constructor(){throw Error("unexpected graphics")}} export {' +
  'Container Sprite Texture Text Graphics ImageSource Rectangle Assets Application BitmapText RenderTexture Matrix ColorMatrixFilter Point Mesh TilingSprite'
    .split(' ').map(k=>'Blocked as '+k).join(',') + '};');
registerHooks({resolve(name,context,next) {
  return name==='pixi.js' ? {url:noPixi,shortCircuit:true} : next(name,context);
}});
const moduleAt = path => import(pathToFileURL(resolve(process.argv[2],'client/src/skills',path+'.js')));
const {SkillAttack} = await moduleAt('skill-attack');
const {SkillSystem} = await moduleAt('skill-system');
const {SkillStateController} = await moduleAt('skill-state-controller');
const {SkillComboPresentation} = await moduleAt('skill-combo-presentation');
const {TemporaryStats,temporaryState} = await moduleAt('temporary-stats');
const {COMBAT_SKILLS,classifyCombatSkill} = await moduleAt('skill-combat-rules');
const {attackRectangle} = await moduleAt('skill-rectangle');
const {statusFamily,applySkillStatus,createMobSkillStatus,stepMobSkillStatus,hasMobStatus} =
  await moduleAt('../combat/mob-skill-status');
const create = (Type,props)=>Object.assign(Object.create(Type.prototype),props);
const base = 11111001, advanced = 11110005, panic = 11111002, driver = 11111006, blade = 11101004;
const brandish = 11111004, shout = 1111008;
const skill = id => ({id,actions:Object.values(data.skills[id].action??{}),properties:{},classification:{hooks:[]}});
function level(id) {
  const obj = {...data.skills[id].level};
  for (const k of ['lt','rb']) if (obj[k]) obj[k]={x:obj[k][0],y:obj[k][1]};
  return obj;
}
function buff() {
  const state = temporaryState('skill',base);
  const effects = new TemporaryStats();
  const system = create(SkillSystem,{
    effects,states:new Map([[base,state]]), catalog:{[base]:skill(base)},store:{profile:{skills:{}}},
    hooks:{startAction(name){assert.equal(name,'alert4');}}, recompute(){effects.recompute();},
  });
  const controller = system.stateController = create(SkillStateController,{system,syncVitals(){}});
  controller.cast(skill(base),level(base),20);
  assert.equal(effects.derived.combo,1);
  assert.equal(state.remaining,200000);
  system.advanceTimers(12345);
  return {system,controller,read:()=>effects.derived.combo,ms:()=>state.remaining};
}

async function orbit() {
  const {system,controller,read,ms} = buff();
  const requested = [];
  const ids = [1111002,1120003];
  system.scene = {actor:{container:{zIndex:3}}, presentation:{x:0,y:0},overlays:{addChild(){}}};
  system.level = id => data.skills[id]?.rank??0;
  // OpenMS asks for the adventurer records even on 11111001. Check pixel equivalence in verify.py.
  for (const id of ids) system.catalog[id] = {id, properties:{state:Array.from({length:6},(_,i)=>
    i ? {z0:300,z1:100} : {})}};
  system.resources = {acquireSequence(entry){
    requested.push(entry.id);
    const play = entry.properties.state.map((_,i)=>({delay:i ? 300 : 120,index:i}));
    return {owner:{manifest:{entities:[{actions:{play}}]}}};
  }};
  system.hooks.createAnimation = e => ({container:{scale:{set(k){this.k=k;}}},frame:e.actions.play[0].index,
    setAction(){},seek(){},setPosition(x,y){this.xy=[x,y];}});
  system.derived = ()=>system.effects.derived;
  const view = new SkillComboPresentation(system);
  await view.prepare([skill(base)]);
  const steps = [];
  function sample(n,delta) {
    assert.ok(controller.setValue(base,'combo',n+1));
    view.present(delta);
    const slots = view.slots.filter(s=>s.animation.container.visible).map(s=>[
      s.advanced?'A':'B',s.number,s.animation.frame,...s.animation.xy,s.animation.container.scale.k,
      Number(s.animation.container.alpha.toFixed(3)),s.fade]);
    steps.push({n,delta,slots});
  }
  for (const n of [0,1,2,5,6,9,10]) sample(n,0);
  sample(10,150); sample(10,350); sample(0,0); sample(0,200); sample(0,300);
  assert.deepEqual(requested,ids);
  assert.deepEqual(steps[4].slots.map(row=>row[1]),[2,3,4,5,0,6]);
  assert.equal(steps[6].slots.length,6);
  assert.equal(steps.at(-1).slots.length,0);
  system.advanceTimers(ms()-1);
  const last = [ms(),read()];
  system.advanceTimers(1);
  assert.deepEqual([last,ms(),read()],[[1,1],0,0]);
  return {requested,steps,last,expired:[ms(),read()]};
}

function run(id, xs, {n=0, die=false, miss=false, roll=30, passive=true, invincible=false}={}) {
  const {controller,read,ms,system} = buff();
  if (id===shout) controller.cancelFamily('combo');
  else controller.setValue(base,'combo',n+1);
  const rolls=[], calls=[], changes=[], visuals=[], positives=[];
  const origin = {x:0,y:100,facing:1};
  const mobs = xs.map(x=>({alive:true,active:true,hp:9999,deaths:0,x,y:82,selectedSkills:[],
    body:{active:true,left:x-6,right:x+6,top:62,bottom:82},skillStatus:{projected:{}},template:{info:{level:1,invincible}}}));
  if (id===shout) for (const mob of mobs) mob.skillStatus=createMobSkillStatus(mob.template.info);
  let clock=0;
  const hooks = {
    skillLevel:key=>key===advanced && !passive ? 0 : data.skills[key]?.rank??0,
    skillInfo:level, derivedStats:()=>system.effects.derived,
    setSkillStateValue(key,field,value){changes.push([clock,key,field,value]);controller.setValue(key,field,value);},
    onSkillProjectile(s){visuals.push([s.startX,s.startY,s.endX,s.endY,s.duration]);},
  };
  const field = {combat:{weaponType:40,defaultAction:'swingT1'},store:{profile:{job:1111}},
    hooks,simulation:origin,mobs,damageGenerator:{beginTarget(){},next(){rolls.push(roll);return roll;}},
    damageTarget(m,amount,hit){calls.push([clock,m.x,hit.line,amount]);},
  };
  const a = new SkillAttack(field);
  const info=level(id), spec=COMBAT_SKILLS.get(id), current=skill(id);
  const rectangle=attackRectangle(info,{rectangle:{left:-100,right:-47,top:-95,bottom:2}});
  const record=a.active={skill:current,spec,rank:data.skills[id].rank,info,rectangle,
    projectile:!!spec.projectile,finalCandidates:[]};
  a.prepareDamageContext=()=>Object.assign(a.context,{rank:record.rank,temporary:hooks.derivedStats(),combo:read()});
  a.onHit=(_,m)=>positives.push([clock,m.x]);
  a.prepareVenomDamage=a.onPositiveHit=()=>{};
  a.damage.dot=()=>0;
  a.damage.generate=()=>miss?0:100;
  const before=read();
  assert.equal(a.comboStateError(current,hooks.derivedStats()),null);
  a.impact();
  const atImpact=read();
  if (die) for (const m of mobs) m.deaths++;
  for (clock=1;clock<=500;clock++) a.step(1);
  if (id!==shout) assert.equal(ms(),187655);
  return {id,xs,n,passive,miss,die,...(invincible && {invincible}),action:a.actionName(current,info,spec,field.combat),
    before,atImpact,after:read(),remaining:id===shout ? null : ms(),rolls,changes,visuals,calls,positives};
}

function shoutControl() {
  const attack=run(shout,[-210,-180,-140,-100,-30,30,100,140,180,210]);
  const miss=run(shout,[-30,30],{miss:true});
  assert.deepEqual([attack.before,attack.after,attack.calls.length,attack.action],[0,0,6,'alert3']);
  assert.deepEqual([attack.rolls.length,miss.rolls.length],[6,0]);
  assert.equal(statusFamily(shout),'stun');
  const cases = [[94,false],[95,false],[94,true]].map(([roll,boss])=>{
    const info={boss,level:1};
    const mob={template:{info},skillStatus:createMobSkillStatus(info),pendingAttack:{},state:'attack',alive:true};
    let draws=0;
    const applied = applySkillStatus(mob,skill(shout),level(shout),{generator:{next(){draws++;return roll;}}});
    const interrupted=mob.pendingAttack===null;
    stepMobSkillStatus(mob,9999);
    const at9999=hasMobStatus(mob,'stun');
    stepMobSkillStatus(mob,1);
    const at10000=hasMobStatus(mob,'stun');
    return {roll,boss,draws,applied,interrupted,at9999,at10000};
  });
  assert.deepEqual(cases.map(c=>[c.draws,c.applied,c.interrupted,c.at9999,c.at10000]),[
    [1,true,true,true,false],[1,false,false,false,false],[0,false,false,false,false]]);
  return {attack,miss,cases};
}

function openms() {
  const a = new SkillAttack({hooks:{},damageGenerator:{}});
  const modifiers = Array.from({length:11},(_,orbs)=>{
    const ctx={combo:orbs+1,temporary:{}};
    return {orbs,canPanic:!a.comboStateError(skill(panic),ctx),
      normal:a.damage.stateModifiers(100,skill(driver),ctx),panic:a.damage.stateModifiers(100,skill(panic),ctx)};
  });
  const results={
    eight:run(driver,[-210,-160,-90,-20,30,90,150,210,240],{roll:29}),
    miss:run(driver,[30,90],{miss:true}), empty:run(driver,[]),
    basic:run(driver,[30],{n:4,passive:false}),cap:run(driver,[30],{n:9,roll:29}),
    full:run(driver,[30],{n:10,roll:29}), brandish:run(brandish,[35,80,125]),
    slashFar:run(11001003,[130]),slashNear:run(11001003,[80,130]),
    panicHit:run(panic,[80],{n:8}), panicLost:run(panic,[],{n:8}), panicMiss:run(panic,[80],{n:8,miss:true}),
    blade:run(blade,[30,90,130,170,230,290,295]), bladeLost:run(blade,[130],{die:true}), bladeEmpty:run(blade,[]),
    invincible:run(driver,[30],{invincible:true}),
  };
  assert.deepEqual(results.eight.rolls,[29]);
  assert.deepEqual([results.eight.calls.length,results.eight.atImpact],[32,3]);
  assert.equal(results.brandish.calls.length,6);
  assert.equal(results.miss.after,2);
  assert.equal(results.empty.after,1);
  assert.deepEqual([results.invincible.after,results.invincible.rolls.length],[1,0]);
  assert.equal(results.basic.after,6);
  assert.equal(results.cap.after,11);
  assert.equal(results.full.after,11);
  for (const key of ['panicHit','panicLost','panicMiss']) assert.equal(results[key].after,1);
  assert.deepEqual([results.slashNear.calls.length,results.slashFar.calls.length],[2,0]);
  assert.deepEqual([results.blade.visuals.length,results.bladeLost.calls.length,results.bladeLost.after],[5,0,2]);
  return {modifiers, results, advanced:classifyCombatSkill(skill(advanced))};
}

function baseline() {
  const registry = new PlayerSkillRegistry();
  // A deliberately incomplete flat binding to demonstrate the pre-existing
  // reachability check. See controls.mjs for the proposed conditional bindings.
  const buttons = {leftBumper:'11001003',rightBumper:'11001002',east:String(driver),north:String(panic)};
  const ids = [...Object.values(buttons),String(blade),String(brandish),String(shout)];
  const attacks = ids.map(id=>{
    registry.register({version:1,id,revision:'test',action:'test',nodes:[{operation:'attack',atMs:1}]});
    return {id,revision:'test',form:'normal'};
  });
  function rejected(fn) {
    try { fn(); } catch (err) {return err.code??err.message;}
    throw Error('unexpectedly supported');
  }
  const staticBindings = rejected(()=>registry.bindSet({id:'test',version:1,revision:'test',attacks,
    forms:{normal:{bindings:buttons}}},{buttons:Object.keys(buttons),actionsByForm:{normal:['test']}}));
  assert.equal(staticBindings,'UNBOUND_SKILL');
  const request={id:String(driver),rect:{left:-250,top:-150,right:250,bottom:30},originX:0,originY:0,maxTargets:8,lines:4};
  const targets = Array.from({length:9},(_,i)=>{
    const x=i*50-200, box={left:x-5,top:-30,right:x+5,bottom:-5};
    return {key:'part'+i,worldX:x,worldY:0,spawnedAt:1,active:true,alive:true,hitBoxes:[box,box]};
  });
  const locked=lockTargets(request,targets);
  const totals=()=>resolveTargets(request,targets,()=>100,locked).map(r=>[r.key,r.damage.length]);
  const initial=totals();
  targets[4].spawnedAt=2;
  const lost=totals();
  assert.deepEqual([initial.length,lost.length],[8,7]);
  assert.ok(lost.every(r=>r[1]===4 && r[0]!=='part4' && r[0]!=='part8'));
  const pianusMagic=Object.fromEntries(ids.map(id=>[id,isMagicSource(id)]));
  assert.ok(ids.every(id=>pianusMagic[id]===false));
  const jitter=rejected(()=>attackNumberJitter('1:1',201));
  const bladeStrips = ['left','right'].map(facing=>{
    const sign = facing==='right' ? 1 : -1;
    return [[30,0],[65,0],[70,0],[130,0],[130,39],[130,40],[299,0],[305,0],[306,0]].map(([x,y])=>{
      const box = {left:sign*x-6,right:sign*x+6,top:-28+y-10,bottom:-28+y+10};
      const test = start=>rayContact(0,-28,facing,300,[box],start)?.distance??null;
      return {x,y,from0:test(0),from65:test(65)};
    });
  });
  assert.deepEqual(bladeStrips[0],bladeStrips[1]);
  assert.deepEqual(bladeStrips[0].map(row=>row.from0),[20,40,60,120,120,null,280,280,null]);
  assert.equal(bladeStrips[0][0].from65,null);
  const nakedPanicRepeats = canRepeatCommand({kind:'attack',skillId:String(panic)});
  assert.equal(nakedPanicRepeats,true);
  return {staticBindings,nakedPanicRepeats,jitter201:jitter,pianusMagic,initial,lost,bladeStrips};
}

console.log(JSON.stringify({openms:openms(),orbit:await orbit(),baseline:baseline(),shout:shoutControl()}));
