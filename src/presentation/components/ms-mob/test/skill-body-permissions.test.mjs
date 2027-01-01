import assert from 'node:assert/strict';
import test from 'node:test';
import {validateMobData} from '../src/validate.mjs';
import {visualSlotBodies} from '../src/visual-slots.mjs';

// 3000002 uses the art of 3000001. Victoria shares identical images, while
// the original regions keep a different resource key for every frame.
const images = [
  ['sha256:70a6e1044ba88ccedcd3a56897a25276be3fa67c4f4d10632fd8f4f88f8bf2d7', 49, 60],
  ['sha256:db5a26975878044a2bd4baf88113260680fc0f44d1c181284dcc03c3980290b4', 52, 54],
];

function appearance(shared) {
  const frames = Array.from({length: 9}, (_, i) => {
    const [contentVersion, width, height] = images[i % 2];
    const key = 'mob/3000001/skill1/' + (shared ? i % 2 : i);
    return {durationMs: 100, width, height, origin: [0, 0], resource: {namespace: 'resource.Mob', key, contentVersion}};
  });
  return {
    presentation: {sceneEpoch: 1, bodyKey: 'mob-1'}, mirroring: 'directional', skillTemplate: '3000002',
    actions: {skill1: {sourceFacing: 'left', playback: {mode: 'once'}, frames}},
  };
}

test('3000002 skill1 admits both reviewed resource sequences', () => {
  for (const shared of [false, true]) {
    const data = appearance(shared);
    assert.equal(validateMobData(data), data);
  }
});

test('the four additional skill1 bodies stay bound to their owner and original frame keys', () => {
  assert.deepEqual(visualSlotBodies.map(([name, frames]) => [name, frames.length]), [
    ['4230106/skill1',10], ['5100004/skill1',8], ['5120000/skill1',10], ['6300000/skill1',10],
  ]);
  for (const [name, rows] of visualSlotBodies) {
    const data = appearance(false);
    data.skillTemplate = name.split('/')[0];
    const frames = rows.map(([key, contentVersion, width, height], i) =>
      ({durationMs:data.skillTemplate === '5100004' ? (i ? 120 : 170) : 90,
        width, height, origin:[0,0], resource:{namespace:'resource.Mob', key, contentVersion}}));
    data.actions.skill1.frames = frames;
    assert.equal(validateMobData(data), data);
    assert.throws(() => validateMobData({...data, skillTemplate:'6300001'}), /unknown Mob skill template/);
    frames[0].resource.key += '0';
    assert.throws(() => validateMobData(data));
  }
});

test('skill body permission requires one complete sequence with exact image metadata', () => {
  for (const shared of [false, true]) {
    const alternate = appearance(!shared).actions.skill1.frames;
    for (const change of [
      frames => { frames[4] = alternate[4]; },
      frames => { frames[1].resource.contentVersion = images[0][0]; },
      frames => { frames[2].width++; },
      frames => { frames[3].height++; },
      frames => { frames.pop(); },
      frames => { [frames[0], frames[1]] = [frames[1], frames[0]]; },
    ]) {
      const data = appearance(shared);
      change(data.actions.skill1.frames);
      assert.throws(() => validateMobData(data), /unknown Mob skill template/);
    }
  }
});
