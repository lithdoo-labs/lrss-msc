// #31–33. Isolate the altar's ordinary diseases and weakness with installed levels.
import assert from 'node:assert/strict';
import {installation} from '../../../../projects/boss-battle/test/battle-fixture.mjs';
import {configureEncounter} from '../../../../projects/boss-battle/systems/game-settings/encounters.mjs';
import {inflict} from '../../../../projects/boss-battle/systems/boss-map/boss/spells.mjs';
import {roll} from '../../../../projects/boss-battle/systems/boss-map/boss/motion.mjs';
import {ailmentIntent,ailmentPolicy,stepAilments} from '../../../../src/simulation/actor/ailments.mjs';
const game=await installation(process.argv[2],'in04');
const raw=(await game.content.record(null,'struct.BossBattleField','map280030000')).value;
const plan=configureEncounter(raw).boss;
const sample=percent=>{
  for(let seed=0;seed<10000;seed++){
    const s={time:0,seed,streams:{},ailments:[]};
    if(roll({...s},100)===percent)return s;
  }
  assert.fail('missing boundary sample');
};
const state=sample(69),miss=sample(70);
inflict(miss,plan,'122/3');
assert.equal(miss.ailments.length,0);
inflict(state,plan,'122/3');
const weakness=()=>state.ailments.find(a=>a.kind==='weakness');
assert.deepEqual([weakness().until,weakness().removable],[30000,1000]);
const intent={jump:true,left:true,down:true};
assert.deepEqual(ailmentIntent(ailmentPolicy(state.ailments,0),intent),{...intent,jump:false});
state.time=980;
state.seed=sample(69).seed;
state.streams={};
for(const key of ['122/3','120/4','123/3'])inflict(state,plan,key);
assert.deepEqual(state.ailments.map(a=>[a.kind,a.since,a.removable,a.until]),
  [['weakness',0,1000,30980],['seal',980,1980,30980],['stun',980,1980,5980]]);
assert.equal(stepAilments(state.ailments,980,true).length,3);
const after=stepAilments(state.ailments,1000,true);
assert.deepEqual(after.map(a=>a.kind),['seal','stun']);
assert.equal(ailmentPolicy(after,1000).canJump,false);
assert.equal(stepAilments(after,1980,true).length,0);
assert.equal(ailmentPolicy(after,5980).canJump,true);
assert.equal(ailmentPolicy(after,5980).canCast,false);
assert.equal(ailmentPolicy(after,30980).canCast,true);
console.log('BB 122/3 69–70 boundary, renewal, 120/4 + 123/3 overlap, eligibility, movement and expiry');
