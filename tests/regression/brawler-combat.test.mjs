import test from 'node:test';
import assert from 'node:assert/strict';
import {brawlerProjectile,punchMotion} from '../../src/simulation/skills/brawler-combat.mjs';
import {launchProjectile,advanceProjectile,projectileLifetimeBound} from '../../src/simulation/skills/projectile.mjs';
import {stepRush} from '../../src/simulation/skills/rush-motion.mjs';
import {isMagicSource} from '../../projects/boss-battle/systems/boss-map/boss/damage-source.mjs';
import {admitSkill,initialSkills,releaseCharge,stepSkills} from '../../projects/boss-battle/systems/boss-map/skill/skill-runtime.mjs';
import {selectAttack,resolveAttackNode,resolveAttackTermination} from '../../projects/world-travel/systems/adventure-map/combat/player/player-attack-resolver.mjs';
import {encounter} from '../../projects/world-travel/systems/adventure-map/test/warrior-encounter.mjs';

const actor={grounded:true,mode:'stand',layer:1,platform:1,worldX:0,worldY:0,facing:'right',simulationTimeMs:0};
const ground={x1:-500,x2:500,y1:0,y2:0,id:1,layer:1,platform:1};
const field={mapEnvironment:{fieldLimit:0},footholdCollisionPlan:{segments:[ground]}};
const dir=facing=>facing==='left' ? -1 : 1;
function mob(key,x,y=-30) {
  const box={left:x-5,right:x+5,top:y-5,bottom:y+5};
  return {key,worldX:x,worldY:y+30,spawnedAt:1,active:true,alive:true,body:box,hitBoxes:[box,box]};
}
function skill(id,lt,rb,mobCount,durationMs,nodes,extra={}) {
  return {id,level:{mobCount},area:{lt,rb},body:{durationMs},extraReuseMs:0,effectEndMs:durationMs,
    nodes:nodes.map(atMs=>({atMs,lines:1,operation:'release'})),...extra};
}
const upper=skill('5101003',[-70,-58],[-2,10],1,1140,[420,780],{effectEndMs:1260});
const reverse=skill('5101002',[0,-50],[140,0],3,960,[480],{stun:{chance:100,durationMs:1000}});
const dragon=skill('5121001',[-400,-100],[25,20],6,1440,[840,960,1080]);
function travel(def,positions,facing,options) {
  const {map,context,targets}=encounter(positions,Array(50).fill(42),options);
  const {id,area:{lt,rb},nodes,level,stun}=def;
  const range={left:lt[0],top:lt[1],right:rb[0],bottom:rb[1]};
  context.content={basePolicy:{},skills:{[id]:{range,maxTargets:level.mobCount,stun}},
    policy:{skills:{[id]:{nodeTimesMs:nodes.map(n=>n.atMs)}}}};
  const selection=selectAttack(context,map,id,facing,actor,targets);
  let cast={skillId:id,castSerial:1,nextNodeIndex:0,targetSummaries:[],selection,facing},eventSequence=0;
  return {map,targets,advance(){
    const node=resolveAttackNode(context,map,{player:{worldX:0,worldY:0},targets,eventSequence},
      {sceneEpoch:1,mapGeneration:1},cast,structuredClone(cast),nodes[cast.nextNodeIndex].atMs);
    cast=node.nextCast;
    map.attackRngState=node.random;
    eventSequence=node.sequence;
    return node;
  },finish:()=>resolveAttackTermination({cast},map)};
}

test('Uppercut reuses the first receiver for two lines, settles once in Travel and repeats at 1140 ms',()=>{
  for (const facing of ['left','right']) for (const replaced of [false,true]) {
    const xs=[30,60,-30].map(x=>x*dir(facing));
    const w=travel(upper,xs,facing);
    assert.deepEqual(w.advance().outcomes.map(o=>[o.targetInstanceId,o.variant]),[['mob0',0]]);
    if (replaced) w.map.mobs[0].life='dying';
    assert.deepEqual(w.advance().outcomes.map(o=>[o.targetInstanceId,o.variant]),replaced ? [] : [['mob0',1]]);
    assert.equal(w.finish().settlements.length,replaced ? 0 : 1);
    const pool=xs.map((x,i)=>mob(i,x)), requests=[], combat={receivers:pool,evaluate:()=>42};
    const player={...actor,facing};
    const start=admitSkill(initialSkills(),upper,player,0,pool);
    const first=stepSkills(start,player,1,420,requests,combat);
    if (replaced) pool[0].spawnedAt++;
    const end=stepSkills(first,{...player,simulationTimeMs:420},1,720,requests,combat);
    assert.deepEqual(requests.map(r=>r.atMs),[420,780]);
    assert.deepEqual(requests.flatMap(r=>r.targets.map(t=>[t.key,t.damage])),replaced ? [[0,[42]]] : [[0,[42]],[0,[42]]]);
    assert.equal(end.activeCast,null);
    assert.equal(admitSkill(end,upper,{...player,simulationTimeMs:1140},0,pool).effects.length,2);
  }
});

