// Offline, read-only OpenMS reference probe. Only --write emits openms.json.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const here = fileURLToPath(new URL('.',import.meta.url));
const repo = resolve(here,'../../../..');
const args = process.argv.slice(2);
const rootAt = args.indexOf('--source-root');
const base = rootAt < 0 ? repo : resolve(args[rootAt+1]);
const source = resolve(base,'.work/references/openms');
const git = (...argv)=>execFileSync('git',['--no-optional-locks','-C',source,...argv],{encoding:'utf8'}).trim();
const commit = git('rev-parse','HEAD');
assert.equal(commit,'07994de02756356e3e025e3aca9e79433898d2c8');
assert.equal(git('status','--porcelain'),'');
// Read the actual CMS079 ranks and animation timings. No dependency on generated evidence.
const input = JSON.parse(execFileSync(process.env.PYTHON || 'python',['-B','-X','utf8','-',repo,base],{
  encoding:'utf8',env:{...process.env,CMS079_ROOT:resolve(base,'source-assets/cms079')},
  input:String.raw`
import json,sys
from pathlib import Path
from contextlib import ExitStack
sys.path.insert(0,str(Path(sys.argv[1])/'projects/shared/avatar-presets'))
from extract_presets import cms, fixed_source, body_frames, properties
from extract_mages import tree
cms.load_dependencies(Path(sys.argv[2])/'projects/world-travel/.work/source-build/parser')
with ExitStack() as stack:
    hashes={}
    book,char=(fixed_source(stack, name, hashes) for name in ('Skill','Character'))
    def skill(k):
        return book[k[:3]+'.img'].parse().get('skill').get(k)
    samples={}
    for k in ('3211004','3211003','3221001','3221005'):
        n=skill(k)
        samples[k]=dict(info=tree(n.get('level').get('30')),
            properties={p:n.get(p).value for p in ('weapon','elemAttr') if n.get(p)},
            actions=list(properties(n.get('action')).values()) if n.get('action') else [],
            visuals=[v.name for v in n.children() if v.name in ('ball','effect','prepare','keydown','keydownend','hit','special')])
    summon=skill('3221005').get('summon')
    samples['3221005']['properties']['summon']={'attack1':{'info':tree(summon.get('attack1').get('info'))}}
    def duration(group):
        frames=[cms.resolve_uol(c)[0] for c in group.children() if c.name.isdecimal()]
        return sum(abs(f.get('delay').value) for f in frames)
    speed=char['Weapon/01462050.img'].parse().get('info').get('attackSpeed').value
    eye=skill('3000002').get('level').get('8').get('range').value
    body=body_frames(char['00002000.img'].parse(),['shoot2'])['shoot2']
    print(json.dumps(dict(hashes=hashes,samples=samples,speed=speed,eye=eye,body=body,
                          summonMs={c.name:duration(c) for c in summon.children()})))
`,
}), (key,value)=>['lt','rb','sp'].includes(key) ? {x:value[0],y:value[1]} : value);

const pixi = 'data:text/javascript,' + encodeURIComponent(
  'class NoGraphics {constructor(){throw Error("unexpected rendering")}} export {' +
  'Container Sprite Texture Text Graphics ImageSource Rectangle Assets Application BitmapText RenderTexture Matrix ColorMatrixFilter Point Mesh TilingSprite'
    .split(' ').map(n=>'NoGraphics as '+n).join(',') + '};');
registerHooks({resolve(name,ctx,next){
  return name==='pixi.js' ? {url:pixi,shortCircuit:true} : next(name,ctx);
}});
const mod = path=>import(pathToFileURL(resolve(source,'client/src',path+'.js')));
const {SkillAttack} = await mod('skills/skill-attack');
const {OfflineField} = await mod('combat/offline-field');
const {SkillCombatController} = await mod('skills/skill-combat-controller');
const {SkillSystem} = await mod('skills/skill-system');
const {createMobSkillStatus, MOB_STATUS} = await mod('combat/mob-skill-status');
const {skillLineCount} = await mod('skills/skill-damage');
const {createSummon, SkillSummons} = await mod('skills/skill-summons');
const {selectSummonTarget, summonInRange} = await mod('skills/skill-summon-targets');
const {projectileRange} = await mod('combat/weapon-usage');

