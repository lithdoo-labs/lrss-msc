import test from 'node:test';
import assert from 'node:assert/strict';
import {createFeedbackSlots, stackedNumberY} from '../../src/presentation/projection/feedback-slots.mjs';
import {createSceneProjection, publishSceneChanges} from '../../src/presentation/projection/scene-projection.mjs';
import {createProjectionProbe} from '../../src/presentation/projection/projection-probe.mjs';
import {planWorldRanks, worldRankPatches} from '../../src/presentation/projection/world-rank-plan.mjs';
import {playerWorldOrderKey, projectedEffectOrderKey, attachedEffectOrderKey, compareWorldOrder} from '../../src/content/map/world-order.mjs';
import {areaTracks} from '../../projects/world-travel/systems/adventure-map/presentation/combat/attack-feedback-projection.mjs';

const root = children => ({key:'field',tag:'ms-scene-view',attrs:{},data:{mapId:'211000200'},children});
const body = playerWorldOrderKey({layer:0,zM:0});
const order = (id, rank) => ({key:id,orderKey:{...body,primary:rank}});
const node = (key,tag='ms-effect',attrs={},data={}) => ({key,tag,children:[],attrs,data});

test('concurrent attachments keep body side, class, event and component independent of publication order', () => {
  const effect = (key, opts) => ({key,orderKey:projectedEffectOrderKey(body,{
    relation:'after',orderSerial:1,componentIndex:0,...opts,
  })});
  const frame = [
    effect('companion',{relation:'before',effectClass:'summon',orderSerial:38}),
    effect('ray',{relation:'before',branch:'effect'}),
    {key:'body',orderKey:body},
    effect('cast',{branch:'effect'}),
    effect('missile',{branch:'ball'}),
    effect('ordinary',{effectClass:'ordinary'}),
    effect('first',{branch:'hit',eventSequence:1,componentIndex:8}),
    effect('second',{branch:'hit0',eventSequence:2}),
    effect('second-overlay',{branch:'hit1',eventSequence:2,componentIndex:1}),
    effect('next-cast',{branch:'hit',orderSerial:2}),
    effect('reaction',{effectClass:'reaction'}),
    effect('status',{branch:'mob'}),
    effect('area',{effectClass:'area'}),
  ];
  const first = planWorldRanks({staticUnits:[],dynamics:[...frame].reverse()});
  assert.deepEqual(first.orderedKeys,frame.map(e=>e.key));
  const rest = frame.filter(e=>e.key!=='first');
  const next = planWorldRanks({staticUnits:[],dynamics:rest,previous:first});
  assert.deepEqual(next.orderedKeys,rest.map(e=>e.key));
  for (const opts of [{effectClass:'unknown'},{eventSequence:-1},{eventSequence:NaN},
    {eventSequence:Number.MAX_SAFE_INTEGER+1},{componentIndex:0.5}]) {
    assert.throws(()=>effect('invalid',opts),/invalid effect order/);
  }
});

test('OpenMS Explosion raises only named cast layers, independent of support and emitter', () => {
  const opts={relation:'after',skillId:'2111002',castSerial:3,orderSerial:3};
  for (const branch of ['prepare','effect']) {
    const bb=attachedEffectOrderKey(body,{...opts,branch});
    const wt=projectedEffectOrderKey(body,{...opts,clip:{frames:[{resource:{key:'skill/2111002/'+branch+'/0'}}]}});
    assert.equal(bb.primary,-0x40000000+398500);
    assert.equal(compareWorldOrder(wt,bb),0);
    for (const primary of [-1073649821,-1073649820,-1073571837]) assert.ok(bb.primary>primary);
  }
  assert.equal(attachedEffectOrderKey(body,{...opts,branch:'hit'}).primary,body.primary);
  assert.equal(attachedEffectOrderKey(body,{...opts,branch:'effect',skillId:'2111003'}).primary,body.primary);
  assert.equal(attachedEffectOrderKey(body,{...opts,particle:true}).primary,body.primary+398500-29992);
});

