// Offline measurements only. Game modules remain untouched. No client, renderer or sound output.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {castTimeline} from '../../../../src/simulation/skills/cast-effects.mjs';
import {assaultLanding} from '../../../../src/simulation/skills/ground-motion.mjs';
import {footholdYAtX} from '../../../../src/simulation/movement/foothold-collision-plan.mjs';
import {contactWorldRect} from '../../../../src/simulation/contact/contact-geometry.mjs';
import {canRepeatCommand} from '../../../../src/simulation/skills/cast-admission.mjs';
import {settings as travel} from '../../../../projects/world-travel/systems/game-settings/settings.mjs';
import {settings as bosses} from '../../../../projects/boss-battle/systems/game-settings/settings.mjs';
import {attackClipAtSpeed, clipDuration, createBodyActionState, admitSkill, applyAdmission, advanceBodyAction}
  from '../../../../projects/world-travel/systems/adventure-map/avatar/avatar-body-action.mjs';
import {selectAttack, resolveAttackNode, resolveAttackTermination}
  from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs';
import {createAttackRandomSequence}
  from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-random.mjs';
import {initialSkills, admitCommand, stepSkills, dispelPlayer}
  from '../../../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';
import {lockTargets, resolveTargets}
  from '../../../../projects/boss-battle/systems/boss-map/skill/attack-targets.mjs';
import {skillLimit, sealedWell} from '../../../../projects/boss-battle/systems/boss-map/deck.mjs';
import {isMagicSource} from '../../../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';

const {data, maps} = JSON.parse(readFileSync(0,'utf8'));
const key = data.skillId, id = Number(key), level = data.level30;
const range = {left:level.lt[0], top:level.lt[1], right:level.rb[0], bottom:level.rb[1]};
const actor = {worldX:0, worldY:0};
const tick = t => Math.ceil(t/20)*20;

function timeline() {
  // Treat the attack as one continuous clock. Raw FX and nominal sample lengths stay independent.
  const rows = [];
  for (const speed of [data.dagger.speed,6]) {
    const add = (event, ms) => rows.push({speed, event, atMs:ms, tick20Ms:tick(ms)});
    function clip(name, at) {
      const source = data.body[name];
      const scaled = attackClipAtSpeed({frames:source.map(f=>({durationMs:Math.abs(f.delay)}))},speed);
      let t = at;
      scaled.frames.forEach(({durationMs},i)=>{
        const f = source[i];
        add(name+'/'+i+' '+f.action+'/'+f.frame, t);
        t += durationMs;
      });
      return castTimeline(source,clipDuration(scaled));
    }
    add('first.start + effect + Use',0);
    const first = clip('assassination',0);
    const followAt = first.body.durationMs;
    add('first.releaseCandidate',first.atMs);
    let due = first.atMs;
    for (const [i,increment] of [80,240,80].entries()) add('first.line'+(i+1),due+=increment);
    add('effect.end',data.visuals.effect.rawMs);
    add('Use.nominalEnd',data.sounds.Use.durationMs);
    add('first.end + optional landing + special + Use2',followAt);
    const follow = clip('assassinationS',followAt);
    add('follow.releaseCandidate',followAt+follow.atMs);
    add('follow.line4',followAt+follow.atMs+80);
    add('follow.bodyEnd',followAt+follow.body.durationMs);
    add('Use2.nominalEnd',followAt+data.sounds.Use2.durationMs);
    add('special.end',followAt+data.visuals.special.rawMs);
    assert.deepEqual([first.atMs,followAt,follow.atMs,follow.body.durationMs],
      speed===4 ? [612,1592,0,366] : [700,1820,0,420]);
  }
  return rows.sort((a,b)=>a.speed-b.speed || a.atMs-b.atMs);
}

