import assert from 'node:assert/strict';
import test from 'node:test';
import {pair,viewport,ids,replies} from './pair-fixture.mjs';
import {settle,receivers} from '../systems/boss-map/boss/combat.mjs';
import {commitStarts,availableSpells,queueSpell,finishSpells,inflict,previewBatch} from '../systems/boss-map/boss/spells.mjs';
import {activateSlot,createMonster} from '../systems/boss-map/boss/roster.mjs';
import {altarStatus} from '../systems/boss-map/boss/status.mjs';
import {bossHudPatch} from '../presentation/boss-hud.mjs';
import {preloadRoots,preloadPatches,matchesPreload,PRELOAD_CHANNEL} from '../presentation/core-preload.mjs';
import {resolveTargets} from '../systems/boss-map/skill/attack-targets.mjs';
import {admitSkill,advanceBossAreas,initialSkills,releasePierce,stepSkills} from '../systems/boss-map/skill/skill-runtime.mjs';
import {stepAreas} from '../../../src/simulation/skills/area-status.mjs';
import {roll} from '../systems/boss-map/boss/motion.mjs';
import {drawGroundAreas} from '../../../src/simulation/contact/ground-areas.mjs';
import {footholdYAtX} from '../../../src/simulation/movement/foothold-collision-plan.mjs';
import {validateMobData,collectMobRenderResources} from '../../../src/presentation/components/ms-mob/src/validate.mjs';
import {MOB_RENDER_LIMITS} from '../../../src/presentation/components/ms-mob/src/limits.mjs';

const noop=()=>{};
const tick=(host,readyAction=null,options={},publish=noop)=>
  host.publish({viewport,ticks:1,readyAction,...options},publish);
function advance(host,n) {
  for(let i=0;i<n;i+=8) tick(host,null,{ticks:Math.min(8,n-i)});
  return host.state.boss;
}
async function run(t,job='dragon-knight',seed=42) {
  const {host,field}=await pair(job,seed);
  t.after(()=>host.close());
  const b=advance(host,100);
  return {host,field,plan:field.boss,b,goals:b.mobs.slice(0,2)};
}
function strike(b,field,...pairs) {
  return settle(b,{id:'1311006',serial:1,targets:pairs.map(([m,value])=>({
    key:m.key,spawnedAt:m.spawnedAt,damage:[value],hit:true}))},field);
}
function prepare(m,key,plan) {
  const binding=plan.templates[m.templateId].info.skills.find(s=>s.skill+'/'+s.level===key);
  const choice=binding ? {key,name:'skill'+binding.action} : {name:key};
  m.triedFirst=true;
  m.readyAt=0;
  m.planSerial=(m.planSerial??0)+1;
  m.preparing={...choice,token:m.key+':plan'+m.planSerial};
  m.round={groups:[choice.name],bindings:[choice],failed:[],invalid:[]};
}
function inject(b,field,m,key,after=0) {
  queueSpell(b,field.boss,m,{key,after});
  if (!after) finishSpells(b,field,m);
}

test('paired HUD only publishes elapsed time at victory and still ticks immunity timers',async t=>{
  const {field,plan,b,goals}=await run(t);
  const nextSecond=()=>bossHudPatch(field,b,{...b,time:b.time+1000});
  assert.equal(nextSecond(),null);
  goals[0].immunity={id:141,until:b.time+12000};
  const {status}=nextSecond().data.set;
  assert.equal(status.rightSeconds,11);
  assert.equal(status.leftSeconds,undefined);
  assert.ok(!('elapsed' in status));
  assert.equal(altarStatus(plan,{...b,phase:'victory',victoryAt:73400,time:90000}).elapsed,73);
});

test('Hurricane stops before the release tick and drains the same in-flight hits in single and batched updates', async t => {
  async function fire(batch) {
    const {host,goals}=await run(t,'archer');
    const start=goals.map(m=>m.hp);
    const shoot={held:['east'],presses:['east']};
    const hold=n=>{
      while (n>0) {
        const ticks=Math.min(batch,n);
        tick(host,null,{held:['east'],ticks});
        n-=ticks;
      }
    };
    tick(host,null,shoot);
    hold(4);
    tick(host);
    // Release at 100 ms: the tick ending at 120 ms must not emit an arrow.
    assert.equal(host.state.skills.volleys.channel.pulse,0);
    advance(host,15);
    assert.equal(host.state.skills.volleys,null);
    assert.deepEqual(host.state.boss.mobs.slice(0,2).map(m=>m.hp),start);
    tick(host,null,shoot);
    hold(49);
    const {skills,boss}=host.state;
    assert.equal(skills.volleys.channel.pulse,8);
    assert.ok(skills.volleys.pending.length>0);
    const atRelease=boss.mobs[0].hp;
    assert.ok(atRelease<start[0]);
    assert.equal(tick(host).skills.activeCast,null);
    advance(host,32);
    const [right,left]=host.state.boss.mobs;
    assert.equal(host.state.skills.volleys,null);
    assert.ok(right.hp<atRelease);
    assert.equal(left.hp,start[1]);
    return [atRelease,right.hp,left.hp];
  }
  assert.deepEqual(await fire(8),await fire(1));
});

