import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildCanonicalAdventureSkillContent } from '../../../scripts/pwa/read-adventure-skill-content.mjs';
import { createPresentationState, loadSkillPresentationPlan, admitSkill, applyAdmission,
  advancePresentation, tickMorph, presentationPhase } from '../presentation/combat/skill-presentation.mjs';
import { selectPlayerContactFrame } from '../combat/contact/contact-frame-selection.mjs';
import { stepContactTick, contactFeedback, resetContactContext } from '../combat/contact/contact-state.mjs';
import { applyContactOutcomeToMovement } from '../combat/contact/contact-impulse.mjs';
import { movementIntentDuringSkillBody, movementIntentFromHeld } from '../../../../../src/simulation/movement/movement-intent.mjs';
import { inputFor, stateWith, rect, point, motion } from './contact-state-fixture.mjs';
import { movement, step } from './contact-impulse-fixture.mjs';

const built = await buildCanonicalAdventureSkillContent();
const entries = new Map(built.entries.map(e => [`${e.namespace}/${e.key}`, e]));
const plan = await loadSkillPresentationPlan({
  async group(db, ns, key) { return { rows: entries.get(`${ns}/${key}`).bytes.toString().trim().split('\n').map(JSON.parse) }; },
  async resource(db, ns, key) { return { contentVersion: `sha256:${createHash('sha256').update(entries.get(`${ns}/${key}`).bytes).digest('hex')}` }; },
});
function cast(button) {
  const presentation = createPresentationState();
  applyAdmission(presentation, admitSkill(presentation, { button: 'west', locomotion: 'stand', plan }), plan);
  if (button) applyAdmission(presentation, admitSkill(presentation, { button, locomotion: 'stand', facing: 'left', plan }), plan);
  return presentation;
}
function contact(presentation, moved, amount = 200) {
  const state = stateWith([amount]), input = inputFor(state);
  input.player.frame = selectPlayerContactFrame(presentation, { plan, locomotion: moved.locomotion, facing: moved.facing });
  input.player.motion = motion(point(moved.worldX, moved.worldY));
  input.player.numberAnchor = point(moved.worldX + 9, moved.worldY - 120);
  input.candidates[0].frame.mainRect = rect(-10000, -10000, 10000, 10000);
  const result = stepContactTick(state, input);
  return { ...result, movement: applyContactOutcomeToMovement(moved, result.outcome) };
}

test('real C/X/V contact preserves cast identity, facing, effects, reuse deadlines and form clock', () => {
  for (const button of [null, 'east', 'north']) for (const amount of [0, 1, 200]) {
    const presentation = cast(button), before = structuredClone(presentation), activeCast = presentation.activeCast;
    const result = contact(presentation, movement(), amount);
    assert.equal(result.reason, 'accepted'); assert.deepEqual(presentation, before);
    assert.equal(presentation.activeCast, activeCast); assert.equal(presentation.activeBody.kind, 'morph');
    assert.equal(result.movement.grounded, amount === 0);
    assert.equal(result.movement.facing, 'left');
    if (amount) assert.equal(result.movement.velocityX, 270, 'impulse direction does not rewrite cast facing');
  }
});

test('X empty frames 1/2/3 preserve exact movement and cannot consume a result or detach support', () => {
  for (const index of [1, 2, 3]) {
    const presentation = cast('east');
    const elapsed = presentation.activeCast.body.clip.frames.slice(0, index).reduce((n, f) => n + f.durationMs, 0);
    advancePresentation(presentation, { deltaMs: elapsed });
    const before = structuredClone(presentation), moved = movement(), result = contact(presentation, moved);
    assert.equal(result.reason, 'empty-player-body'); assert.equal(result.outcome, null);
    assert.equal(result.state.resultRandom.cursor, 0); assert.equal(result.movement, moved);
    assert.deepEqual(presentation, before);
  }
});