const ERUPT=3211004, ICE=3211003, PIERCE=3221001, BIRD=3221005;
const ids=[ERUPT,ICE,PIERCE,BIRD], tick=30;
const {samples,body,summonMs}=input;
const actions=new Map([['shoot2',{
  frames:body.map(f=>({delay:Math.abs(f.delay),preAction:f.delay<0,alias:!!f.action})),
  duration:body.reduce((total,f)=>total+Math.abs(f.delay),0),
}]]);
const skills=Object.fromEntries(ids.map(id=>{
  const {properties,actions,visuals}=samples[id];
  return [id,{id,properties,actions,visuals:Object.fromEntries(visuals.map(key=>[key,{}]))}];
}));
const info=id=>samples[id].info;
const caster={x:0,y:0,facing:1,state:'ground'};
const mob=(id,x,y=0,extra={})=>{
  const template={info:{level:120,...extra}};
  return {id,x,y,template,selectedSkills:[],alive:true,active:true,deaths:0,hp:999999,
    body:{left:x,right:x+1,top:y-29,bottom:y-27,active:true},
    skillStatus:createMobSkillStatus(template.info)};
};
const freezeMs=m=>m.skillStatus.remaining[MOB_STATUS.freeze];
const level=id=>id===3000002?8:0;
const hooks={skillLevel:level,skillInfo(id,rank){assert.equal(id,3000002);assert.equal(rank,8);return {range:input.eye}}};
const reach=projectileRange(46,322,hooks);
assert.equal(reach,420);

function arena(mobs=[]) {
  const events=[], missiles=[];
  const field=Object.assign(Object.create(OfflineField.prototype),{
    combat:{weaponId:1462050,weaponType:46,attacks:{},equipment:{attackSpeed:input.speed}},
    scene:{actor:{actions}},store:{profile:{hp:100,maxHP:100,job:322,level:120,inventory:[]}},
    phase:'idle',simulation:{...caster},mobs,byId:new Map(mobs.map(m=>[m.id,m])),now:0,
    damageGenerator:{beginTarget(){},next:()=>0,weaponDamage:()=>100},
    hooks:{...hooks,onSkillProjectile(shot){
      missiles.push({target:shot.target?.id??null,from:[shot.startX,shot.startY],to:[shot.endX,shot.endY],duration:shot.duration});
    }},
    damageTarget(target,amount,hit){events.push({time:this.now,id:hit.skillId,target:target.id,amount})},
  });
  const attack=field.skillCombat=new SkillAttack(field);
  for (const id of ids) {
    if (id===BIRD) attack.prepareExternal(skills[id],info(id),30);
    else attack.prepare(skills[id],info(id),30);
  }
  // Keep OpenMS selection, generation, modifiers, impact and status. Supply neutral
  // stats instead of projecting a whole game profile with equipment or passives.
  attack.prepareDamageContext=function(record,count,kind){
    Object.assign(this.context,{targetCount:count,rank:30,kind,summon:kind==='summon',
      chargeMs:kind==='player'?this.chargeMs:-1,chargeMax:record.spec?.chargeMs??1000,
      stats:{level:120,job:322,weaponType:46,str:10,dex:100,int:10,luk:10,pad:100,padWithoutProjectile:100},temporary:{}});
  };
  function select(id,origin=caster) {
    const count=attack.impactTargets(attack.prepared.get(id),origin);
    return attack.targets.slice(0,count).map(m=>m.id);
  }
  function advance(ms=tick) {
    field.now+=ms;
    field.phaseMs+=ms;
    attack.step(ms);
    field.advancePlayerPhase();
  }
  return {field,attack,select,advance,events,missiles};
}