test('Marksman evaluates each actual Pianus at impact for all four attacks, including independent ice', async t=>{
  const {field,plan,b,goals} = await run(t,'marksman');
  const fixed = {...plan,damage:{min:3000,max:3000}};
  const {definitions} = field.skillSet;
  for (const [side,m] of goals.entries()) {
    const body = receivers(b,fixed).receivers.find(r=>r.key===m.key).body;
    const origin = {worldX:side?body.right+100:body.left-100, worldY:m.worldY,
      facing:side?'left':'right', grounded:true, layer:1, platform:1, simulationTimeMs:0};
    for (const id of Object.values(field.skillSet.buttons)) for (const shield of [140,141]) {
      const roster = ()=>receivers(b,fixed);
      m.immunity={id:shield===140?141:140,until:b.time+12000};
      const requests=[];
      let state=admitSkill(initialSkills(),definitions[id],origin,0,roster().receivers);
      if (id==='3221001') state=releasePierce(state,origin,roster().receivers);
      if (id==='3221005') state={...state,summon:{id,serial:state.serial}};
      const finish=id==='3221005' ? 4600 : 1600;
      const switchAt=id==='3221005' ? 4100 : 280;
      for (let ms=0;ms<=finish;ms+=20) {
        if (ms===switchAt) {
          assert.equal(requests.length,0);
          m.immunity={id:shield,until:b.time+12000};
        }
        state=stepSkills(state,{...origin,simulationTimeMs:ms},1,20,requests,roster());
        if (state.summon) state=advanceBossAreas(state,definitions,[],roster,1,ms,
          (s,r)=>{requests.push(r);return s;},field,origin);
      }
      assert.equal(requests.length,1,side+'/'+id);
      assert.equal(requests[0].magic,false);
      const target=requests[0].targets.find(t=>t.key===m.key);
      assert.deepEqual(target?.damage,[shield===141?3000:0],side+'/'+id);
      assert.equal(target.pushX,0);
    }
  }
});

test('Marksman releases exactly once against paired Pianus and ordinary taps keep their one-target cap', async t => {
  const shot = async (batch,age) => {
    const {host,goals} = await run(t,'marksman');
    const before = goals.map(m=>m.hp);
    for (let i=0; i<age; i+=batch) {
      const row = tick(host,null,{ticks:Math.min(batch,age-i),held:['east'],presses:i?[]:['east']});
      assert.equal(row.skills.volleys,undefined);
      assert.equal(row.repeatButton,null);
      assert.equal(row.requests.length,0);
      assert.equal(row.action,'alert');
    }
    const release = {eastReleased:true,presses:age ? [] : ['east']};
    const previous = host.state;
    assert.throws(()=>tick(host,null,release,()=>{throw Error('reject release');}),/reject release/);
    assert.equal(host.state,previous);
    const fired = tick(host,null,release);
    assert.equal(fired.action,'shoot2');
    assert.equal(fired.skills.serial,1);
    const rows = [];
    for(let i=0;i<48;i+=batch) rows.push(...tick(host,null,{ticks:batch,eastReleased:true}).requests);
    assert.ok(rows.length);
    for(const row of rows) {
      assert.equal(row.id,'3221001');
      assert.equal(row.magic,false);
      assert.equal(row.lines,1);
    }
    assert.equal(host.state.skills.activeCast,null);
    assert.equal(host.state.skills.volleys,null);
    const [right,left] = host.state.boss.mobs;
    assert.ok(right.hp < before[0]);
    assert.equal(left.hp,before[1]);
    return before[0]-right.hp;
  };
  const tap = await shot(8,0);
  assert.deepEqual(await shot(1,20),tap);
  assert.deepEqual(await shot(8,20),tap);
  assert.deepEqual(await shot(8,100),tap);
});

test('either Pianus 127 dismisses the Marksman Phoenix without releasing or cancelling Piercing Arrow',async t=>{
  for (const [side,dispel] of ['127/2','127/4'].entries()) {
    const {host,plan}=await run(t,'marksman');
    tick(host,null,{presses:['north']});
    const b=advance(host,32);
    const m=b.mobs[side];
    m.immunity={id:140,until:b.time+12000};
    queueSpell(b,plan,m,{key:dispel,after:200});
    const hold=(ticks,presses=[])=>tick(host,null,{ticks,held:['east'],presses});
    hold(1,['east']);
    assert.equal(hold(8).skills.summon.id,'3221005');
    const dispelled=hold(1);
    assert.equal(dispelled.skills.summon,null);
    assert.equal(dispelled.skills.companion.action,'die');
    assert.equal(dispelled.boss.mobs[side].immunity.id,140);
    assert.equal(dispelled.skills.activeCast.chargeMs,200);
    assert.equal(dispelled.skills.volleys,undefined);
    hold(8);
    hold(8);
    const held=hold(8);
    assert.equal(held.skills.companion,null);
    assert.equal(held.skills.activeCast.chargeMs,680);
    const fired=tick(host,null,{eastReleased:true});
    assert.equal(fired.action,'shoot2');
    assert.equal(fired.skills.volleys.pending.length,1);
  }
});

