import assert from 'node:assert/strict';
import test from 'node:test';
import {directionTable} from '../systems/game-settings/map-router/world-map-navigation.mjs';
import {fitWorldMap, frameRect, markerFrameAt, positionMarker, spotAnchor} from '../systems/game-settings/map-router/world-map-layout.mjs';

const background = {width: 640, height: 470, origin: [320, 235]};

test('projects signed spots around the map origin and subtracts the icon origin', () => {
  const city = spotAnchor(background, {position: [-193, -141]});
  assert.deepEqual(city, [127, 94]);
  assert.deepEqual(frameRect(city, {width: 20, height: 20, origin: [9, 9]}),
    {x: 118, y: 85, width: 20, height: 20});
  assert.deepEqual(spotAnchor(background, {position: [-2, 84]}), [318, 319]);
  assert.deepEqual(spotAnchor(background, {position: [1, -161]}), [321, 74]);
});

test('uses the frame metadata for off-center maps and odd-sized icons', () => {
  const anchor = spotAnchor({origin: [23, 72]}, {position: [4, -2]});
  assert.deepEqual(frameRect(anchor, {width: 13, height: 13, origin: [6, 6]}),
    {x: 21, y: 64, width: 13, height: 13});
});

const city = {background, spots: [{id: '0', mapIds: ['200000000', '200000001', '200000002'], position: [-193, -141]}]};
const curPos = [42, 40, 38, 36].map(y => ({origin: [9, y], width: 17, height: 35, delayMs: 180}));

test('all three city fields share a marker, with no fallback for an unrelated field', () => {
  for (const id of city.spots[0].mapIds) {
    const marker = positionMarker(city, id, curPos);
    assert.equal(marker.spotId, '0');
    assert.equal(marker.duration, 720);
    assert.deepEqual(marker.frames.map(f => [f.x, f.y, f.width, f.height]),
      [52, 54, 56, 58].map(y => [118, y, 17, 35]));
  }
  for (const id of ['200000003', '910000000', '922200000', undefined]) {
    assert.equal(positionMarker(city, id, curPos), null);
  }
  assert.equal(positionMarker(city, '200000000', []), null);
});

test('marker uses half-open frame intervals and catches up from elapsed time without drift', () => {
  const marker = positionMarker(city, '200000000', curPos);
  for (const [ms, index] of [[0, 0], [179, 0], [180, 1], [359, 1], [360, 2], [539, 2], [540, 3], [719, 3], [720, 0]]) {
    const {frame, remainingMs} = markerFrameAt(marker, ms);
    assert.equal(frame, marker.frames[index], String(ms));
    assert.equal(remainingMs, 180 - ms % 180);
  }
  const uneven = positionMarker(city, '200000001', [70, 180, 120, 30].map((delayMs, i) => ({...curPos[i], delayMs})));
  assert.equal(uneven.duration, 400);
  assert.deepEqual(markerFrameAt(uneven, 2699.5), {frame: uneven.frames[2], remainingMs: 70.5});
});

test('fits the entire map into a width- or height-limited area without rounding', () => {
  assert.deepEqual(fitWorldMap(background, 640, 470), {x: 0, y: 0, scale: 1});
  assert.deepEqual(fitWorldMap(background, 320, 300), {x: 0, y: 32.5, scale: 0.5});
  assert.deepEqual(fitWorldMap(background, 500, 235), {x: 90, y: 0, scale: 0.5});
  assert.deepEqual(fitWorldMap(background, 1280, 940), {x: 0, y: 0, scale: 2});
  assert.deepEqual(fitWorldMap(background, 434, 325), {x: 0, y: 3.140625, scale: 434 / 640});
});

test('defers layout when either dimension is zero', () => {
  for (const [w, h] of [[0, 0], [0, 470], [640, 0]]) assert.equal(fitWorldMap(background, w, h), null);
});

test('selected points and marker share the original anchors under every surface scale', () => {
  const others = [...city.spots, {id: '8', position: [-133, -137]}];
  const expected = directionTable(others);
  for (const scale of [0.5, 1, 2]) {
    const fitted = others.map(spot => ({...spot, position: spotAnchor(background, spot).map(n => n * scale)}));
    assert.deepEqual(directionTable(fitted), expected);
    assert.equal(positionMarker(city, '200000001', curPos).spotId, '0');
    assert.equal(expected.get('0').right, '8');
  }
});
