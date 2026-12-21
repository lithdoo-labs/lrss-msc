import assert from 'node:assert/strict';
import test from 'node:test';
import {resolveAttackNode, resolveAttackTermination, selectAttack} from '../combat/player/player-attack-resolver.mjs';
import {createAttackRandomSequence} from '../combat/player/player-attack-random.mjs';

const player = {worldX:0,worldY:0};
function encounter(id, positions, {facing='right', words=[42], kinds=[], bosses=[]}={}) {
  const combo = id === '1311001', roar = id === '1311006';
  const mainRect = {left:-5,top:-20,right:5,bottom:0};
  const mobs = positions.map((x,i)=>({instanceId:'mob'+i,placementId:i,templateId:i,life:'alive',skillHitCount:0}));
  const map = {mobs,revision:0,attackRngState:createAttackRandomSequence(Array(32).fill(0).map((_,i)=>words[i%words.length]))};
  const range = {left:combo?-150:roar?-400:-250,top:-50,right:combo?-16:roar?400:0,bottom:0};
  const context = {
    content:{basePolicy:{},skills:{[id]:{range,maxTargets:combo?3:15,lines:combo?3:1}},
      policy:{skills:{[id]:{nodeTimesMs:[0]}}}},
    placements:new Map(mobs.map((_,i)=>[i,{sourceOrder:i,kind:kinds[i] ?? 'ground'}])),
    templates:new Map(mobs.map((_,i)=>[i,{diagnostics:bosses.includes(i)?['boss-behavior-disabled']:[],
      contact:{actions:{stand:[{mainRect}]}},actions:{stand:{frames:[{}]}},attack:{eligible:true}}])),
  };
  const targets = mobs.map(({instanceId},i)=>({instanceId,worldX:positions[i],worldY:0,facing:'left',action:'stand',frameIndex:0}));
  const selection = selectAttack(context,map,id,facing,player,targets);
  const cast = {skillId:id,castSerial:1,nextNodeIndex:0,targetSummaries:[],selection,facing};
  const resolve = () => resolveAttackNode(context,map,{player,targets,eventSequence:0},
    {sceneEpoch:1,mapGeneration:1},cast,structuredClone(cast),20);
  return {map,targets,selection,resolve};
}

test('Spear chooses the nearest three at birth, keeps formation order on ties and never backfills',()=>{
  const {map,selection,resolve,targets} = encounter('1311001',[90,40,40,120,-50,180],{words:[0,42,55]});
  assert.deepEqual(selection.targets,['mob1','mob2','mob0']);
  map.mobs[1].life='dying';
  targets[2].worldX=500;
  targets[3].worldX=25;
  const {outcomes,nextCast,reactions} = resolve();
  assert.deepEqual(outcomes.map(o=>o.amount),[0,42,55,0,42,55]);
  assert.equal(new Set(outcomes.map(o=>o.eventId)).size,6);
  assert.equal(reactions.length,4);
  assert.deepEqual(resolveAttackTermination({cast:nextCast},map).settlements.map(s=>[s.targetInstanceId,s.countAfter]),
    [['mob2',1],['mob0',1]]);
});

test('Roar strikes on both sides, caps the nearest 15 and never stuns the victims',()=>{
  const {resolve} = encounter('1311006',Array.from({length:18},(_,i)=>(i+1)*(i%2?-15:15)));
  const {outcomes,reactions} = resolve();
  assert.equal(outcomes.length,15);
  assert.equal(outcomes.at(-1).targetInstanceId,'mob14');
  assert.ok(reactions.every(r=>!r.stunMs && !r.motion));
});

test('Rush mirrors its push, respects stationary and boss targets and never moves a missed mob',()=>{
  for (const facing of ['left','right']) {
    const sign = facing==='left' ? -1 : 1;
    const {resolve} = encounter('1321003',[50,60,80,100,-90,300].map(x=>x*sign),
      {facing,kinds:['ground','fixed'],bosses:[2],words:[180,180,180,0]});
    const {outcomes,reactions} = resolve();
    assert.equal(outcomes.length,4);
    assert.deepEqual(reactions.map(r=>r.motion),[{kind:'push',dx:sign*200},undefined,undefined]);
    assert.ok(reactions.every(r=>r.recoil==='clear'));
  }
  const miss = encounter('1321003',[50],{words:[0]}).resolve();
  assert.deepEqual(miss.nextCast.targetSummaries,[]);
  assert.deepEqual(miss.reactions,[]);
  assert.deepEqual(encounter('1321003',[-80,500]).resolve().outcomes,[]);
});
