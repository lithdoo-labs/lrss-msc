import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {castTimeline} from '../../src/simulation/skills/cast-effects.mjs';
import {canHitWithSpell, healTargets} from '../../src/simulation/skills/heal.mjs';
import {stepSummon} from '../../src/simulation/skills/player-summon.mjs';
import {magicStartDenied} from '../../src/simulation/skills/cast-admission.mjs';
import {summonFrame, summonOrderKey} from '../../src/presentation/projection/player-summon.mjs';
import {playerWorldOrderKey,projectedEffectOrderKey} from '../../src/content/map/world-order.mjs';
import {planWorldRanks} from '../../src/presentation/projection/world-rank-plan.mjs';

test('Dragon and Shining Ray have stable distinct ranks behind the player across both product layouts',()=>{
  const player = playerWorldOrderKey({layer:2,zM:4,controllerFlag:1});
  for (const [serial,orderSerial,slot] of [[1,1,0],[2,2,0],[1,2,0],[3,1,0],[1,0,4]]) {
    const dragon = summonOrderKey({layer:2,platform:4,serial},slot);
    const ray = projectedEffectOrderKey(player,{relation:'before',skillId:'2311004',orderSerial});
    const dynamics = [{key:'avatar',orderKey:player},{key:'ray',orderKey:ray},{key:'dragon',orderKey:dragon}];
    assert.deepEqual(planWorldRanks({staticUnits:[],dynamics}).orderedKeys,['dragon','ray','avatar']);
    assert.throws(()=>planWorldRanks({staticUnits:[],dynamics:[...dynamics,{key:'alias',orderKey:ray}]}),/unique.*ray.*alias/);
  }
});
import {admitSkill, applyAdmission, advanceBodyAction, createBodyActionState,
  prepareBodyArrival} from '../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';
import {bindTravelSkills, resolveSkillCommand} from '../../projects/world-travel/systems/adventure-map/avatar/form-skills.mjs';
import {admitCommand, advanceBossAreas, bindBossSkills, dispelPlayer,
  initialSkills, stepSkills} from '../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';
import {lockTargets, resolveTargets} from '../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';
import {hitEffects} from '../../projects/boss-battle/systems/boss-map/skill/skill-presentation.mjs';
import {isMagicSource} from '../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';

const read = name => JSON.parse(readFileSync(new URL('../../projects/shared/avatar-presets/'+name+'.json',import.meta.url)));
const {skills} = read('mage-evidence');
const {attack,secondary,summon,teleport,summonBindings} = read('mages').find(m=>m.id==='bishop');
const buttons = {leftBumper:attack,rightBumper:secondary,north:summon,east:teleport};
const active = {id:summon,serial:1};
const range = {lt:[-200,-150],rb:[0,30]};
const dragon = {range,mobCount:3,attackAfter:990,priority:0,flight:{offset:60,speed:180},
  durations:{summoned:720,stand:1800,fly:900,attack1:1620,die:890}};
const actions = {}, specs = {}, definitions = {}, effects = {}, attacks = {};
for (const id of [attack,secondary,summon,...Object.values(summonBindings)]) {
  const {level,rank,actions:poses} = skills[id];
  const [action,rows] = Object.entries(poses)[0];
  const frames = rows.map(f=>({durationMs:Math.abs(f.delay)}));
  const {body,atMs} = castTimeline(rows,frames.reduce((ms,f)=>ms+f.durationMs,0));
  actions[action] = {frames};
  specs[id] = {action,nodes:[atMs],form:'normal',extraReuseMs:0};
  effects[id] = {...body,tracks:[]};
  attacks[id] = {level:rank,...(id===summon && {summon:dragon})};
  const healing = id===secondary && healTargets(level);
  const area = id===summon ? range : healing ? healing.area : level.lt ? {lt:level.lt,rb:level.rb} :
    {lt:[-300,-28],rb:[0,-28],ray:true};
  definitions[id] = {id,rank,version:1,revision:'test',action,body,nodes:[{atMs,operation:id===summon?'summon':'release'}],
    effectEndMs:body.durationMs,area,level:{mobCount:id===summon ? 3 : healing ? healing.maxTargets : level.mobCount ?? 1},
    ...(area.ray && {projectile:{mode:'locked',range:300,top:-28,bottom:-28,speed:1000/1.5,limit:1}}),
    ...(id===summon && {summon:dragon})};
}
const set = {id:'bishop',version:1,revision:'test',definitions,buttons,summonBindings:{summonId:summon,...summonBindings},
  teleport:{id:teleport,range:150,rank:20}};
const plan = {stamp:set.revision,forms:{normal:{bindings:buttons,actions}},specs,attacks,effects,
  teleport:set.teleport,summonBindings:set.summonBindings};