function terrain() {
  // Borrow today's landing query with a hypothetical range. Neither game binds the new skill.
  const samples = [
    ['200090010',9,240,'right'], ['200090010',18,0,'left'],
    ['220080001',22,-25,'right'], ['230000000',7,25,'right'],
    ['230040420',17,0,'right'], ['230040420',28,0,'left'],
    ['280030000',70,-10,'left'], ['280030000',70,-10,'right'],
  ];
  const actual = samples.map(([mapId,line,x,facing])=>{
    const field = maps[mapId];
    const {layer,platform,...segment} = field.footholdCollisionPlan.segments.find(s=>s.id===line);
    const y = footholdYAtX(segment,x);
    assert.ok(Number.isFinite(y) && segment.x1 < segment.x2);
    const state = {worldX:x,worldY:y,facing,grounded:true,mode:'stand',layer,platform,contact:{footholdId:line}};
    function landing(limit) {
      const result = assaultLanding(state,field,-range.left,limit);
      if (!result || sealedWell(field,result.contact.footholdId)) return null;
      return [result.contact.footholdId,result.worldX,+result.worldY.toFixed(3)];
    }
    return {mapId,from:[line,x,+y.toFixed(3)],facing,
      asIs:landing(skillLimit(field,key)),withAssaulterPolicy:landing(skillLimit(field,'4211002'))};
  });
  assert.deepEqual(actual[0].asIs,actual[0].withAssaulterPolicy);
  assert.equal(actual[0].withAssaulterPolicy?.[1],340);
  assert.equal(actual[3].asIs,null);
  assert.deepEqual(actual.slice(-2).map(r=>r.asIs[1]),[-110,90]);
  const edge = (dy, wall=false) => {
    const segments = [
      {id:1,x1:-100,y1:0,x2:40,y2:0,layer:1}, {id:2,x1:60,y1:dy,x2:250,y2:dy,layer:1},
      {id:3,x1:-100,y1:-250,x2:250,y2:-250,layer:1},
      {id:4,x1:-100,y1:250,x2:250,y2:250,layer:1},
    ];
    if (wall) segments.push({id:5,x1:50,y1:-40,x2:50,y2:40,layer:1});
    return !!assaultLanding({...actor,grounded:true,mode:'stand',layer:1,facing:'right'},
      {footholdCollisionPlan:{segments}},-range.left,0);
  };
  const heights = Object.fromEntries([-80,-79,0,79,80].map(y=>[y,edge(y)]));
  assert.deepEqual([-80,-79,0,79,80].map(y=>heights[y]),[false,true,true,true,false]);
  assert.equal(edge(0,true),false);
  return {actual,synthetic:{heights,wall:edge(0,true)}};
}

// Baseline checks, including the current reveal-only behavior in both hosts.
function baseline() {
  const saves = [travel,bosses].map(s=>{
    const options = s.fields[0].options;
    const restored = {loadout:'chief-bandit',speed:120,jump:110};
    const extra = s===bosses ? {zakumHpDivisor:12,balrogCount:2} : {};
    const session = s.createSettings(extra,{...restored,...extra});
    const before = session.active.loadout;
    session.arrived('910000000');
    assert.deepEqual(session.active,{...restored,...extra});
    return {key:s.storageKey,before,atMarket:session.active,
      label:options.find(o=>o.value===restored.loadout).label};
  });
  const command = {kind:'darkSight',skillId:'4001003'};
  const plan = {specs:{},darkSight:{id:command.skillId,rank:20,durationMs:200000,action:'darksight',
    body:{durationMs:100},effectEndMs:480},forms:{normal:{actions:{darksight:{}},
    bindings:{east:command.skillId,north:null,leftBumper:null,rightBumper:null}}}};
  const wt = {...createBodyActionState(1),darkSightMs:12000};
  const admission = admitSkill(wt,{button:'east',plan,locomotion:'stand',facing:'right'});
  assert.equal(admission.kind,'reveal');
  applyAdmission(wt,admission,plan);
  assert.equal(wt.darkSightMs,0);
  assert.equal(wt.activeCast,null);
  const expired = {...createBodyActionState(1),darkSightMs:20};
  advanceBodyAction(expired,{deltaMs:20});
  assert.equal(expired.darkSightMs,0);
  const bb = initialSkills(false,{darkSightMs:12000,serial:7});
  const cancel = admitCommand(bb,command,{mode:'stand'},{canCast:true,field:{skillSet:plan}});
  const timeout = stepSkills({...bb,darkSightMs:20},{},1,20,[]);
  const dispel = dispelPlayer(bb,{});
  assert.deepEqual([cancel.darkSightMs,cancel.activeCast,timeout.darkSightMs,dispel.darkSightMs],[0,null,0,12000]);
  assert.equal(canRepeatCommand(command),false);
  assert.equal(isMagicSource(key),false);
  return {saves,canRepeat:canRepeatCommand(command),travel:{east:admission.kind,expiredMs:expired.darkSightMs},
    bosses:{eastMs:cancel.darkSightMs,expiredMs:timeout.darkSightMs,dispelMs:dispel.darkSightMs,
      pianusClassified:true}};
}

