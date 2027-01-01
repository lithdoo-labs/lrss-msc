import assert from 'node:assert/strict';
import test from 'node:test';
import * as content from '../../src/content/index.mjs';

test('foothold camera bounds preserve both endpoints, signed fractions and invalid-input handling', () => {
  const rows = [
    {x1:30.5, x2:-20.25, y1:12.75, y2:-4},
    {x1:0, x2:4, y1:-35.5, y2:20.25},
  ];
  const rect = content.cameraRectFromFootholds(rows);
  assert.deepEqual(rect, {left:-10.25, right:20.5, top:-395.5, bottom:130.25});
  assert.ok(Object.isFrozen(rect));
  for (const key of ['x1', 'x2', 'y1', 'y2']) {
    for (const bad of [NaN, Infinity, '1', undefined]) {
      assert.equal(content.cameraRectFromFootholds([rows[0], {...rows[1], [key]:bad}]), null);
    }
  }
  assert.equal(content.cameraRectFromFootholds([null]), null);
  assert.equal(content.cameraRectFromFootholds([rows[1]]), null);
  rows[0].x1 = 40;
  assert.equal(content.cameraRectFromFootholds(rows).right, 30);
});

test('the internal content entry and historical map modules share all pure bindings', async () => {
  const expected = new Set(['resolveMapSceneWithLayout', 'hiddenPortalClipSources', 'portalImageVariant']);
  for (const name of ['status', 'bounds', 'canonical-json', 'validate', 'depth', 'order', 'world-order']) {
    const legacy = await import(`../../msc/components/ms-map-adapter/src/${name}.mjs`);
    assert.ok(Object.keys(legacy).length, name);
    for (const [key, value] of Object.entries(legacy)) {
      assert.equal(content[key], value, key);
      expected.add(key);
    }
  }
  assert.deepEqual(Object.keys(content).sort(), [...expected].sort());
});

test('map status and canonical data retain source semantics without a file reader', () => {
  const groups = { back: { status: content.SOURCE_PRESENT }, seat: { status: content.SOURCE_ABSENT },
    rope: { status: content.SOURCE_EMPTY } };
  const scene = { mapId: '900000001', status: content.SOURCE_PRESENT, groups,
    diagnostics: [], drawables: [], portals: [{ visualStatus: content.NO_VISUAL_PORTAL }] };
  const report = content.validateContentClosure(scene);
  assert.equal(report.ok, true);
  assert.deepEqual(report.absentGroups, ['seat']);
  assert.deepEqual(report.emptyGroups, ['rope']);
  assert.deepEqual(report.presentGroups, ['back']);
  assert.equal(report.noVisualPortals.length, 1);
  assert.equal(content.canonicalJson({ z: [2, 1], a: { y: 0, x: 3 } }), '{"a":{"x":3,"y":0},"z":[2,1]}');
  const missing = content.diagnose(content.RESOURCE_MISSING, 'missing map frame');
  assert.equal(content.validateContentClosure({ ...scene, diagnostics: [missing] }).ok, false);
  const { bounds, diagnostics } = content.resolveBounds({}, [], scene.mapId);
  assert.equal(bounds, null);
  assert.equal(diagnostics[0].code, 'bounds-unavailable');
});

test('historical adapter paths forward the same projection and offline bindings', async () => {
  for (const [name, module] of [['index', 'build.node'], ['batch-planner', 'batch-planner'], ['resolve', 'resolve']]) {
    const legacy = await import(`../../msc/components/ms-map-adapter/src/${name}.mjs`);
    const current = await import(`../../src/presentation/projection/map-adapter/${module}.mjs`);
    assert.deepEqual(Object.keys(legacy), Object.keys(current), name);
    for (const key of Object.keys(current)) assert.equal(legacy[key], current[key], key);
  }
  const resolver = await import('../../msc/components/ms-map-adapter/src/resolve.mjs');
  assert.equal(resolver.hiddenPortalClipSources, content.hiddenPortalClipSources);
  assert.equal(resolver.portalImageVariant, content.portalImageVariant);
  assert.equal(typeof content.resolveMapSceneWithLayout, 'function');
});