test('Pianus seal cancels a charge and permits dismissal without a delayed arrow', async t => {
  const {host,plan} = await run(t,'marksman');
  const summoned = tick(host,null,{presses:['north']});
  assert.equal(summoned.skills.summon.id,'3221005');
  advance(host,32);
  const hold = tick(host,null,{presses:['east'],held:['east']});
  assert.equal(hold.skills.activeCast.chargeMs,20);
  inflict(hold.boss,plan,'120/5');
  const cancel = tick(host,null,{eastReleased:true,presses:['north']});
  assert.equal(cancel.skills.activeCast,null);
  assert.equal(cancel.skills.summon,null);
  assert.equal(cancel.skills.companion.action,'die');
  assert.equal(cancel.skills.volleys,undefined);
  advance(host,30);
  assert.equal(host.state.skills.companion,null);
});

test('either Pianus seal blocks Flash Jump without spending it before the cleanse tick', async t => {
  const jump = {held:['right','south'], jumpPressed:true};
  for (const spell of ['120/5','120/6']) {
    const {host,plan,b} = await run(t,'chief-bandit');
    inflict(b,plan,spell);
    const seal = b.ailments.find(a => a.binding === spell);
    assert.equal(seal.removable - b.time,1000);
    advance(host,45);
    assert.ok(tick(host,null,jump).movement.airJumpReady);
    tick(host);
    const blocked = tick(host,null,jump);
    assert.equal(blocked.movement.flashJump,undefined);
    assert.ok(blocked.movement.airJumpReady);
    assert.equal(blocked.skills.effects.length,0);
    tick(host);
    const clean = tick(host,null,{...jump,presses:['west']});
    assert.equal(clean.boss.time,seal.removable);
    assert.equal(clean.boss.ailments.length,0);
    assert.equal(clean.movement.flashJump.id,'4111006');
    assert.equal(clean.skills.effects.filter(e => e.id === '4111006').length,1);
  }
});

test('in04 opens both actual bodies and admits both full replacements per loadout',async t=>{
  const {host,field}=await pair();
  t.after(()=>host.close());
  const plan=field.boss;
  assert.deepEqual(plan.event.sequence,ids);
  assert.equal(plan.event.parallel,true);
  assert.equal(Object.keys(plan.spells).length,12);
  assert.equal(field.portals[0].name,'out00');
  assert.equal(advance(host,99).mobs.length,0);
  const b=tick(host).boss;
  assert.equal(b.phase,'active');
  assert.equal(b.time,2000);
  assert.deepEqual(b.mobs.slice(0,2).map(m=>[m.templateId,m.worldX,m.worldY,m.hp,m.readyAt]),
    [[ids[0],568,138,240000,4400],[ids[1],-459,138,192000,4400]]);
  assert.ok(b.mobs.slice(2).every(m=>m.hidden));
  assert.equal(b.mobs.length,12);
  for (const [i,id] of ids.entries()) {
    const actor=field.root.children.find(n=>n.key===plan.slots[i].key).children[0].data;
    const groups=plan.onDemand[id];
    assert.equal(Object.keys(groups).length,7);
    for (const [name,{body}] of Object.entries(groups)) if (name.startsWith('attack')) {
      const model={...actor,actions:{[name]:body}};
      validateMobData(model);
      assert.ok(collectMobRenderResources(model).reduce((n,r)=>n+4*r.width*r.height,0)<=MOB_RENDER_LIMITS.maxDecodedBytes);
    }
  }
});

test('late, wrong-lane and failed replies are independent and a stopped fish remains stopped',async t=>{
  const {host,field,plan,b}=await run(t);
  const before=advance(host,119);
  const planning=tick(host).boss;
  const [r,l]=planning.mobs;
  const lanes=preloadRoots(field);
  assert.equal(lanes.length,2);
  const patches=preloadPatches(field,before,planning);
  assert.deepEqual(patches.map(p=>p.key),lanes.map(n=>n.key));
  const token=r.preparing.token;
  const message={channel:PRELOAD_CHANNEL,name:'action.prepared',data:{token,ready:true},
    source:{domainId:'field',targetKey:lanes[0].key}};
  assert.ok(matchesPreload(message,field,planning,'field'));
  assert.ok(!matchesPreload({...message,source:{...message.source,targetKey:lanes[1].key}},field,planning,'field'));
  assert.ok(!matchesPreload(message,field,planning,'obsolete'));
  const left=replies(planning);
  left.delete(token);
  const released=tick(host,left).boss;
  assert.equal(released.mobs[1].castSerial,1);
  assert.equal(released.mobs[0].preparing.token,token);
  let state=released;
  for (let i=0;i<9&&!state.mobs[0].stopped;i++) state=tick(host,replies(state,false)).boss;
  const stopped=state.mobs[0];
  assert.ok(stopped.stopped);
  assert.equal(stopped.mp,r.mp);
  assert.ok(!matchesPreload(message,field,state,'field'));
  for(let n=0;n<240;n++) state=tick(host,replies(state)).boss;
  assert.ok(state.mobs[1].castSerial>=2);
  strike(state,field,[state.mobs[1],192000]);
  state=advance(host,70);
  assert.equal(state.mobs[0].castSerial,0);
  assert.equal(state.mobs[0].stopped,true);
  assert.equal(state.phase,'active');
  assert.equal(state.mobs[1].retired,true);
  assert.equal(receivers(state,plan).receivers[0].key,stopped.key);
  assert.equal(b.time,2000);
});

