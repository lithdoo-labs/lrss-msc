import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {output} from '../scripts/skill-content.mjs';
import {sha256} from '../scripts/content.mjs';
import {verifySkills} from '../scripts/skill-input.mjs';
import {decodePng} from '../../../src/presentation/components/ms-field/test/png-decode.mjs';

const {evidence, clips, sounds, resources, avatar, parts} = JSON.parse(await readFile(output));
const {skills} = evidence;
const index = new Map(resources.map(r => [r.namespace + '/' + r.key, Buffer.from(r.body, 'base64')]));

test('the reviewed four skills preserve all source levels and missing fields', async () => {
  await verifySkills(evidence);
  assert.deepEqual(Object.fromEntries(Object.entries(skills).map(([k, v]) => [k, v.button])),
    {1311003: 'leftBumper', 1311001: 'rightBumper', 1311006: 'north', 1321003: 'east'});
  for (const {data, text} of Object.values(skills)) {
    assert.equal(Object.keys(data.level).length, 30);
    for (const level of Object.values(data.level)) assert.ok(text[level.hs]);
  }
  const combo = skills[1311001].data;
  assert.equal(combo.weapon, 43);
  assert.equal(combo.level[15].action, 'burster1');
  assert.equal(combo.level[16].action, 'burster2');
  assert.equal(combo.level[30].attackCount, 3);
  assert.equal(skills[1311003].data.weapon, 43);
  assert.equal(skills[1311003].data.level[30].lt, undefined);
  assert.equal(skills[1311006].data.level[30].hpCon, undefined);
  assert.equal(skills[1321003].data.effect0.z, -1);
  assert.equal(skills[1321003].useSound.link, '../1121006/Use');
  assert.deepEqual(evidence.bodyFrames.burster2.map(f => f.delay), [-300, -300, 150, 150, 150]);
  assert.deepEqual(evidence.bodyFrames.alert3.map(f => f.delay), [-500, -500, 500]);
});

test('every PNG decodes to the pinned pixels and all source clips and audio resolve', () => {
  assert.equal(index.size, resources.length);
  assert.equal(Object.keys(evidence.images).length, 77);
  for (const [key, {size, rgbaSha256}] of Object.entries(evidence.images)) {
    const image = decodePng(index.get('resource.Skill/skill/' + key));
    assert.deepEqual([image.width, image.height], size);
    assert.equal(sha256(image.rgba), rgbaSha256, key);
  }
  const frames = Object.values(clips).flatMap(clip => clip.frames);
  assert.equal(frames.length, 65);
  assert.equal(clips['1311006/effect'].frames.length, 18);
  assert.equal(clips['1321003/effect0'].frames.length, 6);
  assert.equal(clips['1311003/afterimage/spear/swingP1/2'].frames[0].durationMs, 200);
  assert.equal(Object.keys(sounds).length, 4);
  for (const ref of [...frames.map(f => f.resource), ...Object.values(sounds)]) {
    assert.equal(ref.contentVersion, 'sha256:' + sha256(index.get(ref.namespace + '/' + ref.key)));
  }
});

test('all requested actions retain their signed source delays and resolve equipment layers', () => {
  assert.equal(avatar.children.length, 15);
  assert.ok(avatar.data.expressions.default);
  assert.ok(avatar.data.expressions.hit);
  assert.ok(avatar.children.some(n => n.attrs.name === 'alert'));
  assert.equal(parts.body, 2003);
  assert.equal(parts.hair, 64070);
  assert.equal(parts.cape, 1102186);
  assert.equal(Object.keys(avatar.data.sprites.pages).length, 12);
  for (const name of evidence.actions) {
    const {frames} = avatar.children.find(child => child.attrs.name === name).data.clip;
    assert.deepEqual(frames.map(frame => frame.durationMs), evidence.bodyFrames[name].map(row => Math.abs(row.delay)));
    for (const frame of frames) {
      const ids = new Set(frame.layers.map(layer => layer.id.split(':')[0]));
      assert.ok(!ids.has('eyeAcc'));
      for (const id of Object.keys(parts)) {
        if (id !== 'face') assert.ok(ids.has(id), name + '/' + id);
      }
    }
  }
});
