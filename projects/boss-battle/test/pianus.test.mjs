import assert from 'node:assert/strict';
import test from 'node:test';
import {enterCave,sides,viewport} from './pianus-fixture.mjs';
import {availableSpells,queueSpell,finishSpells,previewBatch,inflict} from '../systems/boss-map/boss/spells.mjs';
import {stepMonster,receivers,settle} from '../systems/boss-map/boss/combat.mjs';
import {isMagicSource} from '../systems/boss-map/boss/damage-source.mjs';
import {requestedAction} from '../systems/boss-map/boss/core-action.mjs';
import {altarStatus} from '../systems/boss-map/boss/status.mjs';
import {checkProximity} from '../systems/boss-map/boss/detonation.mjs';
import {roll} from '../systems/boss-map/boss/motion.mjs';
import {admitSkill,stepSkills,initialSkills,advanceBossAreas} from '../systems/boss-map/skill/skill-runtime.mjs';
import {resolveTargets} from '../systems/boss-map/skill/attack-targets.mjs';
import {validateMobData,collectMobRenderResources} from '../../../src/presentation/components/ms-mob/src/validate.mjs';
import {MOB_RENDER_LIMITS} from '../../../src/presentation/components/ms-mob/src/limits.mjs';
import {groundColumns,drawGroundAreas,intersectsGroundAreas} from '../../../src/simulation/contact/ground-areas.mjs';
import {areaRoll,stepAreas} from '../../../src/simulation/skills/area-status.mjs';
import {armBomb,bombTargets} from '../../../src/simulation/skills/meso-skills.mjs';
import {dropLanding,pickupCandidate} from '../../../src/simulation/drops/field-drops.mjs';
import {footholdYAtX} from '../../../src/simulation/movement/foothold-collision-plan.mjs';

const press=(host,presses=[],held=presses,extra={})=>host.publish({ticks:1,presses,held,viewport,...extra},()=>{});
function advance(host,ticks,held=[]) {
  for (let n=0;n<ticks;n+=8) press(host,[],held,{ticks:Math.min(8,ticks-n)});
  return host.state;
}
const duration=clip=>clip.frames.reduce((n,f)=>n+f.durationMs,0);
const target=(worldX,worldY=138)=>({frame:{mainRect:{left:-10,right:10,top:-50,bottom:0},facing:'right'},
  motion:{current:{worldX,worldY}}});
const actions=(field,i=0)=>field.root.children.find(n=>n.key===field.boss.slots[i].key).children[0].data.actions;
async function start(t,side,job) {
  const {host,field}=await enterCave(side,job);
  t.after(()=>host.close());
  const {boss:plan}=field, b=advance(host,100).boss;
  const m=b.mobs[0], template=plan.templates[m.templateId];
  return {field,plan,host,b,m,template};
}
function* combinations(items,n,offset=0) {
  if (!n) {yield [];return;}
  for(let i=offset;i<=items.length-n;i++)
    for (const tail of combinations(items,n-1,i+1)) yield [items[i],...tail];
}
function use(run,key,player=run.m) {
  const {b,plan,m,field}=run;
  const spell=availableSpells(b,plan,m,player).find(s=>s.key===key);
  assert.ok(spell,key);
  queueSpell(b,plan,m,spell);
  finishSpells(b,field,player);
}
function damage({b,field},m,...damage) {
  return settle(b,{serial:16,id:'4201005',targets:[{key:m.key,spawnedAt:m.spawnedAt,damage,hit:true}]},field);
}
function prepare(m,name) {
  const token=m.key+':test';
  m.preparing={name,token};
  m.triedFirst=true;
  m.readyAt=0;
  return {token,ready:true};
}
const range=arr=>[Math.min(...arr),Math.max(...arr)];

