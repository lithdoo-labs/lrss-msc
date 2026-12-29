// Headless comparison only. Use the pinned modules in place, no graphics or live field.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {buildCanonicalAdventureAvatarContent} from '../../../../projects/world-travel/scripts/pwa/read-adventure-fsdb.mjs';
import {buildPlayerAvatarSubtree} from '../../../../src/presentation/components/ms-field/src/avatar-field-projection.mjs';
import {bindTravelSkills} from '../../../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs';
import {bindBossSkills} from '../../../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';
import {createMapInput} from '../../../../projects/boss-battle/systems/boss-map/map-input.mjs';
import {canRepeatCommand} from '../../../../src/simulation/skills/cast-admission.mjs';
import {castTimeline} from '../../../../src/simulation/skills/cast-effects.mjs';
import {rayContact} from '../../../../src/simulation/skills/ray.mjs';
import {resolveAttackTermination} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs';
import {isMagicSource} from '../../../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';
import {lockTargets,resolveTargets} from '../../../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';

const [openms, root] = process.argv.slice(2);
const data = JSON.parse(readFileSync(0, 'utf8'));
const {keys} = JSON.parse(readFileSync(resolve(root,'avatar.json'), 'utf8'));
const {plan, feedbackPlans} = await buildCanonicalAdventureAvatarContent({
  gameRoot:root, parts:keys, additionalActions:Object.keys(data.body), includeContactFeedback:true,
});
const avatar = buildPlayerAvatarSubtree({nodeKey:'player:preview'}, plan, feedbackPlans);
const clips = {};
for (const [action, rows] of Object.entries(data.body)) {
  const clip = avatar.children.find(c=>c.attrs.name === action)?.data.clip;
  const raw = rows.map(r=>r.delay === undefined ? null : Math.abs(r.delay));
  const built = clip?.frames.map(f=>f.durationMs) ?? null;
  clips[action] = {raw, built, matches: JSON.stringify(raw) === JSON.stringify(built)};
}

const disabled = 'data:text/javascript,' + encodeURIComponent(`
  class Disabled {constructor(){throw new Error("Graphics unavailable during reference tests")}}
  export { Disabled as Container, Disabled as Sprite, Disabled as Texture, Disabled as Text,
    Disabled as Graphics, Disabled as ImageSource, Disabled as Rectangle, Disabled as Assets,
    Disabled as Application, Disabled as BitmapText, Disabled as RenderTexture, Disabled as Matrix,
    Disabled as ColorMatrixFilter, Disabled as Point, Disabled as Mesh, Disabled as TilingSprite };`);
registerHooks({resolve(name,ctx,next){
  return name==='pixi.js'?{url:disabled,shortCircuit:true}:next(name,ctx);
}});
const source = p => import(pathToFileURL(resolve(openms,'client/src',p+'.js')));

const {SkillRiding} = await source('skills/skill-riding');
const {SkillAttack} = await source('skills/skill-attack');
const {SkillBallistics} = await source('skills/skill-ballistics');
const {BALLISTIC_SKILLS, ballisticCharge, ballisticImpulse} = await source('skills/skill-ballistic-rules');
const {createSimulation} = await source('physics/simulation');
const {COMBAT_SKILLS} = await source('skills/skill-combat-rules');
const {skillLineCount} = await source('skills/skill-damage');
const {CombatPresentation} = await source('combat/combat-presentation');
const {applySkillStatus, createMobSkillStatus, hasMobStatus} = await source('combat/mob-skill-status');