for (const [side,delay] of [['left',1],['right',24],['left',75],['both',0]]) {
  test(side+' first KO, '+delay+' tick gap, waits for last death exactly once',async t=>{
    const {host,b,field,plan,goals}=await run(t);
    const i=side==='left'?1:0, first=goals[i], other=goals[1-i];
    first.hp-=5000;
    inject(b,field,first,i?'200/43':'200/41');
    const eye=b.mobs[2];
    assert.equal(eye.parent,first.key);
    inject(b,field,first,i?'200/44':'200/42',300);
    prepare(other,'attack1',plan);
    first.zone={name:'attack2',at:b.time,areas:[]};
    if (!delay) strike(b,field,[first,first.hp],[other,other.hp]);
    else strike(b,field,[first,first.hp]);
    assert.equal(first.pendingSpell,undefined);
    assert.equal(first.zone,undefined);
    if (delay) {
      assert.equal(b.phase,'active');
      assert.equal(eye.hp,10000);
      const view=altarStatus(plan,b);
      assert.equal(view[side+'HP'],0);
      assert.equal(view[i?'rightHP':'leftHP'],other.maxHP);
      const state=advance(host,delay);
      assert.equal(state.phase,'active');
      assert.equal(state.mobs[2].parent,first.key);
      assert.equal(state.mobs[1-i].preparing.token,other.preparing.token);
      assert.ok(previewBatch(state,plan,plan.spells[i?'200/41':'200/43'],null,state.mobs[1-i]));
      strike(state,field,[state.mobs[2],5000]);
      assert.equal(state.pendingAreas.length,1);
      const last=state.mobs[1-i];
      strike(state,field,[last,last.hp]);
    }
    assert.equal(host.state.boss.phase,'dying');
    assert.ok(host.state.boss.mobs.slice(2).every(m=>m.hidden));
    assert.equal(host.state.boss.pendingAreas.length,0);
    assert.equal(advance(host,62).phase,'dying');
    const done=tick(host,replies(b)).boss;
    assert.equal(done.victoryAt,2000+delay*20+1260);
    assert.equal(done.phase,'victory');
    assert.equal(done.numbers.length,0);
    assert.equal(advance(host,10).time,done.victoryAt);
  });
}

const calls=['200/41','200/43'];
function occupy(b,plan,count) {
  for (let i=0;i<count;i++) {
    const point=plan.spells[calls[0]].points[i];
    const eye=activateSlot(b,plan,i+2,point);
    Object.assign(eye,{homePoint:point.key,layer:point.layer,platform:point.platform});
  }
}
function enlist(b,plan) {
  for(const [i,m] of b.mobs.slice(0,2).entries()) {
    m.hp=m.maxHP*.8;
    prepare(m,calls[i],plan);
  }
}
const livingEyes=b=>b.mobs.filter(m=>m.templateId==='8510100' && !m.hidden && !m.retired);
const winners=b=>[...new Set(livingEyes(b).map(m=>m.parent).filter(Boolean))];

for (const [free,count] of [[4,0],[5,1],[9,1],[10,2]]) {
  test('Q13 '+free+' free slots, paired replies publish '+count+' whole waves or roll back',async t=>{
    const {host,b,plan,goals}=await run(t);
    occupy(b,plan,10-free);
    enlist(b,plan);
    const ready=replies(b);
    const saved=structuredClone(b);
    assert.throws(()=>tick(host,ready,{},()=>{throw Error('reject');}),/reject/);
    assert.deepEqual(host.state.boss,saved);
    const result=tick(host,ready).boss;
    const eyes=livingEyes(result);
    assert.equal(eyes.length,10-free+5*count);
    assert.equal(new Set(eyes.map(m=>m.homePoint)).size,eyes.length);
    assert.deepEqual(winners(result).sort(),goals.slice(0,count).map(m=>m.key).sort());
    assert.equal(result.summonPriority,count===1?ids[1]:undefined);
    if(count===1) assert.equal(result.lastContest.reason,'slots');
    for(const [i,m] of result.mobs.slice(0,2).entries()) {
      assert.equal(m.cooldowns?.[calls[i]],i<count?9020:undefined);
      assert.equal(m.mp,goals[i].mp-(i<count?(plan.spells[calls[i]].mpCon??0):0));
    }
    const replay=await run(t);
    occupy(replay.b,replay.plan,10-free);
    enlist(replay.b,replay.plan);
    assert.deepEqual(tick(replay.host,replies(replay.b)).boss,result);
  });
}

