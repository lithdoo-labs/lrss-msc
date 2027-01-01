import test from 'node:test';
import assert from 'node:assert/strict';
import { feedbackWorld, start, until } from '../../../test/m84-feedback-fixture.mjs';
import { stepMobSimulation } from '../combat/mob/mob-simulation.mjs';
import { captureSnapshot, forkAttackTarget, forkCombatPopulation, sealCombatFrame, validateMapRuntime } from '../map/map-runtime-state.mjs';
import { authoredSlots, combatTargetSlots } from '../combat/mob/mob-placement.mjs';
import { reuseAttackMapState } from '../combat/player/player-attack-state.mjs';
import { stepMapAttackTick, prepareMapAttackCancellation } from '../combat/map-attack-runtime.mjs';
import { advanceAttackFeedback, commitAttackFeedback } from '../combat/player/attack-feedback.mjs';

test('sealed ticks reuse unchanged branches without sharing writes or bypassing validation', () => {
  const {runtime} = feedbackWorld([1], 2);
  const prior = sealCombatFrame(runtime);
  const prepare = () => ({...prior, mobs:forkCombatPopulation(prior.mobs)});
  const bad = prepare();
  bad.mobs[0].combat.skillHitCount = 4;
  assert.throws(() => sealCombatFrame(bad));
  assert.equal(prior.mobs[0].combat.skillHitCount,0);
  const draft = prepare();
  draft.mobs[0].combat.skillHitCount = 1;
  const next = sealCombatFrame(draft);
  assert.notEqual(next.mobs[0],prior.mobs[0]);
  assert.notEqual(next.mobs[0].combat,prior.mobs[0].combat);
  assert.equal(next.mobs[0].motion,prior.mobs[0].motion);
  assert.equal(next.mobs[1],prior.mobs[1]);
  assert.equal(prior.mobs[0].combat.skillHitCount,0);
  assert.throws(() => { next.mobs[0].combat.skillHitCount = 0; }, TypeError);
  const mutable = structuredClone(next.mobs);
  assert.notEqual(forkCombatPopulation(mutable)[0].combat,mutable[0].combat);
});

test('attack reuse checks identities, generation, counters and RNG even on the same mutable roster', () => {
  const {runtime, attack} = feedbackWorld([1,101], 6);
  const {plan, mobs, instanceGeneration} = runtime;
  const slots = combatTargetSlots(runtime), view = reuseAttackMapState(attack,runtime);
  assert.ok(view && Object.isFrozen(view.mobs[0]));
  assert.equal(reuseAttackMapState(attack,runtime),view);
  assert.equal(authoredSlots(plan,instanceGeneration,mobs),slots);
  assert.equal(authoredSlots(plan,instanceGeneration+1,mobs),null);
  assert.equal(reuseAttackMapState(attack,{...runtime,attackRngState:{...runtime.attackRngState}}),null);
  mobs[0].combat.skillHitCount++;
  assert.equal(reuseAttackMapState(attack,runtime),null);
  assert.equal(view.mobs[0].skillHitCount,0);
  mobs.reverse();
  assert.equal(authoredSlots(plan,instanceGeneration,mobs),null);
  assert.equal(combatTargetSlots(runtime).get(view.mobs[0].instanceId),5);
  validateMapRuntime(runtime);
  mobs[0].instanceId = mobs[1].instanceId;
  assert.throws(() => validateMapRuntime(runtime), /duplicate instanceId/);
});

test('first-write targets can rejoin a sealed branch without hiding later invalid writes', () => {
  const prior = sealCombatFrame(feedbackWorld([1],2).runtime);
  const frame = {...prior,mobs:forkCombatPopulation(prior.mobs)};
  const original = frame.mobs[0], target = forkAttackTarget(original);
  target.combat.skillHitCount = 1;
  assert.equal(original.combat.skillHitCount,0);
  assert.notEqual(target.motion,original.motion);
  frame.mobs[0] = target;
  validateMapRuntime(frame);
  target.combat.skillHitCount = 4;
  assert.throws(() => sealCombatFrame(frame));
  target.combat.skillHitCount = 1;
  const sealed = sealCombatFrame(frame);
  assert.equal(sealed.mobs[0].motion,prior.mobs[0].motion);
  assert.equal(sealed.mobs[1],prior.mobs[1]);
  assert.equal(prior.mobs[0].combat.skillHitCount,0);
});

