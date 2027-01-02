import {fieldIds} from '../../projects/world-travel/scripts/m11/scope.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {inspectStage} from '../../tools/pwa/offline-release.mjs';
import {decodeEntry} from '../../projects/world-travel/scripts/test-hub/field-codec.mjs';
import {cameraBoundsForPlan} from '../../projects/world-travel/systems/adventure-map/presentation/field/camera-state.mjs';
import {cameraForViewport} from '../../src/presentation/components/ms-field/src/camera.mjs';
import {validateBackData} from '../../src/presentation/components/ms-field/src/validate.mjs';
import {createFieldView, projectFieldViewUpdates} from '../../src/presentation/projection/field-view.mjs';
import {createSceneProjection} from '../../src/presentation/projection/scene-projection.mjs';

const sizes = [[829, 481], [640, 480], [960, 540], [800, 600], [1000, 700],
  [1280, 720], [1000, 480], [800, 700]].map(([width, height]) => ({width, height}));

// CMS079 top edges relative to the fixed camera centre, including the four
// one-pixel variations in the original column and window placements.
function terraceTops(id) {
  const tops = new Map();
  if (id < '220010000' || id > '220011000' || !id.endsWith('00')) return tops;
  tops.set('back/toyCastleB1/back/0', id === '220010800' ? -301 : -300);
  tops.set('back/toyCastleB1/back/1', ['220010100', '220010200', '220010300'].includes(id) ? -301 : -300);
  if (id === '220010500') {
    tops.set('back/toyCastleB1/back/2', -52);
    tops.set('back/toyCastleB1/ani/1/0', -323);
    tops.set('back/toyCastleB1/back/5', -319);
  }
  return tops;
}

function checkRegistration(field, nodes) {
  const tops = terraceTops(field.mapId);
  const {effectiveBounds} = field.root.data.bounds;
  const count = tops.size;
  for (const {data, tag, key} of nodes) {
    if (tag !== 'ms-map-back') continue;
    const asset = (data.image ?? data.frames[0].image).resource.key;
    const {source, layout} = data;
    if (tops.has(asset)) {
      assert.equal(source.ry, 0, key);
      assert.equal(effectiveBounds.top, effectiveBounds.bottom, key);
      assert.equal(layout.worldTop, tops.get(asset) + effectiveBounds.top, key);
      assert.equal(layout.parallaxRy, -100, key);
      tops.delete(asset);
    } else if (![5, 7].includes(source.type)) {
      // Includes clouds with ry=0 on the same maps as the architecture.
      assert.equal(layout.parallaxRy, source.ry, key);
    }
  }
  assert.equal(tops.size, 0, 'missing terrace layer on ' + field.mapId);
  return count;
}

// Independent check of the host position. Auto-scrolling layers round the
// combined centre term, ordinary layers round the rate contribution alone.
function checkGeometry(original, node, {cameraX, cameraY}, {width, height}) {
  const {data, attrs, key} = node;
  const l = data.layout;
  const initial = original.data.layout;
  assert.deepEqual(l, {...initial, viewportWidth: width, viewportHeight: height,
    canvasWidth: initial.tileHorizontal ? width : initial.canvasWidth,
    canvasHeight: initial.tileVertical ? height : initial.canvasHeight}, key);
  assert.equal(data.image, original.data.image, key);
  assert.equal(data.frames, original.data.frames, key);
  assert.equal(attrs['stack-rank'], original.attrs['stack-rank'], key);
  if (node.tag === 'ms-map-object') {
    assert.equal(+attrs['world-x'], l.tileHorizontal ? cameraX : l.worldLeft, key);
    assert.equal(+attrs['world-y'], l.tileVertical ? cameraY : l.worldTop, key);
    return;
  }
  const x = cameraX + Math.trunc(width / 2), y = cameraY + Math.trunc(height / 2);
  const offset = (center, rate, combined) => combined
    ? Math.trunc(center * (rate + 100) / 100)
    : center + Math.trunc(center * rate / 100);
  const left = l.tileHorizontal ? cameraX : l.worldLeft + offset(x, l.parallaxRx, data.source.type === 5);
  const top = l.tileVertical ? cameraY : l.worldTop + offset(y, l.parallaxRy, data.source.type === 4);
  assert.equal(+attrs['view-x'], left, key);
  assert.equal(+attrs['view-y'], top, key);
}

function exercise(field, targets, bounds) {
  const root = {...field.root, children: targets};
  const scene = createSceneProjection(root);
  const updateView = createFieldView(scene);
  let samples = 0;
  for (const viewport of [...sizes, sizes[0]]) {
    const edge = n => cameraForViewport({worldX: n, worldY: n}, viewport, bounds);
    const lo = edge(-1e6), hi = edge(1e6);
    const mid = {cameraX: Math.floor((lo.cameraX + hi.cameraX) / 2), cameraY: Math.floor((lo.cameraY + hi.cameraY) / 2)};
    for (const camera of [lo, mid, hi]) {
      const resized = camera === lo;
      const changes = updateView(camera, viewport, resized);
      assert.equal(new Set(changes.map(p => p.key)).size, changes.length, field.mapId);
      const attrs = {'camera-x': String(camera.cameraX), 'camera-y': String(camera.cameraY)};
      scene.prepare({updates: [{key: root.key, attrs: {set: attrs}}, ...changes]}).commit();
      const live = scene.root.children;
      assert.deepEqual(projectFieldViewUpdates(live, camera, viewport), [], 'unstable layout ' + field.mapId);
      for (let i = 0; i < live.length; i++) {
        checkGeometry(targets[i], live[i], camera, viewport);
        if (resized && live[i].tag === 'ms-map-back') assert.ok(validateBackData(live[i].data).ok, live[i].key);
      }
      samples++;
    }
  }
  return samples;
}

for (const [product, stage, namespace, expected] of [
  ['world-travel', 'adventure-island', 'struct.AdventureFieldPlan', fieldIds.length],
  ['boss-battle', 'boss-battle', 'struct.BossBattleField', 5],
]) {
  test(product + ' staged maps keep background registration across viewport and camera changes', async t => {
    const dir = fileURLToPath(new URL(`../../projects/${product}/dist/staging/${stage}/`, import.meta.url));
    const {bundle} = await inspectStage(dir, {materialize: true});
    const seen = new Map();
    let walls = 0, samples = 0, checks = 0;
    for (const entry of bundle.content.filter(e => e.namespace === namespace)) {
      const field = decodeEntry(entry);
      const targets = field.root.children.filter(n =>
        n.data.layout && (n.tag === 'ms-map-back' || n.tag === 'ms-map-object'));
      const layouts = targets.map(n => n.data.layout);
      if (seen.has(field.mapId)) {
        assert.deepEqual(layouts, seen.get(field.mapId), 'bootstrap and named map layout differ');
        continue;
      }
      seen.set(field.mapId, layouts);
      walls += checkRegistration(field, targets);
      const bounds = product === 'world-travel' ? cameraBoundsForPlan(field) : field.root.data.bounds;
      const states = exercise(field, targets, bounds);
      samples += states;
      checks += states * targets.length;
    }
    assert.equal(seen.size, expected);
    assert.equal(walls, product === 'world-travel' ? 25 : 0);
    t.diagnostic(`${seen.size} maps, ${sizes.length} sizes + return, ${samples} camera states, ${checks} layer checks`);
  });
}
