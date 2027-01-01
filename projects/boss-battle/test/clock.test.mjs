import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {planSchedulerDrain} from '../../../src/simulation/movement/simulation-scheduler.mjs';
import {dropLanding,pickupCandidate} from '../../../src/simulation/drops/field-drops.mjs';
import {armBomb,bombTargets} from '../../../src/simulation/skills/meso-skills.mjs';
import {collectMobRenderResources,validateMobData} from '../../../src/presentation/components/ms-mob/src/validate.mjs';
import {MOB_RENDER_LIMITS} from '../../../src/presentation/components/ms-mob/src/limits.mjs';
import {stepAreas} from '../../../src/simulation/skills/area-status.mjs';
import {activateSlot} from '../systems/boss-map/boss/roster.mjs';
import {createMonster,effectPoints,receivers,settle,stepMonster} from '../systems/boss-map/boss/combat.mjs';
import {requestedAction} from '../systems/boss-map/boss/core-action.mjs';
import {availableSpells,finishSpells,inflict,previewBatch,queueSpell,summonPoints} from '../systems/boss-map/boss/spells.mjs';
import {climbToOrb,enterTower,viewport} from './clock-fixture.mjs';

const tick = (host,presses=[],held=presses,extra={})=>
  host.publish({viewport,ticks:1,presses,held,...extra},()=>{});
function advance(host,n,held=[]) {
  for (let i=0;i<n;i+=8) tick(host,[],held,{ticks:Math.min(8,n-i)});
  return host.state;
}

// Explicit damage is used only to put an installed encounter on a boundary.
// The timing runs use the control path exclusively.
function hit({host,field},m,...damage) {
  return settle(host.state.boss,{serial:9,id:'4201005',targets:[{key:m.key,spawnedAt:m.spawnedAt,
    hit:true,damage,targetIndex:0}]},field);
}

async function clockStage(t,role,seed) {
  const run=await enterTower(role,seed);
  const {host}=run;
  t.after(()=>host.close());
  const orb=advance(host,185).boss.mobs[0];
  hit(run,orb,16000);
  assert.equal(advance(host,59).boss.stage,1);
  const clock=tick(host).boss.mobs[1];
  assert.deepEqual([clock.hp,clock.recovery,clock.worldX,clock.worldY],[460000,2000,-410,-387]);
  return run;
}

test('Time Tower matches the 12-callback movement and combat clock baseline', async t => {
  const {host} = await enterTower('dragon-knight',42);
  t.after(()=>host.close());
  let carry = 0;
  const trace = [160,19,1,80,105,55,80,240,20,160,160,160].map((ms,i) => {
    const {ticksToRun:ticks, discardedTicks, nextAccumulatorMs} = planSchedulerDrain(ms,carry);
    carry = nextAccumulatorMs;
    const held = i >= 1 && i <= 7 ? ['right'] : [];
    if (ticks) host.publish({viewport,ticks,held,jumpPressed:i === 5},()=>{});
    const {movement:m,boss,incoming,action,elapsedMs} = host.state;
    assert.equal(boss.time,m.simulationTimeMs);
    assert.equal(incoming.nextTick,m.tickIndex);
    return [ms,ticks,discardedTicks,carry,m.tickIndex,m.simulationTimeMs,boss.time,incoming.nextTick,
      m.worldX,m.worldY,m.velocityX,m.velocityY,action,elapsedMs];
  });
  assert.deepEqual(trace[7].slice(0,6),[240,8,4,0,33,660]);
  assert.deepEqual(trace.at(-1).slice(4,10),[58,1160,1160,58,-762.181,-386]);
  // P0-1 recorded all 12 samples, including the zero-step callback and the jump.
  assert.equal(createHash('sha256').update(JSON.stringify(trace)).digest('hex'),
    '880d12f091c474352355bc68a876448d43969a05e440c742586ba2a9b61ae7df');
});

