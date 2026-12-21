import assert from 'node:assert/strict';
import test from 'node:test';
import {projectLocalPlayer} from '../../../../simulation/movement/local-player-projection.mjs';
import {planWorldRanks} from '../../../projection/world-rank-plan.mjs';
import {affectedAnchor} from '../../../projection/effect-anchor.mjs';
import {avatarSortKey, objSortKey, portalVisualSortKey} from '../../../../content/map/depth.mjs';
import {attachedEffectOrderKey, npcWorldOrderKey, playerWorldOrderKey,
  staticWorldOrderKey} from '../../../../content/map/world-order.mjs';

test('local player and attached effects stay between same-platform NPC and portal', () => {
  const movement = {layer: 5, platform: 7, worldX: -473, worldY: -422};
  const player = projectLocalPlayer({controllerFlag: 0}, movement);
  const owner = playerWorldOrderKey(player);
  const portal = staticWorldOrderKey({stableId: 'portal', sortKey: portalVisualSortKey(1), sourceOrder: 1, tieKey: 1});
  const npc = npcWorldOrderKey({...movement, placementId: 'npc', sourceOrder: 0});
  const order = orderKey => planWorldRanks({
    staticUnits: [{key: 'portal', firstOrderKey: portal, lastOrderKey: portal}],
    dynamics: [{key: 'player', orderKey}, {key: 'npc', orderKey: npc},
      ...['before', 'after'].map(relation => ({key: relation,
        orderKey: attachedEffectOrderKey(orderKey, {relation, castSerial: 0})}))],
  }).orderedKeys;
  assert.deepEqual(order(owner), ['npc', 'before', 'player', 'after', 'portal']);
  assert.deepEqual(order(playerWorldOrderKey({...player, layer: 4})), ['before', 'player', 'after', 'npc', 'portal']);
});

test('an assigned portal sits above its platform but below higher scenery', () => {
  for (const layer of [0, 1, 5]) {
    const portal = portalVisualSortKey(4, layer);
    assert.ok(avatarSortKey(layer, 0, 1) < portal);
    assert.ok(portal < objSortKey(layer + 1, 0));
  }
  assert.ok(portalVisualSortKey(4) > objSortKey(7, 0));
  assert.throws(() => portalVisualSortKey(4, 8), RangeError);
});

test('only the reviewed curse without pos uses the feet, including on a moving morph', () => {
  const visual = {kind: 'morph', actions: {walk: [{top: -80, height: 85}]}};
  const attrs = {action: 'walk', 'frame-index': '0'};
  const player = {worldX: -10.5, worldY: 160.25};
  const anchor = (family, track) => affectedAnchor(family, track, visual, attrs, player);
  assert.deepEqual(anchor('curse', {}), player);
  const top = {worldX: -10.5, worldY: 80.25};
  assert.deepEqual(anchor('seal', {sourceProperties: {pos: 1}}), top);
  assert.deepEqual(anchor('stun', {pos: 1}), top);
  assert.deepEqual(anchor('curse', {pos: 1}), top);
});
