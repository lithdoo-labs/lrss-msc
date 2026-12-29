// Local, headless OpenMS comparison. Time zero is release for flight samples.
// The isolated publication check is logged separately. No gameplay files are imported from WT/BB.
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

function run(id, xs, {rolls=[101,206,315], y=72, change, shadow=false}={}) {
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
      calls.push([time,mob.x,hit.line,amount]);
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
    attack.context.temporary = {shadowPartner:shadow,shadowPartnerSkill:50};
  };
  attack.prepareVenomDamage = attack.onPositiveHit = () => {};
  attack.damage = {dot:()=>0,generate(_skill,_info,_mob,ctx){
    this.critical = ctx.line===1;
    return Math.floor(rolls[ctx.line]*ctx.skillPercentScale);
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
    if (time===150 && change==='move') mobs[0].x += 40;
    if (time===150 && change==='respawn') mobs[0].deaths++;
    if (time===150 && change==='death') mobs[0].alive = false;
    if (time===350 && change==='move') mobs[0].x += 20;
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
  return {shots,stars,midpoints,arrivals,calls,numbers,requests,audio,visuals};
}

const multi=4111005, triple=4121007;
const runs = {
  emptyMulti:run(multi,[]), emptyTriple:run(triple,[]),
  multi:run(multi,[365,115,215]), seven:run(multi,[365,165,315,115,265,215,90]),
  triple:run(triple,[265]), mixed:run(triple,[265],{rolls:[101,0,315]}),
  miss:run(triple,[265],{rolls:[0,0,0]}),
  diagonal:run(triple,[265],{y:12}), moving:run(triple,[265],{change:'move'}),
  dead:run(triple,[265],{change:'death'}), replaced:run(triple,[265],{change:'respawn'}),
  shadowTriple:run(triple,[265],{shadow:true}), shadowMulti:run(multi,[265],{shadow:true}),
};
const at = rows=>rows.map(row=>row[0]);
const t=runs.triple;
assert.deepEqual(t.stars,[[0,300,265,58],[120,300,265,72],[240,300,265,86]]);
assert.deepEqual(t.midpoints,[[150,0,165,65],[270,1,165,72],[390,2,165,79]]);
assert.deepEqual(at(t.calls),[300,300,300]);
assert.deepEqual(at(t.arrivals),[300,420,540]);
assert.deepEqual(at(t.numbers),[300,420,540]);
assert.deepEqual(t.numbers.map(r=>r[5]),[47,17,-13]);
assert.deepEqual(t.audio,[['publish','Use'],[300,'Hit']]);
assert.equal(t.visuals.filter(v=>v[1]==='hit/0').length,1);
assert.equal(runs.multi.shots.length,3);
assert.equal(runs.multi.visuals.filter(v=>v[1]==='ball').length,3);
assert.deepEqual(runs.multi.audio,[['publish','Use']]);
assert.equal(runs.seven.shots.length,6);
assert.equal(runs.diagonal.shots[0][4],313);
assert.deepEqual(runs.moving.numbers.map(r=>r[4]),[305,325,325]);
assert.deepEqual(runs.moving.arrivals,t.arrivals);
assert.equal(runs.shadowTriple.stars.length,3);
assert.equal(runs.shadowTriple.calls.length,6);
assert.equal(runs.shadowMulti.calls.length,2);
assert.deepEqual(at(runs.mixed.numbers),at(t.numbers));
assert.equal(runs.miss.numbers.length,3);
for (const r of [runs.emptyMulti,runs.emptyTriple,runs.miss,runs.dead,runs.replaced]) {
  assert.equal(r.requests.length,0);
  assert.equal(r.audio.length,1);
  if (r!==runs.miss) assert.equal(r.numbers.length,0);
}
process.stdout.write(JSON.stringify(runs));