test('installed reactor, soundtrack and orb advance in one reversible publication',async t=>{
  const {host,field}=await enterTower();
  t.after(()=>host.close());
  const frame=()=>host.state.root.children.find(n=>n.tag==='ms-reactor').data.frameIndex;
  assert.equal(field.portals[0].name,'st00');
  assert.equal(field.music.key,'Bgm07/WhereverYouAre');
  assert.equal(field.npcOrderKeys.length,1);
  assert.equal(field.boss.slots.length,11);
  assert.equal(advance(host,99).boss.reactor,undefined);
  assert.ok(frame()<7);
  assert.equal(tick(host).boss.time,2000);
  assert.equal(frame(),7);
  const old=advance(host,84);
  assert.equal(old.boss.time,3680);
  assert.equal(frame(),14);
  assert.equal(old.boss.musicIntent,undefined);
  assert.deepEqual(old.boss.mobs,[]);
  assert.throws(()=>host.publish({viewport,ticks:1},()=>{throw Error('declined');}),/declined/);
  assert.equal(host.state,old);
  const {boss}=tick(host);
  assert.equal(frame(),15);
  assert.equal(boss.time,3700);
  assert.equal(boss.musicIntent.track.key,'Bgm09/TimeAttack');
  assert.equal(boss.musicIntent.at,3700);
  assert.deepEqual(boss.mobs.filter(m=>m.hp).map(m=>[m.templateId,m.hp,m.worldX,m.worldY]),
    [['8500000',16000,-410,-387]]);
  assert.equal(requestedAction(field.boss,boss),null);
  const later=advance(host,251).boss;
  assert.equal(later.musicIntent,boss.musicIntent);
  assert.equal(later.mobs[0].generation,1);
  assert.equal(frame(),15);
});

test('eight real FH6 openings hit the floating target at both foot heights',async()=>{
  for (const y of [-387,-400]) for (const [job,key,ms] of [
    ['dragon-knight','leftBumper',480],['brawler','leftBumper',240],['marksman','leftBumper',1080],
    ['ice-lightning','leftBumper',900],['fire-poison','leftBumper',1200],
    ['blaze-wizard','leftBumper',720],['bishop','rightBumper',20],['chief-bandit','rightBumper',320]]) {
    const {host}=await enterTower(job,42,{orbY:y});
    try {
      climbToOrb(host);
      const b=host.state.boss;
      assert.equal(b.mobs[0].worldY,y);
      assert.equal(b.time,4320);
      let r=tick(host,[key]);
      for (let n=1;n<ms/20;n++) {
        assert.equal(r.boss.mobs[0].hp,16000,job);
        r=tick(host);
      }
      assert.equal(r.requests[0]?.targets[0]?.key,b.mobs[0].key,job+' '+y);
      assert.ok(r.boss.mobs[0].hp<16000);
    } finally {host.close();}
  }
});

test('Heal only damages the time sphere, never its non-undead replacement at the same spot',async t=>{
  const run=await enterTower('bishop');
  t.after(()=>run.host.close());
  const {host}=run;
  climbToOrb(host);
  const first=tick(host,['rightBumper']);
  const orb=first.boss.mobs[0];
  assert.equal(first.requests[0].id,'2301002');
  assert.equal(first.requests[0].targets.length,1);
  assert.equal(first.requests[0].targets[0].key,orb.key);
  assert.ok(orb.hp<16000);
  hit(run,orb,orb.hp);
  const clock=advance(host,60).boss.mobs[1];
  assert.equal(clock.templateId,'8500001');
  const second=tick(host,['rightBumper']);
  assert.equal(second.requests[0].id,'2301002');
  assert.deepEqual(second.requests[0].targets,[]);
  assert.equal(second.boss.mobs[1].hp,clock.hp);
});

test('Assaulter needs FH7 and rechecks the same life from FH8 after 540 ms',async t=>{
  const {host}=await enterTower('chief-bandit');
  t.after(()=>host.close());
  climbToOrb(host);
  assert.equal(tick(host,['leftBumper']).skills.serial,0);
  advance(host,3,['right']);
  assert.equal(advance(host,10).movement.contact.footholdId,7);
  const r=tick(host,['leftBumper']);
  assert.equal(r.movement.contact.footholdId,8);
  const key=r.skills.activeCast.locked[0].key;
  assert.equal(key,r.boss.mobs[0].key);
  assert.equal(advance(host,25).boss.mobs[0].hp,16000);
  assert.equal(tick(host).requests[0].targets[0].key,key);
});

