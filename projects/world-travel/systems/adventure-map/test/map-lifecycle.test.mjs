import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { createMapSession } from '../map/map-session.mjs';
import { prepareSkillMap } from '../combat/mob/mob-skill-content.mjs';
import { stepMobSimulation } from '../combat/mob/mob-simulation.mjs';
import { prepareNpcSession } from '../npc/npc-map-session.mjs';
import { createNpcVisualAllocator } from '../npc/npc-visual-identity.mjs';
import { captureNpcSnapshot } from '../npc/npc-runtime-state.mjs';
import { captureSnapshot, restoreSnapshot } from '../map/map-runtime-state.mjs';
import { applySceneEpochToRenderRoot } from '../presentation/field/portal-scene-epoch.mjs';
import { loadBaselineMapRuntime, baselineCommit, root } from '../../../../../tests/helpers/baseline-map-runtime.mjs';

const plain = value => JSON.parse(JSON.stringify(value));
const current = { createMapSession, prepareSkillMap, stepMobSimulation, captureSnapshot, restoreSnapshot, prepareNpcSession, createNpcVisualAllocator, captureNpcSnapshot };
const outputDirectory = resolve(root, '.work/lrss-map-lifecycle');

// Compare the actual painted order. Sparse ranks leave gaps for future inserts,
// but every published rank must still agree with its owner's rank plan.
function comparableRanks(state, result) {
  if (!state.ranks) return {state, result};
  const {orderedKeys, ranks, signature, capacity} = state.ranks;
  const inputs = JSON.parse(signature.replace(/^s:/, ''));
  assert.ok(capacity >= inputs.dynamics.length && capacity >= 4 && Number.isInteger(Math.log2(capacity)));
  assert.deepEqual(Object.keys(ranks).sort(), [...orderedKeys].sort());
  let previous = 0;
  for (const key of orderedKeys) {
    const value = Number(ranks[key]);
    assert.ok(Number.isSafeInteger(value) && value > previous, 'invalid or inverted rank for ' + key);
    previous = value;
  }
  const attrsFor = (key, attrs) => {
    if (!Object.hasOwn(ranks, key)) return attrs;
    assert.equal(attrs['stack-rank'], ranks[key], key);
    const {'stack-rank': rank, ...rest} = attrs;
    return rest;
  };
  const attrs = state.attrs.map(([key, value]) => [key, attrsFor(key, value)]);
  if (result?.root) {
    const children = result.root.children.map(n => ({...n, attrs:attrsFor(n.key, n.attrs)}));
    assert.deepEqual(children.filter(n => Object.hasOwn(ranks,n.key)).map(n => n.key).sort(), [...orderedKeys].sort());
    result = {...result, root:{...result.root, children}};
  }
  return {state:{...state, attrs, ranks:{inputs, orderedKeys}}, result};
}

