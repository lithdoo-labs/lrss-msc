import assert from 'node:assert/strict';
import test from 'node:test';
import {PlayerSkillRegistry} from '../../src/simulation/skills/skill-registry.mjs';
import {canRepeatCommand,controlDenial} from '../../src/simulation/skills/cast-admission.mjs';
import {effectInstance} from '../../src/simulation/skills/cast-effects.mjs';
import {pickpocketStatus} from '../../src/presentation/settings/pickpocket.mjs';
import {PALADIN as P,chargeIds,paladinOff,paladinLimits,paladinCast,paladinControl,paladinDelay,
  paladinHit,paladinTrack,advanceMagnet,magnetLimit,magnetTargets,magnetPull,startMagnet,
  MAGNET_CHANCE,MAGNET_REUSE_MS} from '../../src/simulation/skills/paladin.mjs';

function fixture() {
  const registry = new PlayerSkillRegistry();
  const attacks = Object.keys(paladinLimits).map(id=>{
    registry.register({id,version:1,revision:'a',action:'stabO2',nodes:[{operation:'attack',atMs:350}]});
    return {id,revision:'a',form:'normal'};
  });
  const charges = Object.fromEntries(chargeIds.map(id=>[id,{
    id,action:'alert4',rank:id===P.holy?20:30,body:{durationMs:900},icon:{id},
  }]));
  const enchant = {charges,advanced:{id:P.advanced,rank:10,level:{x:100}},
    magnet:{id:P.magnet,rank:30,action:'dash',level:{range:400,mobCount:6,prop:95}}};
  const bind = () => registry.bindSet({version:1,id:'paladin',revision:'a',attacks,enchant,
    forms:{normal:{bindings:paladinOff}}},{buttons:Object.keys(paladinOff),actionsByForm:{normal:['stabO2','dash','alert4']}});
  return {enchant,bind};
}

test('Paladin binds five mutually exclusive rows and only the two attacks repeat',()=>{
  const {bind,enchant}=fixture();
  const skills=bind();
  let active=null;
  for (const expected of ['1211004','1211006','1211008','1221004',null]) {
    const action = key => skills.command('normal',key,active);
    assert.deepEqual([action('leftBumper').skillId,action('rightBumper').skillId],
      active ? ['1211002','1221009'] : ['1001005','1001004']);
    assert.deepEqual(action('east'),{kind:'magnet',skillId:'1221001',repeatable:false});
    const toggle=action('north');
    assert.equal(toggle.kind,expected?'enchant':'endEnchant');
    assert.equal(toggle.skillId,expected ?? '1221004');
    assert.equal(controlDenial(toggle,false),'control');
    for (const key of Object.keys(paladinOff)) assert.equal(canRepeatCommand(action(key)),key.endsWith('Bumper'));
    active=expected;
  }
  assert.equal(skills.command('normal','north','1211003').kind,'blocked');
  assert.equal(skills.command('normal','west'),null);
  enchant.charges[P.fire].id='1211003';
  assert.throws(bind,/INVALID_ENCHANT/);
});

test('A charge selects one motion and effect family per cast, with independent trailing visuals and no damage factor',()=>{
  const variants=['swingO1','swingO2','swingO3','stabO1','stabO2'].map(action=>({
    action,atMs:action.startsWith('stab')?350:450,area:{lt:[-88,-62],rb:[-18,-6]},
  }));
  const spec={id:P.blow,variants,damage:350};
  assert.equal(paladinCast(spec,null,1),null);
  assert.equal(paladinCast({id:P.strong},P.fire,1),null);
  assert.equal(paladinCast(spec,'1221003',1),null);
  const effects=[];
  for (const [i,element] of chargeIds.entries()) {
    const cast=paladinCast(spec,element,42);
    assert.equal(cast.branch,[2,1,3,5][i]);
    assert.equal(paladinHit(cast,0),cast.branch);
    assert.equal('damage' in cast,false);
    assert.deepEqual(cast,paladinCast(spec,element,42));
    assert.deepEqual(paladinControl(cast),element===P.ice ? {freezeMs:2000} : {stun:{chance:90,durationMs:4000}});
    assert.deepEqual(paladinControl(paladinCast({id:P.blast},element,1)),element===P.ice?{freezeMs:2000}:{});
    assert.ok(paladinTrack({element,pose:cast.action},cast));
    assert.ok(!paladinTrack({element,pose:'blast'},cast));
    effects.push({id:P.blow,element,elapsedMs:10});
  }
  for(const element of chargeIds) {
    assert.equal(effectInstance({id:P.blow,element,startMs:0,endMs:480},effects).element,element);
  }
  assert.equal(new Set(Array.from({length:20},(_,i)=>paladinCast(spec,P.holy,i).action)).size,5);
  assert.deepEqual([0,1,2,3,4,5].map(paladinDelay),[0,80,140,220,280,280]);
});

test('Magnet scales only the target count and selects eligible body boxes symmetrically',()=>{
  assert.deepEqual([0,199,200,399,400,599,600,799,800,999,1000,10000].map(magnetLimit),
    [1,1,2,2,3,3,4,4,5,5,6,6]);
  assert.equal(MAGNET_CHANCE,95);
  assert.equal(MAGNET_REUSE_MS,2000);
  assert.deepEqual(advanceMagnet(startMagnet(17),10000),{serial:17,elapsedMs:1000});
  for(const sign of [1,-1]) {
    const target=(d,offset=0)=>({key:d,boxes:[{left:sign*d-6,right:sign*d+6,top:62+offset,bottom:82+offset}]});
    const origin={worldX:0,worldY:100};
    const select=(ms,rows)=>magnetTargets(origin,sign===1?'right':'left',ms,rows).map(x=>x.key);
    const rows=[405,406,44,45,-90,200,180,240,80,80,360].map(d=>target(d));
    assert.deepEqual(select(0,[target(405)]),[405]);
    assert.deepEqual(select(0,rows),[45]);
    assert.deepEqual(select(1000,rows),[45,80,180,200,240,360]);
    assert.deepEqual(select(1000,[target(406),target(100,100)]),[]);
    assert.equal(magnetPull(0,sign*40),0);
    assert.equal(magnetPull(0,sign*150),-sign*100);
  }
});

test('The permanent element and six-step hold meter update independently and clear on loadout change',()=>{
  const {enchant}=fixture();
  const events=[];
  const status=pickpocketStatus({emit:e=>events.push(e.data)});
  status(enchant,0,null,P.fire);
  status(enchant,600000,null,P.fire);
  assert.equal(events.length,1);
  assert.equal(events[0].name,'烈焰钝器');
  assert.equal(events[0].next,'冰');
  assert.ok(!('seconds' in events[0]));
  for (const elapsedMs of [0,100,199,200,1000]) status(enchant,0,null,P.fire,{elapsedMs});
  assert.deepEqual(events.map(e=>e.limit),[0,1,2,6]);
  status(enchant,0,null,P.holy);
  assert.equal(events.at(-1).next,'解除');
  status(undefined,0);
  assert.equal(events.at(-1).seconds,0);
  assert.ok(!events.at(-1).icon);
});
