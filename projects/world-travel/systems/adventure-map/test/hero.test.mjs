import test from 'node:test';
import assert from 'node:assert/strict';
import {HERO,heroCast,heroFollowUp,heroLimits} from '../../../../../src/simulation/skills/hero.mjs';
import {resolveAttackNode,resolveAttackTermination,selectAttack} from '../combat/player/player-attack-resolver.mjs';
import {applyHeroRelease,createBodyActionState,prepareBodyArrival} from '../avatar/avatar-body-action.mjs';
import {encounter} from './warrior-encounter.mjs';

const player={worldX:0,worldY:0};
const area={lt:[-100,-50],rb:[0,0]};
function swing(id,positions,words,{facing='right',bosses=[]}={}) {
  const {map,context,targets}=encounter(positions,words,{bosses});
  const range={left:-100,top:-50,right:0,bottom:0};
  const skills={[id]:{range,maxTargets:heroLimits[id]},[HERO.final]:{range,maxTargets:6}};
  context.content={basePolicy:{},skills,policy:{skills:{[id]:{nodeTimesMs:[450]},[HERO.final]:{nodeTimesMs:[500]}}}};
  const combo=[HERO.coma,HERO.panic].includes(id) ? {serial:1,orbs:0,limit:10,chance:60,last:1} : null;
  const hero=heroCast({id,variants:[{action:'swingT1',area,atMs:450}]},{combo,finalAttack:!combo},3);
  const selection=selectAttack(context,map,id,facing,player,targets,undefined,hero);
  const cast={skillId:id,castSerial:3,hero,nextNodeIndex:0,targetSummaries:[],selection,facing};
  const resolve=(active=cast)=>resolveAttackNode(context,map,{player,targets,eventSequence:0},
    {sceneEpoch:1,mapGeneration:1},active,structuredClone(active),460);
  return {map,resolve,cast,combo};
}

test('Coma requires a real axe contact, selects six, and awards orbs only once per positive cast',()=>{
  for (const sign of [-1,1]) {
    const facing=sign===1?'right':'left';
    const at=xs=>xs.map(x=>x*sign);
    const empty=swing(HERO.coma,at([120,140]),[42],{facing});
    assert.deepEqual(empty.resolve().outcomes,[]);
    const {map,cast,combo,resolve}=swing(HERO.coma,at([-20,50,110,120,125,130,140,150]),
      [0,1,89,42,90,90,200,99],{facing,bosses:[4]});
    assert.equal(cast.selection.targets.length,6);
    map.mobs[3].life='dying';
    const {outcomes,reactions,nextCast}=resolve();
    assert.deepEqual(outcomes.map(row=>row.amount),[0,1,42,90,200]);
    assert.deepEqual(outcomes.map(row=>row.delay),[0,80,220,280,280]);
    assert.deepEqual(reactions.map(row=>row.stunMs),[4000,undefined,undefined,undefined]);
    assert.deepEqual(resolveAttackTermination({cast:nextCast},map).settlements.map(s=>s.countAfter),[1,1,1,1]);
    const body={...createBodyActionState(1),castSerial:3,combo};
    const release={hero:cast.hero,hit:outcomes.some(row=>row.amount>0)};
    applyHeroRelease(body,release);
    assert.ok([1,2].includes(body.combo.orbs));
    const arrival=prepareBodyArrival(body,createBodyActionState(2));
    applyHeroRelease(arrival,release);
    assert.deepEqual(arrival.combo,body.combo);
    assert.ok(arrival.orbit);
  }
});

test('Panic only blinds living regular mobs and leaves the ordinary damage roll intact',()=>{
  for (const [word,boss,count,blind] of [[89,false,0,true],[90,false,0,false],[0,true,0,false],[0,false,2,false]]) {
    const {map,resolve}=swing(HERO.panic,[50,55],[42,word],{bosses:boss?[0]:[]});
    map.mobs[0].skillHitCount=count;
    const {outcomes,reactions,random}=resolve();
    assert.deepEqual(outcomes.map(r=>r.amount),[42]);
    assert.equal(reactions[0].blindMs,blind ? 9000 : undefined);
    assert.equal(random.cursor,boss || count===2 ? 1 : 2);
  }
});

test('Final Attack keeps only positive locks, skips deceased targets and settles a fresh hit',()=>{
  const {map,resolve,cast}=swing(HERO.group,[40,50,60],[42,0,52,61]);
  const first=resolve();
  const {replacements}=resolveAttackTermination({cast:first.nextCast},map);
  map.mobs=map.mobs.map(m=>replacements.get(m.instanceId) ?? m);
  map.mobs[0]={...map.mobs[0],life:'dying'};
  map.attackRngState=first.random;
  const targets=first.outcomes.filter(o=>o.amount>0).map(o=>o.targetInstanceId);
  const hero=heroFollowUp(cast.hero,{variants:[{action:'swingTF',area,atMs:500,durationMs:700}]});
  const follow=resolve({...cast,castSerial:4,skillId:hero.id,hero,selection:{...cast.selection,targets}});
  assert.deepEqual(follow.outcomes.map(row=>[row.targetInstanceId,row.amount]),[['mob2',61]]);
  assert.deepEqual(resolveAttackTermination({cast:follow.nextCast},map).settlements.map(s=>s.countAfter),[2]);
  assert.equal(heroFollowUp(hero,{}),null);
});
