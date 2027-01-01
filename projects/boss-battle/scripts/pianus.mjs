import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {mobWorldOrderKey} from '../../../src/content/map/world-order.mjs';
import {footholdYAtX} from '../../../src/simulation/movement/foothold-collision-plan.mjs';
import {groundColumns} from '../../../src/simulation/contact/ground-areas.mjs';
import {planEncounters} from './encounters.mjs';
import {addEncounter} from './boss-plan.mjs';
import {catalogOf, effectColumns} from './encounter-art.mjs';
import {addMonsterEffects} from './monster-effects.mjs';
import {projectRoot,sha256} from './content.mjs';
import {BOSS_DEFAULTS, CAVE_MAP, FISH, pianusEvent, pianusPreset} from '../systems/game-settings/boss-presets.mjs';

const cave = CAVE_MAP, eye = '8510100';
const sides = {
  right:{id:FISH.right,x:568,fh:10,platform:6},
  left:{id:FISH.left,x:-459,fh:6,platform:5},
};
const points = [[0,78],[180,78],...[-304,-200,-96,8,184,272,360,448].map(x=>[x,168])]
  .map(([x,y])=>({x,y}));
const anchor = (layer,platform)=>({layer,platform});
const order = (placementId,sourceOrder,depthAnchor)=>mobWorldOrderKey({placementId,sourceOrder,depthAnchor});

function participants(side) {
  return side==='both' ? [sides.right,sides.left] : [sides[side]];
}

function slots({side}) {
  const goals=participants(side);
  const preset=pianusPreset(BOSS_DEFAULTS.pianusHpDivisor);
  return [...goals,...Array(10).fill({id:eye,x:0})].map(({id,x,platform},i)=>{
    const goal=id!==eye, depthAnchor=goal ? anchor(3,platform) : anchor(4,0);
    const capabilities={initial:goal,goal,motion:'fixed',damage:true,contact:true,cast:true,aim:false,control:false};
    if (goal) {
      Object.assign(capabilities,preset);
      if (id===sides.right.id) capabilities.first='attack1';
    }
    // Area skill rolls include the target identity. Keep the public pair's
    // placement IDs in both validation builds, even with a compact draw order.
    const index=goal ? (id===FISH.right ? 0 : 1) : 2+i-goals.length;
    const placementId='boss:'+id+':'+index;
    return {templateId:id,x,y:138,depthAnchor,orderKey:order(placementId,i,depthAnchor),capabilities,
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
  const goals=participants(side), sequence=goals.map(g=>g.id);
  const segments=arena.footholdCollisionPlan.segments;
  const data=JSON.parse(execFileSync(process.env.PYTHON ?? 'python',['-B','-X','utf8',
    resolve(projectRoot,'scripts/extract_pianus.py'),'--parser-root',parserRoot,'--out',gameRoot,'--side',side],
    {encoding:'utf8',maxBuffer:8*1024**2}));
  const {archives,templates,levels,extras,marker,lines}=data;
  const parallel=goals.length===2;
  assert.deepEqual(templates.map(t=>t.templateId),[...sequence,eye]);
  assert.equal(Object.keys(levels).length,parallel?12:7);
  const catalog=catalogOf(data);
  const base=source=>({source,root:resolve(gameRoot,'pianus',source.templateId),idle:'stand'});
  const inputs=goals.map(({id,x,fh},i)=>{
    const y=138,origin=map.life.find(m=>String(m.id)===id);
    assert.deepEqual([origin.x,origin.cy,origin.fh,origin.f],[x,y,fh,0]);
    assert.equal(footholdYAtX(segments.find(s=>s.id===fh),x),y);
    const fish=templates[i], extra=extras[id].attack1;
    if (id===sides.left.id) {
      // Q8 requires a kill for every selected fish, even after this WZ lifetime.
      assert.equal(fish.info.removeAfter,'129600');
      fish.info.removeAfter=Number(fish.info.removeAfter);
    }
    assert.deepEqual([fish.info.noFlip,fish.info.skills.length],[1,7]);
    assert.deepEqual([extra.effectDistance,extra.effectType,extra.randomPos,extra.tracks.length],[200,1,1,5]);
    const {attack1,attack2}=fish.attacks;
    assert.equal(!!attack1.doFirst,id===sides.right.id);
    attack2.ground=caveColumns(segments,arena.root.data.bounds.sourceBounds,x,y,attack2.range);
    attack2.clipped=true;
    const columns=effectColumns(segments.filter(s=>s.x1<s.x2),{left:x,right:x},extra.lt,extra.rb,extra.effectDistance);
    return {...base(fish),allow:{empty:Array.from({length:9},(_,i)=>'die1/'+i)},
      onDemand:Object.keys(fish.actions).filter(n=>/^(attack|skill)/.test(n)),
      additional:{attack1:{after:attack1.effectAfter+extra.delay,tracks:extra.tracks,columns}}};
  });
  const child=templates.at(-1);
  assert.deepEqual([child.info.noFlip,child.info.zigzag,child.actions.stand.length],[1,1,4]);
  assert.deepEqual([child.info.selfDestruction.action,child.info.selfDestruction.hp],[1,5000]);
  child.actions.stand=[0,1,2,3,2,1].map(i=>child.actions.stand[i]);
  inputs.push({...base(child),allow:{empty:['attack1/12','die1/7','die1/8']}});
  for (const slot of slots.slice(goals.length)) slot.capabilities.explosion={threshold:child.info.selfDestruction.hp,
    delayMs:500,range:{lt:[-80,-106],rb:[80,0]},marker:[{...marker,delay:500}]};
  for (const [key,rule] of Object.entries(levels)) {
    if (key.startsWith('200/')) Object.assign(rule,{pool:'eye',placement:'spread',points});
    if (key==='140/5' || key==='141/4') {
      assert.equal(rule.time,35);
      Object.assign(rule,{activeMs:12000,restMs:10000});
    }
  }
  const event={kind:'sequence',...pianusEvent(side),
    spawnMs:2000,attackIntervalMs:2400,cleanseDelayMs:1000,clearOnStage:true,damagePolicy:'pianus'};
  assert.deepEqual(event.sequence,sequence);
  await addEncounter(arena,event,inputs,slots,damage,resources,{catalog,levels,first:sequence[0],lines});
  addMonsterEffects(arena,data.births);
  for (const rule of Object.values(arena.boss.spells)) if (rule.pool) {
    assert.equal(rule.points.length,10);
    assert.deepEqual(rule.points.slice(0,2).map(p=>p.platform),[11,12]);
    assert.ok(rule.points.slice(2).every(p=>p.layer===4 && p.platform===0));
  }
  arena.sourceSha256=sha256(JSON.stringify([arena.sourceSha256,damage,data,event,slots]));
  return archives;
}

// The public bundle carries both goals. Single-side validation builds still compile one.
export function pianusPlan(side,maps) {
  assert.ok(side==='both' || Object.hasOwn(sides,side));
  const insertionKeys=slots=>slots.flatMap(({orderKey,capabilities},i)=>capabilities.goal ? [orderKey] :
    [orderKey,order(orderKey.stableOwnerId,i,anchor(3,11)),order(orderKey.stableOwnerId,i,anchor(3,12))]);
  const registry=new Map([['sequence',{slots,insertionKeys,compile}]]);
  return planEncounters([{kind:'sequence',mapId:cave,side}],maps,registry).get(cave);
}
