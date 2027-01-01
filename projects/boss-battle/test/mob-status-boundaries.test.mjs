import assert from 'node:assert/strict';
import test from 'node:test';
import {receivers} from '../systems/boss-map/boss/combat.mjs';
import {classifyRequest} from '../systems/boss-map/boss/damage-source.mjs';
import {availableSpells, finishSpells} from '../systems/boss-map/boss/spells.mjs';
import {altarStatus} from '../systems/boss-map/boss/status.mjs';
import {ailmentIntent, ailmentPolicy, applyAilment, stepAilments} from '../../../src/simulation/actor/ailments.mjs';

test('paired shields agree with damage, attachment and HUD at independent expiry and recast boundaries', () => {
  const sequence = ['8510000', '8520000'];
  const spells = {'140/5': {id: 140}, '141/4': {id: 141}};
  const skills = [{skill: 140, level: 5}, {skill: 141, level: 4}];
  const frame = {lt: [-20,-20], rb: [20,0]};
  const templates = Object.fromEntries(sequence.map(id => [id, {info: {skills}, geometry: {stand: [frame]}}]));
  const plan = {event: {kind: 'sequence', parallel: true, sequence, damagePolicy: 'pianus'},
    damage: {min: 1, max: 1}, templates, spells};
  const mobs = sequence.map((templateId, i) => ({
    templateId, key: 'life' + i, capabilities: {goal: true, damage: true},
    worldX: i * 500, worldY: 0, body: frame, action: 'stand', frameIndex: 0, facing: 'left',
    hp: 1, maxHP: 1, mp: 1, immunity: {id: 140 + i, until: 10000 + 20 * i}, immuneReadyAt: 20000 + 20 * i,
  }));
  const state = {mobs, phase: 'active', time: 9980, ailments: [], streams: {}, seed: 0};
  for (const now of [9980, 10000, 10020, 19980, 20000, 20020]) {
    state.time = now;
    // Even before cleanup, an expired shield must stop blocking the current step.
    const roster = receivers(state, plan);
    const hud = altarStatus(plan, state);
    for (const [i, target] of roster.receivers.entries()) {
      const active = now < 10000 + 20 * i;
      const side = i ? 'left' : 'right';
      assert.equal(hud[side + 'Shield'], active ? 140 + i : undefined);
      assert.equal(hud[side + 'Seconds'], active ? 1 : undefined);
      for (const [id, magic] of [['4221001', false], ['2211003', true]]) {
        const blocked = active && Boolean(i) === magic;
        assert.equal(roster.canDamage({id, magic: !magic}, target), !blocked);
        assert.equal(roster.canAttach(target, id), !blocked);
        if (blocked) assert.equal(roster.evaluate({id}, target), 0);
      }
      assert.equal(availableSpells(state, plan, mobs[i]).length, now < mobs[i].immuneReadyAt ? 0 : 2);
    }
    finishSpells(state, {boss: plan});
    assert.deepEqual(mobs.map(m => m.immunity?.id), [now < 10000 ? 140 : undefined, now < 10020 ? 141 : undefined]);
  }
  assert.deepEqual(state.streams, {}, 'blocked hits never draw damage');
});

test('cleansing a refreshed stun keeps a later seal and weakness until they independently unlock', () => {
  const intent = {left: true, jump: true};
  let active = applyAilment([], 'stun', 0, 100, 60);
  active = applyAilment(active, 'stun', 40, 100, 60);
  active = applyAilment(active, 'seal', 40, 300, 40);
  active = applyAilment(active, 'weakness', 40, 60, 60);
  assert.deepEqual(active.map(a => a.removable), [60, 80, 100]);
  assert.equal(active[0].until, 140);
  assert.equal(ailmentIntent(ailmentPolicy(stepAilments(active, 40, true), 40), intent).left, false);
  active = stepAilments(active, 60, true);
  const policy = ailmentPolicy(active, 60);
  assert.deepEqual(ailmentIntent(policy, intent), {left: true, jump: false});
  assert.equal(policy.canCast, false);
  assert.equal(policy.canCleanse, false);
  active = stepAilments(active, 80, true);
  assert.equal(ailmentPolicy(active, 80).canCast, true);
  assert.equal(ailmentPolicy(active, 80).canJump, false);
  assert.deepEqual(stepAilments(active, 100), []);
});

test('altar classifies skill sources and blocks status without changing the Assassinate lock', () => {
  const fight = receivers({mobs: [], time: 200, ailments: []}, {event: {kind: 'altar',damagePolicy:'skill-source'}, damage: {min: 1, max: 1}});
  assert.equal(fight.canAttach, undefined);
  assert.throws(()=>fight.classify('unlisted'), /Missing Boss Battle damage source/);
  for (const [id, expected] of [['2321003', true], ['3111004', false], ['2121005',true], ['4221001',false]]) {
    const request = {id, magic: !expected};
    classifyRequest(request, fight);
    assert.equal(request.magic, expected);
    for (const shield of [140, 141]) {
      const target = {immunity: {id:shield, until:220}};
      assert.equal(fight.canDamage(request,target), shield !== (expected ? 141 : 140));
      assert.equal(fight.canApplyStatus(target,id),shield !== (expected ? 141 : 140));
    }
  }
});