const field = {mapEnvironment:{},footholdCollisionPlan:{segments:[
  {id:1,x1:-100,x2:400,y1:0,y2:0,layer:1,platform:1},
  {id:2,x1:120,x2:400,y1:-160,y2:-160,layer:2,platform:4},
]}};
const player = {worldX:0,worldY:0,layer:1,platform:1,mode:'stand',grounded:true,contact:{footholdId:1},
  footholdId:1,facing:'right',simulationTimeMs:0};
const mob = (x,templateId=7130010,key=String(x)) => ({key,templateId,worldX:x,worldY:0,spawnedAt:1,
  active:true,alive:true,body:{left:x-5,right:x+5,top:-40,bottom:0}});
const bossSet = bindBossSkills(set,()=>({actions}));
const pair = (bound,toggle) => ['leftBumper','rightBumper'].map(button=>bound.command('normal',button,toggle).skillId);

test('both products switch only shoulder commands using the accepted summon',()=>{
  for (const bound of [bossSet,bindTravelSkills(plan)]) {
    assert.deepEqual(pair(bound),['2301005','2301002']);
    assert.deepEqual(pair(bound,active),['2321007','2311004']);
    assert.deepEqual(pair(bound,{id:'2121005'}),pair(bound));
    for (const key of ['north','east']) assert.equal(bound.command('normal',key),bound.command('normal',key,active));
  }
  for (const override of [undefined,{...set.summonBindings,summonId:'2121005'},
    {...set.summonBindings,leftBumper:attack},{...set.summonBindings,rightBumper:'2321007'},
    {...set.summonBindings,north:'2321003'}]) {
    assert.throws(()=>bindBossSkills({...set,summonBindings:override},()=>({actions})));
    assert.throws(()=>bindTravelSkills({...plan,summonBindings:override}));
  }
  assert.throws(()=>bindBossSkills({...set,buttons:{...buttons,rightBumper:'2311004'}},()=>({actions})),/spell pair/);
  assert.deepEqual([attack,secondary,summon,'2321007','2311004'].map(id=>specs[id].nodes[0]),[450,0,0,450,350]);
  for (const id of Object.keys(definitions)) {
    assert.equal(isMagicSource(id),true);
    assert.equal(magicStartDenied(id,{grounded:false,mode:'jump'}),id===secondary ? null : 'ground-only');
    assert.equal(magicStartDenied(id,player,'climb'),'climb');
  }
});

test('Travel dismissal during either wind-up keeps the committed cast and blocks old repeats',()=>{
  for (const [button,ms] of [['leftBumper',200],['rightBumper',340]]) {
    const state = createBodyActionState(1);
    const press = (button,repeat=false)=>admitSkill(state,{plan,button,repeat,locomotion:'stand',facing:'right'});
    applyAdmission(state,press('north'),plan);
    assert.equal(press('north',true).accepted,false);
    advanceBodyAction(state,{deltaMs:180000});
    const arrival = prepareBodyArrival(state,createBodyActionState(2));
    assert.deepEqual(arrival.summon,active);
    assert.equal(resolveSkillCommand(plan,arrival.activeBody,button,arrival.summon).skillId,summonBindings[button]);
    applyAdmission(state,press(button),plan);
    advanceBodyAction(state,{deltaMs:ms});
    const original = state.activeCast;
    applyAdmission(state,press('north'),plan);
    assert.equal(state.summon,null);
    assert.equal(state.activeCast,original);
    assert.equal(original.skillId,summonBindings[button]);
    assert.equal(press(button).code,'busy');
    advanceBodyAction(state,{deltaMs:1100});
    assert.equal(press(button).skillId,buttons[button]);
  }
});

test('Heal filters before capping, admits only the time sphere in the clock and rechecks eligibility',()=>{
  const level = skills[secondary].level;
  assert.deepEqual(healTargets(level).area,{lt:[-180,-120],rb:[180,120]});
  assert.deepEqual([1,2,3,4,5,6].map(n=>healTargets(level,n).maxTargets),[5,4,3,2,1,0]);
  assert.equal(canHitWithSpell(secondary,undefined),false);
  assert.equal(canHitWithSpell(secondary,'8500000'),true);
  assert.equal(canHitWithSpell(secondary,8500001),false);
  const receivers = [mob(1,8500001),mob(2,8500000),...Array.from({length:6},(_,i)=>mob(10+i))];
  const command = bossSet.command('normal','rightBumper');
  const cast = admitCommand(initialSkills(),command,player,{field,canCast:true,receivers});
  assert.deepEqual(cast.activeCast.locked.map(t=>t.key),['2','10','11','12','13']);
  const requests = [];
  const combat = {receivers,evaluate:req=>req.magic ? 2000 : 0};
  receivers[1].templateId = 8500001;
  let state = stepSkills(cast,player,1,20,requests,combat);
  state = stepSkills(state,player,1,20,requests,combat);
  assert.equal(requests.length,1);
  assert.equal(requests[0].atMs,0);
  assert.equal(requests[0].targets.length,4);
  assert.ok(requests[0].targets.every(t=>t.hit));
  const request = requests[0], edge = [mob(184),mob(185)];
  assert.deepEqual(lockTargets(request,edge).map(t=>t.key),['184']);
  assert.deepEqual(resolveTargets(request,[mob(0,8500001)],()=>assert.fail('no damage draw')),[]);
});

