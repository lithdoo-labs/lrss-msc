/** Inspect the nine deferred WT source slots against targeted maps, without building or playing them. */
import assert from 'node:assert/strict';
import {stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {prepareMobAdditions} from '../../../../projects/world-travel/scripts/test-hub/mob-additions.mjs';
import {stepMobOrdinaryAttacks} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {readInstalledBundle} from '../../../../tools/pwa/offline-release.mjs';
import {readPayload} from '../../../../tools/pwa/payload-records.mjs';
import {decodeEntry} from '../../../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {prepareAdventureField} from '../../../../projects/world-travel/systems/adventure-map/map/prepare-field-content.mjs';
import {createMapRuntime, createMapInstanceAllocator, captureSnapshot, restoreSnapshot, mobPosition, validateMapRuntime} from '../../../../projects/world-travel/systems/adventure-map/map/map-runtime-state.mjs';
import {advanceControls} from '../../../../projects/world-travel/systems/adventure-map/combat/map-combat-phases.mjs';
import {createSkillRandom} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-skill-random.mjs';
import {stepMobSimulation} from '../../../../projects/world-travel/systems/adventure-map/combat/mob/mob-simulation.mjs';
import {projectCasterEffects} from '../../../../projects/world-travel/systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';

const expected = [
  ['3000001', 0, 110, 1, ['200020000', '200040000', '200050000', '200080000']],
  ['3000002', 0, 111, 1, ['200030000', '200070000']],
  ['4230106', 0, 103, 1, ['200020000', '200030000', '200040000', '200050000', '200060000', '200070000', '200080000']],
  ['5100004', 0, 124, 4, ['222010201', '222010300', '222010310']],
  ['5120000', 0, 101, 2, ['200070000', '200080000']],
  ['6300000', 0, 100, 1, ['211040100', '211040101', '211040200']],
  ['6300000', 1, 102, 1, ['211040100', '211040101', '211040200']],
  ['8150100', 0, 101, 2, ['230040400']],
  ['9410051', 0, 101, 2, ['230030200']],
];

function checkControl(plan, templateId, family) {
  const binding = plan.templates.find(t => t.templateId === templateId).skillBindings.find(b => b.family === family);
  const draft = {plan, instanceGeneration: 1, skillRandom: createSkillRandom(1)};
  const old = {remainingMs: 40, elapsedMs: binding.durationMs - 40, applicationSequence: 1};
  const prior = {applicationSequence: 1, playerEffects: [], [family]: old};
  const release = {templateId, instanceId: 'source', serial: 2, binding};
  const before = advanceControls(prior, [release], draft);
  assert.equal(before[family].remainingMs, 20);
  assert.equal(draft.skillRandom.cursor, 0);
  const next = advanceControls(before, [release, {...release, serial: 3}], draft);
  assert.equal(next[family].sourceFact.serial, 2);
  assert.equal(next[family].remainingMs, binding.durationMs);
  assert.equal(next.applicationSequence, 2);
  assert.equal(draft.skillRandom.cursor, 1);
}

// Seed just the last immunity tick. This isolates persisted state and icon
// selection from AI scheduling and the preceding cast.
function checkImmunity(plan, index, family) {
  const combatContext = {playerId: 'player:adventure', playerSessionToken: 'status', sceneEpoch: 1, contextRevision: 0};
  const runtime = createMapRuntime(plan, createMapInstanceAllocator(), {combatContext, skillSeed: 1});
  const source = runtime.mobs.find(m => m.templateId === '8140600');
  const binding = plan.templates.find(t => t.templateId === '8140600').skillBindings[index];
  const remaining = binding.cooldownMs - binding.releaseAgeMs - binding.sourceFields.time * 1000 + 20;
  Object.assign(source.skill, {immunityIndex: index, immunityMs: 20, immunitySerial: 1, nextSerial: 2,
    cursor:1-index, cooldownMs:index===0 ? remaining : 0, extraCooldowns:[index===1 ? remaining : 0]});
  const restored = restoreSnapshot(plan, captureSnapshot(runtime), {combatContext});
  assert.equal(restored.kind, 'restored', restored.reason);
  const icons = () => projectCasterEffects(restored.runtime).filter(e => e.effect.owner?.instanceId === source.instanceId);
  const badge = icons();
  assert.equal(badge.length, 1);
  assert.ok(badge[0].node.key.startsWith('m86:' + family + ':'));
  stepMobSimulation(restored.runtime);
  assert.deepEqual(icons(), []);
}

function butterfly(plan) {
  const context={playerId:'player:adventure',playerSessionToken:'buff',sceneEpoch:1,contextRevision:0};
  const runtime=createMapRuntime(plan,createMapInstanceAllocator(),{combatContext:context,skillSeed:0});
  const caster=runtime.mobs.find(m=>m.templateId==='3000002');
  caster.ai.target={...context};
  caster.ai.aggroRemainingMs=12000;
  const {worldX,worldY}=mobPosition(plan,caster), current={worldX,worldY};
  const player={targetId:context.playerId,numberAnchor:null,
    frame:{facing:'left',mainRect:{left:-1,top:-5,right:1,bottom:0},contactRects:[]},
    motion:{previous:current,current,discontinuous:false}};
  const tick = r => {
    stepMobSimulation(r);
    stepMobOrdinaryAttacks(r,{context,tick:r.simulationTimeMs/20,geometryRevision:0,
      player,ready:true,ordinaryPrepared:true,travelPending:false});
  };
  const status = r => projectCasterEffects(r).filter(e=>e.effect.effectClass==='status');
  tick(runtime);
  assert.equal(caster.action,'skill1');
  assert.equal(caster.skill.cast.bindingIndex,0);
  assert.equal(status(runtime).length,0);
  tick(runtime);
  validateMapRuntime(runtime);
  const [buff]=caster.skill.buffs;
  const targets=runtime.mobs.filter(m=>{
    const p=mobPosition(plan,m);
    return m.action!=='regen' && Math.abs(p.worldX-worldX)<=300 && Math.abs(p.worldY-worldY)<=200;
  }).map(m=>m.instanceId);
  assert.ok(targets.length>1 && targets.length<runtime.mobs.length);
  assert.deepEqual([...buff.targets].sort(),targets.sort());
  assert.equal(buff.remainingMs,30000);
  assert.equal(caster.skill.cooldownMs,9980);
  assert.deepEqual(caster.skill.extraCooldowns,[0]);
  assert.equal(status(runtime).length,targets.length*2);
  const saved = captureSnapshot(runtime);
  const {runtime:returned} = restoreSnapshot(plan,saved,{combatContext:context});
  assert.equal(status(returned).length,0);
  const same = returned.mobs.find(m=>m.instanceId===caster.instanceId);
  assert.equal(same.skill.cursor,1);
  same.ai.cooldownRemainingMs=0;
  tick(returned);
  assert.equal(same.skill.cast.bindingIndex,1);
  for(let i=0;i<40;i++) stepMobSimulation(runtime);
  assert.equal(status(runtime).length,targets.length);
  caster.skill.buffs[0].remainingMs=20;
  stepMobSimulation(runtime);
  assert.equal(status(runtime).length,0);
}

async function inspect(path, candidate, heliosRoot) {
  const installed = heliosRoot === '--adopted' || heliosRoot === '--slots';
  const source = (await stat(path)).isDirectory() ? await readInstalledBundle(path) : await readPayload(path);
  const records = new Map(source.content.map(e => [e.namespace + '/' + e.key, e]));
  const read = (ns, key) => decodeEntry(records.get(ns + '/' + key));
  const reader = {record: async (_, ns, key) => ({value: read(ns, key)})};
  const catalog = read('struct.AdventureMobSkillPlan', 'm86.mob-skill.v2');
  const disabled = catalog.activeReferences.filter(row => row.status === 'DISABLE');
  assert.equal(disabled.length, expected.length);
  const plans = new Map();
  async function bindings(mapId, templateId) {
    if (!plans.has(mapId)) {
      const field = read('struct.AdventureFieldPlan', 'map' + mapId);
      const {mobPlan} = await prepareAdventureField(field, reader);
      plans.set(mapId, mobPlan);
    }
    return plans.get(mapId).templates.find(t => t.templateId === templateId).skillBindings;
  }
  let unbound = 0;
  for (const [templateId, slot, skillId, level, maps] of expected) {
    const ref = disabled.find(r => r.templateId === templateId && Number(r.sourceIndex) === slot);
    assert.deepEqual([ref.skillId, ref.level, ref.action, ref.sourceEffectAfter], [skillId, level, 'skill1', 0]);
    const def = catalog.definitions.find(r => r.skillId === skillId && r.level === level);
    assert.equal(def.reason, skillId === 124 ? 'NO_EXPERIENCE_SYSTEM' : 'NO_STAT_FORMULA');
    for (const mapId of maps) {
      const active = await bindings(mapId, templateId);
      const current = active.find(b => Number(b.sourceIndex) === slot);
      if (heliosRoot === '--slots') {
        assert.deepEqual([current?.skillId,current?.level,current?.action], [skillId,level,'skill1'],
          mapId + '/' + templateId + '/' + slot);
        continue;
      }
      if (templateId==='3000002' && active.some(b=>b.skillId===111)) continue;
      assert.ok(!active.some(b => Number(b.sourceIndex) === slot), mapId + '/' + templateId + '/' + slot);
      unbound++;
    }
    if (!candidate) console.log(templateId, slot, skillId + '/' + level, maps.length, def.reason, JSON.stringify(def.sourceFields));
  }
  if (installed) assert.equal(unbound, heliosRoot === '--slots' ? 0 : 24);
  console.log(plans.size, 'base maps,', unbound, 'unbound (map, template, slot) entries');
  if (heliosRoot) {
    const fields=['200030000','200070000'].map(id=>read('struct.AdventureFieldPlan','map'+id));
    const gameRoot=fileURLToPath(new URL('../../../../projects/world-travel', import.meta.url));
    const patch=installed ? null : await prepareMobAdditions({gameRoot,heliosRoot,victoriaRoot:heliosRoot,fields,content:records});
    for(const field of fields) {
      if (installed) assert.ok(field.mobAreaBuff, 'missing packaged area buff on '+field.mapId);
      const extended=field.mobAreaBuff ? field : patch.apply(field);
      const {mobPlan:plan}=await prepareAdventureField(extended,reader);
      const active=plan.templates.find(t=>t.templateId==='3000002').skillBindings;
      assert.deepEqual(active.map(b=>[Number(b.sourceIndex),b.skillId,b.level,b.family]),
        [[0,111,1,'areaBuff'],[1,120,1,'seal']]);
      if(candidate) {
        const [original]=await bindings('100000005','3000002');
        for(const kind of ['effect','mob','mob0']) assert.deepEqual(active[0].clips[kind],original.clips[kind]);
      }
      butterfly(plan);
      const tampered=structuredClone(extended);
      tampered.mobAreaBuff.sourceFields.time++;
      await assert.rejects(prepareAdventureField(tampered,reader),/unreviewed butterfly buff/);
      console.log(field.mapId,'111/1 area visuals, seal rotation, expiry and departure OK');
    }
  }
  if (candidate) {
    const active = await bindings('100000005', '3000002');
    assert.deepEqual(active.map(b => [Number(b.sourceIndex), b.skillId, b.level, b.family]),
      [[0, 111, 1, 'areaBuff'], [1, 120, 1, 'seal']]);
    console.log('100000005: 3000002 has both areaBuff and seal');
  } else {
    checkControl(plans.get('200020000'), '3000001', 'stun');
    checkControl(plans.get('200030000'), '3000002', 'seal');
    const {mobPlan} = await prepareAdventureField(read('struct.AdventureFieldPlan', 'map230040000'), reader);
    checkImmunity(mobPlan, 0, 'physical');
    checkImmunity(mobPlan, 1, 'magic');
    console.log('stun / seal replacement and both immunity icons at 20 ms / expiry OK');
  }
}

const [base, candidate, heliosRoot] = process.argv.slice(2);
assert.ok(base && candidate, 'Expected WT base and M11 installation or payload paths');
await inspect(base, false,heliosRoot);
await inspect(candidate, true,heliosRoot);
