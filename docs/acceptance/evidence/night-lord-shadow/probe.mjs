// Offline OpenMS, with substitute ports for graphics, sample playback, and damage rolls.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const base = process.argv[2];
const data = JSON.parse(readFileSync(0, 'utf8'));
const disabled = 'data:text/javascript,' + encodeURIComponent(`
  class Disabled {constructor(){throw new Error('no graphics in this probe')}}
  export { Disabled as Container, Disabled as Sprite, Disabled as Texture, Disabled as Text,
    Disabled as Graphics, Disabled as ImageSource, Disabled as Rectangle, Disabled as Assets,
    Disabled as Application, Disabled as BitmapText, Disabled as RenderTexture, Disabled as Matrix,
    Disabled as ColorMatrixFilter, Disabled as Point, Disabled as Mesh, Disabled as TilingSprite };`);
registerHooks({resolve(name,ctx,next){
  return name==='pixi.js'?{url:disabled,shortCircuit:true}:next(name,ctx);
}});
const source = p => import(pathToFileURL(resolve(base,'client/src',p+'.js')));
const {SkillAttack} = await source('skills/skill-attack');
const {SkillCombatController} = await source('skills/skill-combat-controller');
const {SkillSystem} = await source('skills/skill-system');
const {SkillResources} = await source('skills/skill-resources');
const {CombatPresentation} = await source('combat/combat-presentation');
const {COMBAT_SKILLS} = await source('skills/skill-combat-rules');
const create = (Type, props) => Object.assign(Object.create(Type.prototype), props);
const pool = (length,make) => Array.from({length},make);
const star = 2070007;

const {SkillShadowPresentation} = await source('skills/skill-shadow-presentation');
const {SkillStateController} = await source('skills/skill-state-controller');
const {SkillCosts} = await source('skills/skill-costs');
const {TemporaryStats,temporaryState} = await source('skills/temporary-stats');

