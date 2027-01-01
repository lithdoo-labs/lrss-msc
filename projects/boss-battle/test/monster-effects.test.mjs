import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createMapHost} from '../systems/boss-map/runtime.mjs';
import {prepareTravel} from '../systems/boss-map/travel.mjs';
import {installation} from './battle-fixture.mjs';
import {createMonster,stepMonster,effectPoints} from '../systems/boss-map/boss/combat.mjs';
import {finishMonsterEffects,projectMonsterEffects} from '../systems/boss-map/boss/monster-effects.mjs';
import {finishSpells,queueSpell,spawnBatch} from '../systems/boss-map/boss/spells.mjs';
import {configureEncounter} from '../systems/game-settings/encounters.mjs';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {validateEffectData,validateEffectAttrs} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';


const bundle=process.env.BB_EFFECTS_BUNDLE ?? new URL('../dist/installation-bundle.json',import.meta.url);
const {content}=JSON.parse(await readFile(bundle,'utf8'));
const maps=content.filter(r=>r.namespace==='struct.BossBattleField').map(r=>JSON.parse(Buffer.from(r.body,'base64')));
const [altar,clock,pianus]=['280030000','220080001','230040420'].map(id=>maps.find(f=>f.mapId===id));

function encounter(field=altar) {
  const {boss:plan}=field, {slots,templates,event}=plan;
  const nodes=new Map(field.root.children.flatMap(n=>[n,...n.children??[]]).map(n=>[n.key,n]));
  const mobs=slots.map(slot=>createMonster(slot,templates[slot.templateId],0,event));
  const state={time:5000,seed:123456,phase:'arms',mobs,visuals:[],ailments:[]};
  function ready(id) {
    const m=mobs.find(m=>m.templateId===id);
    const {info,idle}=templates[id];
    return Object.assign(m,{hp:info.maxHP,mp:info.maxMP,hidden:false,locked:false,action:idle,readyAt:0});
  }
  function cast(id,name) {
    const m=ready(id), slot=slots[mobs.indexOf(m)];
    const pt={worldX:m.worldX,worldY:m.worldY};
    const target={frame:{facing:'right',mainRect:{left:-5,right:5,top:-20,bottom:0},contactRects:[]},
      motion:{previous:pt,current:pt,discontinuous:false}};
    m.planned=name;
    stepMonster(state,m,field,nodes.get(slot.bodyKey).data.actions,pt,target,true,name);
    assert.equal(m.action,name);
    return m;
  }
  function show(age) {
    state.time=5000+age;
    finishMonsterEffects(state);
    const list=projectMonsterEffects(state,plan,nodes);
    for (const n of list) {
      validateEffectData(n.data);
      validateEffectAttrs({...n.attrs,'stack-rank':'900'},n.data);
    }
    return list;
  }
  return {ready,state,cast,show};
}

test('01 core attack1 keeps the 910 ms lead, opacity and 4x zoom separate from damage',()=>{
  for (const id of ['8800000','8800001','8800002']) {
    const {cast,show,state}=encounter();
    const m=cast(id,'attack1');
    const offset=id==='8800000'?800:0;
    const hit=altar.boss.templates[id].attacks.attack1.attackAfter;
    assert.equal(offset+1310,hit);
    assert.equal(show(offset+900).length,0);
    assert.equal(show(offset+1110)[0].attrs.opacity,'127');
    const pose=show(hit)[0].attrs;
    assert.deepEqual([pose['frame-index'],pose.opacity,pose['scale-percent']],['2','212','100']);
    const late=show(hit+190)[0].attrs;
    assert.deepEqual([late.opacity,late['scale-percent']],['72','385']);
    assert.equal(show(hit+200).length,0);
    assert.equal(m.impact,undefined);
    assert.equal(state.seed,123456);
  }
});

