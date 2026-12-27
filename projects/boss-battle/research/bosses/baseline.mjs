// Read-only measurements with an existing BB bundle. Never builds a map or writes to the product.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {createMapHost} from '../../systems/boss-map/runtime.mjs';
import {equipLoadout} from '../../systems/boss-map/skill/loadout.mjs';
import {receivers} from '../../systems/boss-map/boss/combat.mjs';
import {fly} from '../../systems/boss-map/boss/motion.mjs';
import {scaledStats} from '../../systems/game-settings/encounters.mjs';
import {buildArrivalMovementState} from '../../../../src/simulation/map/portal.mjs';
import {createMovementStateForMap} from '../../../../src/simulation/movement/movement-step.mjs';
import {readReactorTemplate} from '../../../../src/content/map/reactor.mjs';
import {createReactor,setReactorState,sampleReactor} from '../../../../src/simulation/map/reactor.mjs';
import {validateMobData} from '../../../../src/presentation/components/ms-mob/src/validate.mjs';
import {groundColumns, intersectsGroundAreas} from '../../../../src/simulation/contact/ground-areas.mjs';

const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const dist = process.argv[2] ?? 'projects/boss-battle/dist';
const bundle = readFileSync(resolve(dist, 'installation-bundle.json'));
const content = JSON.parse(bundle).content;
const report = JSON.parse(readFileSync(resolve(dist, 'build-report.json')));
const entry = (type, key) => JSON.parse(Buffer.from(content.find(e =>
  e.namespace === 'struct.BossBattle'+type && e.key === key).body,'base64'));
const tower = entry('Field', 'map220080001'), cave = entry('Field', 'map230040420');
if (tower.boss || cave.boss) throw new Error('Requires the baseline maps without encounters');
const measure = {
  bundleSha256: createHash('sha256').update(bundle).digest('hex'),
  contentCount:content.length, installation:report.installationSize, skillCache:report.skillCache,
  scenes:report.skillAudit.scenes.filter(s => [tower.mapId, cave.mapId].includes(s.map)),
};
function makeHost(map, role, low=false) {
  const field = role === 'dragon-knight' ? map : equipLoadout(map,entry('Loadouts',role));
  const point = map.portals[0];
  const arrival = low ? createMovementStateForMap({worldX:93,worldY:168,layer:4,platform:0,
    segments:field.footholdCollisionPlan.segments,mapEnvironment:field.mapEnvironment}) :
    buildArrivalMovementState(point,field.footholdCollisionPlan,
    {mapEnvironment:field.mapEnvironment,facing:'right'});
  const host = createMapHost(field,arrival);
  const step = (held=[],jumpPressed=false,ticks=1,presses=[],combat=null) =>
    host.publish({viewport:{width:1000,height:700},ticks,held,jumpPressed,presses,combat},()=>{}).movement;
  step([],false,8);
  return {host,step};
}
function target(id, x, y) {
  const folder = id === '8500000' ? 'papulatus' : 'pianus';
  const {lt, rb} = load(folder+'/'+id+'.json').mob.stand[0];
  return {key:id,active:true,alive:true,boss:true,spawnedAt:20,worldX:x,worldY:y,
    body:{left:x+lt[0],right:x+rb[0],top:y+lt[1],bottom:y+rb[1]}};
}
const orb = target('8500000',-410,-387);
const fish = Object.values(load('pianus/field.json').life).map(v=>target(v.id,v.x,v.cy));

function trial(map, role, location, key, immunity, testOrb=orb) {
  const {host,step} = makeHost(map,role,location==='FH29');
  let m = host.state.movement;
  if (location === 'FH6') {
    for (let i=0; i<220 && !(m.mode==='climb' && m.worldY<=-665); i++) m=step(['right','up'],i===64);
    m=step(['right','south'],true);
    for (let i=0; i<200 && !m.grounded; i++) m=step(['right']);
    for (let i=0; i<200 && m.grounded && m.worldX < -535; i++) m=step(['right']);
    for (let i=0; i<10; i++) m=step();
  }
  const combat = immunity ? receivers({time:2600,seed:42,
    mobs:[{...orb,part:'target',hp:16000,immunity:{id:immunity,until:4000}}]},
    {damage:{min:3000,max:3000}}) : {receivers:map===tower?[testOrb]:fish,evaluate:()=>3000};
  const hits=[];
  for(let i=0;i<160;i++) {
    step([],false,1,i===0?[key]:[],combat);
    for(const q of host.state.requests??[]) hits.push({tick:i+1,id:q.id,targets:q.targets});
  }
  host.close();
  return {role, location, x:m.worldX,y:m.worldY, key,immunity,hits};
}
measure.tower = ['dragon-knight','brawler','ice-lightning','fire-poison','blaze-wizard'].map(role =>
  trial(tower,role,'FH6',role==='brawler'?'rightBumper':'leftBumper'));
measure.scriptY = measure.tower.map(({role,key}) =>
  trial(tower,role,'FH6',key,undefined,target('8500000',-410,-400)));
