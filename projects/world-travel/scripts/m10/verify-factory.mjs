import {readProduct} from './read-product.mjs';
/** Exercise the admitted v5 plans, with real simulation ticks and snapshot restoration. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import batches from './maps.json' with { type: 'json' };
import { decodeEntry } from '../test-hub/field-codec.mjs';
import { prepareSkillMap } from '../../systems/adventure-map/combat/mob/mob-skill-content.mjs';
import { stepMobOrdinaryAttacks } from '../../systems/adventure-map/combat/mob/mob-ordinary-attack-runtime.mjs';
import {
  applyMobCombatReaction,
  finishMobSkill,
} from '../../systems/adventure-map/combat/mob/mob-combat-state.mjs';
import { stepMobSimulation } from '../../systems/adventure-map/combat/mob/mob-simulation.mjs';
import { projectCasterEffects } from '../../systems/adventure-map/presentation/combat/mob-skill-feedback.mjs';
import {
  captureSnapshot,
  restoreSnapshot,
  createMapRuntime,
  createMapInstanceAllocator,
  validateMapRuntime,
  mobPosition,
} from '../../systems/adventure-map/map/map-runtime-state.mjs';

const context = {
  playerId: 'player:adventure',
  playerSessionToken: 'factory',
  sceneEpoch: 1,
  contextRevision: 0,
};
const allocator = createMapInstanceAllocator();
const fresh = (plan) => createMapRuntime(plan, allocator, { combatContext: context, skillSeed: 17 });
const knights = (r) => r.mobs.filter((m) => m.templateId === '3230305');

function exercise(plan, index, pending = false, long = false) {
  const runtime = fresh(plan);
  const owner = knights(runtime)[index];
  owner.ai.target = { ...context };
  const releases = [];
  for (let tick = 0; tick <= (long ? 2001 : 1); tick++) {
    owner.ai.aggroRemainingMs = 12000;
    const { worldX, worldY } = mobPosition(plan, owner),
      point = { worldX, worldY };
    const player = {
      targetId: context.playerId,
      frame: { facing: 'left', mainRect: { left: -5, top: -50, right: 5, bottom: 0 }, contactRects: [] },
      motion: { previous: point, current: point, discontinuous: false },
      numberAnchor: null,
    };
    stepMobSimulation(runtime);
    const result = stepMobOrdinaryAttacks(runtime, {
      context,
      tick,
      player,
      geometryRevision: 0,
      ready: true,
      ordinaryPrepared: true,
      travelPending: pending && tick === 1,
    });
    assert.deepEqual(result.skillReleases, []);
    assert.deepEqual(result.candidates, []);
    assert.ok(!owner.skill.immunityMs);
    if (owner.skill.cast?.ageMs === 20) releases.push(runtime.simulationTimeMs);
    if (owner.skill.cast?.ageMs === 900) finishMobSkill(plan, owner);
    if (tick === 1) {
      validateMapRuntime(runtime);
      assert.equal(owner.skill.cooldownMs, 39980);
      assert.equal(owner.skill.selfBuffMs, pending ? undefined : 30000);
      assert.ok(runtime.mobs.every((o) => o === owner || !o.skill.selfBuffMs));
      const effects = projectCasterEffects(runtime);
      assert.equal(effects.length, pending ? 1 : 2);
      assert.ok(effects.every((e) => e.effect.owner.instanceId === owner.instanceId));
    }
    if (long && [40, 1500, 1501, 1999, 2001].includes(tick)) {
      const visible = tick <= 1500 || tick === 2001;
      const icons = projectCasterEffects(runtime).filter((e) => e.node.key.startsWith('m10:selfBuff:'));
      assert.equal(icons.length, visible ? 1 : 0);
      assert.equal(owner.skill.selfBuffMs, tick === 2001 ? 30000 : Math.max(0, 30020 - tick * 20));
    }
    if (long && tick === 50) {
      const saved = captureSnapshot(runtime);
      const restored = restoreSnapshot(plan, saved, { combatContext: context }).runtime;
      const back = knights(restored)[index];
      assert.equal(back.skill.selfBuffMs, 29020);
      assert.equal(projectCasterEffects(restored).length, 1);
      const invalid = structuredClone(saved);
      knights(invalid)[index].skill.selfBuffMs += 20;
      assert.equal(restoreSnapshot(plan, invalid, { combatContext: context }).kind, 'invalid-snapshot');
      applyMobCombatReaction(
        plan,
        back,
        {
          eventId: 'retire',
          targetInstanceId: back.instanceId,
          action: 'die1',
          restart: true,
          direction: 1,
          recoil: 'clear',
          terminal: true,
          clearTargetEffects: true,
        },
        3,
        context,
      );
      assert.deepEqual(projectCasterEffects(restored), []);
      validateMapRuntime(restored);
    }
  }
  if (long) assert.deepEqual(releases, [40, 40040]);
}

export async function verifyFactory(maps) {
  let count = 0,
    casters = 0,
    peakBytes = 0,
    peakImages = 0;
  const templates = new Set();
  for (const id of batches[3]) {
    const plan = await prepareSkillMap(maps.get(id));
    const runtime = fresh(plan);
    validateMapRuntime(runtime);
    count += runtime.mobs.length;
    peakBytes = Math.max(
      peakBytes,
      plan.preparedImages.reduce((n, i) => n + 4 * i.width * i.height, 0),
    );
    peakImages = Math.max(peakImages, plan.preparedImages.length);
    for (const t of plan.templates) {
      templates.add(t.templateId);
      if (t.templateId !== '3230305') assert.deepEqual(t.skillBindings, []);
      else {
        assert.equal(t.skillBindings.length, 1);
        const [b] = t.skillBindings;
        assert.deepEqual(
          [b.action, b.family, b.skillId, b.level, b.sourceFields.x, b.sourceFields.time, b.cooldownMs],
          ['skill1', 'selfBuff', 100, 1, 115, 30, 40000],
        );
      }
    }
    for (const [i] of knights(runtime).entries()) {
      if (!casters) exercise(plan, i, true);
      exercise(plan, i, false, casters === 0);
      casters++;
    }
  }
  assert.deepEqual([maps.size, count, templates.size], [25, 721, 7]);
  assert.equal(casters, 41);
  console.log({ maps: maps.size, count, casters, peakImages, peakBytes });
}

export async function verifyInstalledFactory(payload, sourceFile) {
  const fields = new Map(
    payload.content
      .filter((e) => e.namespace === 'struct.AdventureFieldPlan' && batches[3].includes(e.key.slice(3)))
      .map((e) => [e.key.slice(3), decodeEntry(e)]),
  );
  const connected = payload.content.some(e=>e.namespace==='struct.AdventureFieldPlan' && e.key==='map220040200');
  const tunnel = fields.get('220030200').portalLogicalIndex.entries.find((p) => p.name === 'under00');
  assert.ok(tunnel && tunnel.enabled===connected && String(tunnel.targetMap) === '220040200');
  let count = 0,
    npcs = 0;
  const machines = new Map();
  for (const [id, field] of fields) {
    npcs += field.npcPlan.placements.length;
    for (const p of field.portalLogicalIndex.entries) {
      assert.ok(!p.enabled || !String(p.targetMap).startsWith('922'));
    }
    for (const node of field.root.children.filter((n) => n.tag === 'ms-reactor')) {
      const { placementId, provenance, frameIndex, frames } = node.data;
      assert.equal(placementId, 'reactor:' + id + ':' + provenance.sourceOrder);
      assert.ok(!machines.has(placementId));
      assert.equal(frameIndex, 0);
      assert.equal(frames.length, 1);
      assert.equal(frames[0].image.resource.key, 'reactor.2202002.0.0');
      machines.set(placementId, node);
      count++;
    }
  }
  assert.deepEqual([npcs, count], [6, 43]);
  if (sourceFile) {
    const { reactors } = JSON.parse(await readFile(sourceFile));
    const linked = [];
    for (const records of Object.values(reactors))
      for (const record of records) {
        const [p] = record.placements;
        const key = 'reactor:' + p.mapId + ':' + p.index;
        assert.equal(p.id, record.templateId);
        if (p.id === '2200001') linked.push(key);
        else assert.equal(p.id, '2202002');
        const node = machines.get(key);
        assert.deepEqual([+node.attrs['world-x'], +node.attrs['world-y']], [p.x, p.y]);
        assert.deepEqual(record.states, [{ frame: 0, transitions: [] }]);
        machines.delete(key);
      }
    assert.equal(machines.size, 0);
    assert.deepEqual(linked.sort(), ['reactor:220030200:0', 'reactor:220030300:0', 'reactor:220030400:1']);
  }
  await verifyFactory(new Map([...fields].map(([id, f]) => [id, f.mobPlan])));
}

if (process.argv[1]?.endsWith('verify-factory.mjs')) {
  await verifyInstalledFactory(await readProduct(process.argv[2]), process.argv[3]);
}