test('02 and 04 columns use separate supports, source variants, visual bounds and expiry',()=>{
  for (const id of ['8800000','8800001','8800002','8800006']) {
    const {cast,state,show}=encounter();
    const m=cast(id,'attack2'), arm=id==='8800006';
    const {after,columns,tracks,placeholderMs}=altar.boss.templates[id].ornaments.attack2;
    assert.equal(after,arm?700:1100);
    assert.deepEqual(columns,arm
      ? {lt:[-200,-350],rb:[800,250],step:150,jitter:50,capacity:23,bySegment:true}
      : {lt:[-800,-350],rb:[800,250],step:100,jitter:33,capacity:47,bySegment:true});
    assert.deepEqual(tracks.map(t=>t.duration),arm?[400,500,400,600,400,400]:[500,650,580,600,500]);
    if (arm) assert.equal(placeholderMs,1710);
    const rows=state.ornaments;
    assert.equal(state.seed,123456);
    assert.equal(new Set(rows.map(r=>r.lane)).size,rows.length);
    assert.ok(new Set(rows.map(r=>r.x)).size<rows.length);
    assert.ok(new Set(rows.map(r=>r.track)).size>1);
    for (const row of rows) {
      const dx=row.x-m.worldX-columns.lt[0],dy=row.y-m.worldY;
      assert.ok(dx>=0 && dx%columns.step<columns.jitter && dy>=-352 && dy<=252);
    }
    assert.equal(show(after-20).length,0);
    assert.equal(show(after+180).length,rows.length);
    assert.equal(show(after+Math.max(...tracks.map(t=>t.duration))).length,0);
    assert.equal(m.impact,undefined);
  }
  const {cast,show}=encounter();
  cast('8800006','attack2').hp=0;
  assert.equal(show(700).length,0);
});

test('02 and 04 retain both seam supports, truncate slopes, then jitter each visual only',()=>{
  const columns={lt:[0,-5],rb:[2,4],step:100,jitter:33,bySegment:true,capacity:3};
  const floor=[{x1:0,x2:10,y1:4,y2:-4},{x1:-10,x2:0,y1:4,y2:4},
    {x1:-3,x2:4,y1:-3,y2:-7},{x1:1,x2:-1,y1:-1,y2:1},{x1:-1,x2:1,y1:5,y2:5}];
  const seq=[0,4,0,2,4,1,1],calls=[];
  const draw=n=>{calls.push(n);return seq.shift();};
  const caster={worldX:0,worldY:0};
  // Five entries split on Y. The slope (-4) is visited before the two
  // supports at +4, so the first visual receives the slope's height.
  assert.deepEqual(effectPoints(columns,caster,floor,draw,5),[
    {x:0,y:-6,variant:4},{x:0,y:6,variant:2},{x:0,y:3,variant:1},
  ]);
  assert.deepEqual(calls,[33,5,5,5,5,5,5]);
  assert.deepEqual(effectPoints(columns,caster,floor,n=>n-1,6),[]);
});

test('03 fire uses one seeded clip, four nominal births, locked origin and independent cancellation',()=>{
  const {cast,state,show}=encounter();
  const m=cast('8800005','attack1');
  const {worldX,worldY}=m;
  m.facing='right';
  m.worldX+=13;
  assert.deepEqual(show(1140),[]);
  const [node]=show(1160);
  const {sprites,motion}=node.data.clip.particles;
  assert.equal(state.seed,123456);
  assert.deepEqual([node.attrs.facing,node.attrs['world-x'],node.attrs['world-y']],['left',String(worldX),String(worldY)]);
  assert.deepEqual(motion,{dx:-105,dy:130,durationMs:400});
  assert.equal(sprites.length,100);
  assert.deepEqual([...new Set(sprites.map(s=>s.first))].sort(),[0,3,6]);
  sprites.forEach(({at,x,y,first,end,alpha},i)=>{
    assert.equal(at,1150+90*Math.floor(i/25));
    assert.ok(x>=-400 && x<700 && y>=-250 && y<40 && end===first+3);
    assert.ok(alpha>=128 && alpha<=191);
  });
  assert.deepEqual(show(1160),[node]);
  assert.equal(show(1700).length,1);
  assert.deepEqual(show(1720),[]);
  assert.equal(altar.boss.templates['8800005'].attacks.attack1.attackAfter,1830);
  for (const [death,count] of [[1160,0],[1240,25],[1340,50],[1420,75]]) {
    const other=encounter();
    other.cast('8800005','attack1').hp=0;
    const remaining=other.show(death);
    assert.deepEqual(remaining[0]?.data.clip.particles.sprites??[],sprites.slice(0,count));
    if (count) assert.deepEqual(other.show(1450+(count/25-1)*90),[]);
  }
});