function testState() {
  const id = 4111002;
  const skill = {id,actions:[data.action[0]],properties:{},classification:{hooks:[]}};
  const player = {
    container:{visible:true,renderable:true,scale:{x:-1},alpha:0.4}, playback:'once',
    actions:new Map(Object.entries(data.body).map(([name,rows])=>[name,{frames:rows.map((r,i)=>({
      poseAction:r.action??name,poseIndex:r.frame??i,delay:r.delay===undefined?null:Math.abs(r.delay)
    }))}])),
  };
  const scene = {actor:player,simulation:{facing:1},presentation:{x:0,y:100}};
  const effects = new TemporaryStats();
  const state = temporaryState('skill',id);
  const starts = [];
  const system = create(SkillSystem,{
    scene, effects, states:new Map([[id,state]]), catalog:{[id]:skill}, store:{profile:{skills:{}}},
    hooks:{startAction(name){starts.push([name,state.remaining]);}},
    recompute(){effects.recompute();},combatController:{onDeath(){}},worldController:{onDeath(){}},
    utilityController:{},
  });
  const controller = system.stateController = create(SkillStateController,{
    system,beholderElapsed:[],syncVitals(){},
  });
  const cast = rank=>controller.cast(skill,data.levels[rank],rank);
  const stats = effects.derived;
  const active = ()=>[effects.count,state.remaining,stats.shadowPartner,stats.shadowPartnerSkill];
  const ammo = ()=>Object.values(data.skills).map(s=>SkillCosts.prototype.ammunitionQuantity(s.level,stats,false));
  const normalAmmo = ammo();
  const levels = [1,10,11,20,21,30].map(rank=>{
    cast(rank);
    const {x,y,time} = data.levels[rank];
    assert.deepEqual(active(),[1,time*1000,x,y]);
    return [rank,...active()];
  });
  const boostedAmmo = ammo();
  assert.deepEqual([normalAmmo,boostedAmmo],[[3,3],[6,6]]);
  system.advanceTimers(135000);
  const beforeRefresh = active();
  cast(30);
  const refreshed = active();
  assert.deepEqual(refreshed,[1,180000,80,50]);
  assert.ok(starts.every(([action,remaining])=>action==='alert' && remaining>0));

  const presentation = new SkillShadowPresentation(system);
  const proxy = {container:{scale:{}},setPosition(x,y){this.xy=[x,y];},
    setAction(action,playback){this.action=action;this.playback=playback;},seek(ms){this.ms=ms;}};
  presentation.actor=player;
  presentation.records.set(id,proxy);
  const sources=new Map(Object.entries(data.special).map(([name,s])=>[name,
    pool(s.count,(_,i)=>({parts:[name+'/'+i]}))]));
  const actions = presentation.actions(sources,player);
  const aliases = {};
  for(const key of ['avenger','swingO3','darksight','ladder2','rope2','dead']){
    aliases[key]=actions[key].map(f=>[f.parts[0],f.delay]);
  }
  assert.deepEqual(aliases.avenger,[['swingO3/0',720],['swingO3/1',60],['swingO3/2',60]]);
  assert.throws(()=>presentation.actions(sources,{actions:new Map([['avenger',{frames:[{}]}]])}),
    /Missing original Shadow Partner pose/);
  const steps=[];
  function present(action,ms,clock,expected) {
    player.action=action;
    player.actionTimeMs=clock;
    presentation.present(ms);
    const shown=proxy.container.visible;
    assert.deepEqual(shown?proxy.xy:null,expected);
    if(shown){
      assert.deepEqual([proxy.action,proxy.playback,proxy.ms,proxy.container.scale.x,proxy.container.alpha],
        [action,player.playback,clock,player.container.scale.x,player.container.alpha]);
    }
    steps.push({action,ms,clock,facing:scene.simulation.facing,xy:shown?proxy.xy:null,remaining:state.remaining});
  }
  // Only explicit advanceTimers calls tick the buff clock in this presentation fixture.
  present('avenger',0,0,[0,100]);
  present('avenger',100,629,[-15,100]);
  present('avenger',100,630,[-30,100]);
  scene.simulation.facing=-1;
  player.container.scale.x=1;
  present('swingO1',100,393,[0,100]);
  present('swingO1',100,394,[30,100]);
  present('ladder2',100,0,[15,125]);
  present('rope',100,299,[0,150]);
  present('jump',50,1,[7.5,137.5]);
  scene.simulation.facing=1;
  present('fly',100,0,[-11.25,118.75]);
  present('darksight',100,70,[-30,100]);
  present('dead',10,0,null);
  player.container.renderable=false;
  present('stand1',10,0,null);
  player.container.renderable=true;
  scene.actor={...player};
  present('stand1',10,0,null);
  scene.actor=player;
  system.advanceTimers(179999);
  present('stand1',0,10,[-30,100]);
  system.advanceTimers(1);
  present('stand1',0,11,null);
  const expired=active();
  assert.deepEqual(expired,[0,0,0,0]);
  cast(30);
  present('alert',0,0,[-30,100]);
  system.onDeath();
  const death=active();
  assert.deepEqual(death,[0,0,0,0]);
  const darkId=4001003;
  const dark={id:darkId,actions:[],properties:{},classification:{hooks:[]}};
  system.catalog[darkId]=dark;
  system.states.set(darkId,temporaryState('skill',darkId));
  // Only check family isolation. The synthetic timer is not a claim about cast admission.
  controller.configure(dark,20,{x:1,time:200});
  cast(30);
  assert.equal(effects.count,2);
  controller.cancelFamily('dark-sight');
  const afterReveal=active();
  assert.deepEqual(afterReveal,refreshed);
  controller.cancelFamily('shadow-partner');
  assert.deepEqual(active(),expired);
  const entry={rank:30,ranks:new Map(),phases:new Map(),
    visuals:new Map([['effect','effect'],['effect0','effect0']])};
  const resources=create(SkillResources,{records:new Map([[id,entry]])});
  resources.indexPhases({...skill,levels:data.levels},entry);
  const usePhase=resources.selectSequence(skill,'Use',30);
  assert.equal(usePhase,'effect');
  return {levels,starts,normalAmmo,boostedAmmo,beforeRefresh,refreshed,expired,death,
    afterReveal,usePhase,actionsChecked:Object.keys(actions).length,aliases,steps};
}