test('feedback failure rolls back the entire six-target node, including RNG and shared sequence; retry never replays it', () => {
  const w=feedbackWorld([1,101,200,1,100,200],6);start(w,'5121005');until(w,260);
  stepMobSimulation(w.runtime);
  const before=captureSnapshot(w.runtime), feedback=advanceAttackFeedback(w.feedback,w.runtime,280);
  const result=stepMapAttackTick(w.runtime,w.attack,{sceneEpoch:0,mapGeneration:1,atMs:280,
    player:{worldX:110,worldY:50},cancel:null,eventSequence:9,numberSlots:8},(draft,result)=>{
    const prepared=commitAttackFeedback(feedback,draft,result);
    if (!result.outcomes.length) return prepared;
    assert.equal(prepared.numbers.length,6);assert.equal(draft.mobs[5].combat.skillHitCount,1);
    throw new Error('feedback publication preflight rejected');
  });
  assert.equal(result.kind,'error');assert.match(result.state.error.message,/preflight/);
  assert.equal(result.state.cast,null);assert.equal(result.eventSequence,9);
  assert.deepEqual(captureSnapshot(w.runtime),before);assert.equal(w.feedback.numbers.length,0);
  stepMobSimulation(w.runtime);
  const retry=stepMapAttackTick(w.runtime,result.state,{sceneEpoch:0,mapGeneration:1,atMs:300,
    player:{worldX:110,worldY:50},cancel:null,eventSequence:9,numberSlots:8});
  assert.equal(retry.outcomes.length,0);assert.equal(w.runtime.attackRngState.cursor,0);
});


test('last-node feedback failure drops that node and atomically terminates only prior positives once', () => {
  const w=feedbackWorld([1,1,1,1,1,1,101,101],1,2);start(w);until(w,1780);
  stepMobSimulation(w.runtime);const feedback=advanceAttackFeedback(w.feedback,w.runtime,1800);
  const r=stepMapAttackTick(w.runtime,w.attack,{sceneEpoch:0,mapGeneration:1,atMs:1800,
    player:{worldX:110,worldY:50},cancel:null,eventSequence:7,numberSlots:8},(draft,result)=>{
      const next=commitAttackFeedback(feedback,draft,result);
      if(result.outcomes.length) throw new Error('reject final node');
      return next;
    });
  assert.equal(r.kind,'error');assert.equal(r.outcomes.length,0);assert.equal(r.settlements.length,1);
  assert.equal(r.eventSequence,7);assert.equal(w.runtime.attackRngState.cursor,7);
  assert.equal(w.runtime.mobs[0].combat.skillHitCount,3);assert.equal(w.runtime.mobs[0].combat.life,'dying');
  assert.equal(w.runtime.mobs[0].combat.recoil.elapsedMs,180,'no new terminal impulse');
  assert.equal(r.feedback.hits.length,0);assert.equal(r.state.cast,null);
});

test('Portal cancellation is a private candidate; failed publication leaves summary/count/feedback intact', () => {
  const w=feedbackWorld([101,200],1,2);start(w);until(w,700);
  const before=captureSnapshot(w.runtime), oldState=w.attack;
  const prepare=()=>prepareMapAttackCancellation(w.runtime,w.attack,(draft,r)=>commitAttackFeedback(w.feedback,draft,r));
  const abandoned=prepare();assert.equal(abandoned.runtime.mobs[0].combat.life,'dying');
  assert.deepEqual(captureSnapshot(w.runtime),before);assert.equal(w.attack,oldState);
  const accepted=prepare();accepted.assertCurrent();accepted.commit();w.attack=accepted.state;
  assert.equal(w.runtime.mobs[0].combat.skillHitCount,3);assert.equal(w.runtime.attackRngState.cursor,1);
  assert.equal(w.runtime.mobs[0].combat.recoil.elapsedMs,160);
  assert.throws(()=>abandoned.assertCurrent(),/stale/);assert.throws(()=>accepted.assertCurrent(),/stale/);
  const repeated=prepare();assert.equal(repeated.settlements.length,0);
});
