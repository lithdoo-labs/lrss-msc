/** Three WT Fox maps. A second argument overlays reviewed additions on a pre-adoption V3 package. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {contentVersionOf} from '../../../../src/content/identity/hash.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapInstanceAllocator, createMapRuntime, mobPosition} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {createMapSession, MAP_SESSION_DEFAULT_CONFIG} from '../../../../projects/world-travel/systems/adventure-map/map/map-session.mjs';
import {applySceneEpochToRenderRoot} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/portal-scene-epoch.mjs';
import {loadPlayerAttackContentPlan} from '../../../../projects/world-travel/systems/adventure-map/combat/player/player-attack-content-plan.mjs';
import {advanceControls} from '../../../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs';
import {createMapCombatRuntime, nextCombatContext} from '../../../../projects/world-travel/systems/adventure-map/combat/map-combat-runtime.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {projectControlFeedback} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';

const [directory, overlay] = process.argv.slice(2);
assert.ok(directory, 'Expected a WT V3 installation directory');
const stage = await readInstalledBundle(directory);
const records = new Map(stage.content.map(r => [r.namespace + '/' + r.key, r]));
const read = (ns, key) => decodeEntry(records.get(ns + '/' + key));
const reader = {record: async (_, ns, key) => ({value: read(ns, key)})};
const context = {playerId:'player:adventure', playerSessionToken:'fox', sceneEpoch:1, contextRevision:0};
const id = '5100004';
const frames = [[34,90],[33,81],[34,89],[25,97],[35,99],[35,108],[35,113]];
const initial = {playerEffects:[], applicationSequence:0};

let row;
if (overlay) {
  const {prepareVisualSlots} = await import('../../../../projects/world-travel/scripts/test-hub/mob-visual-slots.mjs');
  row = (await prepareVisualSlots(overlay)).byTemplate.get(id);
  assert.ok(row);
}

async function inspectContent(plan) {
  const template = plan.templates.find(t => t.templateId === id);
  const [binding] = template.skillBindings;
  assert.equal(template.skillBindings.length, 1);
  const {family, skillId, level, probabilityPercent, cooldownMs, durationMs, releaseAgeMs, bodyExitAgeMs} = binding;
  assert.deepEqual([family, skillId, level, probabilityPercent, cooldownMs, durationMs, releaseAgeMs, bodyExitAgeMs],
    ['curse', 124, 4, 30, 50000, 15000, 20, 1020]);
  assert.deepEqual(template.actions.skill1.frames.map(f => f.durationMs), [170,120,120,120,120,120,120,120]);
  assert.deepEqual(binding.sourceFields.lt, [-300,-120]);
  assert.deepEqual(binding.sourceFields.rb, [300,120]);
  const {affected} = binding.clips;
  assert.equal(binding.clips.effect, undefined);
  assert.equal(affected.repeat, 1);
  assert.equal(affected.pos, undefined);
  assert.equal(affected.frames.length, frames.length);
  for (const [i, frame] of affected.frames.entries()) {
    const {resource} = frame;
    assert.equal(frame.source, 'Skill.wz/MobSkill.img/124/level/4/affected/' + i);
    assert.equal(resource.key, '124/1/affected/' + i);
    assert.deepEqual(frame.origin, frames[i]);
    assert.equal(frame.durationMs, 100);
    const bytes = Buffer.from(records.get(resource.namespace + '/' + resource.key).body, 'base64');
    assert.equal(contentVersionOf(bytes), resource.contentVersion);
    // Levels share identical PNGs. Prove equivalence to the independent level-4 extraction.
    if (overlay) assert.deepEqual(bytes, await readFile(join(overlay, 'mob-visual-slots/124/4/affected', i + '.png')));
  }
  return binding;
}

function release(plan, seed, dx = 0, dy = 0, pending = false) {
  const runtime = createMapRuntime(plan, createMapInstanceAllocator(), {combatContext:context, skillSeed:seed});
  const caster = runtime.mobs.find(m => m.templateId === id);
  caster.ai.target = {...context};
  caster.ai.aggroRemainingMs = plan.ordinaryPolicy.aggroLeaseMs;
  const step = (tick, dx, dy, travelPending) => {
    stepMobSimulation(runtime);
    const {worldX, worldY} = mobPosition(plan, caster);
    const point = {worldX:worldX+dx, worldY:worldY+dy};
    const player = {targetId:context.playerId, numberAnchor:null,
      frame:{facing:'left', mainRect:{left:-3,top:-9,right:3,bottom:0}, contactRects:[]},
      motion:{previous:point, current:point, discontinuous:false}};
    return stepMobOrdinaryAttacks(runtime, {context, tick, geometryRevision:0, player,
      ready:true, ordinaryPrepared:true, travelPending}).skillReleases;
  };
  assert.deepEqual(step(0, 0, 0, false), []);
  assert.equal(caster.action, 'skill1');
  assert.equal(caster.skill.cooldownMs, 50000);
  assert.equal(caster.skill.cast.ageMs, 0);
  const releases = step(1, dx, dy, pending);
  assert.equal(caster.skill.cast.ageMs, 20);
  assert.deepEqual(step(2, 0, 0, false), []); // no catch-up release
  return {runtime, releases};
}

function checkTimeline(plan, binding) {
  const {runtime, releases} = release(plan, 5);
  assert.equal(releases.length, 1);
  assert.equal(releases[0].binding, binding);
  const accepted = advanceControls(initial, releases, runtime);
  assert.equal(accepted.playerEffects.length, 1);
  assert.equal(runtime.skillRandom.cursor, 1);
  let prior = accepted;
  for (let t = 0; t < 15000; t += 20) {
    const [slot] = prior.playerEffects;
    assert.equal(slot.family, 'curse');
    assert.equal(slot.elapsedMs, t);
    assert.equal(slot.remainingMs, 15000-t);
    assert.equal(slot.affected, binding.clips.affected);
    const player = {worldX:130+t/20, worldY:260};
    const {node} = projectControlFeedback(slot, context, 'body', {}, {}, player);
    const index = Math.floor(t / 100) % 7;
    assert.equal(node.attrs['frame-index'], String(index));
    assert.deepEqual(node.data.clip.frames[index].origin, frames[index]);
    assert.equal(Number(node.attrs['world-x']), player.worldX);
    assert.equal(Number(node.attrs['world-y']), player.worldY);
    prior = advanceControls(prior, t === 0 ? releases : [], runtime);
  }
  assert.equal(prior.applicationSequence, 1);
  assert.equal(runtime.skillRandom.cursor, 1);
  assert.deepEqual(prior.playerEffects, []);
  const miss = release(plan, 0);
  assert.equal(miss.releases.length, 1);
  assert.deepEqual(advanceControls(initial, miss.releases, miss.runtime).playerEffects, []);
  assert.equal(miss.runtime.skillRandom.cursor, 1);
  return accepted;
}

async function checkTransition(from, to, controls) {
  const session = createMapSession(MAP_SESSION_DEFAULT_CONFIG);
  const entry = session.prepare(from, applySceneEpochToRenderRoot(from.root, 1), from.fieldState.player, 1, 0,
    undefined, context, {plan:from.mobPlan, generation:1, seed:5});
  session.publish(entry, () => {});
  const {runtime} = session.active;
  const contentPlan = await loadPlayerAttackContentPlan(reader, undefined, runtime.plan.ordinaryPolicy.playerAttackContentFormat, runtime.plan);
  const owner = createMapCombatRuntime(session, runtime, {contentPlan, controls:{
    applicationSequence:controls.applicationSequence, arrivalEffects:controls.playerEffects}});
  const same = owner.prepareTransition({kind:'teleport'});
  owner.publishTransition(same, () => {});
  assert.deepEqual(owner.playerEffects, controls.playerEffects);
  const ticket = owner.prepareTransition({kind:'scene', context:nextCombatContext(owner.context, 2)});
  const next = session.prepare(to, applySceneEpochToRenderRoot(to.root, 2), to.fieldState.player, 2, 100,
    ticket.runtime, ticket.context, {plan:to.mobPlan, generation:2, seed:5});
  assert.throws(() => owner.publishTransition(ticket, () => { throw Error('rejected'); }), /rejected/);
  assert.deepEqual(owner.playerEffects, controls.playerEffects);
  owner.publishTransition(ticket, () => session.publish(next, () => {}));
  assert.deepEqual(owner.playerEffects, []);
  session.close(100);
}

const fields = [];
let active;
for (const mapId of ['222010201','222010300','222010310']) {
  const raw = read('struct.AdventureFieldPlan', 'map' + mapId);
  const field = await prepareAdventureField(row ? {...raw, mobVisualSlots:[row]} : raw, reader);
  fields.push(field);
  const plan = field.mobPlan;
  const binding = await inspectContent(plan);
  const result = checkTimeline(plan, binding);
  active ??= result;
  for (const [dx, dy, expected] of [[302,0,1],[303,0,0],[-302,0,1],[-303,0,0],
    [0,-119,1],[0,-120,0],[0,128,1],[0,129,0]]) {
    assert.equal(release(plan, 5, dx, dy).releases.length, expected, mapId + ' at ' + dx + '/' + dy);
  }
  assert.equal(release(plan, 5, 0, 0, true).releases.length, 0);
  console.log(mapId, '124/4 content, intersection and interrupted release OK');
}
await checkTransition(fields[0], fields[1], active);
console.log('124/4 roll, 750 tick projection, duplicate suppression, expiry, teleport and scene change OK');
