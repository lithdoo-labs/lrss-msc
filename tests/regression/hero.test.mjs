import test from 'node:test';
import assert from 'node:assert/strict';
import {PlayerSkillRegistry} from '../../src/simulation/skills/skill-registry.mjs';
import {canRepeatCommand} from '../../src/simulation/skills/cast-admission.mjs';
import {HERO as H,heroLimits,heroOff,heroOn,heroCast,heroFollowUp,heroToggle,heroControl,
  releaseHero,heroTrack} from '../../src/simulation/skills/hero.mjs';
import {createContactRandomSequence} from '../../src/simulation/contact/contact-random.mjs';
import {createContactState,settleIncomingSelection} from '../../src/simulation/contact/contact-state.mjs';
import {admittedContactImpulse} from '../../src/simulation/contact/contact-impulse.mjs';
import {pickpocketStatus} from '../../src/presentation/settings/pickpocket.mjs';

function fixture() {
  const registry=new PlayerSkillRegistry();
  const attacks=Object.keys(heroLimits).map(id=>{
    registry.register({id,version:1,revision:'a',action:'swingT1',nodes:[{operation:'attack',atMs:450}]});
    return {id,revision:'a',form:'normal'};
  });
  const buff=(id,action='alert4',durationMs=900)=>({id,rank:30,action,body:{durationMs},icon:{id}});
  const hero={
    combo:{...buff(H.combo),advanced:{id:H.advanced,rank:30,level:{x:10,prop:60}}},
    final:{...buff(H.final,'alert2',600),level:{prop:60},
      variants:['swingTF','stabOF'].map(action=>({action,durationMs:700}))},
    stance:{...buff(H.stance),level:{prop:90}},
  };
  const bind=()=>registry.bindSet({version:1,id:'warrior',revision:'a',attacks,hero,
    forms:{normal:{bindings:heroOff}}},{buttons:Object.keys(heroOff),
    actionsByForm:{normal:['swingT1','alert4','alert2','swingTF','stabOF']}});
  return {bind,hero};
}
const skill=(id,action='swingT1')=>({id,variants:[{action,atMs:450}]});
test('Hero resolves both shoulder pairs and edge-only controls even at zero orbs',()=>{
  const {bind,hero}=fixture();
  const set=bind();
  for (const [active,row] of [[null,heroOff],[{orbs:0},heroOn],[{orbs:10},heroOn]]) {
    for (const [button,id] of Object.entries(row)) {
      const cmd=set.command('normal',button,active);
      assert.equal(cmd.skillId,id);
      assert.equal(canRepeatCommand(cmd),button.endsWith('Bumper'));
    }
    assert.equal(set.command('normal','east',active).kind,active?'heroStance':'heroFinal');
  }
  hero.combo.advanced.level.x=9;
  assert.throws(bind,/INVALID_HERO/);
});
test('Hero earns once per landed cast, rejects stale credit and snapshots every finish tier',()=>{
  const {hero}=fixture();
  const state=heroToggle('heroCombo',{finalAttack:true},hero,1).patch;
  assert.equal(state.finalAttack,false);
  assert.equal(heroCast(skill(H.strong),state,2),null);
  assert.equal(heroToggle('heroFinal',state,hero,2),null);
  assert.equal(heroToggle('heroStance',state,hero,2),null);
  for (const id of [H.coma,H.panic]) {
    const awards=new Set();
    for (let serial=2;serial<=50;serial++) {
      const cast=heroCast(skill(id),state,serial);
      assert.equal(cast.finish,1);
      assert.equal(cast.proc,false);
      assert.equal(releaseHero(state.combo,cast,false),state.combo);
      const next=releaseHero(state.combo,cast,true);
      awards.add(next.orbs);
      assert.equal(releaseHero(next,cast,true),next);
      assert.equal(releaseHero({...state.combo,serial:100},cast,true).orbs,0);
    }
    assert.deepEqual(awards,new Set([1,2]));
    for (let orbs=1;orbs<=10;orbs++) {
      const combo={...state.combo,orbs};
      const cast=heroCast(skill(id),{combo},2);
      assert.equal(cast.finish,orbs);
      assert.ok(heroTrack({finish:orbs},cast));
      assert.equal(heroTrack({finish:orbs+1},cast),false);
      assert.ok(releaseHero(combo,cast,true).orbs<=10);
    }
  }
  assert.deepEqual(heroControl({id:H.coma}),{stun:{chance:90,durationMs:4000}});
  assert.deepEqual(heroControl({id:H.panic}),{blind:{chance:90,durationMs:9000}});
});
test('Final Attack only rolls while enabled, follows the weapon motion and never chains',()=>{
  const {hero}=fixture();
  const state=heroToggle('heroFinal',{},hero,1).patch;
  let count=0;
  for (let serial=2;serial<10002;serial++) {
    const item=skill(serial%2?H.group:H.strong,serial%2?'stabO1':'swingT2');
    const cast=heroCast(item,state,serial);
    assert.equal(heroCast(item,{},serial).proc,false);
    const final=heroFollowUp(cast,hero.final);
    if (!final) continue;
    count++;
    assert.equal(final.action,serial%2?'stabOF':'swingTF');
    assert.equal(final.durationMs,700);
    assert.equal(heroFollowUp(final,hero.final),null);
    assert.equal(heroTrack({id:H.final,branch:'effect'},final),false);
  }
  assert.ok(count>5800 && count<6200);
});
test('Stance spends 1..10 orbs and survives exiting combo, activating Final Attack and re-entering combo',()=>{
  const {hero}=fixture();
  const {combo}=heroToggle('heroCombo',{},hero,1).patch;
  for (let orbs=1;orbs<=10;orbs++) {
    const state={combo:{...combo,orbs}};
    const {patch}=heroToggle('heroStance',state,hero,2);
    assert.equal(patch.stanceMs,orbs*5000);
    assert.equal(patch.combo.orbs,0);
    assert.equal(heroToggle('heroStance',{...state,stanceMs:patch.stanceMs},hero,3),null);
    Object.assign(state,patch);
    for (const kind of ['endCombo','heroFinal','heroCombo']) {
      Object.assign(state,heroToggle(kind,state,hero,4).patch);
      assert.equal(state.stanceMs,orbs*5000);
    }
  }
});
test('Stance removes only pushback, preserving normal damage, jitter, protection and replay',()=>{
  const sample=(word,opts={})=>settleIncomingSelection(createContactState({
    resultRandom:createContactRandomSequence({id:'hit',words:[word]}),
    jitterRandom:createContactRandomSequence({id:'offset',words:[1,0,1]}),
  }),{player:{numberAnchor:{},motion:{current:{worldX:5}}},
    selected:{instanceId:'mob',motion:{current:{worldX:7}}},...opts});
  for (let i=0;i<10;i++) {
    const word=i*201+137;
    const a=sample(word), b=sample(word,{stanceMs:1});
    assert.equal(b.outcome.amount,137);
    assert.deepEqual(a.outcome.jitter,b.outcome.jitter);
    assert.deepEqual(a.outcome.randomTrace,b.outcome.randomTrace);
    assert.equal(a.state.protectionRemainingMs,b.state.protectionRemainingMs);
    assert.deepEqual(admittedContactImpulse(b.outcome),i<9?null:a.outcome.impulseRequest);
    assert.deepEqual(b,sample(word,{stanceMs:1}));
  }
  const dark={blindSources:['mob'],stanceMs:1};
  assert.equal(sample(599,dark).outcome.kind,'miss');
  assert.equal(sample(600,dark).outcome.amount,1);
  assert.equal(sample(799,dark).outcome.amount,200);
  assert.equal(sample(599,{...dark,sourceKind:'area'}).outcome.resisted,undefined);
  assert.equal(sample(599,{...dark,sourceKind:'area'}).outcome.amount,599%201);
});
test('HUD separates permanent state, spend preview and independent Stance countdown',()=>{
  const {hero}=fixture();
  const events=[], show=pickpocketStatus({emit:e=>events.push(e.data)});
  show(hero,0,{orbs:4});
  assert.equal(events.at(-1).hint,'X · 20 秒');
  show(hero,20000,{orbs:0});
  show(hero,19980,{orbs:0});
  assert.equal(events.length,2);
  assert.equal(events.at(-1).orbs,0);
  show(hero,19000,null);
  assert.deepEqual(events.at(-1),{stance:{icon:hero.stance.icon,seconds:19}});
  show(hero,18000,null,null,null,true);
  assert.equal(events.at(-1).name,'终极斧');
  assert.equal(events.at(-1).stance.seconds,18);
  show(hero,0,null,null,null,true);
  assert.equal(events.at(-1).stance,undefined);
  show(null,0,null);
  assert.deepEqual(events.at(-1),{seconds:0,step:0});
});
