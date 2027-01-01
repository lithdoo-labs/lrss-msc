import assert from 'node:assert/strict';
import test from 'node:test';
import {createMonster, receivers, settle} from '../systems/boss-map/boss/combat.mjs';
import {box} from '../systems/boss-map/boss/roster.mjs';
import {availableSpells, queueSpell, finishSpells} from '../systems/boss-map/boss/spells.mjs';
import {resolveTargets} from '../systems/boss-map/skill/attack-targets.mjs';
import {admitCommand, admitSkill, advanceBossAreas, initialSkills, stepSkills} from '../systems/boss-map/skill/skill-runtime.mjs';
import {configureEncounter} from '../systems/game-settings/encounters.mjs';

export function registerAltarImmunity({content, ordinaryAltar, armHost, viewport}) {
  test('Zakum immunity respects the casting tick, expiry and multi-line hits on all three cores', async ()=>{
    const {value} = await content.record(null,'struct.BossBattleField','map280030000');
    const field = configureEncounter(value);
    const plan = {...field.boss,damage:{min:3000,max:3000}};
    for (const templateId of plan.event.cores) for (const shield of [140,141]) {
      const slot = plan.slots.find(s=>s.templateId===templateId);
      const template = plan.templates[templateId];
      const core = createMonster(slot,template,0,plan.event);
      Object.assign(core,{hidden:false,locked:false,hp:50000,mp:100,action:template.idle,
        body:box(core,template.geometry[template.idle][0])});
      const state = {phase:'core',time:1000,seed:42,mobs:[core],ailments:[],numbers:[]};
      const spell = availableSpells(state,plan,core,core).find(s=>s.key===shield+'/1');
      queueSpell(state,plan,core,spell);
      let serial = 0;
      const strike = (id,lines) => {
        const roster = receivers(state,plan);
        const request = {id,lines,serial:++serial};
        request.targets = resolveTargets(request,roster.receivers,roster.evaluate,[core]);
        return settle(state,request,field).targets[0].damage;
      };
      // The authored offset is 176 ms. Effects commit on the next 20 ms step.
      state.time = 1160;
      finishSpells(state,field,core);
      assert.equal(core.immunity,undefined);
      state.time = 1180;
      // In this tick the player strikes before the surviving boss finishes casting.
      assert.deepEqual(strike('2211003',1),[3000]);
      assert.deepEqual(strike('1311001',3),[3000,3000,3000]);
      assert.equal(core.hp,38000);
      finishSpells(state,field,core);
      assert.deepEqual(core.immunity,{id:shield,until:31180});
      for (const time of [1200,31160]) {
        state.time = time;
        assert.deepEqual(strike('2211003',1),[shield===141?0:3000]);
        assert.deepEqual(strike('1311001',3),Array(3).fill(shield===140?0:3000));
        assert.deepEqual(strike('5121007',1),[shield===140?0:3000]);
      }
      state.time = 31180;
      assert.deepEqual(strike('2211003',1),[3000]);
      assert.deepEqual(strike('1311001',3),[3000,3000,3000]);
    }
  });

  // Isolate one installed arm so a second target cannot mask an immune hit.
  async function fixture(t, role) {
    const {value:{set}} = await content.record(null,'struct.BossBattleLoadouts',role);
    const definitions = {...set.definitions};
    const field = ordinaryAltar();
    field.boss.damage = {min:3000,max:3000};
    const host = armHost(field);
    t.after(()=>host.close());
    const {boss} = host.publish({ticks:1,viewport},()=>{});
    const arm = {...boss.mobs[0]};
    const state = {...boss,mobs:[arm]};
    const combat = () => receivers(state,field.boss);
    const box = combat().receivers[0].hitBoxes[0];
    const player = {worldX:box.left,worldY:box.bottom,grounded:true,facing:'right',simulationTimeMs:0};
    const hits = [];
    function advance(skills, ms, direct = []) {
      state.time = ms;
      return advanceBossAreas(skills,definitions,direct,combat,field.sceneEpoch,ms,(next,request)=>{
        assert.equal(request.magic,true);
        assert.equal(request.targets[0].key,arm.key);
        hits.push([request.atMs,request.targets[0].damage[0]]);
        return next;
      },field,player);
    }
    return {definitions,field,arm,state,combat,player,hits,advance};
  }

  test('Zakum immunity keeps the Assassinate lock even when physical damage is blocked', async t=>{
    const {definitions,field,arm,player,combat} = await fixture(t,'chief-bandit');
    arm.immunity = {id:140,until:3000};
    player.worldX -= 50;
    const roster = combat();
    const skill = definitions['4221001'];
    const skills = admitCommand({...initialSkills(),darkSightMs:5000},{kind:'darkSight',revealAttack:skill},
      player,{...roster,field,canCast:true});
    assert.equal(skills.activeCast.locked[0].key,arm.key);
    assert.equal(roster.canDamage(skill,roster.receivers[0]),false);
  });

  test('Zakum immunity rechecks Fire Poison Combination in flight and preserves the poison clock', async t=>{
    const {definitions,field,arm,state,combat,player,hits,advance} = await fixture(t,'fire-poison');
    const spell = definitions['2111006'];
    definitions[spell.id] = {...spell,poison:{...spell.poison,chance:100}};
    player.worldX -= 200;
    for (const shield of [141,140]) {
      delete arm.immunity;
      const direct = [];
      let skills = admitSkill(initialSkills(),spell,player,0,combat().receivers);
      for (let ms=20;ms<=2000 && !direct.length;ms+=20) {
        state.time = ms;
        if (skills.projectile) arm.immunity = {id:shield,until:3000};
        skills = stepSkills(skills,{...player,simulationTimeMs:ms-20},field.sceneEpoch,20,direct,combat());
      }
      assert.equal(arm.immunity.id,shield);
      assert.equal(direct.length,1);
      assert.equal(direct[0].magic,true);
      assert.deepEqual(direct[0].targets[0].damage,[shield===141 ? 0 : 3000]);
      const at = state.time;
      skills = advance(skills,at,direct);
      if (shield===141) {
        assert.equal(skills.areas,undefined);
        continue;
      }
      arm.immunity = {id:141,until:at+1500};
      for (let age=20;age<=2000;age+=20) skills = advance(skills,at+age);
      assert.deepEqual(hits,[[at+1000,0],[at+2000,3000]]);
      assert.equal(skills.areas.statuses[0].remainingMs,spell.poison.durationMs-2000);
    }
  });

  for (const [role,id] of [['fire-poison','2111003'],['blaze-wizard','12111005']]) {
    test('Zakum immunity blocks refresh and reapplication on the original zone schedule for '+id, async t=>{
      const {definitions,arm,player,hits,advance} = await fixture(t,role);
      const placement = {id,serial:1,origin:player,facing:player.facing,spec:{...definitions[id].zone,chance:100}};
      let skills = {...initialSkills(),placement};
      for (let ms=0;ms<=9500;ms+=20) {
        if (ms===3000) arm.immunity = {id:141,until:7000};
        skills = advance(skills,ms);
        if (ms===2500 || ms===8500) assert.equal(skills.areas.statuses[0].remainingMs,2000);
        if (ms>=4500 && ms<8500) assert.equal(skills.areas.statuses.length,0);
      }
      assert.deepEqual(hits,[[3500,0],[4500,0],[9500,3000]]);
    });
  }

  test('Zakum immunity blocks an Ice Beast strike without resetting the summon', async t=>{
    const {field,arm,player,hits,advance} = await fixture(t,'ice-lightning');
    const {worldX:x,worldY:y} = player;
    field.footholdCollisionPlan = {segments:[{id:1,x1:x-500,x2:x+500,y1:y,y2:y,layer:1}]};
    Object.assign(player,{contact:{footholdId:1},layer:1});
    let skills = {...initialSkills(),summon:{id:'2121005',serial:1}};
    for (let ms=20;ms<=7140;ms+=20) {
      if (ms===4000) arm.immunity = {id:141,until:5000};
      skills = advance(skills,ms);
    }
    assert.deepEqual(hits,[[4120,0],[7140,3000]]);
    assert.equal(skills.companion.round,2);
  });
}
