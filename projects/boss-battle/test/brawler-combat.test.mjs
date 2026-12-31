import assert from 'node:assert/strict';
import test from 'node:test';
import {installation} from './battle-fixture.mjs';
import {configureEncounter} from '../systems/game-settings/encounters.mjs';
import {createMonster,receivers,settle} from '../systems/boss-map/boss/combat.mjs';
import {skillLimit} from '../systems/boss-map/deck.mjs';
import {equipLoadout} from '../systems/boss-map/skill/loadout.mjs';
import {admitSkill,dispelPlayer,initialSkills,releaseCharge,stepSkills} from '../systems/boss-map/skill/skill-runtime.mjs';
import {hitEffects} from '../systems/boss-map/skill/skill-presentation.mjs';

const {content} = await installation(new URL('../dist/installation-bundle.json',import.meta.url),'in01');
const record = async (ns,key) => (await content.record(null,'struct.BossBattle'+ns,key)).value;

// Freeze the installed actors in known positions. The runtime owns targeting,
// damage, hit effects and the number slots of the equipped encounter.
async function fight(loadout,positions,initial={}) {
  const map = await record('Field',positions.length ? 'map200090010' : 'map280030000');
  const preset = await record('Loadouts',loadout);
  const configured = configureEncounter(map,{loadout,balrogCount:12});
  const field = {...equipLoadout(configured,preset),sceneEpoch:1};
  const {boss:plan,skillSet:set} = field;
  const spawn = (slot,x,y) => createMonster({...slot,x,y},plan.templates[slot.templateId],0,plan.event);
  const mobs = positions.map((x,i)=>spawn(plan.slots[i],x,40));
  const boss = {time:0,mobs,seed:42,numbers:[]};
  const player = {worldX:0,worldY:0,facing:'right',grounded:true,mode:'stand',simulationTimeMs:0};
  let state = {...initialSkills(set.forms),...initial};
  const hits = [];
  return {
    boss,player,hits,get state(){return state;},
    summon(id,x,y) {
      const mob = spawn(plan.slots.find(s=>s.templateId===id && s.part==='summon'),x,y);
      mobs.push(Object.assign(mob,{hidden:false,hp:plan.templates[id].info.maxHP}));
      return mob;
    },
    begin(id) {
      const targets = receivers(boss,plan).receivers;
      state = admitSkill(state,set.definitions[id],player,skillLimit(field,id),targets,field.footholdCollisionPlan.segments);
      assert.equal(state.activeCast?.skill.id,id);
      if (state.activeCast.chargeMs!==undefined) state = releaseCharge(state,player,targets,field);
    },
    dispel() { state = dispelPlayer(state,set.definitions); },
    run(ms) {
      for (let i=0;i<ms;i+=20) {
        boss.time+=20;
        const combat = receivers(boss,plan);
        combat.submit = request=>settle(boss,request,field);
        const requests = [];
        state = stepSkills(state,player,field.sceneEpoch,20,requests,combat,player,field);
        player.simulationTimeMs = boss.time;
        for (const request of requests) {
          state = hitEffects(state,set,request,boss);
          hits.push(request);
        }
      }
    },
  };
}

for (const role of ['brawler','striker']) {
  test(role+' uppercut drops a dead target and never replaces it on strike two',async()=>{
    const f = await fight(role,[50,85]);
    const [first,next] = f.boss.mobs, hp = next.hp;
    first.hp = 1;
    f.begin('5101003');
    f.run(780);
    assert.equal(first.hp,0);
    assert.equal(next.hp,hp);
    assert.deepEqual(f.hits.map(r=>[r.atMs,r.lines,r.targets.length]),[[420,1,1],[780,1,0]]);
  });

  test(role+' Screw Punch releases one blow on each of three targets with its own impact art',async()=>{
    const id = role==='striker' ? '15101003' : '5101004';
    const f = await fight(role,[60,90,130,180],role==='brawler' ? {form:'transform'} : {});
    f.begin(id);
    f.run(20);
    assert.deepEqual(f.hits.map(r=>[r.atMs,r.lines,r.targets.length]),[[0,1,3]]);
    assert.deepEqual(f.state.effects.filter(e=>e.id==='hit'+id).map(e=>e.variant),[1,3,5]);
    assert.equal(f.state.reuse[id],1430);
  });
}

