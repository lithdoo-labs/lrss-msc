import test from 'node:test';
import assert from 'node:assert/strict';
import {buildArrivalMovementState} from '../../../src/simulation/map/portal.mjs';
import {validateFieldTree} from '../../../src/presentation/components/ms-field/src/validate.mjs';
import {configureEncounter} from '../systems/game-settings/encounters.mjs';
import {equipLoadout,playerBodies} from '../systems/boss-map/skill/loadout.mjs';
import {admitCommand,bindBossSkills,initialSkills,stepSkills} from '../systems/boss-map/skill/skill-runtime.mjs';
import {createMonster,receivers,settle} from '../systems/boss-map/boss/combat.mjs';
import {hitEffects} from '../systems/boss-map/skill/skill-presentation.mjs';
import {damageSounds,lineHitSounds} from '../systems/boss-map/audio.mjs';
import {createMapHost} from '../systems/boss-map/runtime.mjs';
import {createMapInput} from '../systems/boss-map/map-input.mjs';

function target(key,worldX,worldY=100) {
  const body={left:worldX-5,right:worldX+5,top:worldY-55,bottom:worldY};
  return {key,worldX,worldY,body,hitBoxes:[body,body],active:true,alive:true,spawnedAt:1};
}

export function registerCaptain({records,content,viewport}) {
  async function equip(map) {
    const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','captain');
    const scene=configureEncounter(records.get('map'+map),{loadout:'captain',balrogCount:1});
    return equipLoadout(scene,preset);
  }

  for (const interruption of ['pause','blur']) for (const mode of ['no down','fresh tap','fresh hold']) {
    test('Captain V after '+interruption+' before the next tick: '+mode,async t=>{
      const {value:preset}=await content.record(null,'struct.BossBattleLoadouts','captain');
      const host=createMapHost(equipLoadout(records.get('bootstrap'),preset));
      t.after(()=>host.close());
      const input=createMapInput(),sounds=[];
      const send=(ticks,render=()=>{})=>{
        const {held,presses,northReleased,northPending,northCancelled}=input;
        const result=host.publish({ticks,viewport,held,presses,northReleased,northPending,northCancelled},
          render,cue=>sounds.push(cue.data.clip));
        if (ticks) input.consume();
        return result.skills;
      };
      const edge=action=>{
        input.state(action==='down'?['north']:[],true);
        input.press({action,button:'north',repeat:false},true,'5201002');
      };
      for(let i=0;i<8;i++) send(8);
      edge('down');
      for(let i=0;i<5;i++) send(8);
      const now=host.state.movement.simulationTimeMs;
      assert.equal(now-host.state.skills.chargeStartedAt,800);
      if (interruption==='pause') input.pause();
      input.state([],true); // No up edge on blur or when the listener reattaches.
      if (interruption==='pause') input.clear(); // resetClock on resume
      if (mode==='no down') input.state(['north'],true);
      else edge('down');
      if (mode!=='fresh hold') edge('up');
      send(0);
      const before=host.state;
      assert.throws(()=>send(1,()=>{throw Error('retry input');}),/retry input/);
      assert.equal(host.state,before);
      assert.deepEqual(sounds,[]);
      if (mode==='fresh hold') {
        assert.equal(send(8).chargeStartedAt,now);
        assert.equal(send(7).chargeStartedAt,now);
        edge('up');
      }
      const result=send(1);
      assert.equal(result.chargeStartedAt,undefined);
      assert.equal(result.pendingChargeAt,undefined);
      const speeds=(result.grenades??[]).map(g=>Math.abs(g.vx));
      assert.deepEqual(speeds,mode==='no down'?[]:[mode==='fresh hold'?180:18]);
      assert.deepEqual(sounds,mode==='no down'?[]:['5201002']);
    });
  }

  test('Captain guns lock once, draw ordinary damage per line and spend HP only on the first arrival',async()=>{
    const scene=await equip('200090010');
    const plan={...scene.boss,damage:{min:123,max:123}};
    const set=scene.skillSet,bindings=bindBossSkills(set,playerBodies(scene));
    const origin={worldX:0,worldY:100,grounded:true,facing:'right',simulationTimeMs:0};
    const candidates=[target('behind',-20),...Array.from({length:7},(_,i)=>target('mob'+i,40+30*i))];
    const slot=plan.slots[0];
    function fresh() {
      const mob=createMonster(slot,plan.templates[slot.templateId],5000,plan.event);
      return {time:5000,mobs:[mob],numbers:[],seed:42};
    }
    function cast(form,key,targets=candidates,live=targets) {
      const state=initialSkills(set.forms,{form}), command=bindings.command(form,key);
      let next=admitCommand(state,command,origin,{field:scene,canCast:true,receivers:targets});
      assert.equal(next.activeCast?.skill.id,command.skillId);
      const requests=[],combat={...receivers(fresh(),plan),receivers:live,live};
      for(let t=0;t<1440;t+=20) {
        next=stepSkills(next,{...origin,simulationTimeMs:t},1,20,requests,combat);
        assert.ok(!next.volleys?.cues.length);
      }
      assert.ok(!next.activeCast && !next.volleys);
      return requests;
    }
    const [fake]=cast('normal','leftBumper');
    assert.deepEqual(fake.targets.map(t=>t.key),['mob0','mob1','mob2']);
    assert.equal(fake.atMs,90);
    assert.deepEqual(fake.stun,{chance:100,durationMs:4000});
    for(const summon of [true,false]) {
      const boss=fresh(), [mob]=boss.mobs;
      if(summon) mob.part='summon';
      settle(boss,{...fake,epoch:scene.sceneEpoch,
        targets:[{...fake.targets[0],key:mob.key,spawnedAt:mob.spawnedAt}]},scene);
      assert.equal(mob.stunnedUntil===boss.time+4000,summon);
    }
    for(const [form,button,id,count,interval] of [['normal','rightBumper','5210000',3,240],['armed','leftBumper','5221007',4,120]]) {
      const all=cast(form,button);
      assert.equal(all.length,1);
      const [round]=all;
      assert.equal(round.id,id);
      assert.deepEqual(round.targets.map(t=>[t.key,t.damage]),[['mob0',Array(count).fill(123)]]);
      const boss=fresh(),[mob]=boss.mobs,hp=mob.hp;
      const result=settle(boss,{...round,epoch:scene.sceneEpoch,
        targets:[{...round.targets[0],key:mob.key,spawnedAt:mob.spawnedAt}]},scene);
      assert.equal(mob.hp,hp-count*123);
      const offsets=Array.from({length:count},(_,i)=>i*interval);
      assert.deepEqual(boss.numbers.map(r=>r.at-5000),offsets);
      assert.deepEqual(hitEffects(initialSkills(),set,result,boss).effects.map(e=>-e.elapsedMs),offsets);
      const sounds=[];
      damageSounds(sounds,boss,result,mob,plan,scene);
      for(let t=5000;t<=5600;t+=20) lineHitSounds(sounds,{...boss,time:t},scene);
      assert.deepEqual(sounds.map(s=>s.data.clip),Array(count).fill('hit'+id));
      assert.equal(mob.hp,hp-count*123);
      const near=target('near',10);
      assert.equal(cast(form,button,[near])[0].melee,false);
      assert.deepEqual(cast(form,button,[near],[{...near,spawnedAt:2}]).flatMap(r=>r.targets),[]);
      assert.deepEqual(cast(form,button,[{...near,immunity:{id:140,until:6000}}])[0].targets[0].damage,Array(count).fill(0));
    }
    const torpedo=cast('armed','rightBumper');
    assert.ok(torpedo.length>1);
    assert.deepEqual(torpedo.flatMap(r=>r.targets.map(t=>[t.key,t.damage])),candidates.slice(1,7).map(t=>[t.key,[123]]));
    const hits=[];
    for(const round of torpedo) damageSounds(hits,{mobs:[]},round,origin,plan,scene);
    assert.equal(new Set(hits.map(h=>h.data.eventId)).size,torpedo.length);
    const cave=await equip('230040420');
    const roster=receivers({time:5000,mobs:[]},cave.boss);
    for (const id of Object.keys(set.definitions)) assert.equal(roster.classify(id),false);
  });

  test('Captain can fire the cannon while an earlier grenade is still airborne',async t=>{
    const deck=await equip('200090010');
    const scene={...deck,boss:null};
    const start=buildArrivalMovementState({x:0,y:165},scene.footholdCollisionPlan,
      {mapEnvironment:scene.mapEnvironment,facing:'right'});
    const host=createMapHost(scene,start);
    t.after(()=>host.close());
    const requests=[],combat={receivers:[],evaluate:()=>77};
    const send=(ticks,presses=[],held=[],northReleased=false)=>{
      const next=host.publish({ticks,presses,held,northReleased,viewport,combat},()=>{});
      requests.push(...next.requests);
      return next.skills;
    };
    for(let i=0;i<8 && !host.state.movement.grounded;i++) send(8);
    const {worldX,worldY}=host.state.movement;
    send(1,['north'],['north']);
    for(let i=0;i<10;i++) send(8,[],['north']);
    assert.ok(!host.state.skills.grenades);
    assert.equal(send(1,[],[],true).grenades.length,1);
    send(7);
    send(7);
    assert.equal(send(1,['east']).form,'armed');
    // The grenade comes down on the raised platform (foothold 14).
    combat.receivers=[target('near',worldX+100,worldY),target('far',249,69)];
    const mixed=send(1,['leftBumper']);
    assert.equal(mixed.grenades.length,1);
    assert.equal(mixed.volleys.pending.length,1);
    for(let i=0;i<10;i++) send(8);
    assert.deepEqual(requests.map(r=>[r.id,r.targets.map(t=>[t.key,t.damage])]).sort(),[
      ['5201002',[['far',[77]]]],['5221007',[['near',[77,77,77,77]]]]]);
  });

  for (const id of ['200090010','280030000','220080001','230040420']) {
    test('Captain X and V use the equipped body, contact plan and terrain of '+id,async t=>{
      const scene=await equip(id);
      const start=buildArrivalMovementState(scene.portals[0],scene.footholdCollisionPlan,
        {mapEnvironment:scene.mapEnvironment,facing:'right'});
      const host=createMapHost(scene,start);
      t.after(()=>host.close());
      const requests=[],sounds=[];
      const body=()=>host.state.root.children.find(n=>n.key===scene.player.nodeKey).children[0];
      function send(ticks,presses=[],held=[],northReleased=false,render=()=>{},northPending=false) {
        const next=host.publish({ticks,presses,held,northReleased,northPending,viewport},render,cue=>sounds.push(cue.data.clip));
        requests.push(...next.requests);
        return next.skills;
      }
      for(let i=0;i<10 && !host.state.movement.grounded;i++) send(8);
      assert.ok(host.state.movement.grounded);
      const hold=send(1,['north'],['north']);
      assert.ok(Number.isFinite(hold.chargeStartedAt));
      assert.equal(body().attrs.action,'alert');
      const armed=send(1,['east'],['east','north']);
      assert.equal(armed.form,'armed');
      assert.equal(armed.chargeStartedAt,hold.chargeStartedAt);
      assert.equal(body().tag,'ms-morph');
      assert.equal(body().attrs.action,'stand');
      const check=validateFieldTree(host.state.root);
      assert.ok(check.ok,JSON.stringify(check.detail));
      const between=send(2,[],['left'],false,undefined,true);
      assert.equal(between.pendingChargeAt,hold.chargeStartedAt);
      assert.equal(between.grenades,undefined);
      const before=host.state;
      assert.throws(()=>send(1,[],['left'],true,()=>{throw Error('retry release');}),/retry release/);
      assert.equal(host.state,before);
      const launch=send(1,[],['left'],true);
      assert.equal(launch.grenades[0].facing,'left');
      for(let i=0;i<4;i++) send(8,[],['east']);
      assert.equal(host.state.skills.form,'armed');
      assert.equal(requests.filter(r=>r.id==='5201002').length,1);
      for(const clip of ['5221006','5201002','hit5201002']) assert.equal(sounds.filter(c=>c===clip).length,1,clip);
      assert.ok(host.state.root.children.some(n=>n.tag==='ms-effect' && n.attrs.visible==='true' &&
        n.data.clip.frames[0].resource.key.startsWith('skill/5201002/special/')));
      assert.equal(send(1,['leftBumper']).activeCast.skill.id,'5221007');
      for(let i=0;i<5;i++) send(8);
      assert.equal(send(1,['east']).form,'normal');
      assert.equal(body().tag,'ms-avatar');
      const pair=id==='200090010' ? ['north','east'] : ['east','north'];
      const tap=send(1,pair,[],true);
      assert.equal(tap.form,'armed');
      assert.equal(tap.grenades.length,1);
    });
  }
}