function admission(id) {
  const {field,attack}=arena();
  const record=attack.prepared.get(id);
  const state={store:field.store,hooks:{isBlocked:()=>false,validateCast:()=>null},scene:{simulation:field.simulation},
    effects:{},utilityController:{events:{error:()=>null}},stateController:{hasSource:()=>false},states:new Map([[id,{cooldown:0}]])};
  const fieldLimit=[0,2].map(bits=>{
    field.simulation.fieldLimit=bits;
    return SkillSystem.prototype.castStateError.call(state,skills[id],info(id));
  });
  if (id===BIRD) return {id,fieldLimit};
  const movement={};
  for(const pose of ['ground','air','swim','ladder']) {
    field.simulation.state=pose;
    movement[pose]=attack.actorError(record,info(id));
  }
  field.simulation.state='ground';
  field.attackSkill=skills[id];
  field.startPose(record.action,'attack');
  return {id,fieldLimit,movement,kind:record.spec.kind,projectile:record.projectile,
    lines:skillLineCount(info(id)),action:record.action,releaseMs:field.attackReleaseMs,
    durationMs:field.attackDurationMs,rectangle:attack.usesRectangle(record)};
}
const admissions=ids.map(admission);
assert.deepEqual(admissions.map(v=>!!v.fieldLimit[1]),[false,true,false,false]);
assert.ok(admissions.slice(0,3).every(v=>v.action==='shoot2' && v.lines===1));
const targets=(id,xs,facing=1)=>arena(xs.map(x=>mob(x,x))).select(id,{...caster,facing});
const pack=[400,90,120,180,240,140,300];
const selection={
  erupt:targets(ERUPT,[-211,-210,-1,0,209,210]),
  left:targets(PIERCE,[-421,-420,-66,-65,70],-1),
  right:targets(PIERCE,[64,65,419,420]),
  pierce:targets(PIERCE,pack),
  iceNoPrimary:targets(ICE,[-1,0,63]),
  iceBeyondRay:targets(ICE,[400,430,549,550]),
  ice:targets(ICE,[180,92,120,-58,239,242,253]),
  icePrimaryCanDrop:targets(ICE,[105,10,15,20,25,30,35]),
};
assert.deepEqual(selection.erupt,[0,-1,209,-210]);
assert.deepEqual(selection.right,[65,419]);
assert.deepEqual(selection.iceBeyondRay,[400,430,549]);
assert.deepEqual(selection.iceNoPrimary,[]);
assert.equal(selection.icePrimaryCanDrop.includes(105),false);

function cast(id,mobs,chargeMs=-1,invalidate=false) {
  const {field,attack,advance,events,missiles}=arena(mobs);
  attack.begin(skills[id],info(id),null,chargeMs);
  while (field.now<1500) {
    advance();
    if(invalidate && missiles.length) {
      mobs[0].deaths++;
      invalidate=false;
    }
  }
  return {events,missiles,freeze:mobs.map(freezeMs)};
}
const examples={
  erupt:cast(ERUPT,[mob('near',5),mob('behind',-200)]),
  ice:cast(ICE,[mob('main',120),mob('splash',230),mob('behind',-20)]),
  pierce:cast(PIERCE,[mob('near',80),mob('far',400)],1000),
  stale:cast(ICE,[mob('respawn',250)],-1,true),
};
assert.equal(examples.stale.events.length,0);
assert.equal(examples.erupt.missiles.length,0);
assert.equal(examples.ice.missiles.length,3);
assert.equal(examples.pierce.missiles.length,2);
const recipients=[{}, {boss:1}, {elemAttr:'I1'}, {elemAttr:'I2'}, {elemAttr:'I3'}, {physicalImmune:true},{magicImmune:true}];
const status=recipients.map(flags=>{
  const run=cast(ICE,[mob('ice',120,0,flags)]);
  return {flags,amount:run.events[0].amount,freezeMs:run.freeze[0]};
});
assert.deepEqual(status.map(v=>v.freezeMs),[6000,0,0,0,6000,0,6000]);

