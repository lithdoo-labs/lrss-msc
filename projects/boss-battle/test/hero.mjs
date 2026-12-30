import assert from 'node:assert/strict';
import test from 'node:test';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {HERO as H, heroDelay, heroHit} from '../../../src/simulation/skills/hero.mjs';
import {buildArrivalMovementState} from '../../../src/simulation/map/portal.mjs';
import {createMapHost} from '../systems/boss-map/runtime.mjs';
import {createIncomingHitState} from '../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactRandomSequence} from '../../../src/simulation/contact/contact-random.mjs';
import {equipLoadout} from '../systems/boss-map/skill/loadout.mjs';
import {bindBossSkills, admitCommand, initialSkills, stepSkills, dispelPlayer} from '../systems/boss-map/skill/skill-runtime.mjs';
import {hitEffects, projectTracks} from '../systems/boss-map/skill/skill-presentation.mjs';
import {receivers,settle} from '../systems/boss-map/boss/combat.mjs';
import {isMagicSource} from '../systems/boss-map/boss/damage-source.mjs';
import {receive} from '../systems/boss-map/boss/incoming.mjs';
import {configureEncounter} from '../systems/game-settings/encounters.mjs';
import {prepareStartup,prepareTravel} from '../systems/boss-map/travel.mjs';

const movement = {worldX:0,worldY:100,facing:'right',grounded:true,simulationTimeMs:0};
function targetsAt({worldX:x,worldY}=movement) {
  return Array.from({length:8},(_,i)=>{
    const worldX = x + 44 + 12*i;
    const body = {left:worldX-6,right:worldX+6,top:worldY-62,bottom:worldY};
    return {key:'mob'+i,active:true,alive:true,worldX,worldY,body,hitBoxes:[body,body],spawnedAt:1};
  });
}
const targets = targetsAt();
function tick(state,ms,pool=targets,evaluate=()=>2222) {
  const requests = [];
  for (let t=0;t<ms;t+=20) state=stepSkills(state,{...movement,simulationTimeMs:t},1,20,requests,
    {receivers:pool,evaluate});
  return {state,requests};
}
const finishCast = (state,...args) => tick(state,state.activeCast.body.durationMs,...args);