test('flying dragon changes layers and follows in air, independent of terrain and of the 160s source limit',()=>{
  const input = {toggle:active,spec:dragon,segments:field.footholdCollisionPlan.segments,player,receivers:[]};
  let {entity} = stepSummon(null,input);
  for (let i=0;i<36;i++) entity = stepSummon(entity,input).entity;
  assert.equal(entity.worldX,-60);
  const air = stepSummon(entity,{...input,player:{...player,worldX:40,worldY:-30,footholdId:null}}).entity;
  assert.equal(summonFrame(air).track,'summon/fly');
  assert.ok(Math.abs(Math.hypot(air.worldX+60,air.worldY)-3.6)<1e-9);
  assert.deepEqual(summonOrderKey(air),summonOrderKey(entity));
  const landed = stepSummon(air,{...input,player:{...player,worldX:250,worldY:-160,footholdId:2,layer:2}}).entity;
  assert.deepEqual([landed.worldX,landed.worldY,landed.layer,landed.platform],[190,-160,2,4]);
  const targets = [20,30,40,50].map(x=>mob(x));
  const roster = ()=>({receivers:targets,evaluate:request=>request.magic ? 3000 : 0});
  const strikes = [];
  const commit = (skills,req)=>{
    assert.equal(req.targets.length,3);
    assert.ok(req.targets.every(t=>t.hit));
    strikes.push(req.atMs);
    return skills;
  };
  let bb = admitCommand(initialSkills(),bossSet.command('normal','north'),player,{field,canCast:true});
  for (let ms=0;ms<=180000;ms+=20) {
    if (ms) bb = stepSkills(bb,player,1,20,[]);
    bb = advanceBossAreas(bb,definitions,[],roster,1,ms,commit,field,player);
  }
  assert.deepEqual(strikes.slice(0,2),[4020,7040]);
  assert.equal(strikes.at(-1),179180);
  assert.deepEqual(initialSkills(null,bb).summon,active);
  const cleared = dispelPlayer(bb,definitions);
  assert.equal(cleared.summon,null);
  assert.equal(cleared.companion.action,'die');
  assert.deepEqual(pair(bossSet,cleared.summon),[attack,secondary]);
  const again = admitCommand(cleared,bossSet.command('normal','north'),player,{field,canCast:true});
  assert.equal(again.summon.serial,2);
  assert.equal(advanceBossAreas(again,definitions,[],roster,1,180020,commit,field,player).companion.round,0);
});

test('the Bishop staggers one hit effect per target without staggering the cast',()=>{
  const mobs = Array.from({length:6},(_,index)=>mob(40+index));
  for (const [id,count] of [[secondary,5],[summon,3],['2311004',6]]) {
    const tracks = [{id:'hit'+id,endMs:400}];
    const targets = mobs.slice(0,count).map((m,targetIndex)=>({...m,targetIndex,hit:true}));
    const state = hitEffects(initialSkills(),{tracks,definitions},{id,targets,facing:'right'},{mobs});
    assert.deepEqual(state.effects.map(e=>e.elapsedMs),[0,-50,-100,-150,-200,-250].slice(0,count));
    assert.deepEqual(state.effects.map(e=>e.target),targets.map(t=>t.key));
  }
});

test('a dispelled Angel Ray still lands after the next Heal without borrowing its serial',()=>{
  const targets = [mob(299)], combat = {receivers:targets,evaluate:req=>req.magic ? 2200 : 0};
  const press = (state,button)=>admitCommand(state,bossSet.command('normal',button,state.summon),player,
    {field,canCast:true,receivers:targets});
  let bb = press({...initialSkills(),summon:active,serial:1},'leftBumper');
  const requests = [];
  for (let t=0;t<900;t+=20) {
    if (t===200) bb = dispelPlayer(bb,definitions);
    if (t===800) {
      assert.equal(bb.projectile.id,'2321007');
      bb = press(bb,'rightBumper');
    }
    bb = stepSkills(bb,{...player,simulationTimeMs:t},1,20,requests,combat);
  }
  assert.deepEqual(requests.map(r=>[r.id,r.serial,r.atMs,r.targets.length]),[['2301002',3,800,0],['2321007',2,840,1]]);
  assert.deepEqual(requests[1].targets[0].damage,[2200]);
});