function geometry() {
  // Feed identical one-frame grounded fixtures to the two existing selectors, one facing at a time.
  function select(xs,facing) {
    const rect = contactWorldRect(range,facing,actor);
    const req = {rect,id:key,facing,originX:0,originY:0,maxTargets:1,lines:3};
    const context = {placements:new Map(),templates:new Map(),content:{skills:{[key]:{range,maxTargets:1}}}};
    const map = {mobs:[],revision:0}, targets = [], receivers = [];
    xs.forEach(([worldX,half=5,worldY=0,eligible=true],index)=>{
      const name = 'm'+index;
      const mainRect = {left:-half,right:half,top:-20,bottom:0};
      const view = {instanceId:name,worldX,worldY,facing:'left',action:'stand',frameIndex:0};
      map.mobs.push({life:'alive',instanceId:name,placementId:name,templateId:name,skillHitCount:1});
      context.placements.set(name,{kind:'ground',sourceOrder:index});
      context.templates.set(name,{actions:{stand:{frames:[{}]}},contact:{actions:{stand:[{mainRect}]}},
        attack:{eligible}});
      targets.push(view);
      receivers.push({key:name,active:true,alive:true,invincible:!eligible,spawnedAt:10,worldX,worldY,
        body:contactWorldRect(mainRect,'left',view)});
    });
    const a = selectAttack(context,map,key,facing,actor,targets).targets;
    const locks = lockTargets(req,receivers);
    assert.deepEqual(a,locks.map(t=>t.key));
    return {map,context,targets,receivers,req,locks,first:a[0]??null};
  }
  const cases = [
    ['front',[[55]],'m0',null],['rear',[[-42]],null,'m0'],['front-farther',[[-31],[75]],'m1','m0'],
    ['nearest',[[79],[38]],'m1',null],['tie',[[49],[49]],'m0',null],
    ['skip',[[29,5,0,false],[74]],'m1',null],['inner-edge',[[5]],null,null],
    ['outer-edge',[[105]],null,null],['overlap-1px',[[104]],'m0',null],
    ['above',[[50,5,-120]],null,null],['below',[[50,5,20]],null,null],
    ['crosses-both',[[0,25]],'m0','m0'],['none',[],null,null],
  ];
  const sides = cases.map(([name,bodies,r,l])=>{
    const right = select(bodies,'right').first, left = select(bodies,'left').first;
    assert.deepEqual([right,left],[r,l]);
    return {name,bodies,right,left};
  });
  // Only exercise the existing WT node and summary functions with synthetic line counts.
  // The product's plan compiler does not currently accept this two-phase definition.
  const {map,context,targets,receivers,req,locks} = select([[35],[75]],'right');
  context.content.basePolicy = true;
  context.content.policy = {skills:{[key]:{nodeTimesMs:[692,1672]}}};
  function summary(words) {
    const player={...actor}, selection=selectAttack(context,map,key,'right',player,targets);
    let cast={castSerial:7,skillId:key,facing:'right',selection,targetSummaries:[],nextNodeIndex:0};
    let attackRngState = createAttackRandomSequence(words), eventSequence = 0;
    const amounts=[];
    for (const lines of words.length===4 ? [3,1] : [3]) {
      const first=lines===3;
      context.content.skills[key].lines=lines;
      const result=resolveAttackNode(context,{...map,attackRngState},
        {player,targets,eventSequence},{sceneEpoch:1,mapGeneration:1},cast,
        {...cast,targetSummaries:cast.targetSummaries.slice()},first?700:1680);
      amounts.push(...result.outcomes.map(o=>o.amount));
      ({nextCast:cast,random:attackRngState,sequence:eventSequence}=result);
    }
    assert.deepEqual(amounts,words);
    const settled=resolveAttackTermination({cast},map).settlements;
    assert.equal(settled.length,Number(words.some(n=>n>0)));
    assert.ok(settled.every(s=>s.countBefore===1 && s.countAfter===2));
    return {amounts,settlements:settled.length,after:settled[0]?.countAfter??1};
  }
  const summaries=[[110,0,120],[110,0,120,80],[0,0,0,80],[0,0,0,0]].map(summary);
  const draw = (_req,_target,i)=>[110,0,120][i];
  const first = resolveTargets(req,receivers,draw,locks);
  const respawn = resolveTargets(req,[{...receivers[0],spawnedAt:11},receivers[1]],draw,locks);
  const away = {...receivers[0],worldX:180,body:{...receivers[0].body,left:175,right:185}};
  const stillLocked = resolveTargets(req,[away,receivers[1]],draw,locks);
  const sameInRange = lockTargets(req,[away,receivers[1]].filter(t=>t.key===locks[0].key));
  assert.deepEqual(first[0].damage,[110,0,120]);
  assert.deepEqual([respawn.length,stillLocked.length,sameInRange.length],[0,1,0]);
  return {sides,wtInjectedNodes:summaries,
    bb:{first,respawn,oldLockAfterMove:stillLocked.length,recheckedOriginalAfterMove:sameInRange.length}};
}

