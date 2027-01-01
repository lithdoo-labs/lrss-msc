import assert from 'node:assert/strict';
import test from 'node:test';
import {MsAudioMixer, soundBytes} from '../src/ms-audio-mixer.mjs';
import {MsAudio} from '../src/ms-audio.mjs';

const ref = key => ({namespace: 'resource.Sound', key, contentVersion: 'sha256:' + 'a'.repeat(64)});
const entry = {bytes: new Uint8Array([1]), mime: 'audio/mpeg', contentVersion: ref('use').contentVersion};
const flush = () => new Promise(resolve => setImmediate(resolve));
test('PCM clips accept complete stereo WAVs only and music stays MP3', async () => {
  const bytes = Buffer.from('524946462800000057415645666d7420100000000100020044ac000010b1020004001000646174610400000001000100','hex');
  const resource = {async resource() {return {...entry, mime:'audio/wav', bytes};}};
  assert.equal(await soundBytes(resource,ref('pcm'),true),bytes);
  await assert.rejects(soundBytes(resource,ref('pcm')), /Invalid sound resource/);
  await assert.rejects(soundBytes(resource,{...ref('pcm'),parts:[ref('p')]},true), /Invalid sound resource/);
  bytes[40] = 3;
  await assert.rejects(soundBytes(resource,ref('pcm'),true), /Invalid sound resource/);
});
test('scene audio shares four read slots and a rejected read cannot stall the queue', async () => {
  let active = 0, peak = 0;
  const client = {async resource(_db, _ns, key) {
    peak = Math.max(peak, ++active);
    await flush();
    active--;
    if (key === '0') throw new Error('unavailable');
    return entry;
  }};
  const requests = Array.from({length: 40}, (_, i) => soundBytes(client, ref(String(i))));
  const results = await Promise.allSettled(requests);
  assert.equal(peak, 4);
  assert.equal(results[0].status, 'rejected');
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 39);
  assert.equal(active, 0);
});
const play = (player, eventId) => player.receiveRenderEvent({name: 'play', data: {clip: 'use', eventId}});

function fixture(t, read = async () => entry) {
  const reports = [], starts = [];
  const doc = Object.assign(new EventTarget(), {defaultView: new EventTarget(), hidden: false});
  const node = () => ({connect() {}, disconnect() {}, gain: {
    cancelScheduledValues() {},
    setValueAtTime(value) { this.value = value; },
    linearRampToValueAtTime(value, end) { this.value = value; this.end = end; },
  }});
  globalThis.AudioContext = class extends EventTarget {
    state = 'running';
    currentTime = 0;
    decodes = 0;
    createGain = node;
    createWaveShaper = node;
    createMediaElementSource = node;
    async decodeAudioData() { this.decodes++; return {duration: 1}; }
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    async close() { this.state = 'closed'; }
    createBufferSource() {
      return {...node(), start(_, offset) { starts.push(offset); }, stop() { this.stopped = true; }};
    }
  };
  globalThis.Audio = class {
    paused = true;
    async play() {
      if (!doc.activated) throw new DOMException('gesture required', 'NotAllowedError');
      this.paused = false;
    }
    pause() { this.paused = true; }
    removeAttribute(key) { delete this[key]; }
    load() {}
  };
  const context = {resources: {resource: read}, emitCustomEvent: (name, data) => reports.push({name, data})};
  const props = () => ({isConnected: true, ownerDocument: doc, dataset: {}});
  const mixer = Object.assign(new MsAudioMixer(), props(), {children: []});
  mixer.receiveRenderContext(context);
  mixer.connectedCallback();
  const player = (data = {clips: {use: ref('use')}}) => {
    const p = Object.assign(new MsAudio(), props(), {parentElement: mixer,
      getAttribute: key => ({group: 'fx', loop: 'true'})[key]});
    mixer.children.push(p);
    p.receiveRenderContext(context);
    p.receiveRenderData(data);
    return p;
  };
  const remove = p => { p.isConnected = false; p.disconnectedCallback(); };
  t.after(async () => {
    mixer.children.forEach(remove);
    remove(mixer);
    await flush();
    delete globalThis.Audio;
    delete globalThis.AudioContext;
  });
  return {reports, doc, mixer, player, starts, remove};
}

test('closing the mixer before its last playing child still disconnects the source', async t => {
  const {mixer,player,remove} = fixture(t);
  const child = player();
  play(child, '1');
  await flush();
  const source = child.voices.get('1').source;
  remove(mixer);
  remove(child);
  await flush();
  assert.equal(source.stopped, true);
  assert.equal(child.voices.size, 0);
  assert.equal(child.mixer, null);
});

