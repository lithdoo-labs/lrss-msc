import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {readReactorTemplate} from '../../../src/content/map/reactor.mjs';
import {mobWorldOrderKey} from '../../../src/content/map/world-order.mjs';
import {createReactor} from '../../../src/simulation/map/reactor.mjs';
import {footholdYAtX} from '../../../src/simulation/movement/foothold-collision-plan.mjs';
import {addEncounter} from './boss-plan.mjs';
import {projectRoot,sha256} from './content.mjs';
import {resourceEntry} from './skill-content.mjs';

const upper = [[-599,-584],[-535,-584],[-284,-586],[-220,-586],[-113,-538],[-49,-538]];
const floor = {layer:5,platform:0};
const patrol = {left:-720,right:120};
const small = '8500003', large = '8500004';

// A small mine can occupy any of the three platforms, regardless of its slot index.
export function clockInsertionKeys(slots) {
  return slots.flatMap(({orderKey,pool},sourceOrder)=>pool==='upper' ?
    [19,20,15].map(platform=>mobWorldOrderKey({placementId:orderKey.stableOwnerId,sourceOrder,
      depthAnchor:{layer:3,platform}})) : [orderKey]);
}

export function clockSlots({mapId,sequence,x,y,clockSpeed,mineSpeed}) {
  assert.equal(mapId,'220080001');
  assert.deepEqual(sequence,['8500000','8500001','8500002']);
  return [...sequence,...Array(4).fill(small),...Array(4).fill(large)].map((templateId,i)=>{
    const mine = i>=3, fixed = templateId===small, cast = i===1 || mine;
    const depthAnchor = fixed ? {layer:3,platform:19} : floor;
    const orderKey = mobWorldOrderKey({placementId:'boss:'+templateId+':'+i,sourceOrder:i,depthAnchor});
    const capabilities = {initial:i===0,goal:!mine,motion:'fixed',damage:true,contact:true,cast,aim:cast,control:false};
    if (i===1) Object.assign(capabilities,{motion:'ground',speed:clockSpeed,first:'attack1',hpDivisor:100,
      bounds:patrol,footOffset:-1});
    if (i===2) Object.assign(capabilities,{motion:'fly',hpDivisor:40,bounds:{left:-905,right:231,top:-650,bottom:-235}});
    if (templateId===large) Object.assign(capabilities,{motion:'ground',speed:mineSpeed});
    return {templateId,x,y,depthAnchor,orderKey,capabilities,...(mine && {part:'summon',pool:fixed?'upper':'lower'})};
  });
}

const paths = (name,first,last)=>Array.from({length:last-first+1},(_,i)=>name+'/'+(first+i));

// Exceptions are exact clip indices. No missing geometry or delay is inferred for a new frame.
function compatibility(i,placement) {
  if (i>=3) return {empty:[...paths('die1',7,8),...paths('attack1',12,13)]};
  const empty = paths('die1',0,[9,7,6][i]);
  if (i!==1) return {empty};
  const delays = Object.fromEntries(paths('skill2',0,14).map(p=>[p,placement.skill2FrameMs]));
  for (const n of [2,3,4]) for (const frame of [0,14]) delays['attack'+n+'/effect/'+frame] = placement.edgeFrameMs;
  return {empty:[...empty,...paths('attack1',32,48),...paths('skill4',3,13)],delays};
}

function catalogOf(data) {
  const catalog = new Map();
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.key && value.sha256) {
      const prior = catalog.get(value.key);
      if (prior) assert.equal(value.sha256,prior.sha256);
      catalog.set(value.key,value);
    } else Object.values(value).forEach(visit);
  }
  visit(data);
  return catalog;
}