export function registerHero({content,records,field,viewport,signal}) {
  const settings = {loadout:'hero'};
  async function fixture() {
    const {value:preset} = await content.record('adventure','struct.BossBattleLoadouts','hero');
    const arena = equipLoadout(configureEncounter(records.get('map280030000'),settings),preset);
    const {set} = preset;
    const bindings = bindBossSkills(set,()=>({actions:Object.fromEntries(preset.avatar.children.map(n=>[n.attrs.name,true]))}));
    const press = (state,key,pool=targets) => admitCommand(state,bindings.command('normal',key,state.combo),
      movement,{field:arena,receivers:pool,canCast:true});
    const hosts = arena.root.children.filter(n=>n.key.startsWith('use:'));
    const scene = new Map(hosts.map(n=>[n.key,n]));
    function visible(state) {
      const list = [], {tracks} = arena.skillSet;
      projectTracks(tracks,hosts,state,movement,p=>{
        if (p.attrs.set.visible === 'true') list.push(tracks[hosts.indexOf(scene.get(p.key))]);
      },null,scene);
      return list;
    }
    return {arena,set,press,visible};
  }

  test('Hero maps zero orbs to Coma/Panic and earns once per positive swing, without spending',async()=>{
    const {press,visible} = await fixture();
    const start = press(initialSkills(),'east');
    assert.equal(start.finalAttack,true);
    assert.equal(start.activeCast.skill.action,'alert2');
    assert.deepEqual(visible(start).filter(t=>t.id===H.final).map(t=>t.branch),['effect']);
    const active = tick(start,600).state;
    assert.equal(initialSkills(null,active).finalAttack,true);
    assert.equal(press(active,'east').finalAttack,false);
    const opened = press(active,'north');
    assert.equal(opened.finalAttack,false);
    assert.equal(opened.activeCast.skill.id,H.combo);
    const zero = tick(opened,900).state;
    assert.equal(zero.combo.orbs,0);
    assert.equal(press(zero,'east'),zero);
    for (const [key,normal,charged,count] of [['leftBumper',H.group,H.coma,6],['rightBumper',H.strong,H.panic,1]]) {
      assert.equal(press(initialSkills(),key).activeCast.hero.id,normal);
      const attack = press(zero,key);
      assert.equal(attack.activeCast.hero.id,charged);
      assert.equal(attack.activeCast.hero.proc,false);
      assert.equal(attack.activeCast.hero.finish,1);
      assert.deepEqual(visible(attack).filter(t=>t.finish).map(t=>t.finish),[1]);
      assert.equal(finishCast(attack,[]).state.combo.orbs,0);
      assert.equal(finishCast(attack,targets,()=>0).state.combo.orbs,0);
      const {state,requests:[result]} = finishCast(attack);
      assert.ok([1,2].includes(state.combo.orbs));
      assert.deepEqual(result.targets.map(t=>t.damage),Array.from({length:count},()=>[2222]));
      const full = {...state,combo:{...state.combo,orbs:10}};
      const next = press(full,key);
      assert.equal(next.activeCast.hero.finish,10);
      assert.equal(finishCast(next).state.combo.orbs,10);
      assert.equal(press(full,'north').combo,null);
    }
  });

  test('Hero stance exchanges all orbs for 5s each and survives cancellation, travel and expiry boundaries',async()=>{
    const {press,set} = await fixture();
    const zero = tick(press(initialSkills(),'north'),900).state;
    for (const orbs of [1,5,10]) {
      const opened = press({...zero,combo:{...zero.combo,orbs}},'east');
      assert.equal(opened.activeCast.skill.id,H.stance);
      assert.equal(opened.stanceMs,orbs*5000);
      assert.equal(opened.combo.orbs,0);
      const ready = tick(opened,900).state;
      if (orbs>1) {
        const tooShort = {...ready,combo:{...ready.combo,orbs:orbs-1}};
        assert.equal(press(tooShort,'east'),tooShort);
      }
      const off = press(ready,'north');
      assert.equal(off.combo,null);
      assert.equal(off.stanceMs,orbs*5000-900);
      const transferred = initialSkills(null,off);
      assert.equal(tick(transferred,off.stanceMs-20).state.stanceMs,20);
      assert.equal(tick(transferred,off.stanceMs).state.stanceMs,0);
      const dispelled = dispelPlayer(ready,set.definitions);
      assert.equal(dispelled.stanceMs,0);
      assert.equal(dispelled.combo,null);
    }
  });

  test('Hero Final Attack follows the equipped axe speed and stays anchored to positive surviving generations',async()=>{
    const {press,visible,set} = await fixture();
    for (const key of ['leftBumper','rightBumper']) {
      const swings=Array.from({length:24},(_,serial)=>press({...initialSkills(),serial,finalAttack:true},key));
      const start=swings.find(s=>s.activeCast.hero.proc);
      for (const {activeCast:{hero,body}} of swings) {
        assert.equal(body.durationMs,hero.action.startsWith('stab') ? 849 : 848);
        assert.equal(hero.atMs,hero.action.startsWith('stab') ? 371 : 477);
      }
      assert.equal(finishCast(swings.find(s=>!s.activeCast.hero.proc)).state.activeCast,null);
      assert.equal(finishCast(start,targets,()=>0).state.activeCast,null);
      assert.equal(finishCast(dispelPlayer(start,set.definitions)).state.activeCast,null);
      const first = finishCast(start);
      assert.equal(first.requests.length,1);
      const extra = first.state.activeCast;
      assert.equal(extra.hero.id,H.final);
      assert.equal(extra.hero.proc,false);
      assert.equal(extra.hero.serial,start.serial);
      assert.equal(extra.hero.durationMs,742);
      assert.equal(extra.hero.action,start.activeCast.hero.action.startsWith('stab')?'stabOF':'swingTF');
      assert.ok(!visible(first.state).some(t=>t.id===H.final && t.branch==='effect'));
      const second = finishCast(first.state,targets,()=>1234);
      assert.equal(second.requests.length,1);
      assert.equal(second.state.activeCast,null);
      const [result] = second.requests;
      assert.equal(result.id,H.final);
      assert.deepEqual(result.targets.map(t=>t.damage),first.requests[0].targets.map(()=>[1234]));
      assert.ok(finishCast(first.state,targets,()=>0).requests[0].targets.every(t=>!t.hit));
      const changed = targets.map((t,i)=>i===0 ? {...t,spawnedAt:2} : i===1 ? {...t,alive:false} : t);
      assert.deepEqual(finishCast(first.state,changed).requests[0].targets.map(t=>t.key),
        first.requests[0].targets.slice(2).map(t=>t.key));
    }
  });


  test('Hero keeps physical immunity, staggered feedback and control eligibility separate from HP',async()=>{
    const {arena,press} = await fixture();
    const {boss:plan,skillSet} = arena;
    const mobs = targets.map((t,i)=>({...t,part:i===1?'arm':'summon',templateId:i===2?'6400004':'6230101',
      action:'fly',frameIndex:0,facing:'left',hp:100000}));
    const state = {time:2000,mobs,numbers:[],seed:42};
    for (const id of [H.group,H.strong,H.coma,H.panic,H.final]) {
      assert.equal(isMagicSource(id),false);
      const {evaluate} = receivers({...state,seed:42},{...plan,event:{damagePolicy:'pianus'}});
      assert.equal(evaluate({id},{immunity:{id:140,until:3000}}),0);
      assert.equal(evaluate({id},{immunity:{id:141,until:3000}}),2504);
    }
    const active=tick(press(initialSkills(),'north'),900).state;
    const hit = (key,pool=targets) => {
      const shot = press(active,key,pool);
      const [request] = finishCast(shot,pool).requests;
      return settle(state,{...request,epoch:arena.sceneEpoch},arena);
    };
    const result = hit('leftBumper');
    assert.deepEqual(state.numbers.map(n=>n.at),[2000,2080,2140,2220,2280,2280]);
    assert.deepEqual(mobs.map(m=>m.hp),[97778,97778,97778,97778,97778,97778,100000,100000]);
    assert.equal(mobs[0].stunSource,H.coma);
    assert.equal(mobs[0].stunnedUntil,6000);
    assert.equal(mobs[1].stunnedUntil,undefined);
    assert.equal(mobs[2].stunnedUntil,undefined);
    const impacts = hitEffects(initialSkills(),skillSet,result,state);
    assert.deepEqual(impacts.effects.map(e=>e.variant),result.targets.map((_,i)=>heroHit(result.hero,i)));
    assert.deepEqual(impacts.effects.map(e=>e.elapsedMs),result.targets.map((_,i)=>-heroDelay(i)));
    state.time=7000;
    state.numbers=[];
    for (const t of targets.slice(0,3)) {
      state.seed=42;
      hit('rightBumper',[t]);
    }
    assert.equal(mobs[0].blindUntil,16000);
    assert.equal(mobs[1].blindUntil,undefined);
    assert.equal(mobs[2].blindUntil,undefined);
  });

  test('Hero stance resists ordinary and contact knockback without preventing damage, blind follows its source',()=>{
    const ship = configureEncounter(records.get('map200090010'),settings);
    const movement = buildArrivalMovementState(ship.portals[0],ship.footholdCollisionPlan,
      {mapEnvironment:ship.mapEnvironment,facing:'right'});
    const {worldX, worldY} = movement, current = {worldX,worldY};
    const player = {targetId:ship.player.nodeKey,frame:{facing:'right',contactRects:[],
      mainRect:{left:-22,top:-65,right:22,bottom:0}},
      motion:{previous:current,current,discontinuous:false},numberAnchor:{worldX,worldY:worldY-70}};
    const run = (ordinary,word,stanceMs,blindUntil=0) => {
      const state = createIncomingHitState({context:{playerId:ship.player.nodeKey,playerSessionToken:'hero',
        sceneEpoch:ship.sceneEpoch,contextRevision:1},admission:'ready',
        resultRandom:createContactRandomSequence({id:'result',words:[word]}),
        jitterRandom:createContactRandomSequence({id:'jitter',words:[1,0]})});
      const mobs = ship.boss.slots.map(({key,templateId})=>({...current,key,templateId,hp:100000,
        action:'fly',frameIndex:0,facing:'left',castSerial:0,blindUntil}));
      const previous = structuredClone({mobs});
      if (ordinary) Object.assign(mobs[1],{action:'attack2',castFacing:'left',castSerial:1,
        impact:{sourcePoint:current,action:'attack2',castSerial:1,sourceType:0,
          intersection:{kind:'ordinary-rectangle'}}});
      return receive(state,previous,{mobs,time:720,hits:0},ship,player,movement,false,stanceMs);
    };
    for (const ordinary of [true,false]) {
      const hit = run(ordinary,55,5000);
      assert.equal(hit.outcome.sourceKind,ordinary?'ordinary':'contact');
      assert.equal(hit.outcome.amount,55);
      assert.equal(hit.resisted,true);
      assert.equal(hit.movement,movement);
      const pushed = run(ordinary,201*9+55,5000);
      assert.ok(!pushed.resisted);
      assert.notDeepEqual(pushed.movement,movement);
      assert.ok(!run(ordinary,55,0).resisted);
      const miss = run(ordinary,55,5000,721);
      assert.equal(miss.outcome.blinded,true);
      assert.equal(miss.outcome.amount,0);
      assert.ok(!miss.resisted);
      assert.equal(run(ordinary,55,5000,720).outcome.amount,55);
    }
  });

  test('Hero ship contact and extra axe swing project their own feedback once, including after rollback',async t=>{
    const {value:preset}=await content.record('adventure','struct.BossBattleLoadouts','hero');
    const ship = structuredClone(equipLoadout(configureEncounter(records.get('map200090010'),
      {...settings,balrogCount:1}),preset));
    const plan = ship.boss;
    plan.event.spawnMs = 20;
    plan.event.attackIntervalMs = 60000;
    Object.assign(plan.slots[0],{x:310,y:196});
    plan.damage = {min:100,max:100};
    const arrival = buildArrivalMovementState({x:240,y:161},ship.footholdCollisionPlan,
      {mapEnvironment:ship.mapEnvironment,facing:'right'});
    const prior = createIncomingHitState({context:{playerId:ship.player.nodeKey,
      playerSessionToken:'boss-battle-player',sceneEpoch:0,contextRevision:0},
      resultRandom:createContactRandomSequence({id:'result',words:Array(12).fill(55)}),
      jitterRandom:createContactRandomSequence({id:'jitter',words:Array(24).fill(1)})});
    const {press} = await fixture();
    const serial = Array.from({length:24},(_,i)=>i).find(serial=>
      press({...initialSkills(),serial,finalAttack:true},'rightBumper').activeCast.hero.proc);
    const host = createMapHost(ship,arrival,prior,{finalAttack:true,stanceMs:5000,serial});
    t.after(()=>host.close());
    host.state.boss.seed=42;
    const cues=[],requests=[];
    let resisted=0;
    for (let i=0;i<90;i++) {
      const input={viewport,ticks:1,presses:i===10?['rightBumper']:[]};
      if ([0,10,49,79].includes(i)) {
        const before=host.state;
        assert.throws(()=>host.publish(input,()=>{throw Error('reject');}),/reject/);
        assert.equal(host.state,before);
      }
      const frame=host.publish(input,()=>{},cue=>cues.push(cue.data.clip));
      requests.push(...frame.requests);
      if (frame.skills.effects.some(e=>e.id==='special'+H.stance && e.elapsedMs===0)) resisted++;
    }
    assert.ok(resisted>0);
    assert.equal(cues.filter(c=>c===H.stance+'_1').length,resisted);
    assert.equal(cues.filter(c=>c==='hit'+H.final).length,1);
    assert.deepEqual(requests.map(r=>r.id),[H.strong,H.final]);
    assert.deepEqual(requests.map(r=>r.targets[0].damage),[[100],[100]]);
  });

  test('Hero host honors fresh edges, cancellation, rejected publication, sound cues and travel',async t=>{
    const {host,field:market}=await prepareStartup(content,field,settings,signal);
    t.after(()=>host.close());
    const sounds=[];
    const step=(ticks,held=[],presses=[],combat)=>host.publish({viewport,ticks,held,presses,combat},(_,root)=>{
      const result = validateFieldTree(root);
      assert.ok(result.ok,result.detail);
    },cue=>sounds.push(cue.data.clip));
    step(0);
    const start = step(1,['east'],['east']);
    for (let i=0;i<5;i++) step(8,['east']);
    assert.equal(host.state.skills.serial,start.skills.serial);
    assert.equal(host.state.skills.finalAttack,true);
    const on = step(1,['north'],['north']);
    assert.equal(on.skills.finalAttack,false);
    for (let i=0;i<6;i++) step(8,['north']);
    assert.equal(host.state.skills.combo.orbs,0);
    assert.equal(host.state.skills.serial,on.skills.serial);
    const combat={receivers:targetsAt(host.state.movement),evaluate:()=>1111};
    const attack=step(1,['right'],['leftBumper'],combat);
    assert.equal(attack.skills.activeCast.hero.id,H.coma);
    assert.equal(attack.skills.activeCast.facing,'right');
    for (let i=0;i<6;i++) step(8,[],[],combat);
    const prior=host.state;
    assert.ok(prior.skills.combo.orbs>0);
    assert.throws(()=>host.publish({viewport,ticks:1,presses:['east']},()=>{throw Error('reject');}),/reject/);
    assert.equal(host.state,prior);
    const stance=step(1,['east'],['east']);
    assert.equal(stance.skills.combo.orbs,0);
    assert.equal(stance.skills.stanceMs,prior.skills.combo.orbs*5000-20);
    for (let i=0;i<6;i++) step(8,['east']);
    const off = step(1,[],['north']);
    assert.equal(off.skills.combo,null);
    assert.ok(off.skills.stanceMs>0);
    assert.deepEqual(sounds.filter(id=>Object.values(H).includes(id)),[H.final,H.combo,H.coma,H.stance]);
    const away = await prepareTravel(content,market,market.portals[0],'right',signal,off.incoming,settings,off.skills);
    t.after(()=>away.host.close());
    const arrival = away.host.publish({viewport,ticks:1},()=>{});
    assert.equal(arrival.skills.stanceMs,off.skills.stanceMs-20);
    assert.ok(!arrival.skills.combo && !arrival.skills.activeCast && !arrival.skills.effects.length);
  });
}
