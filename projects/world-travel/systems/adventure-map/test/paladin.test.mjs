import assert from 'node:assert/strict';
import test from 'node:test';
import {PALADIN, paladinCast} from '../../../../../src/simulation/skills/paladin.mjs';
import {encounter} from './warrior-encounter.mjs';
import {resolveAttackNode, resolveAttackTermination, resolveMagnet, selectAttack, selectMagnet}
  from '../combat/player/player-attack-resolver.mjs';
import {nextPresentationDelay} from '../presentation/combat/skill-presentation.mjs';

const player={worldX:0,worldY:0};

test('Travel uses the initial weapon sweep to open the six-target area and keeps damage, misses and hit counts',()=>{
  const id=PALADIN.blow;
  const area={lt:[-100,-50],rb:[0,0]};
  const range={left:-100,top:-50,right:0,bottom:0};
  for (const sign of [-1,1]) {
    const facing=sign===1?'right':'left';
    const {map,context,targets}=encounter([-20,50,110,120,125,130,140,150].map(x=>sign*x),[0,1,89,42,90,150,200,65,90,99]);
    context.content={basePolicy:{},skills:{[id]:{range,maxTargets:6}},policy:{skills:{[id]:{nodeTimesMs:[450]}}}};
    const paladin=paladinCast({id,area,action:'swingO1',atMs:450},PALADIN.holy,9);
    const select=()=>selectAttack(context,map,id,facing,player,targets,undefined,paladin);
    targets[1].worldX=110*sign;
    assert.deepEqual(select().targets,[]);
    targets[1].worldX=50*sign;
    const selection=select();
    assert.deepEqual(selection.targets,['mob1','mob2','mob3','mob4','mob5','mob6']);
    map.mobs[3].life='dying';
    const cast={skillId:id,castSerial:9,paladin,nextNodeIndex:0,targetSummaries:[],selection,facing};
    const {outcomes,reactions,nextCast}=resolveAttackNode(context,map,{player,targets,eventSequence:0},
      {sceneEpoch:1,mapGeneration:1},cast,structuredClone(cast),460);
    assert.deepEqual(outcomes.map(row=>row.amount),[0,1,42,150,65]);
    assert.deepEqual(outcomes.map(row=>row.delay),[0,80,220,280,280]);
    assert.ok(outcomes.every(row=>row.variant===5 && row.perLineSound));
    assert.deepEqual(reactions.map(row=>row.stunMs),[4000,undefined,4000,undefined]);
    assert.deepEqual(resolveAttackTermination({cast:nextCast},map).settlements.map(s=>s.countAfter),[1,1,1,1]);
  }
});

test('Travel Magnet filters fixed and boss targets before the slot limit, without replacing a resisted or stale lock',()=>{
  for (const sign of [-1,1]) {
    const facing=sign===1?'right':'left';
    const {map,context,targets}=encounter([65,90,130,190,270,340,-60,430].map(x=>x*sign),[95,94],
      {kinds:['fixed','ground','free'],bosses:[1]});
    const select=elapsedMs=>selectMagnet(context,map,{facing,magnet:{elapsedMs}},player,targets);
    assert.deepEqual(select(0).targets,['mob2']);
    const selection=select(400);
    assert.deepEqual(selection.targets,['mob2','mob3','mob4']);
    map.mobs[3].instanceId=targets[3].instanceId='replacement';
    const {catches,random}=resolveMagnet(context,map,{selection,castSerial:1},targets);
    assert.deepEqual(catches.map(c=>[c.targetInstanceId,c.success]),[['mob2',false],['mob4',true]]);
    assert.equal(random.cursor,2);
    assert.equal(map.attackRngState.cursor,0);
    assert.ok(map.mobs.every(m=>m.skillHitCount===0));
  }
});

test('A held dash is a stationary pose with no one-millisecond frame deadline',()=>{
  const clip={frames:[{durationMs:1}]};
  const activeCast={elapsedMs:0,body:{action:'dash',durationMs:1,clip}};
  assert.equal(nextPresentationDelay({activeCast,magnet:{elapsedMs:500},effects:[]},clip),null);
});
