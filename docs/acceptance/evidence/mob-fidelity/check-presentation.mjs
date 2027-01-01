/** Two-map Node probe. No browser, E2E input, audio playback or package build. */
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';
import {contentVersionOf} from '../../../../src/content/identity/hash.mjs';
import {compareWorldOrder} from '../../../../src/content/map/world-order.mjs';
import {prepareMobAdditions} from '../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs';
import {selectAdventureAudio} from '../../../../projects/world-travel/scripts/test-hub/audio-content.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {mapSessionDynamicKeys, createMapSession, MAP_SESSION_DEFAULT_CONFIG} from '../../../../projects/world-travel/systems/adventure-map/map/map-session.mjs';
import {mobPosition, mobActionFrame} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {applySceneEpochToRenderRoot} from '../../../../projects/world-travel/systems/adventure-map/presentation/field/portal-scene-epoch.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {decideMobCombat} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-combat-state.mjs';

const gameRoot = fileURLToPath(new URL('../../../../projects/world-travel/', import.meta.url));
const context = {playerId:'player:adventure', playerSessionToken:'probe', sceneEpoch:1, contextRevision:0};
const warmup = 60, samples = 240, repeats = 3;

function checkSounds(field, content) {
  const requested = selectAdventureAudio([field], 'full', []).mobs;
  const audio = decodeEntry(content.get('struct.AdventureAudioPlan/default'));
  const absent = [], digests = new Set();
  let available = 0;
  for (const [id, actions] of Object.entries(requested)) for (const action of actions) {
    const hash = audio.mobs[id][action];
    if (!hash) { absent.push(id + '/' + action); continue; }
    const ref = audio.resources[hash];
    const data = Buffer.concat((ref.parts ?? [ref]).map(r => {
      const bytes = Buffer.from(content.get(r.namespace + '/' + r.key).body, 'base64');
      assert.equal(contentVersionOf(bytes), r.contentVersion);
      return bytes;
    }));
    assert.equal(contentVersionOf(data), 'sha256:' + hash);
    available++;
    digests.add(hash);
  }
  const noBank = field.mapId === '104040002' ? ['9400614','9400615','9400616','9400655','9400656','9400657'] : [];
  assert.deepEqual(absent.sort(), noBank.flatMap(id => [id + '/Damage', id + '/Die']));
  return {available, unique:digests.size, silent:absent.length};
}

function start(field) {
  const session = createMapSession(MAP_SESSION_DEFAULT_CONFIG);
  const player = field.fieldState.player;
  const seed = {plan:field.mobPlan, generation:1, seed:0};
  const entry = session.prepare(field, applySceneEpochToRenderRoot(field.root, 1), player, 1, 0, undefined, context, seed);
  session.publish(entry, () => {});
  const {runtime} = session.active;
  const moon = runtime.mobs.find(m => m.placementId === '222010000:0');
  if (moon) {
    moon.ai.target = {...context};
    moon.ai.aggroRemainingMs = runtime.plan.ordinaryPolicy.aggroLeaseMs;
  }
  const {worldX, worldY} = mobPosition(runtime.plan, moon ?? runtime.mobs[0]);
  const target = {worldX, worldY, mainRect:{left:-5,top:-20,right:5,bottom:0}, facing:'left'};
  return {
    session, player, runtime,
    step(tick) {
      target.worldX = worldX + (Math.floor(tick / 60) % 2 ? -180 : 180);
      const {intents} = decideMobCombat(runtime, {context, player:target, protectionActive:false});
      stepMobSimulation(runtime, 20, {combatIntents:intents});
      session.project(player);
    },
  };
}

function checkOrder({session, player, runtime}) {
  const state = session.active;
  const units = new Map(state.staticUnits.map(u => [u.key, [u.firstOrderKey, u.lastOrderKey]]));
  for (const {key, orderKey} of mapSessionDynamicKeys(state, player, [])) units.set(key, [orderKey, orderKey]);
  let prior, rank = 0;
  for (const key of state.ranks.orderedKeys) {
    const [first, last] = units.get(key);
    if (prior) assert.ok(compareWorldOrder(prior, first) < 0);
    const next = Number(state.ranks.ranks[key]);
    assert.ok(next > rank, key);
    rank = next;
    prior = last;
    units.delete(key);
  }
  assert.equal(units.size, 0);
  for (const mob of runtime.mobs) {
    const {hostKey, bodyKey} = state.bindings[mob.instanceId];
    const body = state.attrs.get(bodyKey), host = state.attrs.get(hostKey);
    assert.equal(body.action, mob.action);
    assert.equal(Number(body['frame-index']), mobActionFrame(runtime.plan, mob).frameIndex);
    const {worldX, worldY} = mobPosition(runtime.plan, mob);
    assert.equal(Number(host['world-x']), worldX);
    assert.equal(Number(host['world-y']), worldY);
  }
}

