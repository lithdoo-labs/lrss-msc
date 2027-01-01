import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {installation,viewport} from './battle-fixture.mjs';
import {prepareTravel} from '../systems/boss-map/travel.mjs';
import {createMonster,settle} from '../systems/boss-map/boss/combat.mjs';
import {stepBoss} from '../systems/boss-map/boss/boss-runtime.mjs';
import {availableSpells,finishSpells,spawnBatch,queueSpell} from '../systems/boss-map/boss/spells.mjs';

const bundle=process.env.BB_EFFECTS_BUNDLE ?? new URL('../dist/installation-bundle.json',import.meta.url);
const {content}=JSON.parse(await readFile(bundle));
function read(id) {
  return JSON.parse(Buffer.from(content.find(r=>r.namespace==='struct.BossBattleField'&&r.key==='map'+id).body,'base64'));
}
const field=read('280030000'),plan=field.boss;
const nodes=new Map(field.root.children.flatMap(n=>[n,...n.children??[]]).map(n=>[n.key,n]));
const point={worldX:0,worldY:-300};
const target={frame:{facing:'right',mainRect:{left:-5,right:5,top:-20,bottom:0},contactRects:[]},
  motion:{previous:point,current:point,discontinuous:false}};
const next=s=>stepBoss(s,field,nodes,point,target);
const child=s=>s.mobs.find(m=>m.templateId==='6300004' && !m.hidden);
function setup() {
  const mobs=plan.slots.map(slot=>createMonster(slot,plan.templates[slot.templateId],0,plan.event));
  for (const m of mobs) m.hidden=true;
  const state={time:5000,seed:123456,phase:'core',stage:2,mobs,visuals:[],ailments:[],numbers:[]};
  spawnBatch(state,field,['6300004'],point);
  return state;
}
function attack(s,damage,hit=true) {
  const m=child(s);
  return settle(s,{id:'1311001',serial:1,targets:[{key:m.key,spawnedAt:m.spawnedAt,damage,hit,targetIndex:0}]},field);
}

test('6300004 resolves one self-destruction after a complete nonlethal request, without an area',()=>{
  assert.deepEqual(plan.templates['6300004'].info.selfDestruction,{action:1,hp:5000});
  for (const [damage,hp,trigger] of [[[32999],5001,false],[[10000,23000],0,true],[[37999],0,true],[[33000,5000],0,false]]) {
    let s=setup();
    const m=child(s);
    assert.equal(m.hp,38000);
    attack(s,damage);
    assert.equal(m.hp,hp);
    assert.equal(m.retirementReason,trigger?'self-destruction':undefined);
    assert.equal(s.numbers.filter(Boolean).length,damage.length);
    if (!trigger) continue;
    assert.deepEqual([m.action,m.elapsedMs,m.impact,m.body],['die1',0,null,null]);
    assert.deepEqual(attack(s,[1]).targets,[]);
    for (let age=20;age<=1260;age+=20) {
      s=next(s);
      assert.equal(!!child(s).retired,age===1260);
      assert.equal(child(s).impact,null);
      assert.equal(s.pendingAreas,undefined);
    }
    spawnBatch(s,field,['6300004'],point);
    assert.equal(child(s).hp,38000);
    assert.equal(child(s).retirementReason,undefined);
  }
});

test('6300004 proximity and MISS do not consume the ordinary attack or create a timer',()=>{
  const s=setup(),m=child(s);
  m.hp=5000;
  attack(s,[0],false);
  assert.equal(m.hp,5000);
  const close=child(next(s));
  assert.equal(close.hp,5000);
  assert.equal(close.retirementReason,undefined);
  assert.equal(close.elapsedMs,20);
  Object.assign(m,{action:'attack1',elapsedMs:460,castSerial:1});
  const released=child(next(s));
  assert.equal(released.impact.action,'attack1');
  assert.equal(released.hp,5000);
  attack(s,[1]);
  assert.equal(child(next(s)).impact,null);
});

test('200/35 reserves all ten children, splits at 800ms and starts movement on the next tick',()=>{
  let s=setup();
  const core=s.mobs.find(m=>m.templateId==='8800001');
  Object.assign(core,{hidden:false,locked:false,hp:1000,mp:100,readyAt:Infinity});
  const batch=()=>availableSpells(s,plan,core,point).find(b=>b.key==='200/35');
  assert.equal(batch(),undefined); // nine free child slots
  child(s).retired=true;
  const spell=batch();
  assert.ok(spell);
  queueSpell(s,plan,core,{...spell,after:0});
  finishSpells(s,field,point);
  const kings=s.mobs.filter(m=>m.templateId==='6400004'&&m.hp);
  assert.equal(kings.length,5);
  settle(s,{serial:1,targets:kings.map(m=>({key:m.key,hit:true,damage:[m.hp]}))},field);
  const count=r=>r.mobs.filter(m=>m.templateId==='6300004' && !m.hidden && !m.retired);
  for (let i=0;i<39;i++) s=next(s);
  assert.equal(count(s).length,0);
  const birth=next(s),babies=count(birth);
  assert.equal(babies.length,10);
  assert.ok(babies.every(m=>m.elapsedMs===0 && m.spawnedAt===5800 && m.frameIndex===0));
  assert.equal(birth.seed,s.seed);
  assert.deepEqual(count(next(s)),babies);
  const first=count(next(birth));
  assert.equal(first.length,10);
  assert.ok(first.every(m=>m.elapsedMs===20));
});

