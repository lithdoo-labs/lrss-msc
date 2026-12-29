import assert from 'node:assert/strict';
import {createAttackRandomSequence} from '../systems/adventure-map/combat/player/player-attack-random.mjs';
import {createAttackMapState,createPlayerAttackState,planPlayerAttack,beginPlayerAttack,stepPlayerAttackTick}
  from '../systems/adventure-map/combat/player/player-attack-state.mjs';
import {withFormAttacks} from '../systems/adventure-map/combat/player/player-attack-content-plan.mjs';
import {prepareSkillMap,loadSkillPlayer} from '../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import {createMapRuntime,createMapInstanceAllocator} from '../systems/adventure-map/map/map-runtime-state.mjs';
import {createWorldTravelLogicalHost} from '../systems/adventure-map/hosts/logical-host.mjs';
import {createMovementState} from '../../../src/simulation/movement/movement-sim.mjs';
import {createContactRandom,createContactRandomSequence} from '../systems/adventure-map/combat/contact/contact-random.mjs';
import {prepareContactVisuals} from '../systems/adventure-map/combat/contact/contact-runtime.mjs';
import {GRENADE} from '../../../src/simulation/skills/captain.mjs';

// Real map collision, timing and mob frames, with controlled receiver positions and draw tape.
export async function checkCaptainCombat(content,plan,field) {
  const map=await prepareSkillMap(field.mobPlan);
  const contentPlan=withFormAttacks(await loadSkillPlayer(content,null,map),plan);
  const floor=map.footholdCollisionPlan.segments.find(s=>s.x2-s.x1>=50 && s.y1===s.y2);
  const player={worldX:Math.floor((floor.x1+floor.x2)/2),worldY:floor.y1};
  const sceneEpoch=1, mapGeneration=1;
  function run(words) {
    let view=createAttackMapState({plan:map,instanceGeneration:mapGeneration,attackRngState:createAttackRandomSequence(words)});
    let state=createPlayerAttackState({map:view,contentPlan,sceneEpoch});
    const targets=view.mobs.map((mob,i)=>({instanceId:mob.instanceId,worldX:player.worldX+48,worldY:player.worldY,
      facing:'left',action:map.placements[i].kind==='free'?'fly':'stand',frameIndex:0}));
    const outcomes=[],settlements=[],bursts=[];
    function fire(skillId,origin=player,chargeMs=0) {
      const facing='right',serial=state.lastCastSerial+1;
      const selection=planPlayerAttack(state,view,{skillId,facing,chargeMs},origin,targets);
      const cast={sceneEpoch,serial,skillId,facing,attackSpeed:6,startedAtMs:state.atMs,elapsedMs:0};
      const result=beginPlayerAttack(state,cast,{ready:true,crossMapPreparing:false,selection});
      assert.ok(result.accepted);
      state=result.state;
      return selection;
    }
    function advance(ticks) {
      for(let i=0;i<ticks;i++) {
        const input={sceneEpoch,mapGeneration,atMs:state.atMs+20,player,targets,cancel:null,
          eventSequence:state.eventSequenceFloor,numberSlots:0};
        const step=stepPlayerAttackTick(state,view,input);
        assert.equal(step.kind,'stepped',JSON.stringify(step.state.error));
        outcomes.push(...step.outcomes);
        settlements.push(...step.settlements);
        for(const batch of step.batches ?? [step]) if(batch.burst) bursts.push({...batch.burst,atMs:input.atMs});
        state=step.state;
        view=step.map;
      }
    }
    return {targets,outcomes,settlements,bursts,fire,advance};
  }
  for(const [id,count] of [['5210000',3],['5221007',4],['5221008',1]]) {
    const expected=[103,99,75,21].slice(0,count);
    const shot=run(Array(6).fill(expected).flat());
    const {volley,targets}=shot.fire(id);
    assert.equal(volley.melee,undefined);
    assert.equal(targets.length,id==='5221008' ? Math.min(6,shot.targets.length) : 1);
    shot.advance(55);
    for (const key of targets) {
      assert.deepEqual(shot.outcomes.filter(o=>o.targetInstanceId===key).map(o=>o.amount),expected);
      assert.deepEqual(shot.settlements.filter(s=>s.targetInstanceId===key).map(s=>s.countAfter),[1]);
    }
  }
  const miss=run([0,0,0,0]);
  miss.fire('5221007');
  miss.advance(50);
  assert.equal(miss.outcomes.length,4);
  assert.equal(miss.settlements.length,0);

  const lethal=run(Array(12).fill(127));
  for(let i=0;i<3;i++) {
    lethal.fire('5221007');
    lethal.advance(55);
  }
  assert.equal(lethal.outcomes.length,12);
  assert.deepEqual(lethal.settlements.map(s=>[s.countAfter,s.lethal]),[[1,false],[2,false],[3,true]]);

  // A tap has no targets at launch. Receivers enter the blast while the bomb falls.
  const tap=run(Array(6).fill(143));
  for(const row of tap.targets) row.worldX=player.worldX-400;
  assert.deepEqual(tap.fire(GRENADE).targets,[]);
  tap.advance(4);
  for(const row of tap.targets) row.worldX=player.worldX+4;
  tap.advance(40);
  assert.equal(tap.bursts.length,1);
  assert.equal(tap.bursts[0].worldY,player.worldY);
  assert.equal(tap.outcomes.length,Math.min(6,tap.targets.length));
  assert.ok(tap.outcomes.every(o=>o.amount===143));

  // Fire after the 300 ms throw pose. The older bomb may settle after the gun.
  const mixed=run(Array(32).fill(78));
  mixed.fire(GRENADE,{...player,worldY:player.worldY-90});
  mixed.advance(15);
  mixed.fire('5221007');
  mixed.advance(65);
  assert.equal(mixed.bursts.length,1);
  assert.equal(mixed.outcomes.filter(o=>o.skillId==='5221007').length,4);
  assert.ok(mixed.outcomes.some(o=>o.skillId===GRENADE));
  const runtime=createMapRuntime(map,createMapInstanceAllocator(),{skillSeed:1,
    combatContext:{playerId:'player:adventure',playerSessionToken:'skills',sceneEpoch,contextRevision:0},
    attackRngState:createAttackRandomSequence(Array(256).fill(42))});
  const water=field.mapEnvironment.swim===1;
  const movement=createMovementState({...player,worldY:player.worldY-(water ? 90 : 0),
    facing:'right',segments:field.footholdCollisionPlan.segments});
  const host=createWorldTravelLogicalHost({runtime,fieldPlan:{...field,mobPlan:map},movement,skillPlan:plan,
    avatar:plan.avatar,visuals:prepareContactVisuals(plan.avatar,{...plan,damageGlyphs:contentPlan.glyphs}),contentPlan,
    resultRandom:createContactRandomSequence({id:'result',words:Array(1000).fill(200)}),
    jitterRandom:createContactRandom({id:'jitter',seed:7})});
  try {
    host.prepareTicks(2).commit();
    assert.equal(host.inspect().movement.locomotion,water ? 'swim' : 'stand');
    assert.ok(host.admit({button:'north'}));
    assert.ok(host.admit({button:'east'}));
    assert.ok(host.admit({button:'north',action:'up'}));
    host.prepareTicks(8).commit();
    host.prepareTicks(7).commit();
    const first=host.inspect().attack;
    if(water) assert.equal(first.state.grenades.length,1);
    else assert.equal(first.feedback.bursts.length,1);
    assert.ok(host.admit({button:'east'}));
    const switched=host.inspect().attack;
    assert.deepEqual(switched.state.grenades,first.state.grenades);
    assert.deepEqual(switched.feedback.bursts,first.feedback.bursts);
    assert.ok(host.admit({button:'east'}));
    assert.ok(host.admit({button:'leftBumper'}));
    for(let i=0;i<5;i++) host.prepareTicks(8).commit();
    assert.equal(host.inspect().body.activeBody.morphId,'1932000');
    assert.equal(host.inspect().attack.state.error,null);
    assert.ok(host.admit({button:'north'}));
    const arrival={fieldState:field.fieldState,movementState:movement};
    assert.throws(()=>host.prepareTeleport(arrival).publish(()=>{throw Error('rollback');}),/rollback/);
    assert.equal(typeof host.inspect().body.grenadeAt,'number');
    host.prepareTeleport(arrival).publish(()=>{});
    assert.equal(host.inspect().body.grenadeAt,undefined);
    assert.equal(host.inspect().body.activeBody.morphId,'1932000');
    assert.equal(host.admit({button:'north',action:'up'}),false);
  } finally {host.close(0);}
  return tap.bursts[0].atMs;
}
