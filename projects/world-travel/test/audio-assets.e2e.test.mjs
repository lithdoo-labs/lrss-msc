import {readInstalledBundle} from '../../../tools/pwa/offline-release.mjs';
import {readPayload} from '../../../tools/pwa/payload-records.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {installedStage} from '../scripts/m10/scope.mjs';
import {verifyAudio} from '../scripts/test-hub/audio-content.mjs';
import {decodeEntry} from '../scripts/test-hub/field-codec.mjs';
import {prepareAudio} from '../systems/adventure-map/presentation/audio/scene-audio.mjs';

const {chromium} = createRequire(new URL('../../../frameworks/loom-realm/package.json', import.meta.url))('playwright');

test('all installed audio decodes in Chromium and every scene uses only its own clips', {timeout: 240000}, async t => {
  const payload = process.env.GAME_PAYLOAD ? await readPayload(process.env.GAME_PAYLOAD)
    : await readInstalledBundle(fileURLToPath(new URL('../dist/staging/adventure-island/', import.meta.url)));
  const stats = await verifyAudio(payload, fileURLToPath(new URL('../', import.meta.url)));
  const stage = installedStage(payload.content.filter(e => e.namespace === 'struct.AdventureFieldPlan').map(e => e.key));
  assert.equal(stats.maps, [180,201,222,247,271][stage]);
  assert.equal(stats.tracks, [16,17,19,20,27][stage]);
  assert.ok(stats.clips > 0);
  const catalog = decodeEntry(payload.content.find(e => e.namespace === 'struct.AdventureAudioPlan'));
  if (payload.content.some(e => e.namespace === 'struct.AdventurePlayerSkillPlan')) {
    const {config} = decodeEntry(payload.content.find(e => e.namespace === 'struct.AdventurePlayerSkillPlan'));
    const enters = new Set(Object.values(config.forms).map(form => form.enterSkill));
    for (const id of Object.keys(config.levels)) {
      assert.ok(catalog.resources[catalog.skills[id]], id+' Use');
      if (!enters.has(id)) assert.ok(catalog.resources[catalog.skills['hit'+id]], id+' Hit');
    }
  }
  const sounds = new Map(payload.content.filter(e => e.namespace === 'resource.Sound').map(e => [e.key, e.body]));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.evaluate(() => { window.decoder = new OfflineAudioContext(2, 1, 48000); });
  const decoded = new Map();
  for (const ref of Object.values(catalog.resources)) {
    const parts = (ref.parts ?? [ref]).map(p => sounds.get(p.key));
    const size = await page.evaluate(async ({parts, key}) => {
      const data = await new Blob(parts.map(part => {
        const b = atob(part), bytes = new Uint8Array(b.length);
        for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
        return bytes;
      })).arrayBuffer();
      const buffer = await window.decoder.decodeAudioData(data);
      if (!buffer.getChannelData(0).some(v => Math.abs(v) > 0.00001)) throw Error('Silent audio: ' + key);
      return buffer.numberOfChannels * buffer.length * 4;
    }, {parts, key: ref.key});
    assert.ok(size > 0, ref.key);
    decoded.set(ref.contentVersion, size);
  }
  const clips = new Set(), scenes = [];
  for (const entry of payload.content.filter(e => e.namespace === 'struct.AdventureFieldPlan' && e.key !== 'bootstrap')) {
    const field = decodeEntry(entry);
    const scene = prepareAudio(catalog, field, 1);
    const tracks = scene.mixer.children.filter(p => p.data.track);
    assert.equal(tracks.length, 1);
    assert.ok(decoded.has(tracks[0].data.track.contentVersion));
    const current = new Set();
    for (const player of scene.mixer.children) for (const ref of Object.values(player.data.clips ?? {})) {
      assert.ok(decoded.has(ref.contentVersion));
      current.add(ref.contentVersion);
      clips.add(ref.contentVersion);
    }
    scenes.push(current);
  }
  assert.equal(clips.size, stats.clips);
  const cost = set => [...set].reduce((sum, id) => sum + decoded.get(id), 0);
  let peakPair = 0;
  for (const [i, a] of scenes.entries()) for (const b of scenes.slice(i))
    peakPair = Math.max(peakPair, cost(new Set([...a,...b])));
  t.diagnostic(JSON.stringify({...stats, peakScenePcm48k: Math.max(...scenes.map(cost)), peakPairPcm48k: peakPair}));
});
