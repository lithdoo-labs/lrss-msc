// Headless comparison only. Use the pinned modules in place, no graphics or live field.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {buildCanonicalAdventureAvatarContent} from '../../../../projects/world-travel/scripts/pwa/read-adventure-fsdb.mjs';
import {buildPlayerAvatarSubtree} from '../../../../src/presentation/components/ms-field/src/avatar-field-projection.mjs';
import {castTimeline} from '../../../../src/simulation/skills/cast-effects.mjs';
import {rayDistance} from '../../../../src/simulation/skills/ray.mjs';

const [openms, root] = process.argv.slice(2);
const data = JSON.parse(readFileSync(0, 'utf8'));
const {keys} = JSON.parse(readFileSync(resolve(root,'avatar.json'), 'utf8'));
const {plan, feedbackPlans} = await buildCanonicalAdventureAvatarContent({
  gameRoot:root, parts:keys, additionalActions:Object.keys(data.body), includeContactFeedback:true,
});
const avatar = buildPlayerAvatarSubtree({nodeKey:'player:preview'}, plan, feedbackPlans);
const clips = {};
for (const [action, rows] of Object.entries(data.body)) {
  const clip = avatar.children.find(c=>c.attrs.name === action).data.clip;
  clips[action] = clip.frames.map(f=>f.durationMs);
  assert.deepEqual(clips[action],rows.map(r=>Math.abs(r.delay)));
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
const weapon = await source('combat/weapon-usage');
const {SkillAttack} = await source('skills/skill-attack');
const {SkillCombatController} = await source('skills/skill-combat-controller');
const {OfflineField} = await source('combat/offline-field');
const claw = data.equipment['1472031'];
const weaponId = Number(claw.id);
const attacks = {};
for (const [name,{lt,rb}] of Object.entries(data.afterimageLeft)) {
  attacks[name] = {rectangle:{left:lt[0],top:lt[1],right:rb[0],bottom:rb[1]}};
}
const combat = {weaponId, weaponType:weapon.weaponType(weaponId), equipment:claw, attacks, defaultAction:'stabO1'};
assert.equal(combat.weaponType,47);
const actions = new Map(Object.entries(data.body).map(([name,rows])=>[name,{
  frames:rows.map(r=>({delay:Math.abs(r.delay),preAction:r.delay<0,alias:!!r.action})),
  duration:clips[name].reduce((a,b)=>a+b,0),
}]));
const timing = [];
const tick = value=>Math.ceil(value / 20)*20;
for (const speed of [3,4,5,6]) {
  for (const [name,action] of actions) {
    if (name === 'darksight' || name === 'alert') continue;
    const durations = action.frames.map(f=>Math.trunc(f.delay*(speed+10)/16));
    const lock = weapon.weaponActionDuration(action,speed);
    const release = weapon.weaponActionRelease(action,lock);
    const rows = data.body[name];
    const numerator = action.frames.some(f=>f.alias)
      ? rows.reduce((sum,f)=>sum+Math.max(0,-f.delay),0) : action.duration - rows.at(-1).delay;
    assert.equal(lock,durations.reduce((a,b)=>a+b,0));
    assert.equal(release,Math.trunc(lock*numerator/action.duration));
    // The CSV preserves the original negative-delay-only comparison. The
    // live MSC timeline also handles all-positive actions at the last frame.
    const signedOnly = rows.reduce((sum,f)=>sum+Math.max(0,-f.delay),0);
    assert.equal(castTimeline(rows,lock).atMs,release);
    timing.push({speed,action:name,framesMs:durations.join('/'),lockMs:lock,releaseMs:release,
      on20ms:tick(release),end20ms:tick(lock),mscSignedOnlyMs:Math.trunc(lock*signedOnly/action.duration)});
  }
}
const ranges = [0,...data.skills['4000001'].rangeByLevel].map((range,rank)=>{
  const result = weapon.projectileRange(47,412,{
    skillLevel(id){assert.equal(id,4000001); return rank;}, skillInfo(){return {range};},
  });
  assert.equal(result,200+rank*25);
  return result;
});
const ammo = 2070007;
const items = Object.fromEntries(Object.entries(data.stars).map(([id,info])=>[id,{info}]));
const entry = (id,count,slot)=>({id,count,slot});
const inventory = [entry(2070000,9,7),entry(2070007,3,3),entry(2070001,2,1)];
const ammoChoice = [1,3,6,10].map(q=>weapon.selectAmmunition({level:120,inventory},items,weaponId,q)?.id??null);
assert.deepEqual(ammoChoice,[2070001,2070007,2070000,null]);
assert.equal(weapon.compatibleAmmunition(1472063,2070000),false);
assert.equal(weapon.compatibleAmmunition(1472063,2060000),true);

function probe(id, {box, word=0, facing=1, state='ground', vy=0, crouching=false, stock=3, shadow=0, rank=8,
  releaseDx=0}={}) {
  const sourceSkill = data.skills[id];
  const skill = {id,actions:sourceSkill.actions,properties:{weapon:sourceSkill.weapon},visuals:{}};
  const info = sourceSkill.level;
  const stack = entry(ammo,stock,1);
  const profile = {job:412,hp:100,level:120,equipment:[{id:weaponId}],inventory:[stack]};
  const mob = box && {alive:true, active:true, body:box, x:(box.left+box.right)/2,
    template:{info:{level:1}},selectedSkills:[]};
  const field = Object.assign(Object.create(OfflineField.prototype),{
    combat, simulation:{x:0,y:0,vy,facing,state,crouching}, phase:'idle', prepared:true,
    store:{profile}, mobs:mob?[mob]:[], scene:{actor:{actions}}, damageGenerator:{next:()=>word},
    attackBody:{}, attackTargets:[], targetDistances:[], useContext:{items}, weaponUse:weapon.createWeaponUse(),
    diseases:{admissionError:()=>null},
    hooks:{items,derivedStats:()=>({shadowPartner:shadow}),skillLevel:()=>rank,
      skillInfo:()=>({range:ranges[rank]-200})},
  });
  const attack = field.skillCombat = new SkillAttack(field);
  attack.prepare(skill,info,sourceSkill.rank);
  const record = attack.prepared.get(id);
  const controller = Object.assign(Object.create(SkillCombatController.prototype),{
    system:{hooks:{gameplay:()=>field}},held:null,
  });
  const denied = field.skillCastError() || attack.actorError(record,info) || attack.weaponError(skill,record);
  if (denied) return {mode:'denied',reason:denied};
  const fallback = controller.prepareBasicFallback(skill,info);
  if (fallback) {
    controller.castBasicFallback();
    assert.equal(stack.count,stock);
    assert.equal(field.attackSkill,null);
  } else {
    field.attackSkill = skill;
    attack.active = record;
    field.startPose(record.action,'attack');
  }
  // Move the launch origin to test the release-time geometry without running a physics loop.
  field.simulation.x += releaseDx;
  const count = fallback ? null : attack.impactTargets(record,field.simulation);
  let shot;
  if (!fallback) {
    const s = attack.reserveShot(record,count ? attack.targets[0] : null,field.simulation);
    shot = {from:[s.startX,s.startY],to:[s.endX,s.endY],flightMs:s.duration};
  }
  return {mode:fallback?'basic':'ranged',action:field.attackName,release:field.attackReleaseMs,
    lock:field.attackDurationMs,targets:count,strip:count?attack.distances[0]:null,shot};
}
// Compare the same receiver against the two OpenMS skills, the existing MSC
// ray, and the candidate rectangle transcribed from the GMS062 Avenger branch.
const make = (left,right,top=-29,bottom=-27)=>({left,right,top,bottom,active:true});
const boundaries = [];
for (const facing of [1,-1]) {
  for (const [label,x1,x2,y1,y2] of [
    ['inside-gap',1,10],['stab-variant',14,18,-28,-21],['close',25,40,-28,-21],
    ['close-outside-y',25,40,-48,-42],['end-at-start',64,65],['cross-start',64,66],
    ['at-start',65,66],['first-top-touch',65,66,-45,-44],['first-top-overlap',65,66,-45,-43],
    ['change-strip',84,86,-47,-46],['last-top',399,400,-125,-124],
    ['at-edge',399,400],['beyond',400,401],['avenger-top',150,152,-65,-64],
    ['avenger-inside',150,152,-64,-63],['avenger-bottom',150,152,8,9],
    ['avenger-below',150,152,9,10],['behind',-90,-70],
  ]) {
    const box = facing===1?make(x1,x2,y1,y2):make(-x2,-x1,y1,y2);
    const test = (id,word)=>probe(id,{box,facing,word});
    const triple = test(4121007,0), multi = test(4111005,0), alt = test(4121007,1);
    const dist = rayDistance(0,-28,facing===1?'right':'left',400,[box]);
    const result = r=>r.mode==='basic'?r.action:r.strip??'none';
    const rectangle = x1<400 && x2>65 && box.top<9 && box.bottom> -64;
    boundaries.push({label,facing,left:box.left,right:box.right,top:box.top,bottom:box.bottom,
      openTriple0:result(triple),openTriple1:result(alt),openMulti0:result(multi),
      candidateMulti0:multi.mode==='basic'?multi.action:rectangle?'in':'out',
      existingMscRay:Number.isFinite(dist)?dist:'none'});
  }
}
for (const [i,row] of boundaries.slice(0,boundaries.length/2).entries()) {
  const copy=boundaries[i+boundaries.length/2];
  for (const k of ['label','openTriple0','openTriple1','openMulti0','candidateMulti0','existingMscRay']) {
    assert.equal(row[k],copy[k]);
  }
}
const cases = {};
for (const id of [4111005,4121007]) {
  const far = make(130,155,-35,-15);
  const runs = cases[id] = {};
  for (const [label,params] of Object.entries({
    stand:{},jump:{state:'air',vy:-200},fall:{state:'air',vy:200},swim:{state:'swim'},ladder:{state:'ladder'},
    close:{box:make(35,45)},prone:{crouching:true},noMob:{box:null},twoStars:{stock:2},
    shadowShort:{shadow:80,stock:5},shadowReady:{shadow:80,stock:6},baseRange:{rank:0,box:make(200,201)},
    left:{box:make(-155,-130,-35,-15),facing:-1},advance:{state:'air',vy:-200,releaseDx:100},
  })) runs[label] = probe(id,{box:far,...params});
  assert.equal(runs.close.mode,'basic');
  assert.equal(runs.stand.release,id===4111005?629:393);
  assert.equal(runs.ladder.mode,'denied');
  for (const state of ['jump','fall','swim']) assert.deepEqual(runs[state],runs.stand);
  assert.equal(runs.prone.action,'proneStab');
  assert.equal(runs.twoStars.mode,'basic');
  assert.deepEqual(runs.noMob.shot,{from:[65,-28],to:[400,-28],flightMs:502});
  assert.deepEqual(runs.left.shot.from,[-65,-28]);
  assert.equal(runs.advance.targets,0);
  assert.equal(runs.shadowShort.mode,'basic');
  assert.equal(runs.shadowReady.mode,'ranged');
}
const find = label=>boundaries.find(b=>b.label===label);
assert.equal(find('cross-start').openTriple0,'stabO1');
assert.equal(find('at-start').openTriple0,65);
assert.equal(find('at-edge').openTriple0,385);
assert.equal(find('beyond').openTriple0,'none');
assert.equal(find('change-strip').openTriple0,85);
const variants = {melee:weapon.MELEE_ACTIONS[7],ranged:weapon.RANGED_ACTIONS[7]};
console.log(JSON.stringify({timing,boundaries,clips,variants,ranges,ammoChoice,cases}));