test('03 and 04 enter from the market, publish together with a buff and survive retries',async()=>{
  const {content,market,portal}=await installation(bundle,'in02');
  const {host,field}=await prepareTravel(content,market,portal,'left',new AbortController().signal);
  host.state.boss.seed=123456;
  const viewport={width:1000,height:700};
  const tails=root=>root.children.filter(n=>n.key.startsWith('tail:'));
  const buff=root=>root.children.find(n=>n.key===field.boss.tracks['110/3:mob0']);
  const step=ticks=>host.publish({ticks,viewport,held:host.state.boss.time<2600?['right']:[]},()=>{});
  function advance(ticks) {
    while (ticks>8) {step(8);ticks-=8;}
    return step(ticks);
  }
  try {
    const before=advance(273);
    const arm=id=>before.boss.mobs.find(m=>m.templateId===id);
    for (const m of before.boss.mobs) if (m.part==='arm') m.readyAt=13000;
    Object.assign(arm('8800005'),{readyAt:5480,planned:'attack1'});
    Object.assign(arm('8800006'),{readyAt:5480,planned:'attack2'});
    Object.assign(arm('8800008'),{readyAt:5880,planned:'skill1',plannedKey:'110/3'});
    let failed;
    assert.throws(()=>host.publish({viewport,ticks:1},(_,root,boss)=>{
      failed=boss.ornaments;
      throw Error('retry');
    }),/retry/);
    assert.equal(host.state,before);
    assert.equal(before.boss.ornamentSeed,undefined);
    const start=step(1);
    assert.deepEqual(start.boss.ornaments,failed);
    assert.equal(start.boss.seed,before.boss.seed);
    assert.ok(start.boss.ornaments.length>1);
    const {root}=advance(58);
    const checked=validateFieldTree(root);
    assert.ok(checked.ok,checked.detail);
    assert.ok(tails(root).some(n=>n.key.includes('8800006')));
    assert.equal(tails(root).filter(n=>n.data.clip.particles).length,1);
    assert.equal(buff(root).attrs.visible,'true');
    assert.deepEqual(tails(step(0).root),tails(root));
    assert.equal(tails(step(1).root).find(n=>n.data.clip.particles).attrs['elapsed-ms'],'1180');
    const onlyFire=advance(6).root;
    assert.equal(tails(onlyFire).length,1);
    assert.equal(buff(onlyFire).attrs.visible,'true');
    const after=advance(21).root;
    assert.equal(tails(after).length,0);
    assert.equal(buff(after).attrs.visible,'false');
    assert.equal(after.children.find(n=>n.key===field.boss.tracks['110/3:mob:arms']).attrs.visible,'true');
  } finally {host.close();}
});

test('01 deferred core poses bind the full cast on readiness and release to a shared hidden frame',()=>{
  const {state,ready}=encounter();
  const m=ready('8800000');
  state.phase='core';state.stage=1;
  Object.assign(m,{hp:m.hp/2,planned:'skill1',plannedKey:'140/1'});
  const slot=altar.boss.slots.find(s=>s.templateId===m.templateId);
  const node=root=>root.children.find(n=>n.key===slot.effects['skill1:pose']);
  const viewport={width:1000,height:700};
  const host=createMapHost(altar);
  try {
    Object.assign(host.state.boss,state);
    const publish=(ticks,readyAction)=>host.publish({ticks,readyAction,viewport},()=>{}).root;
    const before=node(publish(0));
    assert.equal(before.attrs.visible,'false');
    assert.equal(before.data.clip.frames[0].width,1);
    const start=node(publish(1,m.key+':skill1:1'));
    assert.equal(start.attrs.visible,'true');
    assert.deepEqual(start.data.clip,altar.boss.onDemand[m.templateId].skill1.body);
    const ms=start.data.clip.frames.reduce((sum,f)=>sum+f.durationMs,0);
    let remaining=Math.ceil(ms/20);
    while (remaining>0) {
      const ticks=Math.min(remaining,8);
      publish(ticks);
      remaining-=ticks;
    }
    const end=node(host.state.root);
    assert.equal(end.attrs.visible,'false');
    assert.deepEqual(end.data,before.data);
  } finally {host.close();}
});