measure.scriptY.push(trial(tower,'dragon-knight',tower.mapId,'north',undefined,target('8500000',-410,-400)));
measure.immunity = [140,141].map(id=>trial(tower,'ice-lightning','FH6','leftBumper',id));
measure.roar = [tower,cave].map(map => trial(map,'dragon-knight',map.mapId,'north'));
measure.roar.push(trial(cave,'dragon-knight','FH29','north'));
measure.burster = trial(tower,'dragon-knight','FH6','rightBumper');

measure.columns = fish.map(({key,worldX,worldY}) => {
  const {range} = load('pianus/'+key+'.json').mob.attack2.info;
  const points = groundColumns(cave.footholdCollisionPlan.segments,worldX,worldY,range);
  const offset = (range.lt[0]+range.rb[0])/2;
  const recentered = groundColumns(cave.footholdCollisionPlan.segments,worldX+offset,worldY,range);
  const valid = points.filter(Boolean).length;
  const distribution = {};
  for (let mask=0;mask<2**points.length;mask++) {
    const selected=points.filter((_,i)=>mask & (1<<i));
    if (selected.length!==range.attackCount) continue;
    const n = selected.filter(Boolean).length;
    distribution[n]=(distribution[n]??0)+1;
  }
  const hit = (p,x)=>intersectsGroundAreas([p],range,'left',{left:x-10,right:x+10,top:p.worldY-50,bottom:p.worldY});
  return {key,valid,distribution,recentered,columns:points.map(p=>p?{sample:p.worldX,y:p.worldY,
    center:p.worldX+offset,hitSample:hit(p,p.worldX),hitCenter:hit(p,p.worldX+offset)}:null)};
});
const info=load('papulatus/8500002.json').mob.info;
measure.flight=[info,{...info,flySpeed:0,hpRecovery:0}].map(spec=>{
  const m={worldX:-410,worldY:-387,vx:0,vy:0};
  fly(m,{seed:42},{...tower,boss:{flyForce:120000,flySpeed:200}},{worldX:-800,worldY:-600},spec);
  return {x:String(m.worldX),y:String(m.worldY),recovery:String(scaledStats(spec,40).hpRecovery)};
});
// Synthetic declarations only. Pixel digests stand in for versions. No image or display node is produced.
const numeric = d => Object.keys(d).filter(k=>/^\d+$/.test(k)).map(k=>d[k]);
const {clock,reactor} = load('papulatus/field.json');
const idle=numeric(clock[0]), hit=numeric(clock[0].hit), final=numeric(clock[1]);
const rec=readReactorTemplate({formatVersion:1,templateId:'2201004',
  frames:[...idle,...hit,...final].map(({delay,canvas,origin},i)=>({key:'probe.'+i,
    width:canvas.w,height:canvas.h,sha256:canvas.rgba,origin,delay})),
  states:[{frame:0,transitions:[{to:1,frames:hit.map((_,i)=>idle.length+i)}]},
    {frame:idle.length+hit.length,transitions:[]}],
  placements:[{...reactor[0],mapId:tower.mapId,index:0}]});
const instance=setReactorState(createReactor(rec.instances[0].key,rec.graph,0),1,2000);
measure.reactor=[0,199,200,1399,1400,1699,1700].map(dt=>({dt,...sampleReactor(instance,2000+dt)}));
function admission(id, mob, names, reuse) {
  const keys=new Map();
  const actions=Object.fromEntries(names.map(a=>[a,{sourceFacing:'left',
    playback:{mode:['stand','move','fly'].includes(a)?'loop':'once'},
    frames:numeric(mob[a]).map(({delay,origin,canvas},i)=>{
      const {w,h,rgba}=canvas;
      const key='mob/'+id+'/'+a+'/'+i;
      const identity=w+'/'+h+'/'+rgba;
      if (!keys.has(identity)) keys.set(identity,key);
      return {durationMs:delay??null,origin,width:w,height:h,
        resource:{namespace:'resource.Mob',key:reuse?keys.get(identity):key,contentVersion:'sha256:'+rgba}};
    })}]));
  const data={presentation:{sceneEpoch:1,bodyKey:'probe'},actions,mirroring:'fixed',auxiliaryResources:[]};
  let status='OK';
  try {validateMobData(data)} catch(e) {status=e.message}
  return {id,names,reuse,status};
}
measure.admission=[];
for (const id of ['8500001','8510000','8520000']) {
  const mob=load((id==='8500001'?'papulatus/':'pianus/')+id+'.json').mob;
  const base=['stand','move','hit1','die1'].filter(k=>mob[k]);
  const ordinary=Object.keys(mob).filter(k=>k.startsWith('attack'));
  for (const names of [base,...ordinary.map(a=>[a]),base.concat('attack1'),base.concat(ordinary)]) {
    for (const share of [false,true]) measure.admission.push(admission(id,mob,names,share));
  }
}
measure.admission.push(admission('8500004',load('papulatus/skills.json').summons['8500004'].mob,['jump'],true));
console.log(JSON.stringify(measure,null,2));
