import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {imageAccounting, marketCosts, recordPeaks, union} from './resource-audit.mjs';

test('installed resource identities charge the full atlas once per key and reject stale frames', () => {
  const bytes = Buffer.alloc(24);
  bytes.writeUInt32BE(256, 16);
  bytes.writeUInt32BE(128, 20);
  const contentVersion = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
  const frame = key => ({resource:{namespace:'resource.Avatar', key, contentVersion}, width:256,height:128});
  const account = imageAccounting(['a','b'].map(key => ({...frame(key).resource, mime:'image/png', body:bytes.toString('base64')})));
  const a = account.render([{...frame('a'), width:255},frame('a')]);
  const b = account.frames([frame('b')]);
  assert.deepEqual(account.measure(union(a,a,b)), {images:2,rgba:262144,raw:48});
  assert.throws(() => account.frames([{...frame('a'),width:255}]));
  assert.throws(() => account.checked({...frame('b').resource,contentVersion:'stale'}));
  assert.throws(() => account.render(frame('missing')));
  const {swap,panel} = marketCosts(account,a,{a,b},{a:frame('a'),b:frame('b')});
  assert.equal(swap.images.images,2);
  assert.equal(panel.rgba.rgba,262144);
  assert.notEqual(swap.raw.active,swap.raw.next);
});

test('the largest image count and the largest textures retain separate witnesses', () => {
  const peaks = {};
  recordPeaks(peaks,{images:3,raw:7,rgba:10},{role:'first'});
  recordPeaks(peaks,{images:1,raw:5,rgba:20},{role:'second'});
  assert.equal(peaks.images.role,'first');
  assert.equal(peaks.rgba.role,'second');
  assert.equal(peaks.raw.role,'first');
});