function run(id, xs, {y=72, expire=false}={}) {
  const draws=[], rolls=[101,80,206,12,315,8];
  const buffs={shadowPartner:80,shadowPartnerSkill:50};
  const cfg = data.skills[id], info = cfg.level;
  const paths = ['effect', ...(cfg.fields.includes('ball')?['ball']:[]), ...(cfg.hitMs?['hit/0']:[])];
  const skill = {id,levels:{30:info},visuals:Object.fromEntries(paths.map(p=>[p,{}]))};
  const entry = {rank:30, ranks:new Map(), phases:new Map(), visuals:new Map(paths.map(p=>[p,p])),
    sounds:new Map(cfg.soundKeys.map(name=>[name,{name,users:0}]))};
  const origin = {x:0,y:100,facing:1};
  let time = 'publish';
  const audio=[], visuals=[], calls=[], numbers=[], arrivals=[], requests=[];
  const resources = create(SkillResources, {
    hooks:{audio:{context:{state:'running'},start(sound){audio.push([time,sound.name]);return {};}},
      report(error){throw error;}},
    voices:new Set(), records:new Map([[id,entry]]),
    playSequence(path, target, options) {
      visuals.push([time,path,target.x,target.y,options.delayMs??0,options.spreadY??0]);
      return {};
    },
  });
  resources.indexPhases(skill,entry);
  const system = create(SkillSystem, {
    catalog:{[id]:skill},resources,scene:{simulation:origin},level:()=>30,
    controllerFor:()=>({}),states:new Map([[id,{}]]),
  });
  system.publishCast(skill,info,30);
  time = 0;
  const display = create(CombatPresentation, {
    owner:{},scene:{addWorldContainer(){},removeWorldContainer(){}},
    slots:pool(24,()=>({container:{},age:1000})), numberPlacement:{},next:0,emitted:0,
    projectileActions:new Map([[star,String(star)]]), projectileHits:new Map(),
    projectileSlots:pool(8,()=>({animation:{
      container:{scale:{}},setAction(){},advance(){},setPosition(x,y){this.x=x;this.y=y;},
    }})),
    layoutDigits(s){numbers.push([time,s.line,s.amount,s.family,s.x,s.y]);},
    updateMagnet(){},
  });
  const mobs = xs.map(x=>({
    alive:true,active:true,hp:10000,deaths:0,x,y:y+10,selectedSkills:[],skillStatus:{projected:{}},
    template:{info:{level:1}},body:{active:true,left:x-10,right:x+10,top:y-10,bottom:y+10},
    presentation:{actions:new Map([['idle',{geometry:[{y:-20}]}]]),action:'idle',frame:0},
  }));
  const controller = create(SkillCombatController,{system,projectileOptions:{}});
  const field = {
    combat:{weaponType:47},store:{profile:{job:412}},mobs,simulation:origin,
    hooks:{skillLevel:()=>8,skillInfo:()=>({range:200}),
      onSkillProjectile:s=>controller.projectile(s), onProjectile:s=>display.onProjectile(s)},
    damageGenerator:{beginTarget(){},next(){return 0;}},
    // Observe the proposed line before damage caps and death side effects.
    damageTarget(mob,amount,hit){
      calls.push([time,mob.x,hit.line,amount,hit.critical]);
      display.onSkillDamageLine(mob,amount,hit);
      mob.hp -= amount;
    },
  };
  system.hooks = {gameplay:()=>field};
  const attack = new SkillAttack(field);
  attack.onHit = (key,mob)=>{requests.push([time,key,mob.x]);system.hit(key,mob);};
  // Inject predetermined damage. Keep upstream line multiplication, reservation, flight and resolution.
  attack.use.projectileId = star;
  attack.prepareDamageContext = () => {
    attack.context.rank = 30;
    attack.context.temporary = buffs;
  };
  attack.prepareVenomDamage = attack.onPositiveHit = () => {};
  attack.damage = {dot:()=>0,generate(_skill,_info,_mob,ctx){
    const n=draws.length%rolls.length;
    this.critical=n===2 || n===5;
    draws.push([ctx.line,ctx.skillPercentScale,rolls[n],this.critical]);
    return Math.floor(rolls[n]*ctx.skillPercentScale);
  }};
  const spec = COMBAT_SKILLS.get(id);
  assert.ok(spec?.projectile);
  const record = {skill,info,spec,rank:30,projectile:true};
  const count = attack.impactTargets(record,origin);
  attack.generate(record,count,origin,'player');
  const shots = attack.shots.filter(s=>s.active).map(s=>[s.startX,s.startY,s.endX,s.endY,s.duration,s.count]);
  const stars = display.projectileSlots.filter(s=>s.active).map(s=>[s.delay,s.duration,s.x+s.dx,s.y+s.dy]);
  const midpoints = [];
  for (time=1; time<=1600; time++) {
    if (expire && time===1) buffs.shadowPartner=buffs.shadowPartnerSkill=0;
    display.update(1);
    attack.step(1);
    for (const [i,slot] of display.projectileSlots.entries()) {
      if (slot.active && slot.age===slot.duration/2) midpoints.push([time,i,slot.animation.x,slot.animation.y]);
      if (!slot.active && slot.flying) {
        arrivals.push([time,i,slot.animation.x,slot.animation.y]);
        slot.flying=false;
      }
    }
  }
  return {draws,shots,stars,midpoints,arrivals,calls,numbers,requests,audio,visuals};
}

const basics=[];
const basic = new SkillAttack({
  hooks:{derivedStats:()=>({shadowPartner:80})},impactStats:{},damageTarget:(_,n)=>basics.push(n),
});
basic.onPositiveHit=basic.advanceCounters=()=>{};
for(const amount of [0,1,2,101,206,315]) basic.basicHit({},amount);
assert.deepEqual(basics,[0,1,80,164,252]);
const state = testState();
const triple=run(4121007,[265]);
const multi=run(4111005,[265]);
const sixTargets=run(4111005,[115,165,215,265,315,365]);
const noTarget=run(4121007,[]);
const expired=run(4121007,[265],{expire:true});
assert.deepEqual(expired,triple);
assert.deepEqual(triple.calls.map(r=>r[3]),[101,206,315,40,6,4]);
assert.deepEqual(triple.calls.map(r=>r[4]),[false,true,false,false,false,true]);
assert.equal(triple.stars.length,3);
assert.equal(triple.numbers.length,6);
assert.equal(triple.requests.length,1);
assert.equal(sixTargets.calls.length,12);
assert.equal(multi.calls.length,2);
process.stdout.write(JSON.stringify({state,basics,triple,multi,sixTargets,noTarget,expiryAt1msSame:true}));