test('BB and World Travel keep Flame Gear and Poison Mist tiles fixed when the caster changes floors', () => {
  const expected = -0x40000000 + 398500;
  for (const skillId of ['12111005','2111003']) {
    const id = 'tile'+skillId+'/0';
    const clip = {frames:[{durationMs:60}]};
    const skills = {[skillId]:{effects:{[id]:{clip,durationMs:60}}}};
    const zones = [{id:skillId, serial:1, origin:{worldX:0,worldY:0}, lane:0, ageMs:20}];
    const [tile] = areaTracks({contentPlan:{skills},areas:{zones,statuses:[]}}, {}, 1);
    // Free Market ladder at x=933 connects footholds 61 and 45.
    for (const [layer,zM] of [[4,2],[3,25],[6,1],[5,0],[5,4],[3,12]]) {
      const owner = playerWorldOrderKey({layer,zM,controllerFlag:1});
      assert.equal(projectedEffectOrderKey(owner,tile).primary,expected);
      const opts = {skillId:id,branch:'tile',relation:'after',castSerial:0};
      assert.equal(attachedEffectOrderKey(owner,opts).primary,expected);
      for (const branch of ['prepare','effect','mob','hit']) {
        assert.equal(attachedEffectOrderKey(owner,{...opts,skillId,branch}).primary,owner.primary);
      }
    }
  }
});

test('rank reuse requires the same members, static gaps, capacity and strict relative order', () => {
  const staticUnits = [{key:'floor',firstOrderKey:order('left',10).orderKey,lastOrderKey:order('right',20).orderKey}];
  for (const sparse of [false,true]) {
    const plan = (dynamics,previous,minimumCapacity=0) =>
      planWorldRanks({staticUnits,dynamics,previous,minimumCapacity,sparse});
    const initial = plan([order('a',1),order('b',3),order('c',30)]);
    const moved = [order('c',40),order('a',2),order('b',4)];
    const same = plan(moved,initial);
    assert.equal(same.ranks,initial.ranks);
    assert.equal(same.orderedKeys,initial.orderedKeys);
    assert.equal(same.signature,(sparse?'s:':'')+JSON.stringify({staticUnits,dynamics:moved}));
    assert.equal(plan(moved,same),same);
    assert.deepEqual(worldRankPatches(initial.ranks,same),[]);
    const larger = plan(moved,same,same.capacity*2);
    assert.notEqual(larger.ranks,same.ranks);
    const swap = plan([order('a',6),order('b',2),order('c',40)],same);
    assert.deepEqual(swap.orderedKeys,['b','a','floor','c']);
    const crossed = plan([order('a',2),order('b',21),order('c',40)],same);
    assert.deepEqual(crossed.orderedKeys,['a','floor','b','c']);
    const replaced = plan([order('a',2),order('new',4),order('c',40)],same);
    assert.deepEqual(replaced.orderedKeys,['a','new','floor','c']);
    assert.throws(()=>plan([order('a',2),order('b',2),order('c',40)],same),/unique/);
    assert.throws(()=>plan([order('a',2),order('b',15),order('c',40)],same),/unsplit/);
  }
});

test('47 owners retain their ranks over six target insertions and retirements', () => {
  const mobs=Array.from({length:47},(_,i)=>order('m'+i,i*10));
  const hits=Array.from({length:6},(_,i)=>order('effect'+i,i*10+1));
  const plan=(dynamics,previous)=>planWorldRanks({staticUnits:[],dynamics,sparse:true,previous});
  const first=plan(mobs), added=plan([...mobs,...hits],first), retired=plan(mobs,added);
  for (const m of mobs) {
    assert.equal(first.ranks[m.key],added.ranks[m.key]);
    assert.equal(first.ranks[m.key],retired.ranks[m.key]);
  }
  let prior=retired;
  for(let step=0;step<50;step++){
    const dynamics=mobs.map((m,i)=>order(m.key,(i*17+step*13)%47*10)).concat(hits.slice(0,step%7));
    const actual=plan(dynamics,prior);
    assert.deepEqual(actual.orderedKeys,planWorldRanks({staticUnits:[],dynamics}).orderedKeys);
    assert.ok(actual.orderedKeys.every((key,i,keys)=>!i||Number(actual.ranks[key])>Number(actual.ranks[keys[i-1]])));
    prior=actual;
  }
});

