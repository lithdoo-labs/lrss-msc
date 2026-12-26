import assert from 'node:assert/strict';
import test from 'node:test';
import {fitWorldMap, frameRect, spotAnchor} from '../systems/game-settings/map-router/world-map-layout.mjs';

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