test('fixed baseline lifecycle differential: original M8.7 maps, pending sidecars, cache return and incompatibility', async () => {
  const bytes = await readFile(resolve(root, 'tests/fixtures/original-runtime-records.json.gz'));
  const manifest = JSON.parse(await readFile(resolve(root, 'tests/fixtures/original-runtime-records.manifest.json')));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.snapshotSha256);
  const archive = JSON.parse(gunzipSync(bytes)).m87;
  const reference = await loadBaselineMapRuntime({ outputDirectory,
    extraModules: ['mob-skill-content', 'mob-simulation', 'map-runtime-state', 'npc-map-session', 'npc-visual-identity', 'npc-runtime-state'] });
  const worlds = await Promise.all([reference, current].map(async implementation => {
    const plans = await Promise.all(['bootstrap', 'map200000000', 'map230000000'].map(async key => {
      const entry = archive.entries.find(e => e.namespace === 'struct.AdventureFieldPlan' && e.key === key);
      const plan = JSON.parse(Buffer.from(entry.body, 'base64'));
      plan.mobPlan = await implementation.prepareSkillMap(plan.mobPlan);
      return plan;
    }));
    return { implementation, plans, session: implementation.createMapSession({ maxInactiveMaps: 2, inactiveTtlMs: 1000 }) };
  }));
  const rows = [], digest = createHash('sha256');
  const state = w => plain({ diagnostics: w.session.diagnostics(), runtime: w.session.active?.runtime,
    npc: w.session.active?.npc && { state: w.session.active.npc.state, bindings: w.session.active.npc.bindings,
      sequence: w.session.active.npc.sequence, contextRevision: w.session.active.npc.contextRevision },
    bindings: w.session.active?.bindings, ranks: w.session.active?.ranks, attrs: [...(w.session.active?.attrs ?? [])] });
  function compare(label, results) {
    const a = state(worlds[0]), b = state(worlds[1]);
    const expected = comparableRanks(a, results && plain(results[0]));
    const actual = comparableRanks(b, results && plain(results[1]));
    assert.deepEqual(actual, expected, label);
    digest.update(JSON.stringify(a)); rows.push(label);
  }
  async function prepare(w, plan, now) {
    const sceneEpoch = w.session.nextEpoch();
    const seed = { ...await w.session.prepareSkillSeed(plan.mobPlan), seed: 12345 };
    return w.session.prepare(plan, applySceneEpochToRenderRoot(plan.root, sceneEpoch), plan.fieldState.player, sceneEpoch, now,
      undefined, { playerId: 'player:adventure', playerSessionToken: 'lifecycle-differential', sceneEpoch, contextRevision: 0 }, seed);
  }
  async function arrive(index, now, edit = plan => plan) {
    const results = [];
    for (const w of worlds) {
      const c = await prepare(w, edit(w.plans[index]), now);
      w.session.publish(c, () => {}); results.push({ cacheResult: c.cacheResult, root: c.renderRoot });
    }
    return results;
  }
  // Exercise the real presentation session separately, leaving both historical
  // lifecycle traces untouched by the extra commits and animation tick.
  const probe = { ...worlds[1], session: createMapSession({ maxInactiveMaps: 2, inactiveTtlMs: 1000 }) };
  const plan = probe.plans[0], player = plan.fieldState.player;
  const session = probe.session;
  try {
    session.publish(await prepare(probe, plan, 0), () => {});
    const initial = session.active.ranks;
    assert.equal(initial.capacity, 256);
    const index = initial.orderedKeys.indexOf('player:adventure');
    assert.ok(index >= 0);
    const rankWrites = render => render.nodes.filter(n => n.attrs?.set?.['stack-rank'] !== undefined);
    const effect = {key:'probe:effect', orderSerial:1, componentIndex:1, relation:'after'};
    const attached = session.prepareRender(player, [effect]);
    const ranks = attached.ranks;
    assert.equal(ranks.capacity, initial.capacity);
    assert.equal(ranks.orderedKeys[index+1], effect.key);
    assert.ok(Number(ranks.ranks[effect.key]) > Number(initial.ranks['player:adventure'])+1);
    for (const key of initial.orderedKeys) assert.equal(ranks.ranks[key], initial.ranks[key], key);
    assert.deepEqual(rankWrites(attached), [{key:effect.key,attrs:{set:{'stack-rank':ranks.ranks[effect.key]}}}]);
    assert.equal(session.active.ranks, initial);
    attached.commit();
    session.tick();
    const animated = session.prepareRender(player, [effect]);
    assert.equal(animated.ranks, ranks);
    assert.deepEqual(rankWrites(animated), []);
    animated.commit();
    const removed = session.prepareRender(player);
    assert.deepEqual(removed.ranks, initial);
    assert.deepEqual(rankWrites(removed), []);
    removed.commit();
    assert.equal(session.active.ranks, removed.ranks);
  } finally { session.close(20); }

  compare('initial', await arrive(0, 0));
  for (const w of worlds) for (let i = 0; i < 13; i++) w.session.tick();
  compare('NPC and logical clocks advance');
  for (const w of worlds) {
    const npc = w.session.active.npc;
    const batch = { mapId: npc.plan.mapId, expectedPlanStamp: npc.plan.compatibilityStamp,
      expectedContextRevision: npc.contextRevision, revision: 1,
      changes: [{ placementId: npc.plan.demo.placementId, markerCandidates: ['ready'] }] };
    assert.equal(w.session.replaceNpcDisplayBatch(batch).kind, 'pending');
    const before = state(w), business = w.session.prepareBusiness(draft => w.implementation.stepMobSimulation(draft));
    business.prepareRender(w.plans[0].fieldState.player, [], []);
    assert.throws(() => business.publish(() => { throw Error('reject NPC tick'); }), /reject NPC tick/);
    assert.deepEqual(state(w), before);
    const target = await prepare(w, w.plans[1], 100);
    assert.throws(() => w.session.publish(target, () => { throw Error('reject target'); }), /reject target/);
    assert.deepEqual(state(w), before); assert.equal(w.session.diagnostics().npc.pending, true);
    assert.throws(() => w.session.publish(target, () => assert.fail('replayed target')), /stale/);
  }
  compare('rejected tick and target retain source and pending batch');
  for (const w of worlds) w.session.tick();
  compare('source consumes retained batch once');
  for (const w of worlds) {
    const before=state(w);
    await assert.rejects(()=>prepare(w,w.plans[0],120),/foreign live projection scene/);
    assert.deepEqual(state(w),before);
  }
  compare('same-map scene replacement without context rebind remains rejected');
  const saved = worlds.map(w => ({ snapshot: w.implementation.captureSnapshot(w.session.active.runtime), npc: w.session.active.npc.state }));
  compare('depart with latest source sidecar', await arrive(1, 200));
  for (const w of worlds) for (let i = 0; i < 9; i++) w.session.tick();
  compare('inactive source does not advance');
  compare('restore logical snapshot and independent sidecar', await arrive(0, 300));
  worlds.forEach((w, i) => {
    assert.deepEqual(w.implementation.captureSnapshot(w.session.active.runtime), saved[i].snapshot);
    assert.deepEqual(w.session.active.npc.state, saved[i].npc);
  });
  compare('leave before sidecar mismatch', await arrive(1, 400));
  // Corrupt a copied sidecar only; the logical snapshot and all definitions stay original.
  const probes=worlds.map((w,i)=>{
    const plan=w.plans[0],api=w.implementation;
    const npcSnapshot=structuredClone(api.captureNpcSnapshot(plan.npcPlan,saved[i].npc));
    npcSnapshot.planStamp='sha256:'+'a'.repeat(64);
    const logical=api.restoreSnapshot(plan.mobPlan,saved[i].snapshot,{combatContext:{playerId:'player:adventure',
      playerSessionToken:'lifecycle-differential',sceneEpoch:99,contextRevision:0}});
    const npc=api.prepareNpcSession(plan.npcPlan,api.createNpcVisualAllocator().createScene(99),null,{npcSidecar:{snapshot:npcSnapshot}},null);
    assert.equal(logical.kind,'restored');assert.notEqual(npc.cacheResult,'restored');assert.equal(npc.state.displayRevision,0);
    assert.deepEqual(api.captureSnapshot(logical.runtime),saved[i].snapshot);
    return {logical:api.captureSnapshot(logical.runtime),npc:npc.state,cacheResult:npc.cacheResult};
  });
  compare('invalid sidecar restores independently of valid logical snapshot',probes);
  compare('return after independent sidecar probe',await arrive(0,500));
  compare('depart before TTL boundary', await arrive(2, 600));
  const expired = await arrive(0, 1600);
  worlds.forEach((w, i) => { assert.equal(expired[i].cacheResult, 'expired'); assert.equal(w.session.active.runtime.simulationTimeMs, 0); });
  compare('exact TTL boundary creates a new map', expired);
  for (const w of worlds) {
    const candidate = await prepare(w, w.plans[1], 1700), source = w.session.active;
    w.session.cleanup(2000);
    assert.throws(() => w.session.publish(candidate, () => assert.fail('stale cleanup')), /stale/);
    assert.equal(w.session.active, source);
    const pending = await prepare(w, w.plans[2], 2100); w.session.close(2200);
    assert.throws(() => w.session.publish(pending, () => assert.fail('closed session')), /stale/);
  }
  compare('cleanup and close invalidate pending targets');
  await writeFile(resolve(outputDirectory, 'lifecycle-comparison.json'), JSON.stringify({ status: 'passed', baselineCommit,
    maps: worlds[0].plans.map(p => p.mapId), comparisons: rows, traceSha256: digest.digest('hex'),
    scope: 'Original M8.7 definitions and deterministic seed, copied-sidecar incompatibility, state and RenderNode equality by verified paint order.' }, null, 2) + '\n');
});