test('Q13 late, failed and ineligible contenders earn no turn, a single owner may get both waves',async t=>{
  for(const reason of ['waiting','failed','hp']) {
    const {host,b,plan,goals:[r,l]}=await run(t);
    occupy(b,plan,5);
    enlist(b,plan);
    b.summonPriority=ids[0];
    const ready=replies(b);
    if(reason==='waiting') ready.delete(r.preparing.token);
    if(reason==='failed') ready.get(r.preparing.token).ready=false;
    if(reason==='hp') r.hp=r.maxHP;
    const after=tick(host,ready).boss;
    assert.equal(after.summonPriority,ids[0]);
    assert.equal(after.lastContest,undefined);
    assert.deepEqual(winners(after),[l.key]);
    assert.equal(after.mobs[0].mp,r.mp);
    if(reason==='waiting') {
      const next=tick(host,replies(after)).boss;
      assert.equal(next.mobs[0].cooldowns?.[calls[0]],undefined);
      assert.ok(next.mobs[0].preparing?.token!==r.preparing.token);
    }
  }
  const {b,field,goals:[r]}=await run(t);
  r.hp*=.8;
  inject(b,field,r,calls[0]);
  inject(b,field,r,'200/42');
  assert.equal(livingEyes(b).length,10);
  assert.deepEqual(winners(b),[r.key]);
});

// Repeat at 7s eligibility boundaries with a controlled drain of five slots per round.
// Pressure variants change only the test pool. Every extra point has an actual floor.
function contests(initial,field,capacity,pointCount,reverse) {
  const b=structuredClone(initial);
  const original=field.boss, slots=[...original.slots];
  const points=original.spells[calls[0]].points.slice(0,pointCount);
  for(const x of [-348,-252,-148,-44,46,140,228,316,404,476].slice(0,Math.max(0,pointCount-10))) {
    assert.ok(field.footholdCollisionPlan.segments.some(s=>s.x1<s.x2 && footholdYAtX(s,x)===168));
    points.push({...points[2],worldX:x,key:'eye:'+x+':168'});
  }
  const spells={...original.spells};
  for(const id of calls) spells[id]={...spells[id],points};
  const plan={...original,spells,slots};
  while(slots.length<capacity+2) {
    const s={...slots[2],key:'extra:'+slots.length};
    slots.push(s);
    b.mobs.push(createMonster(s,plan.templates[s.templateId],b.time,plan.event));
  }
  const goals=b.mobs.slice(0,2);
  enlist(b,plan);
  if(reverse) {slots.reverse();b.mobs.reverse();}
  const history=[],totals={slots:0,points:0},since=new Map();
  let maxWait=0;
  for (let i=0;i<8;i++,b.time+=7000) {
    if (i && livingEyes(b).length>=Math.min(pointCount,capacity)-4) {
      for(const m of livingEyes(b).sort((a,c)=>a.slotKey.localeCompare(c.slotKey)).slice(0,5)) m.retired=true;
    }
    const starts=goals.map((mob,j)=>{
      const key=calls[j];
      prepare(mob,key,plan);
      const reply={token:mob.preparing.token,ready:true};
      return {mob,reply,commit:()=>{
        const excluded={};
        const choice=availableSpells(b,plan,mob,mob,excluded).find(a=>a.key===key);
        if (!choice) {
          const reason=excluded[key];
          assert.ok(reason==='slots'||reason==='points',reason);
          totals[reason]++;
          if(!since.has(j)) since.set(j,b.time);
          return;
        }
        if(since.has(j)) maxWait=Math.max(maxWait,b.time-since.get(j));
        since.delete(j);
        mob.castSerial++;
        queueSpell(b,plan,mob,choice);
      }};
    });
    commitStarts(b,plan,reverse?starts.reverse():starts,goals[0]);
    finishSpells(b,{boss:plan},goals[0]);
    const eyes=livingEyes(b);
    assert.equal(new Set(eyes.map(m=>m.homePoint)).size,eyes.length);
    history.push({winner:b.lastContest?.at===b.time?b.lastContest.winner:null,priority:b.summonPriority,
      eyes:eyes.map(m=>[m.slotKey,m.parent,m.homePoint]).sort(),cursor:b.streams.summon?.cursor??0});
  }
  return {history,totals,maxWait};
}
test('Q13 reversed traversal, point scarcity, 15 and 20 slots retain a deterministic alternating turn',async t=>{
  const {b,field}=await run(t);
  for (const [cap,points,firstConflict] of [[10,4,null],[10,9,0],[10,10,1],[15,15,1],[20,20,2]]) {
    const actual=contests(b,field,cap,points,false);
    assert.deepEqual(contests(b,field,cap,points,true),actual);
    const {history,totals,maxWait}=actual;
    assert.deepEqual(history.map(r=>r.winner),Array.from({length:8},(_,i)=>
      firstConflict==null || i<firstConflict?null:ids[(i-firstConflict)%2]));
    assert.equal(Math.max(...history.map(r=>r.eyes.length)),points-points%5);
    assert.equal(maxWait,points===4?0:7000);
    assert.equal(totals[points<10?'slots':'points'],0);
    t.diagnostic(JSON.stringify({cap,points,totals,maxWait,noEligibleBatch:points===4}));
  }
});