test('the orb and clock share a foot but only the clock intersects the 100 lower blast points',async t=>{
  const {host,field}=await enterTower('chief-bandit');
  t.after(()=>host.close());
  climbToOrb(host);
  const {slots,templates,event}=field.boss;
  const [orb,clock]=slots.slice(0,2).map(s=>createMonster(s,templates[s.templateId],3700,event,1));
  for (let offset=-50;offset<50;offset++) {
    const p=dropLanding(field.footholdCollisionPlan.segments,{x:orb.worldX+offset,y:orb.worldY});
    assert.equal(p.y,-386);
    for (const h of [12,15]) {
      const locks=bombTargets([{x:p.x,y:p.y-h}],[orb,clock]);
      assert.deepEqual(locks.map(l=>l.key),[clock.key]);
    }
  }
  let r=tick(host,['north']);
  for (let i=0;i<=204;i++) {
    r=tick(host,i===85?['rightBumper']:[],i>=116 && i<=135?['right']:[]);
    if (i===100) assert.equal(r.boss.phase,'dying');
    if (i===160) assert.equal(r.boss.stage,2);
  }
  const [drop]=r.drops.items;
  assert.equal(drop.state,'grounded');
  const foot={worldX:drop.center.x,worldY:-386};
  assert.ok(pickupCandidate(r.drops,foot));
  assert.ok(!pickupCandidate(r.drops,{...foot,worldY:-584}));
  assert.ok(!armBomb(r.drops,{worldX:-524,worldY:-584},'right'));
  r=tick(host,['north'],['north','right']);
  assert.equal(r.drops.items[0].state,'reserved');
  assert.ok(!pickupCandidate(r.drops,foot));
  assert.equal(r.skills.activeCast.locked[0].key,r.boss.mobs[1].key);
  const hp=r.boss.mobs[1].hp;
  assert.ok(advance(host,40).boss.mobs[1].hp<hp);
});

test('physical summon bounds and visual capacity across the complete patrol',async t=>{
  const {host,field}=await clockStage(t);
  const plan=field.boss, b=host.state.boss, m=b.mobs[1];
  const high=plan.spells['200/39'], low=plan.spells['200/40'];
  const {columns}=plan.templates[m.templateId].additional.attack3;
  const segments=field.footholdCollisionPlan.segments;
  const before=structuredClone(b.streams);
  for (const worldY of [-387,-386]) {
    const counts=[0,0,0];
    for (let worldX=-720;worldX<=120;worldX++) {
      const position={worldX,worldY};
      counts[summonPoints(high,position,4).length-4]++;
      const centers=summonPoints(low,position,4);
      assert.equal(centers.length,4);
      assert.ok(centers.every(p=>p.layer===5 && p.platform===0 && p.worldY===-386 &&
        p.worldX>=-928 && p.worldX<=262 && Math.abs(p.worldX-worldX)<=500));
      for (const rule of [low,high]) assert.equal(previewBatch(b,plan,rule,null,position).length,4);
    }
    assert.deepEqual(counts,[262,128,451]);
  }
  assert.deepEqual(b.streams,before);
  assert.equal(summonPoints(high,{worldX:-720,worldY:-387},4).at(-1).worldX,-220);
  assert.equal(summonPoints(high,{worldX:-720.01,worldY:-387},4).length,3);
  assert.equal(summonPoints(low,{worldX:-410,worldY:-388},4).length,0);
  const samples=Array.from({length:100},(_,i)=>effectPoints(columns,m,segments,()=>i));
  assert.ok(samples.every(p=>p.length===new Set(p.map(v=>v.x+','+v.y)).size));
  assert.ok(samples.some(p=>new Set(p.map(v=>v.x)).size<p.length));
  assert.deepEqual([Math.min(...samples.map(s=>s.length)),Math.max(...samples.map(s=>s.length))],[6,8]);
  assert.equal(columns.capacity,8);
});

test('one first-cast lease, fixed aim, full shell, healing clock and no stale confirmation',async t=>{
  const run=await clockStage(t);
  const {host,field}=run;
  const plan=field.boss;
  const prior=advance(host,119).boss;
  assert.equal(requestedAction(plan,prior),null);
  const p=tick(host).boss;
  const req=requestedAction(plan,p);
  assert.equal(req.name,'attack1');
  const m=p.mobs[1];
  assert.ok(Math.abs(m.worldX+554)<1e-7);
  assert.equal(m.mp,2000000);
  const ok={readyAction:{token:req.token,ready:true}};
  const cast=tick(host,[],[],ok).boss.mobs[1];
  assert.equal(cast.mp,1999990);
  const x=cast.worldX;
  hit(run,cast,6000);
  for (const [age,closed] of [[2920,false],[2940,true],[8020,true],[8040,false]]) {
    const b=advance(host,(age-host.state.boss.mobs[1].elapsedMs)/20).boss;
    const actor=b.mobs[1];
    assert.equal(actor.elapsedMs,age);
    assert.equal(actor.worldX,x);
    assert.equal(actor.facing,'left');
    assert.equal(!actor.body,closed);
    assert.equal(receivers(b,plan).receivers.length,closed?0:1);
    if (closed) assert.deepEqual(hit(run,actor,2000).targets,[]);
  }
  assert.equal(host.state.boss.mobs[1].hp,458000);
  assert.equal(tick(host,[],[],ok).boss.mobs[1].castSerial,1);
});