test('43 all 17 bindings attach only to actual children, including clock and either fish',()=>{
  const observed=[];
  for (const field of [altar,clock,pianus]) {
    const plan=field.boss;
    for (const [key,rule] of Object.entries(plan.spells)) {
      if (rule.id!==200) continue;
      const {state,ready,show}=encounter(field);
      const caster=Object.keys(plan.templates).find(id=>plan.templates[id].info.skills?.some(s=>s.skill+'/'+s.level===key));
      queueSpell(state,plan,ready(caster),{key,after:0});
      assert.equal(state.ornaments,undefined);
      finishSpells(state,field,{});
      const count=field===clock ? 4 : 5;
      const {after,duration}=rule.birth;
      const children=state.ornaments.map(row=>state.mobs[row.lane]);
      assert.equal(state.mobs.filter(m=>m.spawnedAt===5000).length,count);
      assert.equal(new Set(children).size,count);
      assert.deepEqual([rule.summonEffect,after,duration],field===altar?[5,660,1080]:[1,0,480]);
      assert.deepEqual(state.ornaments.map(r=>[r.source,r.x,r.y]),
        children.map(m=>[m.key,m.worldX,m.worldY]));
      children[0].worldX+=50;
      const start=after ? after+20 : 0;
      if (after) {
        assert.equal(show(after-20).length,0);
        children[0].worldX+=10;
        assert.equal(show(after).length,0);
        children[0].worldX+=5;
      }
      const effects=show(start);
      assert.equal(effects.length,count);
      assert.equal(new Set(effects.map(n=>n.key)).size,count);
      const anchor=String(children[0].worldX-(after?5:50));
      assert.equal(effects[0].attrs['world-x'],anchor);
      children[0].worldX+=30;
      assert.equal(show(start+20)[0].attrs['world-x'],anchor);
      const frames=effects[0].data.clip.frames;
      assert.ok(frames.every(f=>f.resource.key.startsWith('Summon/'+rule.summonEffect+'/')));
      const delay=field===altar?90:120;
      assert.ok(frames.every(f=>f.durationMs===delay));
      // Once shown, the birth layer is detached from the child's life.
      children[0].hp=0;
      assert.equal(show(start+delay-20)[0].attrs['frame-index'],'0');
      assert.equal(show(start+delay)[0].attrs['frame-index'],'1');
      assert.equal(show(start+duration-20)[0].key,effects[0].key);
      assert.equal(show(start+duration-20)[0].attrs.opacity,field===altar?'57':'255');
      assert.deepEqual(show(start+duration),[]);
      observed.push(rule.level);
    }
  }
  assert.deepEqual(observed,[4,5,6,7,32,33,34,35,36,37,38,39,40,41,42,43,44]);
  for (const pianusMode of ['left','right']) {
    const {root,boss}=configureEncounter(pianus,{pianusMode});
    assert.ok(root.children.some(n=>n.key===boss.tracks['birth:1']));
  }
});

test('43 cancellation, occupied slots, death splits and retired lives cannot publish a phantom birth',()=>{
  const {state,ready,show}=encounter();
  const caster=ready('8800000');
  queueSpell(state,altar.boss,caster,{key:'200/4',after:0});
  caster.hp=0;
  finishSpells(state,altar,{});
  assert.equal(state.ornaments,undefined);
  spawnBatch(state,altar,['6300004'],caster);
  assert.equal(state.ornaments,undefined);
  caster.hp=1;
  finishSpells(state,altar,{});
  const rows=state.ornaments;
  assert.equal(rows.length,5);
  spawnBatch(state,altar,['6130104'],caster,altar.boss.spells['200/4'].birth);
  assert.equal(state.ornaments,rows);
  state.mobs.find(m=>m.key===rows[0].source).spawnedAt++;
  state.mobs.find(m=>m.key===rows[1].source).hp=0;
  assert.equal(show(660).length,0);
  assert.equal(show(680).length,3);
  state.phase='victory';
  assert.equal(show(700).length,0);
});
