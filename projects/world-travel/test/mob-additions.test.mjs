import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {contentVersionOf, projectionHash} from '../../../src/content/identity/hash.mjs';
import {prepareMobAdditions} from '../scripts/test-hub/mob-additions.mjs';
import {selectAdventureAudio} from '../scripts/test-hub/audio-content.mjs';
import {mobMotionStamps} from '../systems/adventure-map/combat/mob/mob-motion-stamps.mjs';

const gameRoot = fileURLToPath(new URL('../', import.meta.url));
const field = (...ids) => ({
  hash: projectionHash(ids),
  mobPlan: {formatVersion:5, templates:ids.map(templateId => ({templateId})), placements:[]},
});

test('motion rows bind reviewed FSDB images, exact frame rectangles and the original map identity', async () => {
  const moon = field('4230300', '2130100'), wolf = field('5130104');
  const {apply, resources} = await prepareMobAdditions({gameRoot, fields:[moon, wolf], content:new Map()});
  const prepared = apply(moon);
  assert.equal(prepared.mobPlan, moon.mobPlan);
  assert.equal(moon.mobMotion, undefined);
  assert.equal(prepared.mobDisplay,2);
  assert.equal(prepared.mobPursuit,undefined);
  assert.equal(prepared.hash, projectionHash({sourceFieldHash:moon.hash, mobMotion:prepared.mobMotion, mobDisplay:2}));
  assert.equal(prepared.mobMotion.length, 1);
  const [chase] = prepared.mobMotion;
  const [jump] = apply(wolf).mobMotion;
  assert.equal(chase.action, 'chase');
  assert.deepEqual(chase.contact[0].mainRect, {left:-25, top:-71, right:23, bottom:0});
  assert.deepEqual(chase.clip.frames.map(f => f.durationMs), [90, 90, 90, 90, 90, 90]);
  assert.equal(jump.action, 'jump');
  assert.deepEqual(jump.clip.frames.map(f => f.durationMs), [120]);
  assert.equal(resources.length, 7);
  const images = new Map(resources.map(r => [r.key, contentVersionOf(Buffer.from(r.body, 'base64'))]));
  for (const row of [chase, jump]) {
    assert.equal(projectionHash(row), mobMotionStamps[row.templateId + '/' + row.action]);
    for (const {resource} of row.clip.frames) assert.equal(images.get(resource.key), resource.contentVersion);
  }
});

test('linked flowers share only images, preserve missing regen boxes and keep distinct firstAttack flags', async () => {
  const flowers = field('4230122', '4230105', '4130104', '4130102');
  const {apply, resources} = await prepareMobAdditions({gameRoot, fields:[flowers], content:new Map()});
  const {mobMotion, mobFirstAttack} = apply(flowers);
  assert.deepEqual(mobFirstAttack, ['4130102', '4230105']);
  assert.equal(mobMotion.length, 4);
  assert.equal(resources.length, 12);
  for (const row of mobMotion) {
    assert.equal(row.action, 'regen');
    assert.equal(row.clip.playback.mode, 'once');
    assert.equal(row.clip.frames.reduce((ms, f) => ms + f.durationMs, 0), 850);
    assert.ok(row.contact.every(f => f.bodyRectStatus === 'source-absent' && f.mainRect === null));
  }
});

test('empty and older maps keep their identity, display and pursuit participate in the new map identity', async () => {
  const empty=field(), control=field('2130100'), older=field('2130100');
  older.mobPlan.formatVersion=4;
  control.mobPlan.placements=[{templateId:'2130100'}];
  const {apply}=await prepareMobAdditions({gameRoot, fields:[empty,control,older], content:new Map()});
  assert.equal(apply(empty),empty);
  assert.equal(apply(older),older);
  const next=apply(control);
  assert.equal(next.hash,projectionHash({sourceFieldHash:control.hash,mobDisplay:2,mobPursuit:2}));
  assert.deepEqual([next.mobDisplay,next.mobPursuit],[2,2]);
  assert.equal(control.mobDisplay,undefined);
  assert.equal(control.mobPursuit,undefined);
});

test('the poison marker requires the deep catalog independently of the display version', async () => {
  const fish = field('4230201');
  const args = {gameRoot, fields:[fish], content:new Map()};
  const legacy = await prepareMobAdditions(args);
  const baseline=legacy.apply(fish);
  assert.equal(baseline.mobPoison,undefined);
  assert.equal(baseline.hash,projectionHash({sourceFieldHash:fish.hash,mobDisplay:2}));
  args.content.set('struct.AdventureMobSkillPlan/m10.deep-combat', {});
  const current = await prepareMobAdditions(args);
  assert.equal(current.apply(fish).mobPoison, '125/1');
  assert.notEqual(current.apply(fish).hash, baseline.hash);
});

test('successors request their own audio once and only for adopted actions', () => {
  const mob = (templateId, ordinaryAttacks = []) => ({templateId, ordinaryAttacks, skillBindings:[]});
  const parent = {mapId:'222010400', mobPlan:{templates:[mob('6130201')]}};
  const legacy = selectAdventureAudio([parent], 'full', []);
  assert.deepEqual(legacy.mobs, {'6130201':['Damage','Die']});
  const child = mob('6130202', [{action:'attack1'}]);
  const upgraded = {...parent, mobSuccessors:[{templates:[child]}]};
  const {mobs} = selectAdventureAudio([upgraded, {...upgraded, mapId:'222010401'}], 'full', []);
  assert.deepEqual(mobs, {...legacy.mobs, '6130202':['Attack1', 'CharDam1', 'Damage', 'Die']});
});

test('visual slots select the body sound once even when both slots reuse skill1', () => {
  const mob = {templateId:'6300000', ordinaryAttacks:[], skillBindings:[]};
  const original = {mapId:'211040100', mobPlan:{templates:[mob]}};
  const upgrade = {...original, mobVisualSlots:[{templateId:mob.templateId,
    bindings:[{skillId:100,action:'skill1'}, {skillId:102,action:'skill1'}]}]};
  assert.deepEqual(selectAdventureAudio([original],'full',[]).mobs[mob.templateId], ['Damage','Die']);
  assert.deepEqual(selectAdventureAudio([original, upgrade],'full',[]).mobs[mob.templateId], ['Damage','Die','Skill1']);
  assert.deepEqual(mob.skillBindings, []);
});
