// #31–36. Controlled probability inputs separate source behaviour from the two product policies.
import assert from 'node:assert/strict';
import {SkillDiseases} from '../../../../.work/references/openms/client/src/skills/skill-diseases.js';
import {advanceControls} from '../../../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs';
import {cleanseAtTick} from '../../../../projects/world-travel/systems/adventure-map/combat/player-cleanse.mjs';
import {createSkillRandom} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-random.mjs';
import {finishSpells,inflict} from '../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs';
import {stepAilments} from '../../../../src/simulation/actor/ailments.mjs';

const spells = [120,122,123];
const hooks = {mobSkills:Object.fromEntries(spells.map(id=>[id,{1:{time:30,prop:1}}]))};
let draws=0;
const field={hooks,damageGenerator:{next(){draws++;return 0x80000000;}}};
const reference=new SkillDiseases(field);
assert.equal(reference.apply(122,1),true);
reference.step(980);
assert.equal(reference.apply(122,1),false);
assert.equal(reference.remaining[122],29020);
assert.equal(reference.apply(120,1),true);
assert.equal(reference.apply(123,1),false);
assert.equal(draws,2);
assert.equal(reference.cure(),true);
assert.equal(reference.apply(123,1),true);
assert.equal(reference.cure(true),false);
assert.equal(reference.has(123),true);
field.dead=true;
reference.step(20);
assert.equal(reference.has(123),false);
field.dead=false;
hooks.mobSkills[122][1].prop=.5;
assert.equal(reference.apply(122,1),false);
hooks.mobSkills[122][1].prop=50;
assert.equal(reference.apply(122,1),true);
console.log('OpenMS: ignored duplicate, cap 2, no extra draw, 123 survives purge, death clears, raw versus normalized prop');

const runtime={plan:{mapId:'test'},instanceGeneration:1,skillRandom:createSkillRandom(1)};
const releases=spells.map((skillId,i)=>({binding:{skillId,family:['seal','weaken','stun'][i],
  level:1,probabilityPercent:100,durationMs:30000,clips:{affected:{}}},serial:i+1}));
let wt=advanceControls({applicationSequence:0,playerEffects:[]},releases,runtime);
assert.equal(wt.applicationSequence,3);
for(let i=0;i<49;i++) wt=advanceControls(wt,[],runtime);
const before=runtime.skillRandom.cursor;
const duplicate=advanceControls(wt,releases,runtime);
assert.equal(runtime.skillRandom.cursor,before);
assert.equal(duplicate.seal.remainingMs,29000);
const cleared=cleanseAtTick(wt,20);
assert.deepEqual([cleared.seal,cleared.stun,cleared.playerEffects.length],[null,null,0]);
const fresh=advanceControls(cleared,releases,runtime);
assert.equal(fresh.applicationSequence,6);
assert.equal(fresh.playerEffects[0].elapsedMs,0);
assert.equal(cleanseAtTick(fresh,20).stun,fresh.stun);
console.log('WT: three simultaneous, no renewal, cleanse at 1000 then three new applications on same tick');

const plan={event:{cleanseDelayMs:1000},spells:Object.fromEntries(spells.map(id=>[id+'/1',{id,time:30,prop:100}]))};
const boss={time:0,ailments:[],streams:{},seed:42};
const apply=()=>spells.forEach(id=>inflict(boss,plan,id+'/1'));
apply();
boss.time=980;
apply();
assert.equal(boss.streams.control.cursor,6);
assert.deepEqual(boss.ailments.map(a=>[a.since,a.removable,a.until]),spells.map(()=>[0,1000,30980]));
boss.time=1000;
boss.ailments=stepAilments(boss.ailments,boss.time,true);
assert.equal(boss.ailments.length,0);
apply();
assert.deepEqual(boss.ailments.map(a=>[a.since,a.removable,a.until]),spells.map(()=>[1000,2000,31000]));
console.log('BB: three simultaneous, renewal preserves first eligible tick, same-tick reapplication starts new timer');

const key='140/1';
plan.spells[key]={id:140,time:30,tracks:{mob:{tag:'shield'}}};
for(const hp of [0,1]){
  const caster={hp,key:'mob',castSerial:1,worldX:0,worldY:0,pendingSpell:{key,due:176}};
  const state={time:160,mobs:[caster]};
  finishSpells(state,{boss:plan},{});
  assert.equal(caster.immunity,undefined);
  state.time=180;
  finishSpells(state,{boss:plan},{});
  assert.equal(caster.immunity?.until,hp?30180:undefined);
  assert.equal(state.visuals.length,hp);
  state.time=30180;
  finishSpells(state,{boss:plan},{});
  assert.equal(caster.immunity,undefined);
  assert.equal(state.visuals.length,0);
}
console.log('BB: only surviving caster publishes shield at 180 ms, state and visual expire together');
