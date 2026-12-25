import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {audioMixer, clipPlayer, trackPlayer} from '../src/scene-audio.mjs';
import {playCue} from '../src/audio-event.mjs';
import {combatGain, combatVolume} from '../src/spatial-gain.mjs';
import {soundBytes} from '../src/ms-audio-mixer.mjs';

test('shared worker nodes keep player identities and mixer channels distinct', () => {
  const bgm = trackPlayer({key:'song',track:{key:'Bgm/One'}});
  const clips = clipPlayer({key:'cue',group:'effects',clips:{Jump:{}}, maxVoices:4});
  assert.deepEqual(audioMixer({children:[bgm,clips]}).children[0].attrs, {group:'bgm',loop:'true'});
  assert.throws(() => audioMixer({children:[bgm,bgm]}));
  assert.throws(() => clipPlayer({key:'cue',group:'effects',clips:{},maxVoices:0}));
  assert.deepEqual(playCue({targetKey:'cue',clip:'Jump',eventId:'e:1'}), {
    targetKey:'cue',name:'play',data:{clip:'Jump',volume:1,eventId:'e:1'}});
  assert.throws(() => playCue({targetKey:'cue',clip:'Jump',eventId:''}));
});

test('only background music follows scene visibility by default and tracks can override it', () => {
  const track = {key:'Bgm/One'};
  const data = options => trackPlayer({key:'song', track, ...options}).data;
  assert.deepEqual(data({}), {track, followScene:true});
  assert.deepEqual(data({group:'bgm', loop:false}), {track, followScene:true});
  assert.deepEqual(data({followScene:false}), {track});
  assert.deepEqual(data({group:'ambient'}), {track});
  assert.deepEqual(data({group:'ambient', followScene:true}), {track, followScene:true});
  assert.deepEqual(clipPlayer({key:'cue', group:'effects', clips:{}}).data, {clips:{}});
});

test('combat attenuation uses Euclidean distance and the original centibel curve', () => {
  const listener={worldX:0,worldY:0};
  for (const [worldX,worldY,expected] of [[0,0,1],[249,0,1],[250,0,.99],[300,400,.79],[1001,0,.4]]) {
    assert.equal(combatVolume({worldX,worldY}, listener), expected);
  }
  assert.equal(combatGain(listener, listener), 1);
});

test('sound parts reproduce the exact MP3 byte stream and reject transposition', async () => {
  const version = data => 'sha256:' + createHash('sha256').update(data).digest('hex');
  const ref = key => ({namespace:'resource.Sound',key,contentVersion:version(key)});
  const source = {resource:async (_,ns,key)=>({mime:'audio/mpeg',contentVersion:version(key),bytes:Buffer.from(key)})};
  const song={...ref('abcdef'),parts:[ref('ab'),ref('cdef')]};
  assert.equal(Buffer.from(await soundBytes(source,song)).toString(),'abcdef');
  await assert.rejects(soundBytes(source,{...song,parts:song.parts.reverse()}),/checksum/);
  await assert.rejects(soundBytes(source,{...song,parts:[song]}),/parts/);
});
