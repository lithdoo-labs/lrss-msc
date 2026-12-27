import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {mobWorldOrderKey} from '../../../src/content/map/world-order.mjs';
import {footholdYAtX} from '../../../src/simulation/movement/foothold-collision-plan.mjs';
import {groundColumns} from '../../../src/simulation/contact/ground-areas.mjs';
import {planEncounters} from './encounters.mjs';
import {addEncounter} from './boss-plan.mjs';
import {catalogOf, effectColumns} from './encounter-art.mjs';
import {projectRoot,sha256} from './content.mjs';

const cave = '230040420', eye = '8510100';
const sides = {
  right:{id:'8510000',x:568,fh:10,platform:6,title:'右鱼王'},
  left:{id:'8520000',x:-459,fh:6,platform:5,title:'左鱼王'},
};
const points = [[0,78],[180,78],...[-304,-200,-96,8,184,272,360,448].map(x=>[x,168])]
  .map(([x,y])=>({x,y}));
const anchor = (layer,platform)=>({layer,platform});
const order = (id,sourceOrder,depthAnchor)=>mobWorldOrderKey({
  placementId:'boss:'+id+':'+sourceOrder,sourceOrder,depthAnchor});

function slots({side}) {
  const {id,x,platform} = sides[side];
  return [id,...Array(10).fill(eye)].map((templateId,i)=>{
    const goal = !i, depthAnchor = goal ? anchor(3,platform) : anchor(4,0);
    const capabilities = {initial:goal,goal,motion:'fixed',damage:true,contact:true,cast:true,aim:false,control:false};
    if (goal) {
      capabilities.hpDivisor=250;
      if (side==='right') capabilities.first='attack1';
    }
    return {templateId,x,y:138,depthAnchor,orderKey:order(templateId,i,depthAnchor),capabilities,
      ...(!goal && {part:'summon',pool:'eye'})};
  });
}

// S determines the supporting floor. Only the VR-clipped damage rectangle determines
// the line width and collision. Preserve all twelve indices until the draw.
export function caveColumns(segments,bounds,x,y,range) {
  const [l,t]=range.lt, [r,b]=range.rb;
  return groundColumns(segments,x,y,range).map((foot,index)=>{
    if (!foot) return null;
    const {worldX:S,worldY:H}=foot;
    const rect={left:Math.max(bounds.left,S+l),right:Math.min(bounds.right,S+r),
      top:Math.max(bounds.top,H+t),bottom:Math.min(bounds.bottom,H+b)};
    if (rect.left>=rect.right || rect.top>=rect.bottom) return null;
    return {index,S,H,worldX:S+(l+r)/2,worldY:H+b,rect};
  });
}

async function compile({arena,map,placement:{side},slots,parserRoot,gameRoot,damage,resources}) {
  const {id,x,fh,title}=sides[side], y=138;
  const origin=map.life.find(m=>String(m.id)===id);
  assert.deepEqual([origin.x,origin.cy,origin.fh,origin.f],[x,y,fh,0]);
  const segments=arena.footholdCollisionPlan.segments;
  assert.equal(footholdYAtX(segments.find(s=>s.id===fh),x),y);
  const data=JSON.parse(execFileSync(process.env.PYTHON ?? 'python',['-B','-X','utf8',
    resolve(projectRoot,'scripts/extract_pianus.py'),'--parser-root',parserRoot,'--out',gameRoot,'--side',side],
    {encoding:'utf8',maxBuffer:8*1024**2}));
  const {archives,templates:[fish,child],levels,extras:{attack1:extra},marker,lines}=data;
  assert.deepEqual([fish.templateId,child.templateId,fish.info.skills.length,Object.keys(levels).length],[id,eye,7,7]);
  assert.deepEqual([fish.info.noFlip,child.info.noFlip,child.info.zigzag,child.actions.stand.length],[1,1,1,4]);
  assert.deepEqual([extra.effectDistance,extra.effectType,extra.randomPos,extra.tracks.length],[200,1,1,5]);
  assert.deepEqual([child.info.selfDestruction.action,child.info.selfDestruction.hp],[1,5000]);
  const {attack1,attack2}=fish.attacks;
  assert.equal(!!attack1.doFirst,side==='right');
  attack2.ground=caveColumns(segments,arena.root.data.bounds.sourceBounds,x,y,attack2.range);
  attack2.clipped=true;
  const widths=new Set(attack2.ground.filter(Boolean).map(a=>a.rect.right-a.rect.left));
  for (const width of widths) assert.ok(lines.some(f=>f.width===width));
  for (const slot of slots.slice(1)) slot.capabilities.explosion={threshold:child.info.selfDestruction.hp,
    delayMs:500,range:{lt:[-80,-106],rb:[80,0]},marker:[{...marker,delay:500}]};
  for (const [key,rule] of Object.entries(levels)) {
    if (key.startsWith('200/')) Object.assign(rule,{pool:'eye',placement:'spread',points});
    if (key==='140/5' || key==='141/4') {
      assert.equal(rule.time,35);
      Object.assign(rule,{activeMs:12000,restMs:10000});
    }
  }
  const catalog=catalogOf(data);
  // Use the same zigzag for body frames, contact and damage geometry.
  child.actions.stand=[0,1,2,3,2,1].map(i=>child.actions.stand[i]);
  const base=source=>({source,root:resolve(gameRoot,'pianus',source.templateId),idle:'stand'});
  const columns=effectColumns(segments.filter(s=>s.x1<s.x2),{left:x,right:x},extra.lt,extra.rb,extra.effectDistance);
  const inputs=[{...base(fish),allow:{empty:Array.from({length:9},(_,i)=>'die1/'+i)},
    onDemand:Object.keys(fish.actions).filter(n=>/^(attack|skill)/.test(n)),
    additional:{attack1:{after:attack1.effectAfter+extra.delay,tracks:extra.tracks,columns}}},
    {...base(child),allow:{empty:['attack1/12','die1/7','die1/8']}}];
  const event={kind:'sequence',sequence:[id],side,title,spawnMs:2000,attackIntervalMs:2400,
    cleanseDelayMs:1000,clearOnStage:true,damagePolicy:'pianus'};
  await addEncounter(arena,event,inputs,slots,damage,resources,{catalog,levels,first:id,lines:lines.filter(f=>widths.has(f.width))});
  for (const rule of Object.values(arena.boss.spells)) if (rule.pool) {
    assert.equal(rule.points.length,10);
    assert.deepEqual(rule.points.slice(0,2).map(p=>p.platform),[11,12]);
    assert.ok(rule.points.slice(2).every(p=>p.layer===4 && p.platform===0));
  }
  arena.sourceSha256=sha256(JSON.stringify([arena.sourceSha256,damage,data,event,slots]));
  return archives;
}

// Only the dedicated validation builder supplies these placements. No market option.
export function pianusPlan(side,maps) {
  assert.ok(Object.hasOwn(sides,side));
  const insertionKeys=slots=>slots.flatMap(({orderKey,templateId},i)=>i===0 ? [orderKey] :
    [orderKey,order(templateId,i,anchor(3,11)),order(templateId,i,anchor(3,12))]);
  const registry=new Map([['sequence',{slots,insertionKeys,compile}]]);
  return planEncounters([{kind:'sequence',mapId:cave,side}],maps,registry).get(cave);
}
