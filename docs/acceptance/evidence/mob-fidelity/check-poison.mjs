/** Check only the three WT ordinary-poison maps. No installation writes. */
import assert from 'node:assert/strict';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {contentVersionOf} from '../../../../src/content/identity/hash.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareMobAdditions} from '../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapInstanceAllocator, createMapRuntime, mobPosition} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {createIncomingHitState} from '../../../../src/simulation/contact/incoming-hit-state.mjs';
import {createContactRandom, createContactRandomSequence} from '../../../../src/simulation/contact/contact-random.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {beginMobOrdinaryOccupancy} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {prepareMobIncomingTick} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {advanceControls} from '../../../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs';
import {projectControlFeedback} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';

const context = {playerId: 'player:adventure', playerSessionToken: 'poison-test', sceneEpoch: 1, contextRevision: 0};
const prior = {playerEffects: [], applicationSequence: 0};
function checkImpact(plan, word, seed, previous) {
  const runtime = createMapRuntime(plan, createMapInstanceAllocator(), {combatContext: context, skillSeed: seed});
  const mob = runtime.mobs.find(m => m.templateId === '4230201');
  const {worldX, worldY} = mobPosition(plan, mob);
  const point = {worldX: worldX - 100, worldY};
  const player = {targetId: context.playerId, frame: {facing: 'right', mainRect: {left:-5, top:-20, right:5, bottom:0}, contactRects: []},
    motion: {previous: point, current: point, discontinuous: false}, numberAnchor: point};
  mob.ai.target = {...context};
  mob.ai.aggroRemainingMs = 12000;
  beginMobOrdinaryOccupancy(plan, mob, 0, 'left');
  let incoming = previous ?? createIncomingHitState({context, admission: 'ready',
    resultRandom: createContactRandomSequence({id: 'result', words: [word]}),
    jitterRandom: createContactRandom({id: 'jitter', seed: 7})});
  const movement = {...point, velocityX: 0, velocityY: 0, medium: 'water', grounded: false};
  let control = prior, accepted;
  for (let age = 20; age <= 620; age += 20) {
    stepMobSimulation(runtime);
    const candidate = prepareMobIncomingTick(runtime, incoming, {context, player, movement, candidates: [],
      tick: incoming.nextTick, eventSequence: incoming.eventSequence, geometryRevision: incoming.geometryRevision,
      ready: true, ordinaryPrepared: true, travelPending: false});
    candidate.commitSources();
    assert.deepEqual(candidate.ordinary.skillReleases, []);
    control = advanceControls(control, [], runtime, candidate.outcome);
    incoming = candidate.state;
    assert.equal(candidate.ordinary.candidates.length, age === 600 ? 1 : 0);
    if (age !== 600 || previous) assert.equal(candidate.outcome, null);
    else {
      assert.equal(candidate.outcome.sourceKind, 'ordinary');
      assert.equal(candidate.outcome.kind, word ? 'damage' : 'miss');
      accepted = candidate.outcome;
    }
  }
  const rolled = Boolean(accepted?.amount && plan.ordinaryPoison);
  assert.equal(runtime.skillRandom.cursor, Number(rolled));
  assert.equal(control.playerEffects.length, Number(rolled && seed === 1));
  if (control.playerEffects.length) {
    const [slot] = control.playerEffects;
    assert.deepEqual([slot.family, slot.remainingMs], ['poison', 59980]);
    const visual = {kind: 'morph', actions: {stand: [{top: -76, height: 78}]}};
    const render = age => projectControlFeedback({...slot, elapsedMs: age}, context, 'body', visual,
      {action: 'stand', 'frame-index': '0'}, point).node.attrs['frame-index'];
    assert.deepEqual([0, 69, 70, 349, 350].map(render), ['0', '0', '1', '4', '0']);
  }
  return incoming;
}

assert.ok(process.argv[2], 'Expected a WT installation directory');
const bundle = await readInstalledBundle(process.argv[2]);
const content = new Map(bundle.content.map(e => [e.namespace + '/' + e.key, e]));
const read = (namespace, key) => decodeEntry(content.get(namespace + '/' + key));
const reader = {record: async (_, namespace, key) => ({value: read(namespace, key)})};
const fields = ['230010100', '230010200', '230010300'].map(id => read('struct.AdventureFieldPlan', 'map' + id));
const additions = await prepareMobAdditions({fields, content});
for (const field of fields) {
  const source = field.mobPoison === undefined ? additions.apply(field) : field;
  const {mobPlan: plan} = await prepareAdventureField(source, reader);
  assert.notEqual(plan.compatibilityStamp, field.mobPlan.compatibilityStamp);
  const images = plan.preparedImages.filter(r => r.namespace === 'resource.MobSkill' && r.key.startsWith('125/1/affected/'));
  assert.equal(images.length, 5);
  for (const image of images) {
    const actual = content.get(image.namespace + '/' + image.key);
    assert.equal(contentVersionOf(Buffer.from(actual.body, 'base64')), image.contentVersion);
  }
  const protectedState = checkImpact(plan, 200, 1);
  checkImpact(plan, 200, 1, protectedState);
  checkImpact(plan, 200, 0);
  checkImpact(plan, 0, 1);
  if (field.mobPoison === undefined) checkImpact((await prepareAdventureField(field, reader)).mobPlan, 200, 1);
  console.log(plan.mapId, field.mobPoison === undefined ? 'build marker applied in memory' : 'installed marker',
    '5 images, 600 ms release, hit, protected, probability failure, MISS and frame timing OK');
}