test('Backspin hits behind, stuns mobile non-bosses and blocks only movement attacks until 1960 ms',()=>{
  for (const facing of ['left','right']) {
    const xs=[20,-30,-60,-90,-120].map(x=>x*dir(facing));
    const w=travel(reverse,xs,facing,{kinds:['ground','ground','fixed','free'],bosses:[3]});
    assert.deepEqual(w.advance().reactions.map(r=>[r.targetInstanceId,r.stunMs]),
      [['mob1',1000],['mob2',undefined],['mob3',undefined]]);
    const player={...actor,facing},pool=xs.map((x,i)=>mob(i,x));
    const requests=[],combat={receivers:pool,evaluate:()=>0};
    const start=admitSkill(initialSkills(),reverse,player,0,pool);
    const after=stepSkills(start,player,1,960,requests,combat);
    assert.deepEqual(requests[0].targets.map(t=>t.key),[1,2,3]);
    assert.deepEqual(requests[0].stun,reverse.stun);
    assert.equal(stepRush(player,after.rush,960,[ground]).movement.worldX,-129*dir(facing));
    assert.deepEqual(after.reuse,{'5101002':1000,'15101003':1000});
    assert.ok(admitSkill(after,upper,player,0,pool).activeCast);
    const screw=skill('15101003',[-200,-50],[0,0],3,840,[0]);
    assert.equal(admitSkill(after,screw,player,0,pool),after);
    const ready=stepSkills(after,player,1,1000,[],combat);
    assert.equal(admitSkill(ready,screw,player,0,pool).activeCast.chargeMs,0);
    const empty=stepSkills(admitSkill(initialSkills(),reverse,player,0,[pool[0]]),player,1,960,[],combat);
    assert.equal(empty.rush,null);
    assert.equal(empty.reuse,undefined);
  }
});

test('Each Screw Punch uses release facing and release clock independent of the hold',()=>{
  for (const id of ['5101004','15101003']) for (const hold of [0,500,1800]) {
    const screw=skill(id,[-200,-50],[0,0],3,840,[0]);
    const state=initialSkills(), pool=[mob(0,-120),mob(1,30)];
    assert.equal(admitSkill(state,screw,actor,2,pool),state);
    assert.equal(admitSkill(state,screw,{...actor,grounded:false},0,pool),state);
    const requests=[],combat={receivers:pool,evaluate:()=>1};
    const casting=admitSkill(state,screw,actor,0,pool);
    const charged=hold ? stepSkills(casting,actor,1,hold,requests,combat) : casting;
    assert.equal(charged.activeCast.chargeMs,Math.min(hold,1000));
    assert.equal(requests.length,0);
    const turn={...actor,facing:'left',simulationTimeMs:hold};
    const released=releaseCharge(charged,turn,pool,field);
    const after=stepSkills(released,turn,1,20,requests,combat);
    assert.deepEqual(requests[0].targets.map(t=>t.key),[0]);
    assert.equal(requests[0].atMs,hold);
    assert.equal(after.reuse[id],1430);
    if (id==='15101003') assert.equal(after.reuse['5101002'],1430);
    assert.equal(stepRush(turn,after.rush,150,[ground]).movement.worldX,-130);
  }
});

test('Ground strides stop at walls, missing support or airborne states, and follow slopes in 30 ms steps',()=>{
  for (const facing of ['left','right']) {
    const sign=dir(facing);
    const {rush}=punchMotion('5101004',facing,0);
    const slope={...ground,y1:-50,y2:50};
    const first=stepRush(actor,rush,20,[slope]);
    assert.equal(first.movement,actor);
    const second=stepRush(actor,first.rush,20,[slope]);
    assert.equal(second.movement.worldX,sign*109);
    const end=stepRush(second.movement,second.rush,110,[slope]);
    assert.equal(end.rush,null);
    assert.equal(end.movement.worldY,sign*13);
    const wall={...ground,id:2,x1:sign*80,x2:sign*80,y1:-50,y2:20};
    assert.equal(stepRush(actor,rush,200,[ground,wall]).movement.worldX,0);
    assert.equal(stepRush({...actor,grounded:false},rush,200,[ground]).movement.worldX,0);
    const ledge={...ground,x1:-145,x2:145};
    assert.equal(stepRush(actor,rush,200,[ledge]).movement.worldX,sign*109);
    const broken=[{...ground,x2:-70},{...ground,id:2,x1:-40,x2:40},{...ground,id:3,x1:70}];
    assert.equal(stepRush(actor,rush,200,broken).movement.worldX,0);
  }
});

