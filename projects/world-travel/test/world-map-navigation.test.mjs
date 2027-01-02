import assert from 'node:assert/strict';
import test from 'node:test';
import {mapTabs} from '../systems/game-settings/map-router/map-tabs.mjs';
import {createWorldMapNavigation, directionTable, initialTabIndex} from '../systems/game-settings/map-router/world-map-navigation.mjs';
import {installedMaps} from './world-map-installed.mjs';

const point = (n, x, y) => ({id: String(n), position: [x, y]});

test('opening prefers a field over an entrance and breaks ties in visible tab order', () => {
  const field = {spots: [{mapIds: ['city', 'shop'], action: {kind: 'field', targetMapId: 'city'}}]};
  const link = {spots: [{mapIds: ['shop', 'linkOnly'], action: {kind: 'region', targetRegionId: 'b'}}]};
  const tabs = ['missing', 'link1', 'link2', 'a', 'b'].map(id => ({id}));
  const plan = {version: 2, regions: {b: field, a: field, link2: link, link1: link}};
  const before = structuredClone({plan, tabs});
  for (const regions of [plan.regions, Object.fromEntries(Object.entries(plan.regions).reverse())]) {
    assert.equal(initialTabIndex({version: 2, regions}, 'shop', tabs), 3);
    assert.equal(initialTabIndex({version: 2, regions}, 'linkOnly', tabs), 1);
  }
  assert.equal(initialTabIndex(plan, 'shop', tabs.slice(0, 3)), 1);
  assert.equal(initialTabIndex(plan, 'city', tabs.slice(0, 3)), 0);
  assert.deepEqual({plan, tabs}, before);
});

test('opening skips unusable candidates and falls back to the first tab without V2 matches', () => {
  const tabs = ['first', 'empty', 'invalid', 'last'].map(id => ({id}));
  const regions = {empty: {spots: []}, invalid: {spots: [null, {}, {mapIds: ['city']},
    {mapIds: 'city', action: {kind: 'field'}}, {mapIds: ['city'], action: {kind: 'unknown'}}]}};
  assert.equal(initialTabIndex({version: 2, regions}, 'city', tabs), 0);
  regions.last = {spots: [{mapIds: ['city'], action: {kind: 'field', targetMapId: 'city'}}]};
  for (const plan of [null, undefined, {version: 2}, {version: 2, regions: {}}, {version: 1, regions}, {version: 3, regions}]) {
    assert.equal(initialTabIndex(plan, 'city', tabs), 0);
  }
  assert.equal(initialTabIndex({version: 2, regions}, 'city', tabs), 3);
});

test('installed fields open their own region, including shops and fields behind links', async () => {
  const {plan} = await installedMaps();
  for (const [mapId, id] of [
    ['200000000', '020'], ['200000001', '020'], ['220000000', '030'], ['220050300', '031'],
    ['220080000', '031'], ['230030101', '040'], ['910000000', '020'],
  ]) {
    assert.equal(mapTabs[initialTabIndex(plan, mapId, mapTabs)].id, 'WorldMap' + id, mapId);
  }
});

test('forward cone includes both diagonals, excludes past ones and uses numeric ties', () => {
  const origin = point(7, 0, 0);
  const row = (...others) => directionTable([origin, ...others]).get('7');
  assert.deepEqual(row(), {up: '7', down: '7', left: '7', right: '7'});
  assert.equal(directionTable([]).size, 0);
  assert.equal(row(point(20, 2, -3), point(9, -1, 0)).right, '7');
  assert.equal(row(point(20, 2, -2), point(9, 2, 2)).right, '9');
  assert.equal(row(point(1, 4, 3), point(47, 5, 0)).right, '47');
  assert.equal(row(point(20, 2, -2), point(9, 4, 0)).right, '20');
});

test('every ordered pair has a path that replays using only direction keys', async t => {
  const {plan, bundleId} = await installedMaps();
  assert.equal(plan.version, 2);
  const results = [];
  for (const [id, {spots}] of Object.entries(plan.regions)) {
    const edges = directionTable(spots);
    let count = 0, longest = 0;
    for (const from of spots) {
      const paths = new Map([[from.id, []]]);
      for (const [at, path] of paths) for (const [key, next] of Object.entries(edges.get(at))) {
        if (!paths.has(next)) paths.set(next, [...path, key]);
      }
      for (const to of spots) {
        if (to === from) continue;
        const path = paths.get(to.id);
        assert.ok(path, id + '/' + from.id + ' -> ' + to.id + ' ' + JSON.stringify(edges.get(from.id)));
        assert.equal(path.reduce((p, key) => edges.get(p)[key], from.id), to.id);
        longest = Math.max(longest, path.length);
        count++;
      }
    }
    results.push([id, count, longest]);
  }
  assert.deepEqual(results, [['WorldMap020', 1406, 9], ['WorldMap030', 5112, 13],
    ['WorldMap031', 132, 5], ['WorldMap040', 462, 6], ['WorldMap010', 8190, 13],
    ['WorldMap011', 90, 4], ['WorldMap012', 1482, 10]]);
  t.diagnostic(JSON.stringify({bundleId, results}));
});

test('selection belongs to this visit, retains separate cursors and respects the action type', async () => {
  const {plan} = await installedMaps();
  const nav = createWorldMapNavigation(plan, '220050300');
  assert.equal(nav.enter('WorldMap020').spotId, '0');
  assert.equal(nav.enter('WorldMap030').spotId, '32');
  assert.equal(nav.selection().here, false);
  assert.equal(nav.selection().action.targetRegionId, 'WorldMap031');
  assert.equal(nav.enter('WorldMap031').here, true);
  assert.equal(nav.selection().spotId, '0');
  assert.ok(['down', 'right', 'left', 'up'].some(k => nav.move(k)));
  const saved = nav.selection();
  assert.equal(initialTabIndex(plan, '220050300', mapTabs), 2);
  assert.deepEqual(nav.selection(), saved);
  assert.equal(nav.enter('WorldMap030').spotId, '32');
  assert.deepEqual(nav.enter('WorldMap031'), saved);
  assert.equal(createWorldMapNavigation(plan, '220050300').enter('WorldMap031').spotId, '0');
  for (const id of ['910000000', '200000001', '200000000']) {
    const city = createWorldMapNavigation(plan, id).enter('WorldMap020');
    assert.equal(city.here, id === '200000000');
    assert.equal(city.spotId, '0');
  }
  assert.equal(nav.enter('missing'), null);
  assert.equal(nav.move('down'), false);
  assert.equal(createWorldMapNavigation({...plan, version: 1}, '200000000').enter('WorldMap020'), null);
});
