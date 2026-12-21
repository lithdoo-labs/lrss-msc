import assert from 'node:assert/strict';
import {validateAvatarRenderData} from '../../../src/presentation/components/ms-avatar/src/avatar-render-data.mjs';
import {sha256} from './content.mjs';

// Keep only the standing pose and default face. There are no scene bindings in the menu.
export function idleActor({avatar, locomotionActions}) {
  const {appearance, sprites, expressions} = avatar.data;
  const action = locomotionActions.stand;
  assert.equal(avatar.attrs.action, action);
  const {clip} = avatar.children.find(node => node.attrs.name === action).data;
  assert.equal(clip.playback.mode, 'loop');
  const items = {}, pages = {};
  for (const {layers} of [...clip.frames, ...expressions.default.frames]) {
    for (const {sprite} of layers) {
      const item = sprites.items[sprite];
      items[sprite] = item;
      pages[item.page] = sprites.pages[item.page];
    }
  }
  const data = validateAvatarRenderData({appearance, sprites: {pages, items}, expressions: {default: expressions.default}});
  return {action, clip, data};
}

export function skill(id, level, name, entry) {
  assert.ok(entry && name && Number.isInteger(level) && level > 0, 'Invalid skill ' + id);
  const bytes = Buffer.from(entry.body, 'base64');
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [32, 32]);
  return {name, level, icon: {width: 32, height: 32, resource: {
    namespace: entry.namespace, key: entry.key, contentVersion: 'sha256:' + sha256(bytes),
  }}};
}