function stats(times) {
  times.sort((a,b) => a-b);
  const pct = n => Number(times[Math.ceil(n * times.length) - 1].toFixed(3));
  return {samples:times.length, p50:pct(.50), p95:pct(.95), p99:pct(.99)};
}

async function probe({content:entries}, mapId) {
  const content = new Map(entries.map(e => [e.namespace + '/' + e.key, e]));
  const raw = decodeEntry(content.get('struct.AdventureFieldPlan/map' + mapId));
  const {apply} = await prepareMobAdditions({gameRoot, victoriaRoot, fields:[raw], content});
  const augmented = apply(raw);
  const reader = {record:async (_, ns, key) => ({value:decodeEntry(content.get(ns + '/' + key))})};
  const plans = await Promise.all([raw,augmented].map(f => prepareAdventureField(f, reader)));
  const times = [[],[]];
  let chaseSteps = 0, rankChecks = 0;
  const jumping = new Set(), traces = [];
  const enabled = new Set(augmented.mobMotion.filter(row=>row.action==='jump').map(row=>row.templateId));
  for (let repeat = 0; repeat < repeats; repeat++) {
    const runs = plans.map(start);
    const launches = [];
    for (let tick = 0; tick < warmup + samples; tick++) {
      for (const i of (tick + repeat) % 2 ? [1,0] : [0,1]) {
        const t = performance.now();
        runs[i].step(tick);
        const ms = performance.now() - t;
        if (tick >= warmup) times[i].push(ms);
      }
      const [base, next] = runs;
      if (next.runtime.mobs[0].action === 'chase') chaseSteps++;
      for (const mob of next.runtime.mobs) if (mob.motion.air?.tick === 1) {
        assert.ok(enabled.has(mob.templateId));
        assert.equal(mob.ai.target,null);
        jumping.add(mob.instanceId);
        launches.push([tick,mob.instanceId,mob.motion.distancePx,mob.motion.direction]);
      }
      if (tick % 27 === 0 || tick === warmup + samples - 1) {
        runs.forEach(checkOrder);
        assert.deepEqual(base.session.active.ranks.orderedKeys, next.session.active.ranks.orderedKeys);
        const unchanged = r => r.mobs.filter(m=>!enabled.has(m.templateId)).map(m=>mobPosition(r.plan,m));
        assert.deepEqual(unchanged(base.runtime),unchanged(next.runtime));
        rankChecks++;
      }
    }
    traces.push(launches);
    for (const run of runs) run.session.close(run.runtime.simulationTimeMs);
  }
  assert.equal(chaseSteps > 0, mapId === '222010000');
  for (const trace of traces.slice(1)) assert.deepEqual(trace,traces[0]);
  assert.equal(jumping.size>0,mapId==='104040002');
  return {mapId, mobs:raw.mobPlan.placements.length, changed:raw !== augmented, rankChecks, chaseSteps,
    jumping:jumping.size, launchesPerRun:traces[0].length,
    sounds:checkSounds(augmented, content), beforeMs:stats(times[0]), afterMs:stats(times[1])};
}

const [stage, candidate, victoriaRoot] = process.argv.slice(2);
console.log({node:process.version, warmup, samples, repeats});
if (stage==='--installed') {
  const {content}=await readInstalledBundle(candidate);
  const entries=new Map(content.map(e=>[e.namespace+'/'+e.key,e]));
  const read=(ns,key)=>decodeEntry(entries.get(ns+'/'+key));
  const reader={record:async (_,ns,key)=>({value:read(ns,key)})};
  for (const [id,count] of [['104040002',106],['103000201',120]]) {
    const field=await prepareAdventureField(read('struct.AdventureFieldPlan','map'+id),reader);
    assert.equal(field.mobPlan.mobPursuit,2);
    const times=[], traces=[];
    let rankChecks=0;
    for (let repeat=0;repeat<repeats;repeat++) {
      const run=start(field);
      const trace=[];
      assert.equal(run.runtime.mobs.length,count);
      for(let tick=0;tick<warmup+samples;tick++) {
        const before=performance.now();
        run.step(tick);
        if (tick>=warmup) times.push(performance.now()-before);
        if (tick%27===0 || tick===warmup+samples-1) {
          checkOrder(run);
          rankChecks++;
          trace.push(run.runtime.mobs.map(m=>[m.action,m.actionElapsedMs,mobPosition(run.runtime.plan,m)]));
        }
      }
      traces.push(trace);
      run.session.close(run.runtime.simulationTimeMs);
    }
    for(const trace of traces.slice(1)) assert.deepEqual(trace,traces[0]);
    console.log(id,{count,rankChecks,...stats(times)});
  }
} else {
  assert.ok(stage && candidate && victoriaRoot, 'Expected WT installation, M11 payload and sample inputs');
  console.log(await probe(await readInstalledBundle(stage), '222010000'));
  console.log(await probe(await readPayload(candidate), '104040002'));
}
