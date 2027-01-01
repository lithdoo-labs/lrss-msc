/** Read-only projection probes. Use the current JS runtime with supplied WT content. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {bundleExecutableSource} from '../../../../projects/world-travel/scripts/pwa/build-installation-bundle.mjs';
import {expandMobFrames} from '../../../../projects/world-travel/scripts/m11/mob-frames.mjs';
import {contentVersionOf} from '../../../../src/content/identity/hash.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {
  createMapInstanceAllocator, createMapRuntime, captureSnapshot, restoreSnapshot, validateMapRuntime,
  mobPosition, mobActionFrame,
} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {decideMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {createMobVisualAllocator} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-visual-identity.mjs';
import {buildMobProjection} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/mob-render-projection.mjs';
import {mobAppearance} from '../../../../projects/world-travel/systems/adventure-map/presentation/appearance-definitions.mjs';
import {victoriaRegions} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/victoria-map-stamps.mjs';

// Isolate pursuit from the acquisition trigger, damage and attack scheduler.
function tracePursuit(plan, combatContext) {
  const state = createMapRuntime(plan, createMapInstanceAllocator(), {combatContext, skillSeed: 0});
  const mob = state.mobs.find(m => m.placementId === '222010000:0');
  assert.equal(mob.templateId, '4230300');
  const start = mobPosition(plan, mob);
  const player = {worldX: start.worldX + 180, worldY: start.worldY, facing: 'left',
    mainRect: {left: -5, top: -20, right: 5, bottom: 0}};
  mob.ai.target = {...combatContext};
  mob.ai.aggroRemainingMs = plan.ordinaryPolicy.aggroLeaseMs;
  for (let tick = 1; tick <= 27; tick++) {
    const {intents} = decideMobCombat(state, {context: combatContext, player, protectionActive: false});
    stepMobSimulation(state, 20, {combatIntents: intents});
    assert.equal(mob.action, adopted ? 'chase' : 'move');
    if ([4, 5, 26, 27].includes(tick)) {
      const {worldX, worldY, supportId} = mobPosition(plan, mob);
      console.log(state.simulationTimeMs, worldX.toFixed(1), worldY, supportId, mob.action, mobActionFrame(plan, mob).frameIndex);
    }
  }
  assert.ok(Math.abs(mobPosition(plan, mob).worldX - start.worldX - 32.4) < 1e-6);
  const snapshot = captureSnapshot(state);
  for (const context of [combatContext, {...combatContext, playerSessionToken: 'other'}]) {
    const restored = restoreSnapshot(plan, snapshot, {combatContext: context});
    assert.equal(restored.kind, 'restored', restored.reason);
    const resumed = restored.runtime.mobs.find(m => m.instanceId === mob.instanceId);
    assert.deepEqual(resumed.ai.target, context === combatContext ? combatContext : null);
  }
}

async function checkFields(path, samples) {
  let source;
  if ((await stat(path)).isDirectory()) {
    source = await readInstalledBundle(path);
    console.log('Installation', source.bundleId);
  } else {
    const bytes = await readFile(path);
    source = await readPayload(path, bytes);
    console.log('Payload SHA-256', createHash('sha256').update(bytes).digest('hex'));
  }
  if (adopted) {
    const wt = fileURLToPath(new URL('../../../../projects/world-travel/',import.meta.url));
    const name = 'subsystems/adventure-map.mjs';
    const code = await bundleExecutableSource(wt,resolve(wt,'systems/adventure-map/subsystem.mjs'),name);
    assert.equal(contentVersionOf(Buffer.from(source.executables.find(e=>e.logicalModule===name).source)),contentVersionOf(Buffer.from(code)));
    source = expandMobFrames(source);
  }
  const records = new Map(source.content.map(e => [e.namespace + '/' + e.key, e]));
  const read = (namespace, key) => decodeEntry(records.get(namespace + '/' + key));
  const reader = {record: async (_, namespace, key) => ({value: read(namespace, key)})};
  if (adopted) {
    const audio = read('struct.AdventureAudioPlan','default');
    const hashes = new Set();
    for (const tid of ['6130202','6130102','6300001','6300002','7130020']) {
      for (const hash of Object.values(audio.mobs[tid])) {
        const ref = audio.resources[hash];
        const entry = records.get(ref.namespace+'/'+ref.key);
        assert.equal(contentVersionOf(Buffer.from(entry.body,'base64')),'sha256:'+hash);
        hashes.add(hash);
      }
    }
    assert.equal(hashes.size,13);
    for (const component of ['ms-mob','ms-field','ms-skill-visual']) {
      const key = component+'/'+component+'.browser.js';
      const js = await readFile(new URL('../../../../src/presentation/components/'+component+'/browser/'+component+'.browser.js',import.meta.url));
      assert.equal(contentVersionOf(Buffer.from(records.get('resource.Presentation/'+key).body,'base64')),contentVersionOf(js));
    }
  }
  for (const [mapId, expected] of Object.entries(samples)) {
    const field = read('struct.AdventureFieldPlan', 'map' + mapId);
    const {mobPlan: plan} = await prepareAdventureField(field, reader);
    assert.equal(plan.mapId, mapId);
    if (adopted) {
      assert.notEqual(plan.compatibilityStamp,field.mobPlan.compatibilityStamp);
      for (const image of plan.preparedImages) {
        const entry = records.get(image.namespace+'/'+image.key);
        assert.ok(entry,'missing '+mapId+' '+image.key);
        assert.equal(contentVersionOf(Buffer.from(entry.body,'base64')),image.contentVersion);
      }
      if (mapId==='222010400') assert.ok(plan.templates.find(t=>t.templateId==='6130202').skillBindings.some(b=>b.skillId===102));
      if (mapId==='230040100') assert.equal(plan.successors['8140555'].length,6);
      if (mapId==='211010000') assert.ok(field.mobGroundAttacks.includes('5130104'));
      if (mapId==='220010000' || mapId==='104040002') assert.ok(plan.mobJump);
      if (mapId==='230010100') assert.equal(field.mobPoison,'125/1');
    }
    for (const id of expected) assert.ok(plan.placements.some(p => p.templateId === id), mapId + '/' + id);
    if (mapId === '100000005') {
      const region = victoriaRegions.find(r => r.maps[mapId]);
      assert.equal(field.mobPlan.compatibilityStamp, region.maps[mapId]);
    }
    if (expected.includes('3000002')) {
      const template = plan.templates.find(t => t.templateId === '3000002');
      if (adopted) assert.deepEqual(template.skillBindings.map(b=>b.skillId),[111,120]);
      const keys = mobAppearance(template).actions.skill1.frames.map(f => f.resource.key);
      const order = mapId === '100000005' ? '010101010' : '012345678';
      assert.deepEqual(keys, [...order].map(n => 'mob/3000001/skill1/' + n));
    }
    const combatContext = {playerId: 'player:adventure', playerSessionToken: 'probe', sceneEpoch: 1, contextRevision: 0};
    const runtime = createMapRuntime(plan, createMapInstanceAllocator(), {combatContext, skillSeed: 0});
    const ids = runtime.mobs.map(m => m.instanceId);
    const scene = createMobVisualAllocator().createScene(1);
    const reservation = scene.prepareBindings(ids);
    scene.commitBindings(reservation);
    const ranks = Object.fromEntries(ids.map((id, i) => [id, i + 1]));
    const project = state => buildMobProjection({
      plan, runtime: state, sceneEpoch: 1, bindings: reservation.bindings, ranks,
    }).nodes;
    assert.equal(project(runtime).length, ids.length);
    for (let i = 0; i < 5; i++) stepMobSimulation(runtime);
    validateMapRuntime(runtime);
    const restored = restoreSnapshot(plan, captureSnapshot(runtime), {combatContext});
    assert.equal(restored.kind, 'restored', restored.reason);
    assert.deepEqual(project(restored.runtime), project(runtime));
    console.log(mapId, ids.length, 'initial projection and 100 ms patrol snapshot OK');
    if (mapId === '222010000') tracePursuit(plan, combatContext);
  }
}

const [base, candidate, mode] = process.argv.slice(2);
const adopted = mode === '--adopted';
assert.ok(!mode || adopted);
assert.ok(base && candidate, 'Expected the WT installation directory and M11 installation directory or payload');
await checkFields(base, {
  '200030000': ['3000002', '4230105', '4230122'], '200060000': ['4130102', '4130104'],
  '200070000': ['3000002'], '222010000': ['4230300', '2130100'], '220010000': ['3000005', '3230305'],
  ...(adopted && {'211010000':['5130104'],'230010100':['4230201'],'222010400':['6130201'],'230040100':['8140555']}),
});
await checkFields(candidate, {'100000005': ['3000002'], ...(adopted && {
  '104040002':['0210100'],'101030001':['2230102'],'200030000':['3000002'],'222010400':['6130201'],
})});