test('whole waves reserve disjoint points, big mines buff themselves and all retire on clock death',async t=>{
  const run=await clockStage(t);
  const {host,field}=run;
  const plan=field.boss,b=host.state.boss,m=b.mobs[1];
  const choices=()=>availableSpells(b,plan,m,host.state.movement).map(s=>s.key);
  assert.ok(!choices().includes('114/4'));
  m.hp=455400;
  assert.ok(choices().includes('114/4'));
  m.hp=437000;
  for (const key of ['200/39','200/40']) {
    assert.ok(choices().includes(key));
    queueSpell(b,plan,m,{key,after:0});
    assert.equal(previewBatch(b,plan,plan.spells[key],null,m),null);
    finishSpells(b,field,host.state.movement);
  }
  assert.equal(new Set(b.mobs.slice(3).map(m=>m.homePoint)).size,8);
  assert.equal(b.streams.summon.cursor,4);
  for (const mine of b.mobs.slice(7)) queueSpell(b,plan,mine,{key:'100/2',after:0});
  finishSpells(b,field,host.state.movement);
  const updated=tick(host);
  assert.equal(updated.root.children.filter(n=>n.key.includes('100/2:mob:') && n.attrs.visible==='true').length,4);
  assert.ok(updated.boss.mobs.slice(7).every(n=>n.mp===195 && n.buffs[100].value===130));
  assert.ok(updated.boss.mobs.slice(0,7).every(n=>!n.buffs));
  const [small,big]=[updated.boss.mobs[3],updated.boss.mobs[7]];
  hit(run,small,2000,2000,2000,2000,2000,2000);
  hit(run,big,1000,1000,1000,1000,1000,1000);
  assert.equal(updated.boss.pendingAreas.length,1);
  assert.equal(updated.boss.pendingAreas[0].sourceInstanceId,big.key);
  assert.equal(updated.boss.pendingAreas[0].due-updated.boss.time,600);
  const last=advance(host,29).boss;
  hit(run,last.mobs[1],last.mobs[1].hp);
  assert.ok(last.mobs.slice(3).every(n=>n.hidden));
  assert.equal(tick(host).boss.releasedAreas.length,0);
  const flight=advance(host,56).boss.mobs[2];
  assert.equal(flight.hp,79500);
  assert.equal(flight.recovery,0);
  assert.equal(flight.readyAt,undefined);
  hit(run,flight,flight.hp);
  const dying=advance(host,41).boss;
  assert.ok(dying.numbers.some(Boolean));
  const victory=tick(host);
  assert.equal(victory.boss.phase,'victory');
  assert.deepEqual(victory.boss.numbers,[]);
  assert.ok(victory.root.children.filter(n=>plan.numbers.includes(n.key)).every(n=>n.attrs.visible==='false'));
  assert.equal(advance(host,10).boss.time,victory.boss.time);
});