for (const left of [140,141]) for (const right of [140,141]) {
  test('Q10 simultaneous '+right+'/'+left+' icons, per-life hits, no transfer on death',async t=>{
    const {b,host,goals,field,plan}=await run(t);
    for (const [i,m] of goals.entries()) {
      m.hp*=.8;
      prepare(m,[right,left][i]===140?'140/5':'141/4',plan);
    }
    const state=tick(host,replies(b)).boss;
    const view=altarStatus(plan,state);
    assert.deepEqual([view.leftShield,view.rightShield,view.leftSeconds,view.rightSeconds],[left,right,12,12]);
    const tags=state.visuals.filter(v=>v.owner).map(v=>v.tag);
    assert.equal(new Set(tags).size,2);
    for(const tag of tags) {
      const item=host.state.root.children.find(n=>n.key===plan.tracks[tag]);
      assert.equal(item.attrs.visible,'true');
    }
    occupy(state,plan,1);
    const [r,l,eye]=state.mobs;
    const roster=receivers(state,{...plan,damage:{min:3000,max:3000}});
    for (const mob of [r,l,eye]) {
      const receiver = roster.receivers.find(t=>t.key===mob.key);
      assert.equal(roster.canAttach(receiver,'4221001'),mob.immunity?.id!==140);
    }
    for(const [id,lines,block] of [['4211006',6,140],['4221001',3,140],['4221001',1,140],['2211003',1,141]]) {
      for (const order of [[r,l,eye],[eye,l,r]]) {
        const locks=order.map(({key,spawnedAt})=>({key,spawnedAt,mask:63}));
        const result=resolveTargets({id,lines},roster.receivers,roster.evaluate,locks);
        assert.equal(result.length,3);
        for(const target of result) {
          const m=order.find(a=>a.key===target.key);
          assert.equal(target.hit,m.immunity?.id!==block);
          assert.deepEqual(target.damage,Array(lines).fill(target.hit?3000:0));
        }
      }
    }
    strike(state,field,[r,r.hp]);
    const after=tick(host).boss;
    assert.deepEqual(after.visuals.filter(v=>v.owner).map(v=>v.owner),[l.key]);
    assert.equal(after.mobs[1].immuneReadyAt,24020);
    assert.equal(after.mobs[1].immunity.until,14020);
    assert.equal(altarStatus(plan,after).leftShield,left);
    assert.equal(altarStatus(plan,after).rightShield,undefined);
  });
}

test('Q18 two real life keys in both directions, initial block, blocked refresh and source handoff',async t=>{
  const {b,plan,goals:[r,l]}=await run(t);
  for(const id of ['2111003','12111005']) for(const reverse of [false,true]) for(const begin of [0,3000,39000]) {
    const zone={id,origin:{worldX:0,worldY:138},facing:'right',
      spec:{chance:100,durationMs:40000,lt:[-1000,-300],rb:[1000,300]}};
    let state=null;
    delete r.immunity;
    l.immunity={id:140,until:12000};
    const checks=new Map();
    for(let ms=0;ms<=(begin===39000?40500:5500);ms+=20) {
      b.time=ms;
      if(ms===begin) r.immunity={id:141,until:ms+12000};
      const roster=receivers(b,plan);
      const placement=ms===0||ms===20000?{...zone,serial:ms?2:1}:null;
      const list=reverse ? [...roster.attachments].reverse() : roster.attachments;
      const next=stepAreas(state,{receivers:list,canAttach:roster.canAttach,placement});
      state=next.state;
      const amounts=new Map();
      for (const q of next.pulses) {
        const hits=resolveTargets({...q,lines:1,periodic:true},roster.receivers,roster.evaluate,q.targets);
        for(const hit of hits) {
          assert.ok(!amounts.has(hit.key));
          amounts.set(hit.key,hit.damage[0]);
          assert.equal(hit.hit,hit.key===l.key || ms<begin);
        }
      }
      if(ms%500===0) checks.set(ms,[r,l].map(m=>{
        const status=state.statuses.find(s=>s.key===m.key);
        return [status?.remainingMs,status?.serial,amounts.get(m.key)];
      }));
    }
    if(begin===39000) {
      assert.deepEqual(checks.get(40000)[0],[500,2,undefined]);
      assert.deepEqual(checks.get(40500)[0],[undefined,undefined,0]);
      assert.equal(checks.get(40500)[1][0],2000);
      assert.ok(checks.get(40500)[1][2]>0);
    } else {
      assert.equal(checks.get(2500)[0][0],begin?2000:undefined);
      assert.equal(checks.get(3500)[0][2],begin?0:undefined);
      assert.equal(checks.get(4500)[0][0],undefined);
      for(const ms of [3500,4500,5500]) assert.ok(checks.get(ms)[1][2]>0);
    }
  }
});

