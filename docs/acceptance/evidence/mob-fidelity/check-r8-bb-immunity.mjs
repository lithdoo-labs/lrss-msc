// #29/30/36. Only the altar and two fish, using the selected local bundle.
import assert from 'node:assert/strict';
import {installation,enterBattle,viewport} from '../../../../projects/boss-battle/test/battle-fixture.mjs';
import {configureEncounter} from '../../../../projects/boss-battle/systems/game-settings/encounters.mjs';
import {createMonster,box} from '../../../../projects/boss-battle/systems/boss-map/boss/roster.mjs';
import {receivers,settle} from '../../../../projects/boss-battle/systems/boss-map/boss/combat.mjs';
import {encounterFor} from '../../../../projects/boss-battle/systems/boss-map/boss/encounter.mjs';
import {altarStatus} from '../../../../projects/boss-battle/systems/boss-map/boss/status.mjs';
import {availableSpells,queueSpell,finishSpells} from '../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs';
import {stepBoss} from '../../../../projects/boss-battle/systems/boss-map/boss/boss-runtime.mjs';
const game=await installation(process.argv[2],'in04');
const raw=(await game.content.record(null,'struct.BossBattleField','map280030000')).value;
const field=structuredClone(configureEncounter(raw)),plan=field.boss;
const controller=encounterFor(plan.event);
function start() {
 const state={phase:'arms-cleared',stage:0,time:1000,seed:42,mobs:plan.slots.map(s=>createMonster(s,plan.templates[s.templateId],0,plan.event)),ailments:[],numbers:[],visuals:[]};
 for(const m of state.mobs)if(m.part==='arm'){m.hp=0;m.hidden=true;}
 controller.afterStep(plan,state);
 return state;
}
async function enter() {
 const {host,field}=await enterBattle(game,'dragon-knight',42);
 for (let i=0;i<100;i+=8)host.publish({viewport,ticks:Math.min(8,100-i)},()=>{});
 return {host,field,state:host.state.boss};
}

const nodes=new Map(field.root.children.flatMap(n=>[n,...n.children??[]]).map(n=>[n.key,n]));
const p={worldX:0,worldY:0};
const target={frame:{facing:'right',mainRect:{left:-5,right:5,top:-20,bottom:0},contactRects:[]},
  motion:{previous:p,current:p,discontinuous:false}};
const cast=(state,f,m,key)=>{
  const choice=availableSpells(state,f.boss,m,m).find(s=>s.key===key);
  assert.ok(choice,key);
  queueSpell(state,f.boss,m,choice);
};
const canApply=(state,f,m,magic)=>{
  const roster=receivers(state,f.boss);
  const actor=roster.receivers.find(a=>a.key===m.key);
  assert.ok(actor,m.templateId);
  const source=magic?'2211003':'1311001';
  assert.equal(roster.canApplyStatus(actor,source),roster.canDamage({id:source},actor));
  return roster.canApplyStatus(actor,source);
};
const badges=s=>s.visuals.filter(v=>v.owner&&/^(140|141)\//.test(v.tag));
for (const id of [140,141]) {
 let state=start();
 for (let i=0;i<3;i++) {
   const core=state.mobs.find(m=>m.templateId===plan.event.cores[i]);
   assert.equal(state.stage,i+1);
   assert.ok(!core.immunity&&!core.immuneReadyAt);
   assert.equal(core.planned,'attack1');
   // Isolate the core after regen. Execute the actual shield, damage,
   // death animation, generation change and target list on each transition.
   const t=plan.templates[core.templateId];
   Object.assign(core,{hp:50000,action:t.idle,body:box(core,t.geometry[t.idle][0])});
   cast(state,field,core,id+'/1');
   assert.equal(core.pendingSpell.due-state.time,176);
   state.time+=160;
   finishSpells(state,field,core);
   assert.equal(core.immunity,undefined);
   state.time+=20;
   finishSpells(state,field,core);
   assert.equal(core.immunity.until-state.time,30000);
   assert.equal(badges(state).length,1);
   assert.equal(canApply(state,field,core,false),id!==140);
   assert.equal(canApply(state,field,core,true),id!==141);
   settle(state,{serial:1,id:id===140?'2211003':'1311001',
     targets:[{key:core.key,hit:true,targetIndex:0,damage:[50000]}]},field);
   finishSpells(state,field,core);
   assert.equal(core.immunity,undefined);
   assert.equal(badges(state).length,0);
   assert.equal(state.phase,'core-dying');
   for(let j=0;j<250&&state.phase==='core-dying';j++){
     state=stepBoss(state,field,nodes,p,target);
     finishSpells(state,field,p);
   }
   assert.equal(state.phase,i===2?'victory':'core');
 }
}
for(const shields of [[140,141],[141,140]]) {
 const {host,field,state}=await enter();
 try {
   const goals=state.mobs.slice(0,2), now=state.time;
   assert.equal(badges(state).length,0);
   for(const [i,m] of goals.entries()){
     assert.equal(m.immunity,undefined);
     m.hp=Math.trunc(m.maxHP/2);
     cast(state,field,m,shields[i]===140?'140/5':'141/4');
   }
   finishSpells(state,field,goals[0]);
   assert.equal(badges(state).length,2);
   const fresh=await enter();
   try {
     assert.equal(badges(fresh.state).length,0);
     assert.ok(fresh.state.mobs.slice(0,2).every(m=>!m.immunity&&!m.immuneReadyAt));
   } finally {fresh.host.close();}
   for (const elapsed of [0,11980,12000,21980,22000]) {
     state.time=now+elapsed;
     const status=altarStatus(field.boss,state);
     for(const [i,m] of goals.entries()){
       assert.equal(status[i?'leftShield':'rightShield'],elapsed<12000?shields[i]:undefined);
       for(const magic of [false,true])
         assert.equal(canApply(state,field,m,magic),elapsed>=12000||shields[i]!== (magic?141:140));
       const ready=availableSpells(state,field.boss,m,m).filter(s=>/^14[01]\//.test(s.key));
       assert.equal(ready.length,elapsed<22000?0:2);
     }
     finishSpells(state,field,goals[0]);
     assert.equal(badges(state).length,elapsed<12000?2:0);
   }
 } finally {host.close();}
}
console.log('BB two shield types across all altar transitions, paired physical/magic status gates, expiry, lockout, fresh entry');