// Exercise charge admission, release/cancellation and the actual post-release shot clocks.
function hold(length,exit='release') {
  const {field,attack,advance,events,missiles}=arena(pack.map(x=>mob(x,x)));
  let calls=0, commits=0;
  const phases=[];
  field.skillAttackError=()=>exit==='seal'?'simulated seal':null;
  const system={hit(){},store:field.store,scene:field.scene,hooks:{gameplay:()=>field},
    costs:{error:()=>null,consume(){calls++;return null},projectilePAD:0,projectileId:2061000},
    resources:{
      phasePath:(s,path)=>s.visuals[path]?path:null,sequence:(_,path)=>path,
      playSequence(path,subject,{loop}) {phases.push([path,Boolean(loop)]);return {path}},
      sound(){},stop(){},stopSound(){},
    },publishCast(){commits++}};
  field.scene.simulation=field.simulation;
  const ctrl=new SkillCombatController(system);
  ctrl.cast(skills[PIERCE],info(PIERCE),30);
  assert.ok(field.simulation.movementLocked);
  for(let ms=0;ms<length;ms+=tick) ctrl.step(tick);
  assert.equal(calls+commits+events.length,0);
  if(exit==='death') field.phase='dead';
  if(exit==='ladder') field.simulation.state='ladder';
  if(exit==='ladder'||exit==='death') ctrl.step(tick);
  else ctrl.release(PIERCE);
  assert.equal(ctrl.held,null);
  assert.equal(ctrl.release(PIERCE),false);
  const phase=field.phase;
  if(phase==='attack') while(field.now<1500) advance();
  return {length,exit,phase,calls,commits,phases,chargeMs:attack.chargeMs,
    targetOrder:missiles.map(s=>s.target),damage:events.map(e=>e.amount)};
}
const holds=[0,30,480,990,1020,2010].map(t=>hold(t)).concat(
  ['death','ladder','seal'].map(reason=>hold(480,reason)));
assert.deepEqual(holds.map(r=>r.chargeMs),[30,30,480,990,1000,1000,-1,-1,-1]);
for(const test of holds) {
  const ok=test.exit==='release';
  assert.equal(test.calls,Number(ok));
  assert.equal(test.commits,Number(ok));
  assert.deepEqual(test.targetOrder,ok?selection.pierce:[]);
  assert.equal(test.damage.length,ok?6:0);
  assert.equal(new Set(test.damage).size,Number(ok));
}

// A real SkillSummons record owns the independent attack clock. Simulate only the
// visual slot lifetime, expiry hooks and availability of an already learned skill.
const clips=new Map(Object.entries(summonMs).map(([action,durationMs])=>[
  'summon/'+action,{action,descriptor:{durationMs}},
]));
const bird=()=>createSummon(skills[BIRD],info(BIRD),clips);
function scan() {
  const r=Object.assign(bird(),{x:-60,y:-60});
  const pick=mobs=>selectSummonTarget(r,mobs,caster)?.id??null;
  const r270=mob('edge',234,-97);
  const farther=mob('farther',-260,-40);
  const ten=Array.from({length:10},(_,idx)=>mob(idx,80+idx));
  return {movement:r.movement,edge270:summonInRange(r,r270),edge271:summonInRange(r,mob('outside',235,-97)),
    fartherAlone:pick([farther]),nearOutOfReach:pick([mob('near',199,95),farther]),
    eleventhNearest:pick([...ten,mob('last',2)]),invincibleIsCandidate:pick([mob('blocked',5,0,{invincible:1})])};
}
const acquisition=scan();
assert.deepEqual(acquisition,{movement:'circle',edge270:true,edge271:false,
  fartherAlone:'farther',nearOutOfReach:null,eleventhNearest:0,invincibleIsCandidate:'blocked'});