test('Q10 asymmetric healing skips dead and detonating eyes, includes survivors from the other school',async t=>{
  const {b,host,field,goals:[r,l]}=await run(t);
  l.hp-=12000;
  r.hp-=12000;
  inject(b,field,l,'200/43');
  const [hurt,armed,dead]=livingEyes(b);
  strike(b,field,[hurt,4999],[armed,5000],[dead,10000]);
  inject(b,field,r,'114/5');
  assert.deepEqual([hurt.hp,armed.hp,dead.hp],[10000,5000,0]);
  assert.ok(l.hp>=183000 && l.hp<=184000);
  const rightHp=r.hp;
  inject(b,field,l,'114/6');
  assert.equal(r.hp,rightHp);
  assert.ok(l.hp>=186000 && l.hp<=188000);
  strike(b,field,[l,l.hp],[hurt,4500]);
  b.time+=3000;
  inject(b,field,r,'114/5');
  assert.deepEqual([hurt.hp,l.hp,armed.hp,dead.hp],[10000,0,5000,0]);
  assert.equal(hurt.parent,l.key);
  assert.equal(host.state.boss.phase,'active');
});

test('two same-tick 127 releases remove the transformed body only once',async t=>{
  const {host,plan}=await run(t,'brawler');
  tick(host,null,{held:['north'],presses:['north']});
  const b=advance(host,5);
  const {incoming,skills}=host.state;
  assert.notEqual(skills.form,'normal');
  for (const [i,key] of ['127/2','127/4'].entries()) queueSpell(b,plan,b.mobs[i],{key,after:20});
  const after=tick(host);
  assert.equal(after.skills.form,'normal');
  assert.equal(after.incoming.geometryRevision,incoming.geometryRevision+1);
  assert.equal(after.skills.bodySerial,skills.bodySerial+1);
  assert.equal(after.boss.dispelAt,b.time+20);
  assert.deepEqual(after.boss.visuals.filter(v=>v.flash).map(v=>v.flash).sort(),['127/2','127/4']);
});

test('Pianus dispel interrupts both held punches and their exact sound, without a late East attack',async t=>{
  for (const [role,id] of [['brawler','5101004'],['striker','15101003']]) {
    const {host,plan}=await run(t,role);
    if (role==='brawler') tick(host,null,{presses:['north']});
    queueSpell(host.state.boss,plan,host.state.boss.mobs[0],{key:'127/2',after:200});
    const cues=[];
    const hold=(ticks,presses=[])=>host.publish({viewport,ticks,held:['east'],presses},noop,s=>cues.push(s));
    const before=hold(8,['east']);
    assert.equal(before.skills.activeCast.chargeMs,160);
    const after=hold(2);
    assert.equal(after.boss.dispelAt,after.boss.time);
    assert.equal(after.skills.activeCast,null);
    assert.equal(after.skills.form ?? 'normal','normal');
    assert.equal(after.repeatButton,null);
    const [loop]=cues.filter(c=>c.data.clip==='loop'+id);
    assert.ok(loop);
    assert.deepEqual(cues.filter(c=>c.name==='stop').map(c=>c.data.eventId),[loop.data.eventId]);
    assert.deepEqual(tick(host,null,{eastReleased:true}).requests,[]);
  }
});

test('Pianus dispel clears energy and held repeat without replacing the current strike',async t=>{
  const {host,plan}=await run(t,'striker');
  const active=tick(host,null,{presses:['north']});
  assert.equal(active.skills.energy,true);
  queueSpell(active.boss,plan,active.boss.mobs[0],{key:'127/2',after:100});
  const hold=(ticks,presses=[])=>tick(host,null,{ticks,held:['leftBumper'],presses});
  assert.equal(hold(4,['leftBumper']).repeatButton,'leftBumper');
  const dispelled=hold(1);
  assert.equal(dispelled.skills.energy,false);
  assert.equal(dispelled.skills.activeCast.skill.id,'15101005');
  assert.equal(dispelled.repeatButton,null);
  for (let i=0;i<5;i++) hold(8);
  assert.equal(host.state.skills.activeCast,null);
  assert.equal(hold(1,['leftBumper']).skills.activeCast.skill.id,'5101002');
});

for(const cancel of [null,0,1]) {
  test('Q14 two actual warning tracks, shared hit at 1780 ms, cancel '+cancel,async t=>{
    const {host,field}=await pair();
    t.after(()=>host.close());
    const plan=field.boss;
    for (let i=0;i<210 && host.state.movement.worldX> -94;i++) tick(host,null,{held:['left']});
    advance(host,24);
    const {boss:b,movement:p}=host.state;
    assert.ok(p.worldX> -149 && p.worldX< -82 && p.worldY===168,'stand '+p.worldX+' '+p.worldY);
    const columns=[1,10];
    const goals=b.mobs.slice(0,2);
    for(const m of goals) prepare(m,'attack2',plan);
    for(let seed=0;seed<128;seed++) {
      const rng={seed};
      const sampled=ids.map(id=>{
        const a=plan.templates[id].attacks.attack2;
        return drawGroundAreas(a.ground,a.range.attackCount,n=>roll(rng,n));
      });
      if(sampled.every((areas,i)=>areas.some(v=>v.index===columns[i]))) {b.areaSeed=seed;break;}
    }
    const start=tick(host,replies(b)).boss;
    const tracks=ids.map((id,i)=>{
      const m=start.mobs[i];
      assert.equal(m.action,'attack2');
      const lane=m.zone.areas.findIndex(c=>c.index===columns[i]);
      assert.notEqual(lane,-1);
      return plan.tracks[id+':line:'+lane+':120'];
    });
    const visible=()=>tracks.map(key=>host.state.root.children.find(n=>n.key===key).attrs.visible==='true');
    assert.deepEqual(visible(),[true,true]);
    if(cancel!==null) strike(start,field,[start.mobs[cancel],start.mobs[cancel].hp]);
    const before=advance(host,88);
    assert.deepEqual(visible(),[cancel!==0,cancel!==1]);
    assert.equal(before.hits,start.hits);
    const at=tick(host).boss;
    assert.equal(at.hits,start.hits+1);
    assert.deepEqual(visible(),[false,false]);
    assert.equal(advance(host,47).hits,at.hits);
  });
}

