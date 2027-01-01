import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSuccessors, summonRoom, validateSuccessors, withMobSuccessors} from '../combat/mob/mob-successors.mjs';
import {successorBodies} from '../../../../../src/presentation/components/ms-mob/src/successor-skill.mjs';
import {permittedSkillBody} from '../../../../../src/presentation/components/ms-mob/src/skill-body-permissions.mjs';
import {successorEffects} from '../../../../../src/presentation/components/ms-skill-visual/src/successor-skill.mjs';
import {permittedMobSkillImage} from '../../../../../src/presentation/components/ms-skill-visual/src/mob-skill-permissions.mjs';

function fixture(water) {
  const slots = water ? Array(6).fill('7130020') : ['6300002', '6130102'];
  const templateId = water ? '8140555' : '7130102';
  const placement = {
    placementId: 'map:2', kind: water ? 'stationary' : 'ground', sourceOrder: 2, templateId, facing: 'left',
    depthAnchor: {source: 'authored', layer: 3, platform: 2, footholdId: 9},
  };
  const parent = {instanceId: 'parent', placementId: placement.placementId, templateId,
    motion: water ? {kind: 'stationary'} : {kind: 'ground', routeId: 'route:2', direction: 1}, combat: {life: 'retired'}};
  const plan = {mapId: '230040100', placements: [placement], successors: {[templateId]: slots}, templates: [],
    footholdCollisionPlan: {segments: [{id: 12, layer: 3, platform: 2}]}, preparedImages: [],
    worldBounds: {left: 0, top: 0, right: 200, bottom: 200}};
  return {plan, parent, runtime: {plan, instanceGeneration: 1, mobs: [parent]}};
}

const position = () => ({worldX: 40, worldY: 25, supportId: 12});
const create = (_, generation, placement) => ({
  instanceId: generation + ':' + placement.placementId, placementId: placement.placementId,
  templateId: placement.templateId, combat: {life: 'alive'},
});

test('two distinct children start at the last ground support and use fresh instance IDs', () => {
  const {plan, parent, runtime} = fixture(false);
  spawnSuccessors(runtime, [parent], position, create);
  assert.deepEqual(runtime.mobs.slice(1).map(m => m.templateId), ['6300002', '6130102']);
  assert.equal(new Set(runtime.mobs.map(m => m.instanceId)).size, 3);
  for (const m of runtime.mobs.slice(1)) {
    const p = m.summon.placement;
    assert.equal(p.routeId, parent.motion.routeId);
    assert.equal(p.depthAnchor.footholdId, 12);
    assert.equal(p.facing, 'right');
  }
  validateSuccessors(plan, runtime.mobs, position);
});

test('six identical death slots keep separate identities and independent free-motion seeds', () => {
  const {plan, parent, runtime} = fixture(true);
  spawnSuccessors(runtime, [parent], position, create);
  const children = runtime.mobs.slice(1);
  assert.equal(children.length, 6);
  assert.ok(children.every(c => c.templateId === '7130020' && c.summon.placement.kind === 'free'));
  for (const key of ['seed32', 'placementId', 'sourceOrder']) {
    assert.equal(new Set(children.map(c => c.summon.placement[key])).size, 6, key);
  }
  children[0].combat.life = 'retired';
  validateSuccessors(plan, runtime.mobs, position);
  for (const mutate of [m => { m[0].combat.life = 'alive'; }, m => m.pop(), m => m.push(m[1]),
    m => { m[1].summon.placement.seed32++; }, m => { m[1].summon.owner = 'foreign'; },
    m => { m[2].summon.slot = 0; }, m => { m[2].summon.placement.roamingBounds.top--; }]) {
    const mobs = structuredClone(runtime.mobs);
    mutate(mobs);
    assert.throws(() => validateSuccessors(plan, mobs, position));
  }
});

test('skill summons cannot spend capacity reserved for pending death branches', () => {
  const {plan, parent} = fixture(true);
  const mobs = Array.from({length: 11}, () => ({...parent, combat: {life: 'alive'}}));
  mobs.push(...Array.from({length: 10}, () => ({templateId: 'other', combat: {life: 'alive'}})));
  assert.equal(summonRoom(plan, mobs, 21), 4);
  mobs[0].combat.life = 'dying';
  assert.equal(summonRoom(plan, mobs, 20), 4);
  assert.equal(summonRoom(plan, [...mobs, ...Array(40).fill({summon: {}})], 20), 1);
});

test('legacy maps remain unchanged and unreviewed successor attachments are rejected', async () => {
  const {plan} = fixture(false);
  assert.equal(await withMobSuccessors(plan, {}), plan);
  await assert.rejects(withMobSuccessors(plan, {mobSuccessors: []}), /invalid successor branches/);
  await assert.rejects(withMobSuccessors(plan, {mobSuccessors: [{parentId: '7130102'}]}, async () => 'forged'),
    /unreviewed successor content/);
});

test('6130202 alone admits its own eight-frame skill and the 102/1 effects are exact', () => {
  const frames = successorBodies[0][1].map(([key,contentVersion,width,height]) =>
    ({resource:{namespace:'resource.Mob',key,contentVersion},width,height}));
  assert.equal(frames.length,8);
  assert.ok(permittedSkillBody('6130202','skill1',frames));
  for (const id of ['6130201','6300000','6300001','6300002']) {
    assert.equal(permittedSkillBody(id,'skill1',frames),false);
  }
  assert.equal(permittedSkillBody('6130202','skill1',frames.slice(1)),false);
  assert.equal(successorEffects.length,9);
  for (const [key,[contentVersion,width,height]] of successorEffects) {
    const f = {resource:{namespace:'resource.MobSkill',key,contentVersion},width,height};
    assert.ok(permittedMobSkillImage(f));
    assert.equal(permittedMobSkillImage({...f,width:width+1}),false);
    assert.equal(permittedMobSkillImage({...f,resource:{...f.resource,namespace:'resource.Mob'}}),false);
  }
});