test('warm burst reuses 6 hit and 6 number hosts after rejection, never coalesces logical identities', () => {
  const pool=createFeedbackSlots(9),probe=createProjectionProbe(2);
  const scene=createSceneProjection(root([]),{probe});
  function prepare(serial){
    const nodes=Array.from({length:serial?12:0},(_,i)=>node('event'+serial+'-'+i,
      i<6?'ms-effect':'ms-damage-number',{visible:'true'}, {presentation:{sceneEpoch:9,eventId:serial+':'+i}}));
    const ticket=pool(nodes,nodes.map((n,i)=>order(n.key,i)));
    const batch=scene.prepare({children:ticket.nodes});
    return {ticket,batch,commit(){batch.commit();ticket.commit();}};
  }
  const first=prepare(1);first.commit();
  assert.equal(first.batch.edits.length,12);
  const off=prepare(0);off.commit();
  assert.equal(off.batch.edits.length,0);
  const bad=prepare(2);
  assert.throws(()=>publishSceneChanges({update(){throw Error('denied');}},bad.batch),/denied/);
  assert.ok(scene.root.children.every(n=>n.attrs.visible==='false'));
  assert.equal(probe.published(3,{step:11,bytes:1024,workerTime:51}),false);
  const again=prepare(2);
  assert.deepEqual(again.batch.nodes,bad.batch.nodes);
  assert.equal(again.batch.edits.length,0);
  assert.equal(new Set(again.ticket.nodes.map(n=>n.data.presentation.eventId)).size,12);
  assert.deepEqual(again.ticket.nodes.map(n=>n.key),first.ticket.nodes.map(n=>n.key));
  again.commit();
  assert.throws(()=>bad.ticket.commit(),/stale/);
  assert.equal(probe.published(1,{step:1,bytes:40,workerTime:1}),false);
  assert.ok(probe.published(3,{step:12,bytes:1024,workerTime:54}));
  assert.ok(probe.presented(3,{received:110,applied:112,visible:118,retained:12,released:0}));
  assert.deepEqual(probe.snapshot()[1].slice(8),[12,1024,54,110,112,118,12,0]);
  assert.deepEqual(probe.snapshot().map(row=>row.slice(0,5)),[[211000200,2,12,0,0],[211000200,3,12,0,0]]);
});

test('clock-only suppression leaves particle, opacity, restart and marker transitions live',()=>{
  const make=(key,clip)=>node(key,'ms-effect',{'elapsed-ms':'0','frame-index':'0',visible:'true',opacity:'255'},{clip});
  const npc=(sequence,phase,markerSemantic='none')=>({'visual-state':JSON.stringify({sequence,bodyFrame:1,bodyPhaseMs:phase,markerSemantic})});
  const scene=createSceneProjection(root([make('plain',{}),make('fx',{particles:{serial:2}}),node('npc','ms-npc',npc(0,0))]));
  const update=(attrs,npcAttrs)=>scene.prepare({updates:[
    {key:'plain',attrs:{set:attrs}},{key:'fx',attrs:{set:attrs}},{key:'npc',attrs:{set:npcAttrs}}]});
  const tick=update({'elapsed-ms':'20'},npc(1,20));
  assert.deepEqual(tick.nodes.map(n=>n.key),['fx']);tick.commit();
  const step=update({'elapsed-ms':'40',opacity:'180'},npc(2,40,'ready'));
  assert.deepEqual(step.nodes.map(n=>n.key),['plain','fx','npc']);step.commit();
  assert.equal(scene.get('plain').attrs['elapsed-ms'],'40');
  const rebound=scene.prepare({updates:[{key:'plain',data:{set:{presentation:{effectKey:'next'}}},attrs:{set:{'elapsed-ms':'0'}}}]});
  assert.equal(rebound.nodes[0].attrs.set['elapsed-ms'],'0');
});

test('stacked glyphs retain both products’ anchor rounding and per-target separation',()=>{
  const boxes={top:-30,height:30}, positions=new Map();
  assert.equal(stackedNumberY(positions,'a',90,boxes,20),90);
  assert.equal(stackedNumberY(positions,'b',90,boxes,0),90);
  assert.equal(stackedNumberY(positions,'a',90,boxes,40,true),57);
});