test('two players share decoded PCM, mix independently, cap voices and release the last lease', async t => {
  const {mixer, player, starts, remove} = fixture(t);
  const a = player({clips: {use: ref('first')}, maxVoices: 1}), b = player();
  mixer.receiveRenderData({volume: 0.9, groups: {fx: 0.65}});
  assert.equal(mixer.master.gain.value, 0.9);
  const curve = mixer.output.curve;
  assert.equal(curve[2048 + 256], 0.5);
  assert.equal(curve[2048 - 256], -0.5);
  assert.ok(curve[2048 + 890] > 0.8 && curve[2048 + 890] < 1);
  assert.ok(curve.every((v, i) => Math.abs(v) <= 1 && (!i || curve[i - 1] <= v)));
  assert.equal(mixer.group('fx').gain.value, 0.65);
  play(a, '1'); play(a, '1'); play(b, '1');
  await flush();
  assert.equal(mixer.audio.decodes, 1);
  assert.deepEqual(starts, [0, 0]);
  const first = a.voices.get('1').source;
  play(a, '2');
  await flush();
  assert.equal(first.stopped, true);
  assert.equal(b.voices.size, 1);
  b.receiveRenderEvent({name: 'stop', data: {eventId: '1'}});
  assert.equal(b.voices.size, 0);
  remove(a);
  await flush();
  assert.equal(mixer.buffers.size, 1);
  remove(b);
  await flush();
  assert.equal(mixer.buffers.size, 0);
});

test('pause resumes the same sample offset and backgrounding never queues combat effects', async t => {
  const {doc, mixer, player, starts, reports} = fixture(t);
  const p = player();
  await flush();
  mixer.audio.state = 'suspended';
  play(p, 'blocked');
  assert.equal(reports[0].name, 'audio.blocked');
  play(p, 'blocked');
  play(p, 'accepted');
  await flush();
  mixer.audio.currentTime = 0.3;
  p.receiveRenderEvent({name: 'pause'});
  p.receiveRenderEvent({name: 'resume'});
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  play(p, 'hidden');
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.deepEqual(starts, [0, 0.3]);
  assert.equal(p.voices.size, 0);
  play(p, 'another');
  p.receiveRenderEvent({name: 'stopAll'});
  await flush();
  assert.deepEqual(starts, [0, 0.3]);
});

test('music retries on a gesture, survives reordering and retires on scene change', async t => {
  const {player, remove, doc} = fixture(t);
  const p = player({track: ref('music')});
  await flush();
  assert.equal(p.dataset.state, 'blocked');
  doc.activated = true;
  doc.defaultView.dispatchEvent(new Event('pointerup'));
  await flush();
  const audio = p.music;
  assert.ok(audio.loop && !audio.paused);
  remove(p);
  p.isConnected = true;
  p.connectedCallback();
  p.receiveRenderData({track: ref('music')});
  await flush();
  assert.equal(p.music, audio);
  remove(p);
  await flush();
  assert.ok(audio.paused && !audio.src);
});

test('scene music follows the curtain, holds its position and cannot restart behind loading', async t => {
  const {doc, mixer, player, remove, reports} = fixture(t);
  const root = mixer.parentElement = new EventTarget();
  root.querySelector = () => null; // the viewport is inserted after the mixer
  const frame = {parentElement: root, localName: 'ms-viewport-frame'};
  const visibility = detail => {
    const event = new CustomEvent('ms-scene-visibility', {detail});
    Object.defineProperty(event, 'target', {value: frame});
    root.dispatchEvent(event);
  };
  doc.activated = true;
  const p = player({track: ref('town'), followScene: true});
  const fx = player();
  await flush();
  const audio = p.music;
  assert.equal(audio.paused, true);
  assert.equal(p.output.gain.value, 0);
  visibility(0.25);
  await flush();
  assert.equal(audio.paused, false);
  assert.equal(p.output.gain.value, 0.25);
  assert.equal(p.output.gain.end, 0.008);
  assert.equal(fx.output.gain.value, 1);
  visibility(1);
  audio.currentTime = 17;
  visibility(0.5);
  assert.equal(p.output.gain.value, 0.5);
  visibility(0);
  doc.defaultView.dispatchEvent(new Event('keydown'));
  doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(audio.paused, true);
  assert.equal(p.dataset.state, 'paused');
  p.receiveRenderData({track: ref('town'), followScene: true});
  visibility(0.4);
  await flush();
  assert.equal(p.music, audio);
  assert.equal(audio.currentTime, 17);
  assert.equal(audio.paused, false);
  visibility(0);
  p.receiveRenderData({track: ref('factory'), followScene: true});
  await flush();
  assert.notEqual(p.music, audio);
  assert.equal(p.music.paused, true);
  p.receiveRenderEvent({name: 'pause'});
  visibility(1);
  assert.equal(p.music.paused, true);
  p.receiveRenderEvent({name: 'resume'});
  await flush();
  assert.equal(p.music.paused, false);
  assert.deepEqual(reports, []);
  remove(p);
  await flush();
  visibility(0);
});