test('Q8 Pickpocket drops build up during both lives and remain after the first KO',async t=>{
  const {host,field}=await pair('chief-bandit');
  t.after(()=>host.close());
  const inputs=button=>({held:[button],presses:[button]});
  tick(host,null,inputs('north'));
  for(let i=0;i<300 && host.state.movement.worldX> -340;i++) tick(host,null,{held:['left']});
  advance(host,18);
  assert.ok(host.state.skills.pickpocketMs>0);
  let first=0;
  for(let i=0;i<280;i++) {
    const {drops}=tick(host,null,inputs('rightBumper'));
    if(drops.items.length && !first) first=drops.items.length;
    if(first && drops.items.length>first) break;
  }
  const {drops,boss}=host.state;
  assert.ok(first && drops.items.length>first);
  assert.ok(boss.mobs.slice(0,2).every(m=>m.hp));
  const ids=drops.items.map(d=>d.id);
  strike(boss,field,[boss.mobs[1],boss.mobs[1].hp]);
  const next=advance(host,65);
  assert.equal(next.phase,'active');
  assert.ok(next.mobs[1].retired);
  assert.equal(next.mobs[0].hp,240000);
  assert.ok(host.state.skills.pickpocketMs>0);
  assert.ok(ids.every(key=>host.state.drops.items.some(d=>d.id===key)));
});

test('Q4 a release follows its own life, while a dead caster cannot seal or heal',async t=>{
  for (const kill of [0,1,null]) {
    const {host,b,field,plan,goals:[r,l]}=await run(t);
    r.hp-=3000;
    l.hp-=3000;
    occupy(b,plan,5);
    const [armed,other,healthy,dead,low]=livingEyes(b);
    strike(b,field,[armed,5001],[other,5000],[healthy,4999],[dead,10000],[low,9999]);
    assert.equal(b.pendingAreas.length,3);
    const near=advance(host,24);
    const [right,left]=near.mobs;
    queueSpell(near,plan,right,{key:'114/5',after:20});
    queueSpell(near,plan,left,{key:'120/6',after:20});
    if(kill!==null) strike(near,field,[near.mobs[kill],near.mobs[kill].hp]);
    const snapshot=structuredClone(near);
    assert.throws(()=>tick(host,null,{},()=>{throw Error('rejected');}),/rejected/);
    assert.deepEqual(host.state.boss,snapshot);
    const result=tick(host).boss;
    assert.deepEqual(result.releasedAreas.map(a=>a.sourceInstanceId),[armed.key,other.key,low.key]);
    assert.deepEqual(result.mobs.slice(2,7).map(m=>m.hp),[4999,5000,kill===0?5001:10000,0,1]);
    assert.equal(result.ailments.some(a=>a.kind==='seal'),kill!==1);
    assert.equal(result.phase,'active');
    assert.equal(tick(host).boss.releasedAreas.length,0);
  }
});

test('Q4 last death cancels 480 ms pending areas but keeps exactly one already released at 500 ms',async t=>{
  for(const age of [480,500]) for(const reverse of [true,false]) {
    const {b,plan,field,host}=await run(t);
    occupy(b,plan,2);
    strike(b,field,[b.mobs[2],5000]);
    const near=advance(host,age/20);
    const targets=near.mobs.slice(0,2).map(m=>[m,m.hp]);
    targets.push([near.mobs[3],5000]);
    strike(near,field,...(reverse?targets.reverse():targets));
    assert.equal(near.phase,'dying');
    assert.equal(near.pendingAreas.length,0);
    assert.equal(near.releasedAreas.length,Number(age===500));
    assert.equal(tick(host).boss.releasedAreas.length,0);
  }
});

test('Q3 and Q15 seal coincides with dispel, rejection and retry cannot dismiss the summon twice',async t=>{
  const {host,plan}=await run(t,'ice-lightning');
  tick(host,null,{presses:['north'],held:['north']});
  const b=advance(host,8);
  assert.ok(host.state.skills.summon);
  queueSpell(b,plan,b.mobs[0],{key:'120/5',after:20});
  queueSpell(b,plan,b.mobs[1],{key:'127/4',after:20});
  assert.throws(()=>tick(host,null,{},()=>{throw Error('rejected');}),/rejected/);
  assert.ok(host.state.skills.summon);
  const s=tick(host);
  assert.equal(s.skills.summon,null);
  assert.equal(s.skills.companion.action,'die');
  assert.ok(s.boss.ailments.some(a=>a.kind==='seal'));
  advance(host,90);
  assert.ok(!host.state.skills.companion);
});