// Probe the current binding contracts with minimal action stubs. No releases or actual skill plans.
function bindingProbe() {
  const all = [
    ['5201004','normal','fake'], ['5210000','normal','triplefire'], ['5201002','normal','dash'],
    ['5221007','armed','cannon'], ['5221008','armed','torpedo'],
  ];
  const revision = 'probe';
  const specs = Object.fromEntries(all.map(([id,form,action])=>[id,{form,action,nodes:[0]}]));
  const definitions = Object.fromEntries(all.map(([id,form,action])=>[id,{
    version:1,id,revision,form,action,nodes:[{atMs:0,operation:'attack'}],
  }]));
  function test(north) {
    const forms = {
      normal:{bindings:{east:'5221006',north:'5201002',leftBumper:'5201004',rightBumper:'5210000'},
        actions:{dash:{},fake:{},triplefire:{}}},
      armed:{enterSkill:'5221006',morphId:'probe-only',actions:{dash:{},cannon:{},torpedo:{}},
        bindings:{east:'cancel',north,leftBumper:'5221007',rightBumper:'5221008'}},
    };
    const binders = {
      travel:()=>bindTravelSkills({stamp:revision,presetId:'captain',forms,specs}),
      boss:()=>bindBossSkills({version:1,id:'captain',revision,definitions,forms},({form})=>forms[form]),
    };
    const result = {};
    for (const [name,bind] of Object.entries(binders)) {
      try {
        const bound = bind();
        result[name] = {
          enter:bound.command('normal','east').kind,cancel:bound.command('armed','east').kind,
          repeatsNorth:canRepeatCommand(bound.command('normal','north')),
          armedNorth:bound.command('armed','north').kind,
        };
      } catch (err) {
        if (north !== '5201002' || err.code !== 'INVALID_SKILL_BINDINGS') throw err;
        result[name] = err.code;
      }
      if (north === '5201002') assert.equal(result[name],'INVALID_SKILL_BINDINGS');
      else {
        assert.equal(result[name].repeatsNorth,false);
        if (north === 'inherit') assert.equal(result[name].armedNorth,'attack');
      }
    }
    return result;
  }
  const input = createMapInput();
  input.state(['north'],true);
  input.press({button:'north',action:'down'},true,true);
  input.state([],true);
  input.press({button:'north',action:'up'},true,true);
  const bossQuickTap = {held:input.held,presses:input.presses,northReleased:input.northReleased};
  assert.deepEqual(bossQuickTap,{held:[],presses:['north'],northReleased:true});
  const defaultNodes = Object.fromEntries(['fake','triplefire','cannon','torpedo'].map(name=>{
    const duration = clips[name].built.reduce((n,d)=>n+d,0);
    return [name,castTimeline(data.body[name],duration).atMs];
  }));
  return {armedNorthUnbound:test(null),sameGrenadeBothForms:test('5201002'),
    inheritedGrenade:test('inherit'),bossQuickTap,defaultNodes};
}

// Exercise existing product utilities with synthetic targets. No new runtime behavior is installed.
function productProbe() {
  const physicalPianus = [];
  for (const id of ['5201004','5210000','5201002','5221007','5221008']) {
    assert.equal(isMagicSource(id),false);
    physicalPianus.push(id);
  }
  const receiver = (i,x,y=-20) => {
    const box = {left:x,right:x+1,top:y,bottom:y+1};
    return {active:true,alive:true,key:String(i),spawnedAt:1,worldX:x,hitBoxes:[box,{...box}]};
  };
  const checks = {};
  for (const [id,offset] of [['5201004',0],['5221008',0],['5201002',200]]) {
    const {lt,rb,mobCount} = data.skills[id].max;
    const rect = {left:offset-rb[0],right:offset-lt[0],top:lt[1],bottom:rb[1]};
    const request = {id,originX:offset,originY:0,rect,lines:1,maxTargets:mobCount};
    const edges = [rect.left-1,rect.left,rect.right-1,rect.right];
    const picked = edges.map(x=>lockTargets(request,[receiver(1,x)]).length);
    assert.deepEqual(picked,[0,1,1,0]);
    const pool = Array.from({length:8},(_,i)=>receiver(i,rect.left+i+1));
    const locks = lockTargets(request,pool);
    assert.equal(locks.length,mobCount);
    const changed = pool.map(t=>({...t,spawnedAt:t.spawnedAt+1}));
    assert.equal(resolveTargets(request,changed,()=>1,locks).length,0);
    checks[id] = {originX:offset,rect,onePixelProbeX:edges,picked,
      fromEightDoubleBoxTargets:locks.length,afterAllReplaced:0};
  }
  const rays = [0,50,65].map(start=>{
    const distances = [0,1,49,50,64,65,349,350];
    const matches = distances.map(x=>Boolean(rayContact(0,-28,'right',350,receiver(0,x,-28).hitBoxes,start)));
    return {start,distances,matches};
  });
  const wt = [0,1,2].map(skillHitCount=>{
    const state = {cast:{castSerial:1,targetSummaries:[{targetInstanceId:1,amount:100,eventId:'fixture'}]}};
    const map = {revision:0,mobs:[{instanceId:1,life:'alive',skillHitCount}]};
    const {settlements:[{countBefore,countAfter,lethal}]} = resolveAttackTermination(state,map);
    return {countBefore,countAfter,lethal};
  });
  return {physicalPianus,existingBossLocks:checks,mscRayStudy:rays,travelSingleSummary:wt};
}