test('four clock and two mine releases use real ranges, frames and the first eligible tick',async t=>{
  const {host,field}=await enterTower();
  t.after(()=>host.close());
  const plan=field.boss;
  for (const [index,action,release] of [[1,'attack1',1260],[1,'attack2',820],[1,'attack3',20],[1,'attack4',540],
    [3,'attack1',900],[7,'attack1',900]]) {
    const slot=plan.slots[index], template=plan.templates[slot.templateId];
    const m=createMonster(slot,template,0,plan.event,1);
    Object.assign(m,{action,castSerial:1});
    const state={mobs:[m],time:0};
    const actions=field.root.children.find(n=>n.key===slot.key).children[0].data.actions;
    const target={frame:{mainRect:{left:-10,right:10,top:-50,bottom:0},facing:'right'},
      motion:{current:{worldX:m.worldX-40,worldY:m.worldY}}};
    const releases=[];
    for (let ms=20;ms<=release+120;ms+=20) {
      state.time=ms;
      stepMonster(state,m,field,actions,target.motion.current,target,false);
      if (m.impact) {releases.push(ms);m.impact=null;}
      if (index>1 && ms===840) assert.ok(m.body);
      if (index>1 && (ms===860 || ms===900)) assert.equal(m.body,null);
    }
    assert.deepEqual(releases,[release]);
  }
  const groups=plan.onDemand['8500001'];
  const duration=clip=>clip.frames.reduce((n,f)=>n+f.durationMs,0);
  for (const action of ['attack2','attack3','attack4']) {
    const effect=groups[action].effect;
    assert.equal(duration(effect),1410);
    assert.deepEqual(effect.frames.map(f=>f.durationMs),[120,...Array(13).fill(90),120]);
    assert.equal(duration({frames:effect.frames.slice(1,-1)}),1170);
    const key=plan.slots[1].effects[action+':effect'];
    assert.deepEqual(field.root.children.find(n=>n.key===key).data.clip.frames,effect.frames.slice(0,1));
  }
  assert.equal(duration(groups.skill2.body),1800);
  const slot=plan.slots[1],template=plan.templates[slot.templateId];
  assert.deepEqual(template.poseTiming.skill2.frames.map(f=>f.durationMs),Array(15).fill(120));
  assert.deepEqual(groups.skill2.body.frames.map(f=>f.durationMs),Array(15).fill(120));
  const actions=field.root.children.find(n=>n.key===slot.key).children[0].data.actions;
  const m=createMonster(slot,template,0,plan.event,1);
  Object.assign(m,{action:'skill2',castSerial:1});
  const state={mobs:[m],time:0},point={worldX:m.worldX,worldY:m.worldY};
  const target={frame:{mainRect:null},motion:{current:point}};
  for(let time=20;time<=1800;time+=20) {
    state.time=time;
    stepMonster(state,m,field,actions,point,target,false);
    assert.equal(m.action,time<1800?'skill2':template.idle);
  }
});

test('actual long and short shells age poison without new hits, refreshes or catch-up pulses',async t=>{
  for (const [name,from,to] of [['attack1',2940,8040],['skill4',220,980]]) {
    const {host,field}=await clockStage(t,'fire-poison');
    const plan=field.boss, b=host.state.boss, m=b.mobs[1];
    const template=plan.templates[m.templateId];
    const actions=field.root.children.find(n=>n.key===plan.slots[1].key).children[0].data.actions;
    const point=host.state.movement;
    const player={frame:{mainRect:null},motion:{current:point}};
    Object.assign(m,{action:name,elapsedMs:from-40});
    const step=()=>{
      b.time+=20;
      stepMonster(b,m,field,actions,point,player,false);
      return receivers(b,plan);
    };
    const prior=step();
    assert.equal(prior.receivers.length,1);
    const impact={id:'2111006',serial:1,key:m.key,spawnedAt:m.spawnedAt,spec:{chance:100,durationMs:20000}};
    let poison=stepAreas(null,{receivers:prior.receivers,impacts:[impact]});
    for (let ms=from;ms<to;ms+=20) {
      const roster=step();
      assert.equal(roster.receivers.length,0);
      assert.equal(roster.live[0].invincible,true);
      poison=stepAreas(poison.state,{receivers:roster.attachments,impacts:[impact]});
      assert.equal(poison.pulses.length,0);
    }
    assert.equal(poison.state.statuses[0].remainingMs,20000-(to-from));
    const due=Math.ceil((to-from)/1000)*1000;
    for (let elapsed=to-from+20;elapsed<=due;elapsed+=20) {
      const live=step();
      assert.ok(live.receivers.length);
      poison=stepAreas(poison.state,{receivers:live.attachments});
      assert.equal(poison.pulses.length,Number(elapsed===due));
    }
    assert.equal(template.info.maxHP,23000000);
  }
});

test('Time Tower slow reduces steering without weakening the Chief Bandit Flash Jump', async t => {
  async function jump(slow) {
    const {host,field} = await enterTower('chief-bandit');
    t.after(() => host.close());
    const {boss,movement} = advance(host,100);
    assert.ok(movement.grounded);
    if (slow) inflict(boss,field.boss,'126/1');
    const takeoff = tick(host,[],['south'],{jumpPressed:true});
    assert.ok(takeoff.movement.airJumpReady);
    const turn = tick(host,[],['right']).movement;
    const boost = tick(host,[],['right','south'],{jumpPressed:true}).movement;
    assert.equal(boost.flashJump.id,'4111006');
    return {turn,boost};
  }
  const normal = await jump(false);
  const slowed = await jump(true);
  assert.ok(slowed.turn.velocityX > 0 && slowed.turn.velocityX < normal.turn.velocityX);
  assert.equal(slowed.turn.velocityY,normal.turn.velocityY);
  assert.equal(slowed.boost.velocityX,550);
  assert.equal(slowed.boost.velocityY,normal.boost.velocityY);
});