// Exercise fixed OpenMS methods without graphics. No generated bundles or external requests.
const graphics = 'data:text/javascript,' + encodeURIComponent(`
  class Disabled {constructor(){throw new Error('no rendering')}}
  export {Disabled as Container, Disabled as Sprite, Disabled as Texture, Disabled as Text,
    Disabled as Graphics, Disabled as ImageSource, Disabled as Rectangle, Disabled as Assets,
    Disabled as Application, Disabled as BitmapText, Disabled as RenderTexture, Disabled as Matrix,
    Disabled as ColorMatrixFilter, Disabled as Point, Disabled as Mesh, Disabled as TilingSprite};`);
registerHooks({resolve(name,ctx,next){
  return name==='pixi.js'?{url:graphics,shortCircuit:true}:next(name,ctx);
}});
const source = file => import(pathToFileURL(resolve(process.argv[2],'client/src',file+'.js')));
const {SkillAttack} = await source('skills/skill-attack');
const {SkillSystem} = await source('skills/skill-system');
const {SkillResources} = await source('skills/skill-resources');
const {createMobSkillStatus} = await source('combat/mob-skill-status');
const {skillDamagePercent} = await source('skills/skill-damage');
const create = (Type, fields) => Object.assign(Object.create(Type.prototype),fields);
const xy = ([x,y])=>({x,y});
const info = {...level,lt:xy(level.lt),rb:xy(level.rb)};
const skill = {id,actions:[data.action[0]],levels:{30:info},visuals:data.visuals,
  properties:{weapon:data.weapon,skillType:data.skillType,invisible:data.invisible}};