test('departed players drop pending loads and failed resource reads stay local', async t => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const {player, starts, remove, reports} = fixture(t, (_, __, key) =>
    key === 'invalid' ? {...entry, mime: 'image/png'} : pending);
  const a = player(), b = player({track: ref('track')});
  play(a, '1');
  remove(a); remove(b);
  await flush();
  resolve(entry);
  await flush();
  assert.deepEqual(starts, []);
  assert.equal(b.music, null);
  const invalid = player({track: ref('invalid')});
  await flush();
  assert.equal(invalid.dataset.state, 'error');
  assert.equal(reports.length, 1);
});

function gamepad(doc) {
  const frames = new Map();
  let id = 0;
  const button = {value: 0};
  const navigator = {userActivation: {isActive: false}, getGamepads: () => [
    null, {connected: true, axes: [1, 0], buttons: [button]},
  ]};
  Object.assign(doc.defaultView, {
    navigator,
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  const tick = async value => {
    button.value = value;
    assert.equal(frames.size, 1);
    const [next] = frames.values();
    frames.clear();
    next();
    await flush();
  };
  return {frames, tick, navigator};
}

test('an already connected controller unlocks pending audio and music without replaying old cues', async t => {
  const {mixer, player, doc, starts} = fixture(t);
  const {frames, tick} = gamepad(doc);
  const audio = mixer.audio;
  audio.state = 'suspended';
  audio.dispatchEvent(new Event('statechange'));
  let attempts = 0;
  audio.resume = () => {
    attempts++;
    if (!doc.activated) return new Promise(() => {});
    audio.state = 'running';
    return Promise.resolve();
  };
  const bgm = player({track: ref('music')}), fx = player();
  await flush();
  assert.equal(bgm.dataset.state, 'blocked');
  play(fx, 'before');
  await tick(0);
  await tick(0.9);
  assert.equal(attempts, 1);
  await tick(1);
  await tick(1);
  assert.equal(attempts, 2);
  await tick(0);
  doc.activated = true;
  await tick(1);
  assert.equal(attempts, 3);
  assert.equal(bgm.dataset.state, 'playing');
  assert.deepEqual(starts, []);
  await tick(1);
  assert.equal(frames.size, 0);
  play(fx, 'after');
  await flush();
  assert.deepEqual(starts, [0]);
});

test('a short gamepad activation can retry blocked music with a running context', async t => {
  const {doc, player} = fixture(t);
  const {frames, tick, navigator} = gamepad(doc);
  const bgm = player({track: ref('music')});
  await flush();
  await tick(0);
  assert.equal(bgm.dataset.state, 'blocked');
  doc.activated = navigator.userActivation.isActive = true;
  await tick(0);
  await tick(0);
  assert.equal(bgm.dataset.state, 'playing');
  assert.equal(frames.size, 0);
});

test('gamepad retries stop on hide or disposal and tolerate disabled access', async t => {
  const {doc, player, mixer, remove} = fixture(t);
  const {frames, tick, navigator} = gamepad(doc);
  const bgm = player({track: ref('music')});
  await flush();
  assert.equal(frames.size, 1);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 0);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  navigator.getGamepads = () => { throw new DOMException('disabled', 'SecurityError'); };
  await tick(0);
  assert.equal(frames.size, 0);
  doc.activated = true;
  doc.defaultView.dispatchEvent(new Event('keydown'));
  await flush();
  assert.equal(bgm.dataset.state, 'playing');
  mixer.audio.state = 'suspended';
  mixer.audio.dispatchEvent(new Event('statechange'));
  assert.equal(frames.size, 1);
  remove(mixer);
  await flush();
  assert.equal(frames.size, 0);
});