for (const side of sides) {
  const right=side==='right', id=right?'8510000':'8520000';
  const hp=right?240000:192000;
  const aid=right?'114/5':'114/6', seal=right?'120/5':'120/6', dispel=right?'127/2':'127/4';
  const first=right?'200/41':'200/43', second=right?'200/42':'200/44';

  test(side+' installed roster activates once, stays fixed, cancels and retires at 1260 ms',async t=>{
    const {host,field}=await enterCave(side);
    t.after(()=>host.close());
    const plan=field.boss;
    assert.equal(field.portals[0].name,'out00');
    assert.equal(field.music.key,'Bgm12/AquaCave');
    assert.deepEqual(Object.keys(plan.templates).sort(),[id,'8510100'].sort());
    assert.deepEqual(plan.event.sequence,[id]);
    assert.equal(Object.keys(plan.spells).length,7);
    assert.equal(plan.slots.length,11);
    assert.deepEqual(plan.slots.map(s=>s.orderKey.stableOwnerId), [
      'boss:'+id+':'+(right?0:1), ...Array.from({length:10},(_,i)=>'boss:8510100:'+(i+2)),
    ]);
    for (const slot of plan.slots) assert.equal(slot.key,slot.orderKey.stableOwnerId+':e2');
    const pre=advance(host,99).boss;
    assert.deepEqual([pre.time,pre.phase,pre.mobs.length],[1980,'waiting',0]);
    const m=press(host).boss.mobs[0];
    assert.deepEqual([m.hp,m.mp,m.recovery,m.readyAt,m.worldX,m.worldY,m.facing],
      [hp,3000000,1000,4400,right?568:-459,138,'left']);
    assert.equal(plan.templates[id].info.pushed,10000);
    assert.equal(plan.templates['8510100'].info.pushed,10000);
    assert.equal(m.capabilities.first,right?'attack1':undefined);
    m.hp-=1000;
    const wait=advance(host,119).boss;
    assert.equal(requestedAction(plan,wait),null);
    const pending=press(host).boss;
    const req=requestedAction(plan,pending);
    assert.ok(req);
    if (right) assert.equal(req.name,'attack1');
    assert.equal(advance(host,129).boss.mobs[0].hp,hp-1000);
    const b=press(host).boss;
    assert.equal(b.mobs[0].hp,hp);
    damage({field,b},b.mobs[0],hp);
    assert.equal(requestedAction(plan,b),null);
    const late=press(host,[],[],{readyAction:{token:req.token,ready:true}}).boss;
    assert.equal(late.mobs[0].castSerial,0);
    assert.equal(advance(host,61).boss.phase,'dying');
    const end=press(host).boss;
    assert.equal(end.victoryAt,b.time+1260);
    assert.equal(advance(host,5).boss.time,end.victoryAt);
  });

  test(side+' each resident or replacement actor fits 16 MiB including retained hits',async t=>{
    const {field,plan}=await start(t,side);
    const actor=field.root.children.find(n=>n.key===plan.slots[0].key).children[0].data;
    const totals={};
    const cost=body=>collectMobRenderResources(body).reduce((n,r)=>n+4*r.width*r.height,0);
    assert.equal(Object.keys(plan.onDemand[id]).length,7);
    for (const [name,group] of Object.entries({resident:null,...plan.onDemand[id]})) {
      if (name.startsWith('skill')) continue;
      const body=group?{...actor,actions:{[name]:group.body}}:actor;
      validateMobData(body);
      totals[name]=cost(body);
      assert.ok(totals[name]<=MOB_RENDER_LIMITS.maxDecodedBytes);
      if (group) assert.ok(cost({...actor,actions:{...actor.actions,[name]:group.body}})>MOB_RENDER_LIMITS.maxDecodedBytes);
    }
    const skill=plan.onDemand[id].skill2.body;
    assert.equal(duration(skill),1270);
    assert.equal(duration(actions(field).die1),1260);
    t.diagnostic(JSON.stringify(totals));
  });

  test(side+' all Q14 column selections preserve holes, clipping, floor deltas and edge eligibility',async t=>{
    const {field,m,template}=await start(t,side);
    const {ground,range:r}=template.attacks.attack2;
    const seg=field.footholdCollisionPlan.segments;
    const raw=groundColumns(seg,m.worldX,m.worldY,r);
    assert.equal(ground.length,12);
    const before=[],after=[];
    for (const group of combinations([...ground.keys()],r.attackCount)) {
      before.push(group.filter(i=>raw[i]).length);
      after.push(group.filter(i=>ground[i]).length);
    }
    assert.equal(after.length,right?792:924);
    assert.deepEqual(range(before),right?[3,7]:[2,6]);
    assert.deepEqual(range(after),right?[3,7]:[1,6]);
    const c=ground[right?1:5];
    if (right) assert.deepEqual([c.S,c.H,c.rect.left,c.rect.right],[28,168,-202,-82]);
    else {
      assert.ok(raw[4] && !ground[4]);
      assert.deepEqual(drawGroundAreas(ground,6,()=>0),[c]);
      assert.equal(after.filter(n=>n===1).length,7);
      assert.deepEqual([c.worldX,c.rect.left,c.rect.right],[-689,-675,-629]);
      assert.ok(!intersectsGroundAreas([c],r,'left',{left:-700,right:-675,top:40,bottom:100}));
    }
    for (const i of right?[3,5,6]:[6,7]) {
      const {worldX,H}=ground[i];
      const heights=seg.filter(s=>s.x1<s.x2).map(s=>footholdYAtX(s,worldX)).filter(y=>y!=null);
      const nearest=heights.sort((a,b)=>Math.abs(a-138)-Math.abs(b-138))[0];
      assert.equal(Math.abs(nearest-H),30);
    }
  });

  test(side+' ground cast uses the clipped footprint for selection, warning and its one release',async t=>{
    const {host,field,b,m,template}=await start(t,side);
    const a=template.attacks.attack2, x=right?-180:-650;
    const player=target(x);
    const body=actions(field);
    const i=right?1:5;
    let seed=0;
    for (;;seed++) {
      const rng={seed};
      const areas=drawGroundAreas(a.ground,a.range.attackCount,n=>roll(rng,n));
      if (areas.some(v=>v.index===i) && (right || areas.length===1)) break;
    }
    b.areaSeed=seed;
    const ready=prepare(m,'attack2');
    stepMonster(b,m,field,body,player.motion.current,player,true,ready);
    assert.equal(m.action,'attack2');
    const lane=m.zone.areas.findIndex(c=>c.index===i);
    const line='line:'+lane+':'+(right?120:46);
    const lineKey=field.boss.tracks[line];
    const find=key=>host.state.root.children.find(n=>n.key===key).attrs;
    const warning=field.boss.slots[0].effects['attack2:warning:'+lane];
    const sim=structuredClone(b);
    advance(host,88);
    assert.equal(find(lineKey).visible,'true');
    assert.equal(+find(lineKey)['world-x'],right?-142:-652);
    assert.equal(+find(warning)['world-x'],right?-142:-689);
    press(host);
    assert.equal(find(lineKey).visible,'false');
    assert.equal(+find(warning)['frame-index'],17);
    assert.equal(find(warning).visible,'true');
    advance(host,46);
    assert.equal(find(warning).visible,'true');
    press(host);
    assert.equal(find(warning).visible,'false');
    const actor=sim.mobs[0], releases=[];
    for (let age=20;age<=2720;age+=20) {
      sim.time+=20;
      stepMonster(sim,actor,field,body,player.motion.current,player,false);
      if (actor.impact) {releases.push(age);delete actor.impact;}
    }
    assert.deepEqual(releases,[1780]);
    assert.equal(actor.zone,undefined);
    // Keep the only valid column eligible, force it outside the draw.
    const empty=structuredClone(b), caster=empty.mobs[0];
    empty.time+=20;
    Object.assign(caster,{action:'stand',elapsedMs:0,mp:99});
    delete caster.zone;
    delete caster.lastZone;
    const holes=a.ground.map((c,n)=>n===i?c:null);
    for (let seed=0;;seed++) {
      const rng={seed};
      if (!drawGroundAreas(holes,a.range.attackCount,n=>roll(rng,n)).length) {empty.areaSeed=seed;break;}
    }
    const altered={...field,boss:{...field.boss,templates:{...field.boss.templates,
      [id]:{...template,attacks:{...template.attacks,attack2:{...a,ground:holes}}}}}};
    stepMonster(empty,caster,altered,body,player.motion.current,player,true,prepare(caster,'attack2'));
    assert.deepEqual([caster.zone,caster.mp,caster.readyAt,caster.activePlan],[undefined,99,empty.time+2400,undefined]);
  });

  test(side+' fixed aim and delayed tracks outlive only the intended body frames',async t=>{
    for (const [name,ms] of [['attack1',1000],['attack3',600]]) {
      const {field,b,m,template}=await start(t,side);
      const player=target(0), body=actions(field);
      stepMonster(b,m,field,body,player.motion.current,player,true,prepare(m,name));
      assert.equal(m.action,name);
      const begin=b.time;
      const hits=[];
      for (let elapsed=20;elapsed<=6120;elapsed+=20) {
        b.time+=20;
        stepMonster(b,m,field,body,player.motion.current,player,false);
        if (m.impact) {hits.push(elapsed);delete m.impact;}
        if (elapsed===4320) assert.equal(m.action,'stand');
        assert.equal(m.facing,'left');
      }
      assert.deepEqual(hits,[ms]);
      if (name!=='attack1') continue;
      const a=template.additional.attack1;
      assert.deepEqual([a.columns.step,a.columns.jitter,a.after],[200,66,right?2120:960]);
      assert.equal(a.after-template.attacks.attack1.effectAfter,right?2000:840);
      assert.ok(b.visuals.length>0 && b.visuals.length<=a.columns.capacity);
      for (const v of b.visuals) {
        assert.equal(v.at-begin,a.after);
        assert.equal(v.until-begin,right?6120:3460);
        assert.ok(field.boss.tracks[v.tag]);
      }
      assert.equal(b.streams.visual.cursor,b.visuals.length+(right?5:6));
    }
  });

  test(side+' two complete waves, healing direction, HP gates and slow retirement',async t=>{
    const run=await start(t,side);
    const {field,plan,b,m}=run;
    const options=()=>availableSpells(b,plan,m,m).map(x=>x.key);
    const threshold=hp*99/100;
    m.hp=threshold+1;
    for (const k of [first,aid,'140/5','141/4']) assert.ok(!options().includes(k));
    m.hp=threshold;
    for (const k of [first,aid,'140/5','141/4']) assert.ok(options().includes(k));
    use(run,first);
    assert.equal(m.cooldowns[first]-b.time,7000);
    m.hp=hp*9/10+1;
    assert.ok(!options().includes(second));
    m.hp--;
    use(run,second);
    assert.equal(m.cooldowns[second]-b.time,19000);
    const eyes=b.mobs.slice(1);
    assert.equal(new Set(eyes.map(n=>n.homePoint)).size,10);
    for (const batch of [eyes.slice(0,5),eyes.slice(5)]) {
      assert.equal(batch.filter(n=>n.worldY===78).length,1);
      assert.equal(batch.filter(n=>n.worldY===168).length,4);
    }
    assert.equal(previewBatch(b,plan,plan.spells[first],null,m,true),null);
    assert.ok(eyes.every(n=>n.hp===10000 && n.capabilities.motion==='fixed' && !n.capabilities.control));
    const [healthy,armed,dead,opposite,edge,beyond]=eyes;
    const l=m.worldX+plan.spells[aid].lt[0], r=m.worldX+plan.spells[aid].rb[0];
    assert.deepEqual([l,r],right?[-652,788]:[-669,501]);
    if (!right) assert.equal(568-r,67);
    Object.assign(edge,{hp:6000,worldX:right?l:r,worldY:138});
    Object.assign(beyond,{hp:6000,worldX:edge.worldX+(right?-1:1),worldY:138});
    checkProximity(b,field,healthy);
    assert.equal(b.pendingAreas.length,0);
    damage(run,healthy,4999);
    damage(run,armed,5000);
    damage(run,dead,2000,2000,2000,2000,2000,2000);
    assert.equal(b.pendingAreas.length,1);
    assert.deepEqual([armed.hp,dead.hp,dead.detonating],[5000,0,undefined]);
    const [area]=b.pendingAreas;
    assert.deepEqual([area.due-area.at,area.rect.right-area.rect.left,area.rect.bottom-area.rect.top],[500,160,106]);
    opposite.worldX=right?-459:568;
    opposite.worldY=138;
    opposite.hp=6000;
    const old=m.hp, mp=m.mp;
    use(run,aid);
    assert.ok(m.hp-old>=3000 && m.hp-old<=4000);
    assert.deepEqual([m.mp,m.cooldowns[aid],healthy.hp,armed.hp,dead.hp,opposite.hp],
      [mp-10,b.time+3000,10000,5000,0,right?10000:6000]);
    assert.deepEqual([edge.hp,beyond.hp],[10000,6000]);
    const s=advance(run.host,24).boss;
    assert.equal(s.pendingAreas.length,1);
    assert.equal(press(run.host).boss.releasedAreas.length,1);
    assert.equal(press(run.host).boss.releasedAreas.length,0);
    assert.equal(advance(run.host,13).boss.mobs[2].retired,undefined);
    assert.equal(press(run.host).boss.mobs[2].retired,true);
  });

  test(side+' eye attack, zigzag, death and final-goal cleanup use separate clocks',async t=>{
    const run=await start(t,side);
    const {b,field,plan,host,m}=run;
    m.hp=hp/2;
    use(run,first);
    const eye=b.mobs[1], clip=actions(field,1).stand, frames=clip.frames;
    assert.equal(duration(clip),900);
    assert.equal(duration(clip)+frames[0].durationMs+frames[3].durationMs,1200);
    assert.equal(frames[4].resource.key,frames[2].resource.key);
    assert.equal(frames[5].resource.key,frames[1].resource.key);
    const p=target(eye.worldX+165,eye.worldY);
    const snapshot=structuredClone(b),n=snapshot.mobs[1];
    n.action='attack1';
    const hits=[];
    for (let age=20;age<=900;age+=20) {
      snapshot.time+=20;
      stepMonster(snapshot,n,field,actions(field,1),p.motion.current,p,false);
      if (n.impact) {hits.push(age);delete n.impact;}
      if (age===860) assert.equal(n.body,null);
    }
    assert.deepEqual(hits,[600]);
    damage(run,eye,5000);
    const pending=advance(host,24).boss;
    const owner=pending.mobs[0];
    queueSpell(pending,plan,owner,{key:second,after:100});
    assert.equal(owner.pendingSpell.batch.rows.length,5);
    damage({field,b:pending},owner,hp);
    assert.equal(owner.pendingSpell,undefined);
    assert.equal(pending.pendingAreas.length,0);
    assert.ok(pending.mobs.slice(1).every(s=>s.hidden));
    assert.equal(press(host).boss.releasedAreas.length,0);
  });

  test(side+' 140/141 exclude each other without resetting the 22s clock, one-shot seals renew',async t=>{
    for (const key of ['140/5','141/4']) {
      const run=await start(t,side);
      const {b,plan,m,field}=run;
      const id=Number(key.slice(0,3)), now=b.time;
      const allowed=()=>availableSpells(b,plan,m,m).filter(c=>c.key==='140/5'||c.key==='141/4');
      const spell=plan.spells[key];
      assert.deepEqual([spell.time,spell.interval,spell.mpCon],[35,id===140?11:17,5]);
      m.hp=hp*99/100;
      queueSpell(b,plan,m,{key,after:0});
      const before=m.hp;
      damage(run,m,3000);
      finishSpells(b,field,m);
      assert.deepEqual([m.hp,m.mp,m.immunity.until,m.immuneReadyAt],[before-3000,2999995,now+12000,now+22000]);
      const req={id:id===140?'1311001':'2211003'};
      for (const delta of [11980,12000,21980,22000]) {
        b.time=now+delta;
        finishSpells(b,field,m);
        assert.equal(altarStatus(plan,b).immuneSeconds,delta<12000?1:undefined);
        const roster=receivers(b,plan);
        assert.equal(roster.evaluate(req,roster.receivers[0])>0,delta>=12000);
        assert.equal(allowed().length,delta<22000?0:2);
      }
      use(run,key);
      assert.equal(m.immunity.id,id);
      delete m.immunity;
      b.time+=21980;
      assert.deepEqual(allowed(),[]);
      b.time+=20;
      assert.equal(allowed().length,2);
      const other=await start(t,side);
      other.m.hp=hp/2;
      queueSpell(other.b,other.plan,other.m,{key,after:0});
      damage(other,other.m,hp);
      finishSpells(other.b,other.field,other.m);
      assert.equal(other.m.immunity,undefined);
    }
    const run=await start(t,side);
    const {b,plan,host}=run;
    use(run,seal);
    assert.equal(b.ailments[0].until-b.time,30000);
    assert.equal(run.m.cooldowns[seal]-b.time,22000);
    const since=b.ailments[0].removable;
    advance(host,50);
    inflict(host.state.boss,plan,seal);
    assert.equal(host.state.boss.ailments[0].removable,since);
    assert.equal(host.state.boss.ailments[0].until-host.state.boss.time,30000);
    assert.deepEqual(press(host,['west']).boss.ailments,[]);
  });

  test(side+' all installed sources, locked strikes and bombs evaluate their recipient at release',async t=>{
    const {b,m,plan,field}=await start(t,side,'ice-lightning');
    const fixed={...plan,damage:{min:3000,max:3000}};
    const magic=['2301005','2321007','2311004','2321003','2211002','2211003','2121005','2111002','2111003','2111006','12101006','12111005','12111006'];
    const physical=['1311001','1311003','1311006','1321003','5001001','5001002','5111006','5121004',
      '5101002','5101003','5101004','5121001','5121002','15101003','15101005','15111007',
      '5121005','5121007','4211002','4201005','4211006','4221001','5201002','5201004','5210000','5221007','5221008','3111004','3111006','3121003','3121004','3211003','3211004','3221001','3221005'];
    for (const shield of [140,141]) {
      m.immunity={id:shield,until:b.time+12000};
      const roster=receivers(b,fixed);
      assert.equal(isMagicSource('2301002'),true);
      assert.deepEqual(resolveTargets({id:'2301002',lines:1},roster.receivers,()=>assert.fail('Pianus is not undead'),
        [{key:m.key,spawnedAt:m.spawnedAt}]),[]);
      for (const skill of [...physical,...magic]) {
        assert.equal(isMagicSource(skill),magic.includes(skill));
        const lines=['4201005','4211006'].includes(skill)?6:skill==='5210000'?3:['5221007','3111006'].includes(skill)?4:1;
        const [out]=resolveTargets({id:skill,lines},roster.receivers,roster.evaluate,
          [{key:m.key,spawnedAt:m.spawnedAt,mask:63}]);
        const blocked=shield===(magic.includes(skill)?141:140);
        assert.deepEqual(out.damage,Array(lines).fill(blocked?0:3000));
        assert.equal(out.hit,!blocked);
        if (skill==='3121003') assert.equal(out.pushX,0);
      }
      const origin={worldX:m.worldX+(right?-250:250),worldY:138,facing:right?'right':'left',grounded:true,simulationTimeMs:0};
      const skill=field.skillSet.definitions['2211003'];
      const requests=[];
      let s=admitSkill(initialSkills(),skill,origin,0,roster.receivers);
      for (let n=0;n<45;n++) s=stepSkills(s,{...origin,simulationTimeMs:n*20},1,20,requests,roster);
      assert.equal(requests.length,1);
      assert.ok(requests[0].magic);
      assert.deepEqual(requests[0].targets[0].damage,[shield===140?3000:0]);
      const legacy=receivers(b,{...fixed,event:{kind:'ship-invasion'}});
      assert.equal(legacy.evaluate({id:'2211003'},legacy.receivers[0]),shield===140?0:3000);
    }
  });

  test(side+' installed archer checks the current shield on impact, including the last arrow after release',async t=>{
    const {b,m,plan,field}=await start(t,side,'archer');
    const fixed={...plan,damage:{min:3000,max:3000}};
    const {body}=receivers(b,fixed).receivers[0];
    const origin={worldX:right?body.left-100:body.right+100,worldY:m.worldY,
      facing:right?'right':'left',grounded:true,simulationTimeMs:0};
    for (const id of ['3111004','3111006','3121003','3121004']) for (const shield of [140,141]) {
      const skill=field.skillSet.definitions[id];
      m.immunity={id:shield===140?141:140,until:b.time+12000};
      const before=receivers(b,fixed), requests=[];
      let state=admitSkill(initialSkills(),skill,origin,0,before.receivers);
      const switchAt=id==='3121004'?120:460;
      const step=(ms,roster)=>{state=stepSkills(state,{...origin,simulationTimeMs:ms},1,20,requests,roster)};
      for (let ms=0;ms<switchAt;ms+=20) step(ms,before);
      assert.equal(requests.length,0);
      if (id==='3121004') {
        assert.ok(state.activeCast.channel);
        state={...state,activeCast:null};
      }
      m.immunity={id:shield,until:b.time+12000};
      const after=receivers(b,fixed);
      for (let ms=switchAt;ms<1440;ms+=20) step(ms,after);
      assert.equal(requests.length,1,id);
      const [shot]=requests;
      assert.deepEqual([shot.id,shot.magic,shot.melee,shot.targets.length],[id,false,false,1]);
      const [target]=shot.targets;
      assert.deepEqual([target.key,target.pushX,target.hit],[m.key,0,shield===141]);
      assert.deepEqual(target.damage,Array(id==='3111006'?4:1).fill(shield===141?3000:0));
    }
  });

  test(side+' both ground skills keep schedules, expiry, handoff, block and first re-entry separate',async t=>{
    const {b,field,plan,m}=await start(t,side);
    for (const skill of ['2111003','12111005']) for (const shield of [140,141]) {
      for (const begin of [0,3000,39000]) {
        const origin={worldX:m.worldX,worldY:m.worldY},facing='right';
        const zone={id:skill,origin,facing,spec:{chance:100,durationMs:40000,lt:[-150,-150],rb:[150,150]}};
        let a=null;
        const checks=new Map();
        let serial=0;
        const finish=begin===39000?40500:17500;
        m.immunity={id:shield,until:begin+12000};
        for (let ms=0;ms<=finish;ms+=20) {
          b.time=ms;
          if (ms<begin) delete m.immunity;
          if (ms===begin) m.immunity={id:shield,until:begin+12000};
          const roster=receivers(b,plan);
          const placement=ms===0 || ms===20000 ? {...zone,serial:++serial}:null;
          const next=stepAreas(a,{receivers:roster.attachments,canAttach:roster.canAttach,placement});
          a=next.state;
          assert.ok(next.pulses.length<=1);
          if (ms===2500) assert.equal(a.checks[0].atMs,4520);
          const status=a.statuses[0];
          let amount;
          for (const q of next.pulses) {
            const req={...q,lines:1,periodic:true};
            req.targets=resolveTargets(req,roster.receivers,roster.evaluate,q.targets);
            const hit=req.targets[0];
            assert.equal(hit.key,m.key);
            amount=hit.damage[0];
            const sim={...b,mobs:[{...m}],numbers:[]};
            settle(sim,req,field);
            assert.equal(sim.mobs[0].hp,m.hp-amount);
            assert.equal(sim.numbers.some(n=>n?.data.glyphs[0].resource.key.endsWith('Miss')),!amount);
          }
          if (ms%500===0) checks.set(ms,[status?.remainingMs,amount,status?.serial]);
        }
        const blocked=shield===141;
        if (begin===39000) {
          assert.deepEqual(checks.get(40000),[500,undefined,2]);
          assert.equal(checks.get(40500)[0],blocked?undefined:2000);
          assert.equal(checks.get(40500)[1]===0,blocked);
        } else {
          const suppress=blocked && begin===0;
          assert.equal(checks.get(2500)[0],suppress?undefined:2000);
          for (const at of [3500,4500]) {
            const amount=checks.get(at)[1];
            if (suppress) assert.equal(amount,undefined);
            else if (blocked) assert.equal(amount,0);
            else assert.ok(amount>0);
          }
          assert.equal(checks.get(4500)[0],blocked?undefined:2000);
          if (blocked && begin===3000) {
            assert.deepEqual(checks.get(15000),[undefined,undefined,undefined]);
            assert.equal(checks.get(16500)[0],2000);
            assert.ok(checks.get(17500)[1]>0);
          }
        }
      }
    }
  });

  test(side+' original area skills use their installed chances on the cave floor',async t=>{
    for (const [job,key,chance] of [['fire-poison','2111003',70],['blaze-wizard','12111005',80]]) {
      const {b,m,field,plan}=await start(t,side,job);
      const defs=field.skillSet.definitions, skill=defs[key];
      const origin={worldX:right?420:-340,worldY:168,grounded:true,facing:side,simulationTimeMs:0};
      assert.ok(field.footholdCollisionPlan.segments.some(s=>s.x1<s.x2 && footholdYAtX(s,origin.worldX)===168));
      assert.deepEqual([skill.zone.chance,skill.zone.durationMs],[chance,40000]);
      const combat=()=>receivers(b,plan), startMs=b.time;
      for (const shield of [140,141]) {
        b.time=startMs;
        m.immunity={id:shield,until:startMs+skill.nodes[0].atMs+12000};
        let state=admitSkill(initialSkills(),skill,origin,0,combat().receivers);
        const pulses=[];
        for (let age=20-skill.nodes[0].atMs;age<=38500;age+=20) {
          const elapsed=age+skill.nodes[0].atMs;
          b.time=startMs+elapsed;
          const direct=[];
          state=stepSkills(state,{...origin,simulationTimeMs:elapsed-20},field.sceneEpoch,20,direct,combat());
          assert.equal(direct.length,0);
          state=advanceBossAreas(state,defs,direct,combat,field.sceneEpoch,elapsed,(s,q)=>{
            assert.equal(q.magic,true);
            assert.equal(q.targets[0].key,m.key);
            assert.ok(q.targets[0].hit);
            pulses.push(age);
            return s;
          });
          if (age<0) continue;
          const {zones,statuses,checks}=state.areas;
          assert.equal(zones[0].ageMs,age);
          if (age>=2500 && (age-2500)%2000===0) {
            const expected=(shield===140 || age>=12000) && areaRoll(zones[0],m,age)<chance;
            assert.equal(checks[0].atMs,age+2020);
            assert.equal(statuses.length,Number(expected));
          }
        }
        assert.ok(pulses.length>0);
        if (shield===141) assert.ok(pulses[0]>=13500);
      }
    }
  });

  test(side+' one isolated zone gates two receiver identities independently in either order',async t=>{
    const {b,m,plan}=await start(t,side);
    m.immunity={id:141,until:b.time+12000};
    const roster=receivers(b,plan), [one]=roster.attachments;
    const two={...one,key:'control',immunity:{id:140,until:m.immunity.until}};
    for (const id of ['2111003','12111005']) for (const list of [[one,two],[two,one]]) {
      let a=null;
      for (let ms=0;ms<=4500;ms+=20) {
        const placement=ms===0?{id,serial:1,origin:m,facing:side,
          spec:{chance:100,durationMs:40000,lt:[-200,-150],rb:[200,150]}}:null;
        const next=stepAreas(a,{receivers:list,canAttach:roster.canAttach,placement});
        a=next.state;
        assert.deepEqual(a.statuses.map(s=>s.key),ms<2500?[]:['control']);
        assert.deepEqual(next.pulses.flatMap(p=>p.targets.map(t=>t.key)),[3500,4500].includes(ms)?['control']:[]);
      }
    }
  });

  test(side+' immunity opens in flight, zero damage never poisons, prior poison resumes on its own tick',async t=>{
    const {m,b,plan,field}=await start(t,side,'fire-poison');
    const definition=field.skillSet.definitions['2111006'];
    const origin={worldX:m.worldX+(right?-320:320),worldY:m.worldY,grounded:true,
      facing:right?'right':'left',simulationTimeMs:0};
    const requests=[];
    let state=admitSkill(initialSkills(),definition,origin,0,receivers(b,plan).receivers);
    for (let ms=20;ms<=5000&&!requests.length;ms+=20) {
      b.time+=20;
      if (state.projectile) m.immunity={id:141,until:b.time+12000};
      state=stepSkills(state,{...origin,simulationTimeMs:ms-20},field.sceneEpoch,20,requests,receivers(b,plan));
    }
    const [shot]=requests;
    assert.equal(shot.magic,true);
    assert.deepEqual(shot.targets[0].damage,[0]);
    const evalRoster=()=>receivers(b,plan);
    const after=advanceBossAreas(state,field.skillSet.definitions,requests,evalRoster,field.sceneEpoch,b.time,
      ()=>assert.fail('zero-damage poison'),field,origin);
    assert.equal(after.areas,undefined);
    delete m.immunity;
    const hit={id:definition.id,serial:77,origin,facing:origin.facing,spec:{chance:100,durationMs:20000},
      key:m.key,spawnedAt:m.spawnedAt};
    const poisonAt=b.time;
    let a=stepAreas(null,{receivers:evalRoster().receivers,impacts:[hit]}).state;
    m.immunity={id:141,until:poisonAt+12500};
    const pulses=[];
    for (let age=20;age<=13000;age+=20) {
      b.time=poisonAt+age;
      const roster=evalRoster();
      const next=stepAreas(a,{receivers:roster.attachments,canAttach:roster.canAttach});
      a=next.state;
      for (const q of next.pulses) pulses.push([age,roster.evaluate(q,roster.receivers[0])]);
    }
    assert.equal(pulses.length,13);
    assert.ok(pulses.slice(0,12).every(([,n])=>!n));
    assert.equal(pulses[12][0],13000);
    assert.ok(pulses[12][1]>0);
    assert.equal(a.statuses[0].remainingMs,7000);
  });

  test(side+' dispel at either side of the stride preserves all six releases without repeat',async t=>{
    for (const at of [740,760]) for (const held of ['rightBumper','leftBumper']) {
      const {host,field}=await enterCave(side,'brawler');
      t.after(()=>host.close());
      for (let n=1;n<=206;n++) {
        const p=host.state.movement;
        const go=right?p.worldX<319:p.worldX> -265;
        press(host,[],go?[side]:[],{jumpPressed:right && p.grounded && p.worldY===168 && p.worldX>155 && p.worldX<245});
      }
      press(host,['north']);
      advance(host,5);
      const {boss:b,movement:p}=host.state;
      const revision=host.state.incoming.geometryRevision;
      const owner=b.mobs[0];
      queueSpell(b,field.boss,owner,{key:dispel,after:at});
      const attacks=[];
      for (let ms=20;ms<=2480;ms+=20) {
        const button=ms>at?held:'rightBumper';
        const s=press(host,ms===20 || (ms===at+20 && button==='leftBumper')?[button]:[],[button]);
        for (const q of s.requests) {
          assert.equal(q.magic,false);
          attacks.push(q.nodeIndex);
        }
        if (ms===at) assert.equal(s.incoming.geometryRevision,revision+1);
        if (ms>=at) {
          assert.equal(s.skills.form,'normal');
          assert.equal(!!s.skills.activeCast,ms<2440);
          assert.equal(s.repeatButton,null);
        }
        assert.equal(Math.round(s.movement.worldX-p.worldX),ms<760?0:right?14:-14);
      }
      assert.deepEqual(attacks,[0,1,2,3,4,5]);
    }
  });

  test(side+' 127 removes Ice Beast, preserves the active magic shield',async t=>{
    const {host,b,m,plan}=await start(t,side,'ice-lightning');
    m.immunity={id:141,until:b.time+12000};
    queueSpell(b,plan,m,{key:dispel,after:200});
    press(host,['north']);
    assert.ok(advance(host,8).skills.summon);
    const s=press(host);
    assert.equal(s.skills.summon,null);
    assert.equal(s.skills.companion.action,'die');
    assert.equal(s.boss.mobs[0].immunity.id,141);
    assert.ok(!advance(host,90).skills.companion);
  });

  test(side+' Bandit landing heights, pickup, bomb reservation and immunity are independent',async t=>{
    const {b,m,field,plan}=await start(t,side,'chief-bandit');
    const heights={};
    for (let offset=-50;offset<50;offset++) {
      const p=dropLanding(field.footholdCollisionPlan.segments,{x:m.worldX+offset,y:m.worldY});
      heights[p.y]=(heights[p.y]??0)+1;
    }
    assert.deepEqual(heights,right?{138:100}:{138:93,168:7});
    if (right) return;
    const item={state:'grounded',art:'09000001',mode:0,owner:'local',center:{x:-416,y:156}};
    const pile={items:[item],serial:3,timeMs:1200};
    const foothold={worldX:-421,worldY:138};
    assert.ok(!pickupCandidate(pile,foothold));
    assert.ok(pickupCandidate(pile,{...foothold,worldY:168}));
    const armed=armBomb(pile,foothold,'right');
    assert.equal(armed.field.items[0].state,'reserved');
    assert.ok(!pickupCandidate(armed.field,{...foothold,worldY:168}));
    const locks=bombTargets(armed.centers,receivers(b,plan).receivers);
    assert.equal(locks[0].key,m.key);
    for (const shield of [140,141]) {
      m.immunity={id:shield,until:5000};
      const roster=receivers(b,plan);
      const [res]=resolveTargets({id:'4211006'},roster.receivers,roster.evaluate,locks);
      assert.equal(res.hit,shield===141);
    }
  });
}
