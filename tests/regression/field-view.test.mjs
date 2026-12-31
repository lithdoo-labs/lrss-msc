import assert from 'node:assert/strict';
import test from 'node:test';
import {createFieldView, projectFieldViewUpdates} from '../../src/presentation/projection/field-view.mjs';
import {createSceneProjection} from '../../src/presentation/projection/scene-projection.mjs';
import {layoutBackView, backViewAttrsForCamera} from '../../src/presentation/projection/map-adapter/back-layout.mjs';
import {projectRenderTree} from '../../src/presentation/projection/map-adapter/project.mjs';

test('untiled backgrounds use the live centre on both axes without resizing their canvas', () => {
  const source = {type: 0, cx: 0, cy: 0, rx: -25, ry: 0};
  const params = {type: 0, bounds: {x: 50, y: -44}, placement: source, frameWidth: 73, frameHeight: 49};
  const {layout} = layoutBackView({...params, viewport: {width: 1000, height: 700}});
  const camera = {cameraX: -500, cameraY: -350};
  const node = {key: 'single', tag: 'ms-map-back', attrs: {'view-x': '50', 'view-y': '-44'},
    data: {layout, source}, children: []};
  const viewport = {width: 829, height: 481};
  const patches = projectFieldViewUpdates([node], camera, viewport);
  assert.equal(patches.length, 1);
  assert.deepEqual(patches[0].attrs.set, {'view-x': '-15', 'view-y': '-154'});
  assert.deepEqual(patches[0].data.set.layout, {...layout, viewportWidth: 829, viewportHeight: 481});
  assert.deepEqual(patches[0].data.set.layout, layoutBackView({...params, viewport}).layout);
  assert.equal(layout.viewportHeight, 700);
});

test('relayout preserves scaled repeat periods from the first frame of a larger envelope', () => {
  const source = {type: 3, cx: 0, cy: 0, rx: 0, ry: -20};
  const {layout} = layoutBackView({type: 3, bounds: {x: -82, y: 45}, placement: source,
    frameWidth: 100, frameHeight: 80, repeatFrameWidth: 80, repeatFrameHeight: 60, canvasScale: 2});
  const node = {key: 'animated', tag: 'ms-map-back', data: {source, layout}, attrs: {}};
  const [patch] = projectFieldViewUpdates([node], {cameraX: 0, cameraY: 0}, {width: 960, height: 540});
  assert.deepEqual(patch.data.set.layout, {...layout,
    canvasWidth: 960, canvasHeight: 540, viewportWidth: 960, viewportHeight: 540,
    tileStepX: 77, tileStepY: 57, tileOriginX: -5, tileOriginY: 45});
});

test('only registered structures on a fixed VR axis inherit the reference camera centre', () => {
  const placement = {bS: 'toyCastleB1', no: 0, ani: 0, type: 1, rx: -100, ry: 0, cx: 0, cy: 0};
  function project({top = -50, bottom = top, source = 'vr', front = false, ...changes} = {}) {
    const scene = {mapId: '900000000', portals: [], bounds: {source, effectiveBounds: {top, bottom}}};
    const drawable = {stableId: 'arch', placement: {...placement, ...changes}, front,
      bounds: {x: 0, y: -300}, frames: [{width: 400, height: 513}]};
    const plan = {stableId: 'arch', stackRank: 1, kind: 'ms-map-back', drawable};
    return projectRenderTree(scene, [plan], {cameraY: -350, viewport: {width: 829, height: 481}}).root.children[0];
  }
  const arch = project();
  assert.equal(arch.data.source.ry, 0);
  assert.equal(arch.data.layout.parallaxRy, -100);
  assert.equal(arch.attrs['view-y'], '-350');
  assert.equal(project({top: 5}).attrs['view-y'], '-295');
  for (const change of [{bS: 'sky'}, {no: 3}, {ani: 1}, {front: true}, {bottom: 50},
    {source: 'minimap'}, {type: 4}, {rx: 0}]) {
    const {data: {layout}} = project(change);
    assert.equal(layout.worldTop, -300);
    assert.equal(layout.parallaxRy, 0);
  }
});

test('first publication aligns both pinned axes and preserves the authored flow axis', () => {
  const back = {key: 'back', tag: 'ms-map-back', attrs: {'view-x': '-452', 'view-y': '-10'},
    data: {layout: {pinToViewportX: true, pinToViewportY: true}}};
  const flow = {key: 'flow', tag: 'ms-map-object', attrs: {'world-x': '75', 'world-y': '-10'},
    data: {layout: {pinToViewportY: true, worldLeft: 75}}};
  const camera = {cameraX: 2860, cameraY: -444};
  const changes = projectFieldViewUpdates([back, flow], camera);
  assert.deepEqual(changes.map(p => p.attrs.set), [
    {'view-x': '2860', 'view-y': '-444'}, {'world-y': '-444'},
  ]);
  assert.equal(back.attrs['view-x'], '-452');
  assert.equal(flow.attrs['world-y'], '-10');
});

test('a resized altar preserves the final Y even if only the old layout would change it', () => {
  const source = {type: 1, cx: 96, cy: 0, rx: 0, ry: -10};
  const {layout} = layoutBackView({type: source.type, placement: source, bounds: {x: 0, y: -290},
    frameWidth: 96, frameHeight: 96, viewport: {width: 1000, height: 700}});
  const initial = backViewAttrsForCamera(layout, -570, -745);
  const back = {tag: 'ms-map-back', key: 'back', children: [], data: {layout, source},
    attrs: {'view-x': String(initial.viewX), 'view-y': String(initial.viewY)}};
  const root = {key: 'scene', tag: 'ms-scene-view', attrs: {'camera-x': '-570', 'camera-y': '-745'},
    data: {}, children: [back]};
  const scene = createSceneProjection(root);
  const view = createFieldView(scene);
  const viewport = {width: 857, height: 600}, camera = {cameraX: -570, cameraY: -695};
  const prepare = () => scene.prepare({updates: [
    {key: root.key, attrs: {set: {'camera-y': '-695'}}}, ...view(camera, viewport, true),
  ]});
  // Both camera centres are -395. An old-height projection would shift Y by 45.
  const rejected = prepare();
  assert.equal(scene.root, root);
  const retry = prepare();
  assert.deepEqual(retry.root, rejected.root);
  retry.commit();
  const next = scene.get('back');
  assert.equal(next.data.layout.viewportHeight, 600);
  assert.equal(next.attrs['view-y'], back.attrs['view-y']);
  assert.deepEqual(projectFieldViewUpdates([next], camera, viewport), []);
  assert.deepEqual(view(camera, viewport, false), []);
  assert.equal(view({...camera, cameraX: -560}, viewport, false)[0].attrs.set['view-x'], '-560');
});