function summon(mode) {
  const group=[mob('target',100),mob('oldNeighbour',120),
    mob('newNeighbour',370),mob('boss',375,0,{boss:1}),mob('resist',380,0,{elemAttr:'I2'}),
    mob('reserve',400),mob('extra',410)];
  const {field,attack,events}=arena(group);
  const poses=[],impacts=[];
  const sys={scene:{simulation:field.simulation},hooks:{gameplay:()=>field},level:()=>30,
    startBuff(){},effects:{remove(){},releaseOwner(){}},recompute(){},
    resources:{stop(){},playSequence(seq,r,opts){
      poses.push([field.now,seq.action,+r.x.toFixed(4),+r.y.toFixed(4),r.target?.id??null]);
      return {remaining:opts.loop?Infinity:seq.descriptor.durationMs};
    }}};
  const r=bird(), manager=new SkillSummons(sys);
  field.worldSkillView={mobs:[]};
  field.externalSkillImpact=(skill,level,origin)=>{
    const count=attack.external(skill,level,origin);
    impacts.push({time:field.now,elapsed:r.attackMs,target:r.targetId,center:attack.externalContext.center.id,
      box:[attack.body.left,attack.body.top,attack.body.right,attack.body.bottom],
      ids:attack.targets.slice(0,count).map(m=>m.id)});
  };
  manager.add(r);
  manager.cast(r);
  const lifetime=r.remainingMs;
  // Start a simultaneous charge state on the player, without owning the summon timer.
  field.phase='hold';
  for(let t=tick;t<=5400;t+=tick) {
    field.now=t;
    if(r.slot) r.slot.remaining-=tick;
    if(t===1230) field.worldSkillView.mobs=group;
    if(t===1500) {
      field.simulation.x=50;
      if(mode==='cancel') manager.cancel(BIRD);
      if(mode==='expire') r.remainingMs=tick; // Exercise the expiry branch in one frame.
      const target=group[0];
      target.x+=250;
      target.body.left+=250;
      target.body.right+=250;
      if(mode==='dead') target.alive=false;
      if(mode==='reused') target.deaths++;
    }
    manager.step(tick);
  }
  return {mode,lifetime,poses,impacts,events,freeze:group.map(freezeMs),active:manager.active(BIRD)};
}
const summons=['move','dead','reused','cancel','expire'].map(summon);
const [moving,dead,reused,cancelled,expired]=summons;
assert.equal(moving.lifetime,200000);
assert.deepEqual(moving.impacts.map(r=>[r.time,r.elapsed]),[[2640,1440],[4470,1440]]);
assert.deepEqual(moving.impacts[0].box,[250,-60,450,60]);
assert.deepEqual(moving.impacts[0].ids,['target','newNeighbour','boss','resist']);
assert.deepEqual(moving.freeze,[4000,4000,4000,0,0,0,0]);
assert.deepEqual(dead.impacts[0].ids,['newNeighbour','boss','resist','reserve']);
assert.deepEqual(reused.impacts,moving.impacts);
for(const stopped of [cancelled,expired]) {
  assert.equal(stopped.active,false);
  assert.deepEqual(stopped.events,[]);
  assert.deepEqual(stopped.impacts,[]);
}

const report={commit,tick,input,reach,admissions,selection,examples,status,holds,acquisition,summons};
const evidence=resolve(here,'openms.json');
const data=JSON.stringify(report,null,2)+'\n';
if(args.includes('--write')) writeFileSync(evidence,data);
assert.equal(readFileSync(evidence,'utf8').replaceAll('\r\n','\n'),data,'OpenMS crossbow evidence differs');
console.log('OpenMS crossbow OK',commit,ids.join(','));