test('Dragon Strike uses immutable distance bands and one attack per target across both hosts',()=>{
  const xs=[60,120,180,230,300,360,390], w=travel(dragon,xs,'right');
  const first=w.advance();
  w.targets[0].worldX=350;
  w.targets[4].worldX=40;
  const lines=[first,w.advance(),w.advance()].flatMap(step=>step.outcomes);
  assert.deepEqual(lines.map(o=>o.variant),[0,0,1,1,2,2]);
  assert.equal(w.finish().settlements.length,6);
  const pool=xs.map((x,i)=>({...mob(i,x),hitBoxes:undefined})),requests=[];
  stepSkills(admitSkill(initialSkills(),dragon,actor,0,pool),actor,1,1440,requests,{receivers:pool,evaluate:()=>1});
  assert.deepEqual(requests.map(r=>[r.atMs,r.targets.map(t=>t.key)]),[[840,[0,1]],[960,[2,3]],[1080,[4,5]]]);
});

test('Energy Orb chooses forward targets per leg, skips repeated boxes, aborts on replacement and never loops back',()=>{
  const id='5121002',spec=brawlerProjectile(id);
  for (const facing of ['left','right']) {
    const pool=[90,330,170,260,390,450,489,500,-15].map(x=>mob(x,x*dir(facing)));
    const shot=launchProjectile(spec,id,1,facing,actor,null,pool);
    const initial=advanceProjectile(shot,40,pool);
    assert.equal(initial.impacts.length,0);
    assert.equal(initial.next.worldX,dir(facing)*60);
    const first=advanceProjectile(initial.next,20,pool);
    assert.deepEqual(first.impacts.map(t=>t.key),[90]);
    const replaced=pool.map(t=>t.key===170 ? {...t,spawnedAt:2} : t);
    assert.deepEqual(advanceProjectile(first.next,400,replaced),{impacts:[],next:null});
    assert.deepEqual(advanceProjectile(shot,900,pool).impacts.map(t=>t.key),[90,170,260,330,390,450]);
    const boundary=[90,240,390,496].map(x=>mob(x,x*dir(facing)));
    assert.deepEqual(advanceProjectile(shot,900,boundary).impacts.map(t=>t.key),[90,240,390]);
    const single=advanceProjectile(shot,900,[pool[0]]);
    assert.equal(single.next,null);
    assert.equal(single.impacts.length,1);
    const empty=launchProjectile(spec,id,2,facing,actor,null,[pool.at(-1)]);
    assert.deepEqual(advanceProjectile(empty,200,pool),{impacts:[],next:null});
  }
});

test('Physical projectiles resolve on arrival and fit the single slot before the earliest next projectile',()=>{
  for (const id of ['5101002','5101003','5101004','5121001','5121002','15101003','15101005','15111007'])
    assert.equal(isMagicSource(id),false);
  for (const id of ['5121002','15111007']) {
    const projectile=brawlerProjectile(id),orb=id==='5121002';
    const attack=skill(id,[-projectile.range,projectile.top],[0,projectile.bottom],6,orb ? 1170 : 1050,[orb ? 810 : 540],{projectile});
    assert.ok(projectileLifetimeBound(projectile,20)<attack.body.durationMs-attack.nodes[0].atMs+540);
    for (const facing of ['left','right']) {
      const player={...actor,facing};
      const pool=[100,140,240,280,370,410,450,-40].map(x=>mob(x,x*dir(facing)));
      const requests=[],combat={receivers:pool,evaluate:()=>42};
      let state=admitSkill(initialSkills(),attack,player,0,pool);
      for (let ms=0;ms<1800;ms+=20) state=stepSkills(state,{...player,simulationTimeMs:ms},1,20,requests,combat);
      assert.equal(requests[0].atMs,orb ? 880 : 660);
      assert.deepEqual(requests.flatMap(r=>r.targets.map(t=>t.key)),[100,140,240,280,370,410]);
      assert.equal(state.projectile,null);
    }
  }
});