test('altar summons keep their life identity through both core changes and retire only on victory',()=>{
  const mobs=plan.slots.map(slot=>createMonster(slot,plan.templates[slot.templateId],0,plan.event));
  for (const m of mobs) if (m.part==='arm') Object.assign(m,{hp:0,retired:true});
  let s={time:5000,seed:123456,phase:'core',stage:1,mobs,visuals:[],ailments:[],numbers:[]};
  const core=()=>s.mobs.find(m=>m.templateId===plan.event.cores[s.stage-1]);
  Object.assign(core(),{hidden:false,locked:false,hp:1,mp:100,readyAt:Infinity,
    action:plan.templates[core().templateId].idle});
  const wave=availableSpells(s,plan,core(),point).find(b=>b.key==='200/4');
  assert.ok(wave);
  queueSpell(s,plan,core(),{...wave,after:0});
  finishSpells(s,field,point);
  const active=state=>state.mobs.filter(m=>m.part==='summon'&&m.hp&&!m.hidden&&!m.retired)
    .map(m=>[m.key,m.spawnedAt,m.hp]);
  const born=active(s);
  assert.equal(born.length,5);
  for(let stage=1;stage<=3;stage++) {
    assert.equal(s.stage,stage);
    const m=core();
    settle(s,{id:'1311001',serial:stage,targets:[{key:m.key,hit:true,damage:[m.hp]}]},field);
    for(let i=0;i<(stage===3?110:59);i++) s=next(s);
    assert.equal(s.phase,'core-dying');
    assert.deepEqual(active(s),born);
    const swap=next(s);
    assert.deepEqual(active(next(s)),active(swap));
    assert.equal(swap.phase,stage===3?'victory':'core');
    assert.deepEqual(active(swap),stage===3?[]:born);
    s=swap;
  }
});

test('8520000 keeps a numeric WZ deadline without awarding the required goal on expiry',()=>{
  const cave=read('230040420'), {boss}=cave;
  assert.equal(boss.templates['8520000'].info.removeAfter,129600);
  const actors=boss.slots.map(slot=>createMonster(slot,boss.templates[slot.templateId],0,boss.event));
  const body=actors.find(m=>m.templateId==='8520000');
  assert.ok(body.capabilities.goal && body.hp>0);
  const right=actors.find(m=>m.templateId==='8510000');
  Object.assign(right,{hp:0,retired:true,action:'die1'});
  const s={time:129600000-20,phase:'active',stage:1,mobs:actors,numbers:[],visuals:[],ailments:[],streams:{},seed:42};
  for (const m of actors) m.readyAt=Infinity;
  const view=new Map(cave.root.children.flatMap(n=>[n,...n.children??[]]).map(n=>[n.key,n]));
  let after=stepBoss(s,cave,view,point,target);
  assert.equal(after.phase,'active');
  assert.ok(after.mobs.find(m=>m.key===body.key).hp>0);
  settle(after,{id:'1311001',serial:1,targets:[{key:body.key,hit:true,damage:[body.hp],targetIndex:0}]},cave);
  assert.equal(after.phase,'dying');
  for (let i=0;i<62;i++) after=stepBoss(after,cave,view,point,target);
  assert.equal(after.phase,'dying');
  assert.equal(stepBoss(after,cave,view,point,target).phase,'victory');
});

test('110/1 preserves concurrent starts, beneficiary icons and retry identity through Altar publication',async()=>{
  const {content,market,portal}=await installation(bundle,'in02');
  const {host,field:f}=await prepareTravel(content,market,portal,'left',new AbortController().signal);
  const step=(ticks=1,callback=()=>{})=>host.publish({viewport,ticks},callback);
  const active=(root,kind)=>{
    const key=f.boss.tracks['110/1:'+kind];
    return root.children.filter(n=>(n.key===key || n.key.startsWith('tail:'+key+':')) && n.attrs.visible==='true')
      .map(n=>[n.key,n.attrs['world-x'],n.attrs['elapsed-ms']]).sort();
  };
  try {
    host.state.boss.seed=123456;
    while (!host.state.boss.mobs.length) step(8);
    const before=host.state,s=before.boss;
    for (const m of s.mobs) m.readyAt=Infinity;
    spawnBatch(s,f,['6130104','6130104'],point);
    const casters=s.mobs.filter(m=>m.templateId==='6130104' && !m.hidden);
    casters.forEach((m,i)=>{
      m.worldX=100*i;
      queueSpell(s,f.boss,m,{key:'110/1',after:i*20+20});
    });
    const first=step();
    assert.equal(active(first.root,'effect').length,1);
    let retry;
    assert.throws(()=>step(1,(_,root)=>{
      retry=active(root,'effect');
      throw Error('retry');
    }),/retry/);
    assert.equal(host.state,first);
    const both=step();
    assert.deepEqual(active(both.root,'effect'),retry);
    for (const kind of ['effect','mob0']) {
      const rows=active(both.root,kind);
      assert.equal(new Set(rows.map(([,x])=>x)).size,2);
      assert.deepEqual(rows.map(([, ,age])=>age).sort(),['0','20']);
    }
    const checked=validateFieldTree(both.root);
    assert.ok(checked.ok,checked.detail);
    const icons=both.root.children.filter(n=>n.attrs.visible==='true' &&
      Object.entries(f.boss.tracks).some(([tag,key])=>tag.startsWith('110/1:mob:') && key===n.key));
    assert.equal(icons.length,2);
    const dead=both.boss.mobs.find(m=>m.key===casters[0].key);
    Object.assign(dead,{hp:0,action:'die1',elapsedMs:0,frameIndex:0});
    assert.equal(active(step().root,'effect').length,2);
    for (let i=0;i<38;i++) step();
    assert.equal(active(host.state.root,'effect').length,1);
    assert.equal(active(step().root,'effect').length,0);
  } finally { host.close(); }
});