function terrain(arena,levels,{x,y},{lt,rb,effectDistance:step}) {
  const segments = arena.footholdCollisionPlan.segments.filter(s=>s.x1<s.x2);
  const ground = segments.filter(s=>s.layer===floor.layer && s.platform===floor.platform).sort((a,b)=>a.x1-b.x1);
  assert.deepEqual(ground.map(s=>s.id),[25,20,21,22,23]);
  ground.forEach((s,i)=>{
    assert.equal(s.y1,-386);
    assert.equal(s.y2,-386);
    if (i) assert.equal(s.x1,ground[i-1].x2);
  });
  assert.equal(footholdYAtX(ground[1],x),y+1);
  Object.assign(levels['200/39'],{pool:'upper',placement:'sample',points:upper.map(([x,y])=>({x,y}))});
  Object.assign(levels['200/40'],{pool:'lower',placement:'divide',points:[],
    floor:{left:ground[0].x1,right:ground.at(-1).x2,worldY:ground[0].y1,...floor}});
  // Count independent jitter choices for every possible (rounded) cast X. Stacked
  // supports have separate tracks, but two segments at a common endpoint share one.
  const jitter = Math.floor(step/3), heights = new Map();
  for (let column=patrol.left+lt[0];column<patrol.right+rb[0]+jitter;column++) {
    const levels = new Set(segments.map(s=>footholdYAtX(s,column)).filter(v=>v!==null));
    heights.set(column,levels.size);
  }
  let capacity = 0;
  for (let origin=patrol.left;origin<=patrol.right;origin++) {
    let count = 0;
    for (let dx=lt[0];dx<rb[0];dx+=step) {
      let maximum = 0;
      for (let j=0;j<jitter;j++) maximum = Math.max(maximum,heights.get(origin+dx+j));
      count+=maximum;
    }
    capacity = Math.max(capacity,count);
  }
  return {lt,rb,step,jitter,capacity};
}

export async function addClock({arena,map,placement,slots,parserRoot,gameRoot,damage,resources}) {
  const t = readReactorTemplate(map.reactor);
  assert.equal(t.templateId,'2201004');
  const hit = t.graph[0].transitions[0];
  assert.equal(hit.duration,1700);
  assert.equal(placement.reactorAt+hit.duration,placement.spawnMs);
  const reactor = createReactor(t.instances[0].key,t.graph,0);
  const data = JSON.parse(execFileSync(process.env.PYTHON ?? 'python',[
    '-B','-X','utf8',resolve(projectRoot,'scripts/extract_clock.py'),'--parser-root',parserRoot,'--out',gameRoot,
  ],{encoding:'utf8',maxBuffer:8*1024**2}));
  const {templates,levels,marker,archives,extras:{attack3}} = data;
  const catalog = catalogOf(data);
  assert.deepEqual(templates.map(t=>t.templateId),[...placement.sequence,small,large]);
  const {effectDistance:step,tracks,delay:after} = attack3;
  assert.deepEqual([attack3.effectType,attack3.randomPos,step,tracks.length],[1,1,300,5]);
  const columns = terrain(arena,levels,placement,attack3);
  const inputs = templates.map((source,i)=>({source,root:resolve(gameRoot,'clock',source.templateId),
    idle:i===2?'fly':'stand',allow:compatibility(i,placement),
    ...(i===1 && {onDemand:Object.keys(source.actions).filter(k=>/^(skill|attack)/.test(k)),
      additional:{attack3:{after,tracks,columns}}})}));
  for (const slot of slots.filter(s=>s.pool)) {
    const {info} = templates.find(t=>t.templateId===slot.templateId);
    assert.equal(info.selfDestruction.action,3);
    slot.capabilities.explosion = {threshold:info.selfDestruction.hp,proximity:{x:28,y:24},delayMs:placement.fuseMs,
      range:{lt:[-65,-100],rb:[65,0]},marker:[{...marker,delay:placement.fuseMs}]};
  }
  const song = await readFile(resolve(gameRoot,'clock/TimeAttack.mp3'));
  const music = {namespace:'resource.Sound',key:'Bgm09/TimeAttack',contentVersion:'sha256:'+sha256(song)};
  resources.push(resourceEntry(music.namespace,music.key,'audio/mpeg',song));
  const {kind,title,sequence,reactorAt,spawnMs,attackIntervalMs,cleanseDelayMs,clearOnStage} = placement;
  const event = {kind,title,sequence,reactorAt,reactor,idleFrames:hit.sequence[0].frame,spawnMs,
    attackIntervalMs,cleanseDelayMs,clearOnStage,music};
  await addEncounter(arena,event,inputs,slots,damage,resources,{catalog,levels,first:sequence[0],reactor:{first:'8500000'}});
  const points = arena.boss.spells['200/39'].points;
  assert.equal(points.length,upper.length);
  assert.deepEqual(points.map(p=>[p.layer,p.platform]),[19,19,20,20,15,15].map(platform=>[3,platform]));
  arena.sourceSha256 = sha256(JSON.stringify([arena.sourceSha256,placement,damage,data,slots,music]));
  return archives;
}