test('Backspin stuns the walking summon, excludes boss summons and shares recovery with Screw Punch',async()=>{
  const f = await fight('striker',[]);
  const walker = f.summon('6130104',-60,20);
  const boss = f.summon('6300004',-100,100);
  f.begin('5101002');
  f.run(480);
  assert.equal(f.hits[0].targets.filter(t=>t.hit).length,2);
  assert.equal(walker.stunnedUntil,1480);
  assert.equal(boss.stunnedUntil,undefined);
  assert.equal(f.state.reuse['15101003'],1480);
});

test('Dragon Strike spreads six hits over three distance bands and keeps all six labels through Snatch',async()=>{
  const f = await fight('brawler',[60,90,150,220,285,330],{form:'super'});
  f.begin('5121001');
  f.run(1440);
  assert.deepEqual(f.hits.map(r=>[r.atMs,r.targets.map(t=>t.targetIndex)]),[[840,[0,1]],[960,[2,3]],[1080,[4,5]]]);
  f.begin('5121005');
  f.run(280);
  assert.equal(f.hits.at(-1).targets.length,6);
  assert.equal(f.boss.numbers.length,12);
});

test('Shark Wave travels after recovery and keeps all six labels across two three-target Energy Blasts',async()=>{
  const f = await fight('striker',[500,510,520,530,540,550],{energy:true});
  f.begin('15111007');
  f.run(1060);
  assert.equal(f.hits.length,0);
  assert.equal(f.state.projectile.id,'15111007');
  f.player.worldX = 490;
  f.begin('15101005');
  f.run(720);
  f.begin('15101005');
  f.run(180);
  assert.equal(f.state.projectile,null);
  assert.deepEqual(f.hits.filter(r=>r.id==='15111007').flatMap(r=>r.targets.map(t=>t.targetIndex)),[0,1,2,3,4,5]);
  assert.deepEqual(f.hits.filter(r=>r.id==='15101005').map(r=>r.targets.length),[3,3]);
  assert.equal(f.boss.numbers.length,12);
  assert.ok(f.boss.numbers.every(row=>row.at>f.boss.time-1000));
});

test('Energy Orb chains through six forward bosses in both directions and skips the seventh and rear boss',async()=>{
  for (const sign of [1,-1]) {
    const f = await fight('striker',[100,150,200,250,300,350,400,-200].map(x=>x*sign),{energy:true});
    f.player.facing = sign===1 ? 'right' : 'left';
    const untouched = f.boss.mobs.slice(6).map(m=>m.hp);
    f.begin('5121002');
    f.run(1400);
    assert.equal(f.state.projectile,null);
    assert.deepEqual(f.hits.flatMap(r=>r.targets.map(t=>[t.key,t.targetIndex])),
      f.boss.mobs.slice(0,6).map((m,i)=>[m.key,i]));
    assert.deepEqual(f.boss.mobs.slice(6).map(m=>m.hp),untouched);
  }
});

test('Energy Orb survives dispel and checks physical immunity only on arrival at a lone boss',async()=>{
  const f = await fight('striker',[130],{energy:true});
  const [boss] = f.boss.mobs, hp = boss.hp;
  f.begin('5121002');
  f.run(820);
  assert.equal(f.hits.length,0);
  assert.equal(f.state.projectile.id,'5121002');
  f.dispel();
  boss.immunity = {id:140,until:2000};
  f.run(500);
  assert.equal(f.state.energy,false);
  assert.equal(f.state.projectile,null);
  assert.deepEqual(f.hits.flatMap(r=>r.targets.map(t=>t.damage)),[[0]]);
  assert.equal(boss.hp,hp);
});