function riding() {
  const key = {id:5221006}, state = {cooldown:0};
  const actor = {container:{renderable:true}}, map = {fieldLimit:0};
  const simulation = {state:'ground',worldMovement:{form:null}};
  const riding = new SkillRiding({
    scene:{actor,simulation,manifest:{physics:{map}}}, states:new Map([[key.id, state]]),
    store:{profile:{level:120}}, startBuff(){}, recompute(){}, effects:{remove(){}}, level:()=>10,
  });
  riding.records.set(1932000,{actor,animation:{container:{}},descriptor:{templateId:4}});
  const snapshot = () => ({active:riding.current !== null,hp:riding.shipHP,
    cooldownMs:state.cooldown,remainingMs:riding.current?.remainingMs ?? null});
  const check = (mode,limit=0) => {
    simulation.state = mode;
    map.fieldLimit = limit;
    return riding.admissionError(key);
  };
  const info = data.skills[key.id].max;
  const toggle = () => { riding.cast(key,info,10); return snapshot(); };
  const gate = {air:check('air'), swim:check('swim'), restricted:check('ground',512), ground:check('ground')};
  const initial = toggle();
  riding.damage(1);
  const manualOff = toggle(), manualOn = toggle();
  riding.damage(initial.hp);
  const broken = snapshot(), recovery = check('ground');
  state.cooldown = 0;
  toggle();
  riding.step(initial.remainingMs);
  const expired = snapshot();
  assert.ok(initial.active && !manualOff.active && manualOn.active && !broken.active && !expired.active);
  return {profileLevel:120,gate,initial,manualOff,manualOn,broken,recovery,expired};
}

function attack(id) {
  const skill = {id}, spec = COMBAT_SKILLS.get(id), info = data.skills[id].max;
  const api = SkillAttack.prototype;
  const gate = active => api.transformationError.call({
    field:{hooks:{worldSkillActive:n=>active && n===5221006}}},skill);
  const rect = api.usesRectangle.call(api,{skill,info,spec,rectangle:{}});
  const shots = [];
  CombatPresentation.prototype.onProjectile.call({
    projectile(_shot,delay,y){shots.push([delay,y]);},
  }, {info,projectileId:2330000});
  return {spec,usesRectangle:rect,lines:skillLineCount(info),
    transformationError:{off:gate(false),on:gate(true)},projectileCallbackWith2330000:shots};
}

function stun(boss) {
  const info = {boss}, skill = {id:5201004,properties:{}};
  const mob = {template:{info},alive:true,hp:100,skillStatus:createMobSkillStatus(info)};
  const applied = applySkillStatus(mob,skill,data.skills[skill.id].max,{generator:{next:()=>99}});
  return {boss,applied,stunned:hasMobStatus(mob,'stun'),duration:mob.skillStatus.application.duration};
}

// Use the actual launch, 30 ms stepping and contact handler. No renderer or damage engine.
function flight(swim, held, facing, y=0) {
  const skill = {id:5201002}, {max:info,maxLevel:rank} = data.skills[skill.id];
  const world = {schemaVersion:1,map:{swim},globals:data.physics,ladders:[],
    footholds:[{id:1,x1:-1200,y1:0,x2:1200,y2:0,layer:1,group:1,prev:0,next:0}]};
  const origin = {x:0,y,facing};
  const impacts = [], events = [];
  const controller = new SkillBallistics({
    level:()=>rank,scene:{simulation:origin},store:{profile:{hp:1}},
    resources:{playSequence(name){events.push(name);return {};},stop(){}},
    hooks:{gameplay:()=>({externalSkillImpact(s,i,b){impacts.push({x:b.x,y:b.y});}})},
  });
  const ball = {active:false,simulation:createSimulation(world,origin)};
  controller.balls.push(ball);
  controller.prepared.set(skill.id,{skill,rank,info,spec:BALLISTIC_SKILLS.get(skill.id),ball:'ball',special:'special'});
  assert.equal(controller.admissionError(skill,info),null);
  controller.release(skill,info,rank,held);
  let elapsed = 0;
  while (ball.active && elapsed < 6000) {
    controller.step(30);
    elapsed += 30;
  }
  assert.deepEqual(events,['ball','special']);
  assert.equal(impacts.length,1);
  const {x,y:impactY} = impacts[0];
  return {swim,held,actorY:y,charge:ballisticCharge(held),impulse:ballisticImpulse(held),
    elapsed,x:+x.toFixed(3),y:+impactY.toFixed(3)};
}

const flights = [];
for (const swim of [0,1]) {
  for (const [held,actorY] of [[0,0],[30,0],[250,0],[500,0],[1000,0],[1500,0],[1000,-100]]) {
    const right = flight(swim,held,1,actorY), left = flight(swim,held,-1,actorY);
    assert.deepEqual({...left,x:-left.x},right);
    flights.push(right);
  }
}
const attacks = Object.fromEntries([5001003,5201004,5210000,5221007,5221008].map(id=>[id,attack(id)]));
const statuses = [stun(false),stun(true)];
assert.deepEqual(statuses.map(s=>s.applied),[true,false]);
console.log(JSON.stringify({mscTestMannequin:clips,currentBindings:bindingProbe(),currentProducts:productProbe(),
  openms:{riding:riding(),attacks,statuses,
  flatFloor:{stepMs:30,contactCountPerRun:1,leftRightMirrored:true,flights}}}));