function openms({state='ground',hidden=true,weapon=33,fieldLimit=0,xs=[70,35],facing=1,immune=false}={}) {
  const simulation = {x:0,y:0,facing,state,fieldLimit};
  const temporary = {darkSight:hidden,pickpocket:4211003};
  const lines=[],drops=[],cancel=[],poses=[],sounds=[],visuals=[];
  const profile = {hp:100,job:422,inventory:[]};
  const entry = {rank:30,ranks:new Map(),phases:new Map(),
    visuals:new Map(Object.keys(data.visuals).map(k=>[k,k])),
    sounds:new Map(Object.keys(data.sounds).map(name=>[name,{name,users:0}]))};
  const resources = create(SkillResources,{
    records:new Map([[id,entry]]),voices:new Set(),playSequence(k){visuals.push(k);},
    hooks:{audio:{context:{state:'running'},start(s){sounds.push(s.name);return {};}},
      report(e){throw e;}},
  });
  resources.indexPhases(skill,entry);
  const field = {
    simulation, phase:'idle', store:{profile},
    scene:{simulation,actor:{actions:new Map([[skill.actions[0],{duration:1820}]])}},
    combat:{weaponType:weapon,weaponId:data.dagger.id,attacks:{}},
    startPose(name){poses.push(name);},
    mobs:xs.map(x=>({x,y:0,alive:true,active:true,deaths:0,hp:10000,level:100,selectedSkills:[],
      template:{info:{level:100}},skillStatus:createMobSkillStatus({level:100,physicalImmune:immune}),
      body:{active:true,left:x-5,right:x+5,top:-20,bottom:0}})),
    damageGenerator:{beginTarget(){},next(){return 0;},weaponDamage(){return 100;}},
    hooks:{derivedStats:()=>temporary,cancelSkillFamily:k=>cancel.push(k),
      skillLevel:k=>k===4211003?20:0,skillInfo:()=>({x:100,prop:60}),
      drops:()=>({spawnPickpocket(mob){drops.push(mob.x);}})},
    damageTarget(mob,n,hit){lines.push([mob.x,hit.line,n,hit.critical]);mob.hp-=n;},
  };
  const system = create(SkillSystem,{
    ...field,resources,states:new Map([[id,{cooldown:0}]]),effects:{},level:()=>30,
    hooks:{isBlocked:()=>false,validateCast:()=>null},catalog:{[id]:skill},controllerFor:()=>({}),
    utilityController:{events:{error:()=>null}},stateController:{hasSource:()=>false},
  });
  const attack = new SkillAttack(field);
  attack.prepare(skill,info,30);
  const refusal = system.castStateError(skill,info) ?? attack.error(skill,info);
  if (refusal) return {refusal};
  // Replace character stat projection and weapon randomness, keep SkillDamage.generate and the attack pipeline.
  attack.prepareDamageContext = () => {
    Object.assign(attack.stats,{weaponType:33,level:100,criticalChance:0});
    Object.assign(attack.context,{rank:30,temporary,chargeMs:attack.chargeMs});
  };
  attack.begin(skill,info,(k,mob)=>system.hit(k,mob));
  system.publishCast(skill,info,30);
  attack.impact();
  attack.step(2500);
  const record = attack.prepared.get(id);
  return {kind:record.spec.kind,poses,percent:skillDamagePercent(skill,info),lines,drops,cancel,
    finalCandidates:record.finalCandidates.length,pendingFinal:!!attack.pendingFinal,
    xAfter:simulation.x,visuals,sounds};
}

function measure() {
  const inputs = {front:{},rearOnly:{xs:[-50]},left:{xs:[-50],facing:-1},empty:{xs:[]},
    immune:{immune:true},visible:{hidden:false},wrongWeapon:{weapon:47},restricted:{fieldLimit:2},
    climbing:{state:'ladder'},air:{state:'air'},swimming:{state:'swim'}};
  const output = Object.fromEntries(Object.entries(inputs).map(([label,opts])=>[label,openms(opts)]));
  const {front,visible,wrongWeapon,restricted,climbing,empty,left,rearOnly,immune,air,swimming} = output;
  assert.deepEqual(front.lines,[[35,0,660,false],[35,1,660,false],[35,2,660,false]]);
  assert.deepEqual([front.pendingFinal,front.finalCandidates,front.xAfter,front.drops.length],[false,0,0,3]);
  assert.deepEqual([front.poses,front.visuals,front.sounds],[['assassination'],['effect'],['Use']]);
  assert.deepEqual([air.lines,swimming.lines],[front.lines,front.lines]);
  assert.ok([visible,wrongWeapon,restricted,climbing].every(x=>x.refusal));
  assert.deepEqual([empty.lines.length,rearOnly.lines.length,left.lines.length],[0,0,3]);
  assert.ok(empty.cancel.includes('dark-sight') && immune.lines.every(line=>line[2]===0));
  return {inputs,output};
}

console.log(JSON.stringify({timing:timeline(),baseline:baseline(),selection:geometry(),
  landing:terrain(),openms:measure()}));