test('mine retreat from rest uses the actual player body, speed and slow status',async t=>{
  const roles=['dragon-knight','brawler','ice-lightning','fire-poison','blaze-wizard','chief-bandit'];
  for (const job of roles) for (const slow of [false,true]) {
    const times=[];
    for (const [speed,fuseMs] of [[100,400],[100,500],[100,600],[140,600]]) {
      const {host,field}=await enterTower(job,42,{speed,fuseMs});
      try {
        advance(host,10);
        advance(host,98,['right']);
        advance(host,77);
        const {boss:b,movement:p}=host.state;
        const mine=activateSlot(b,field.boss,7,{worldX:p.worldX-28,worldY:p.worldY});
        if (slow) inflict(b,field.boss,'126/1');
        const first=tick(host);
        const [area]=first.boss.pendingAreas;
        assert.equal(area.sourceInstanceId,mine.key);
        assert.equal(area.due-area.at,fuseMs);
        const marker=field.boss.tracks['area:7'];
        assert.equal(first.root.children.find(n=>n.key===marker).attrs.visible,'true');
        const release=advance(host,fuseMs/20,['right']);
        assert.equal(release.boss.releasedAreas.length,1);
        assert.equal(release.root.children.find(n=>n.key===marker).attrs.visible,'false');
        times.push(release.boss.hits);
        assert.equal(tick(host).boss.releasedAreas.length,0);
      } finally {host.close();}
    }
    assert.deepEqual(times,[1,1,Number(slow),0],job+' slow='+slow);
    t.diagnostic(job+' slow='+slow+' hits='+times.join('/'));
  }
});

test('live Mob swaps include the retained auxiliary artwork within the component limit',async t=>{
  const {host,field}=await enterTower();
  t.after(()=>host.close());
  const totals=new Map();
  for (const slot of field.boss.slots) {
    const body=field.root.children.find(n=>n.key===slot.key).children[0].data;
    for (const [name,group] of Object.entries({resident:null,...field.boss.onDemand[slot.templateId]})) {
      if (name.startsWith('skill')) continue;
      const data=group ? {...body,actions:{[name]:group.body}} : body;
      validateMobData(data);
      const bytes=collectMobRenderResources(data).reduce((n,f)=>n+4*f.width*f.height,0);
      assert.ok(bytes<=MOB_RENDER_LIMITS.maxDecodedBytes);
      totals.set(slot.templateId+'/'+name,bytes);
    }
  }
  const peak=[...totals].sort((a,b)=>b[1]-a[1])[0];
  assert.deepEqual(peak,['8500001/attack1',9939856]);
  t.diagnostic(JSON.stringify(Object.fromEntries(totals)));
});

test('exhausted clock leases reject a stale success, retain contact and never charge MP',async t=>{
  const {host,field}=await clockStage(t);
  const plan=field.boss;
  const initial=advance(host,120).boss;
  const first=requestedAction(plan,initial);
  const reply=(token,ready)=>tick(host,[],[],{readyAction:{token,ready}}).boss;
  assert.equal(first.name,'attack1');
  const second=reply(first.token,false);
  const newer=requestedAction(plan,second);
  assert.notEqual(newer.token,first.token);
  assert.equal(requestedAction(plan,reply(first.token,true)).token,newer.token);
  const failed=new Set([first.name]);
  for (let i=0;i<8;i++) {
    const request=requestedAction(plan,host.state.boss);
    if (!request) break;
    assert.ok(!failed.has(request.name));
    failed.add(request.name);
    reply(request.token,false);
  }
  const clock=host.state.boss.mobs[1];
  assert.equal(clock.stopped,true);
  assert.equal(clock.mp,initial.mobs[1].mp);
  assert.equal(clock.castSerial,0);
  assert.equal(requestedAction(plan,host.state.boss),null);
  const contact=advance(host,125,['right']).boss;
  assert.ok(contact.hits>0);
  assert.equal(contact.mobs[1].castSerial,0);
  assert.ok(contact.mobs[1].body);
});