test('locked X/V input still integrates hit velocity next tick and advances skills exactly once', () => {
  for (const button of ['east', 'north']) {
    const presentation = cast(button), active = presentation.activeCast;
    const result = contact(presentation, movement());
    const locked = movementIntentDuringSkillBody(movementIntentFromHeld(['right', 'jump']), active.facing);
    const next = step(result.movement, locked);
    assert.ok(next.worldX > 0); assert.ok(next.worldY < 0);
    assert.equal(next.tickIndex, 1); assert.equal(next.simulationTimeMs, 20); assert.equal(next.facing, 'left');
    const effect = presentation.effects[0], deadline = presentation.reuseDeadlineBySkill[active.skillId];
    advancePresentation(presentation, { deltaMs: 20 }); tickMorph(presentation, 20, { plan, locomotion: next.locomotion });
    assert.equal(presentation.activeCast, active); assert.equal(active.elapsedMs, 20);
    // The committed row advances immutably. A speculative step must leave
    // the old effect untouched, including the clip and the cast's identity.
    assert.equal(effect.elapsedMs, 0);
    assert.deepEqual(presentation.effects[0], {...effect, elapsedMs:20});
    assert.equal(presentation.effects[0].clip, effect.clip);
    assert.equal(presentation.reuseDeadlineBySkill[active.skillId], deadline);
    assert.equal(presentation.morphRemainingMs, 119980);
    assert.equal(presentationPhase(presentation, { plan, locomotion: next.locomotion }).action, active.body.action);
  }
});

test('X/V naturally finish into current airborne locomotion, retaining only naturally live tails', () => {
  for (const button of ['east', 'north']) {
    const presentation = cast(button), active = presentation.activeCast;
    advancePresentation(presentation, { deltaMs: active.body.durationMs - 20 });
    const liveEffects = presentation.effects.map(e => ({ key: e.key, elapsedMs: e.elapsedMs, durationMs: e.durationMs }));
    const deadline = presentation.reuseDeadlineBySkill[active.skillId];
    const result = contact(presentation, movement({ grounded: false, contact: null, worldY: -5000, mode: 'fall', locomotion: 'jump' }));
    assert.equal(result.reason, 'accepted');
    const next = step(result.movement, movementIntentDuringSkillBody({}, active.facing));
    advancePresentation(presentation, { deltaMs: 20 }); tickMorph(presentation, 20, { plan, locomotion: next.locomotion });
    assert.equal(presentation.activeCast, null); assert.ok(next.worldY < -5000);
    assert.equal(presentationPhase(presentation, { plan, locomotion: next.locomotion }).action, 'jump');
    assert.equal(presentation.reuseDeadlineBySkill[active.skillId], deadline);
    assert.deepEqual(presentation.effects.map(e => ({ key: e.key, elapsedMs: e.elapsedMs })),
      liveEffects.filter(e => e.elapsedMs + 20 < e.durationMs).map(e => ({ key: e.key, elapsedMs: e.elapsedMs + 20 })));
    if (button === 'north') assert.ok(presentation.effects.length > 0, 'V tail outlives body');
  }
});

test('same-tick Morph expiry follows contact, retaining frozen number anchor and remaining hit state', () => {
  const presentation = cast('north'); presentation.morphRemainingMs = 20;
  const result = contact(presentation, movement()); const anchor = result.outcome.numberAnchor;
  assert.equal(presentation.activeBody.kind, 'morph'); assert.ok(presentation.activeCast);
  advancePresentation(presentation, { deltaMs: 20 });
  assert.equal(tickMorph(presentation, 20, { plan, locomotion: result.movement.locomotion }), true);
  assert.equal(presentation.activeBody.kind, 'avatar'); assert.equal(presentation.activeCast, null);
  const state = resetContactContext(result.state, { kind: 'body' });
  assert.equal(state.protectionRemainingMs, 1480); assert.equal(state.alertRemainingMs, 4980);
  assert.equal(state.numbers[0].outcome.numberAnchor, anchor); assert.deepEqual(anchor, point(9, -120));
  assert.equal(state.numbers[0].ageMs, 20);
  assert.equal(contactFeedback(state, { bodyKind: 'avatar', idle: false, skillActive: false }).expression, 'hit');
});

test('manual C after contact changes body through its own lifecycle, preserving damage clocks/numbers', () => {
  const presentation = cast(null), result = contact(presentation, movement());
  const admission = admitSkill(presentation, { button: 'west', locomotion: result.movement.locomotion, plan });
  assert.equal(admission.accepted, true); applyAdmission(presentation, admission, plan);
  assert.equal(presentation.activeBody.kind, 'avatar');
  const state = resetContactContext(result.state, { kind: 'body' });
  assert.equal(state.protectionRemainingMs, 1480); assert.equal(state.numbers, result.state.numbers);
  assert.equal(state.blinkPhase, result.state.blinkPhase); assert.equal(state.blinkRemainderMs, result.state.blinkRemainderMs);
});
