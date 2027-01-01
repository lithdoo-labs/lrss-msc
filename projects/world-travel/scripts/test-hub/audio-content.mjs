import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {join, resolve} from 'node:path';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';


const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const component = '../../src/presentation/components/ms-audio/browser/ms-audio.browser.js';
const scriptKey = 'ms-audio/ms-audio.browser.js';
const catalogNamespace = 'struct.AdventureAudioPlan';

export function selectAdventureAudio(fields, mode, skills) {
  const templates = new Map();
  for (const field of fields) for (const t of [
    ...field.mobPlan.templates, ...(field.mobSuccessors ?? []).flatMap(branch => branch.templates),
  ]) {
    const names = templates.get(t.templateId) ?? new Set(['Damage', 'Die']);
    for (const {action} of t.ordinaryAttacks) {
      assert.match(action, t.templateId === '8130100' ? /^attack[123]$/ : /^attack[12]$/);
      names.add('Attack' + action.slice(6));
      names.add('CharDam' + action.slice(6));
    }
    const extra = field.mobVisualSlots?.find(row => row.templateId === t.templateId);
    for (const {action} of [...t.skillBindings, ...(extra?.bindings ?? [])]) {
      assert.match(action, /^skill[1-4]$/);
      names.add('Skill' + action.slice(5));
    }
    templates.set(t.templateId, names);
  }
  return {mode, maps: fields.map(f => f.mapId).sort(), skills,
    mobs: Object.fromEntries([...templates].map(([id, keys]) => [id, [...keys].sort()]))};
}

// One extraction per build. A second assembly reuses only the immutable, verified bytes.
export function audioBuilder({gameRoot, wzRoot, parser, out, mode = 'full'}) {
  assert.ok(['off', 'music', 'full'].includes(mode));
  if (mode === 'off') return null;
  let cached;
  return async fields => {
    const input = JSON.stringify(selectAdventureAudio(fields, mode,
      Object.keys(JSON.parse(await readFile(join(gameRoot, 'content/skills.json'))).levels).sort()));
    if (cached) {
      assert.equal(input, cached.input);
      return cached.entries;
    }
    const dir = await mkdtemp(join(out, 'audio-'));
    try {
      await writeFile(join(dir, 'selection.json'), input);
      await promisify(execFile)(process.env.PYTHON ?? 'python', ['-B', '-X', 'utf8',
        resolve(gameRoot, 'scripts/test-hub/extract-audio.py'), parser, wzRoot, dir]);
      const {plan, ...audit} = JSON.parse(await readFile(join(dir, 'catalog.json')));
      const entries = [];
      function add(namespace, key, mime, bytes, kind = 'resource') {
        entries.push({databasePath: 'adventure', kind, namespace, key, mime, encoding: 'base64', body: bytes.toString('base64')});
      }
      for (const [hash, ref] of Object.entries(plan.resources)) {
        const wave = audit.waveHashes.includes(hash);
        const bytes = await readFile(join(dir, hash + (wave ? '.wav' : '.mp3')));
        assert.equal(sha(bytes), hash);
        // The pinned generic builder overflows its base64 regexp on Aquarium.
        const limit = 2 * 1024 * 1024;
        if (bytes.length <= limit) add(ref.namespace, ref.key, wave ? 'audio/wav' : 'audio/mpeg', bytes);
        else {
          assert.ok(!wave, 'PCM clips must be atomic');
          ref.parts = [];
          for (let start = 0; start < bytes.length; start += limit) {
            const chunk = bytes.subarray(start, start + limit);
            const key = ref.key + '/part' + ref.parts.length;
            ref.parts.push({namespace: ref.namespace, key, contentVersion: 'sha256:' + sha(chunk)});
            add(ref.namespace, key, 'audio/mpeg', chunk);
          }
        }
      }
      add(catalogNamespace, 'default', 'application/json; charset=utf-8', Buffer.from(JSON.stringify(plan)), 'record');
      add('resource.Presentation', scriptKey, 'text/javascript; charset=utf-8', await readFile(resolve(gameRoot, component)));
      await writeFile(join(out, 'audio-coverage.json'), JSON.stringify({...audit, selection: JSON.parse(input), plan}, null, 2));
      cached = {input, entries};
      return entries;
    } finally {
      await rm(dir, {recursive: true, force: true});
    }
  };
}

export function registerAudio(presentation) {
  // The historical source baselines keep their eight-script manifest.
  presentation.scripts.push({databasePath: 'adventure', namespace: 'Presentation', key: scriptKey});
}

export async function verifyAudio(payload, gameRoot) {
  const catalog = payload.content.find(e => e.namespace === catalogNamespace && e.key === 'default');
  const scripts = payload.presentation.scripts.filter(ref => ref.key === scriptKey);
  const sounds = payload.content.filter(e => e.namespace === 'resource.Sound');
  const fields = payload.content.filter(e => e.namespace === 'struct.AdventureFieldPlan');
  const boot = JSON.parse(Buffer.from(fields.find(e => e.key === 'bootstrap').body, 'base64'));
  assert.equal(Boolean(boot.audio), Boolean(catalog));
  assert.equal(scripts.length, catalog ? 1 : 0);
  if (!catalog) {
    assert.equal(sounds.length, 0);
    return null;
  }
  const script = payload.content.find(e => e.namespace === 'resource.Presentation' && e.key === scriptKey);
  assert.equal(script.body, (await readFile(resolve(gameRoot, component))).toString('base64'));
  const plan = JSON.parse(Buffer.from(catalog.body, 'base64'));
  assert.equal(plan.formatVersion, 1);
  assert.deepEqual(Object.keys(plan.maps).sort(), fields.filter(e => e.key !== 'bootstrap').map(e => e.key.slice(3)).sort());
  const music = new Set(Object.values(plan.maps));
  const used = new Set([...music, ...Object.values(plan.skills), ...Object.values(plan.drops ?? {}), ...Object.values(plan.mobs).flatMap(Object.values)]);
  assert.deepEqual(new Set(Object.keys(plan.resources)), used);
  const entries = new Map(sounds.map(e => [e.key, e]));
  assert.equal(entries.size, sounds.length);
  function read(ref) {
    const entry = entries.get(ref.key);
    assert.ok(entry && entries.delete(ref.key), 'Missing or repeated sound ' + ref.key);
    assert.equal(ref.namespace, entry.namespace);
    const bytes = Buffer.from(entry.body, 'base64');
    if (entry.mime === 'audio/wav') {
      assert.ok(!music.has(sha(bytes)) && ['Mob/6130200/CharDam1','Mob/8141300/Die'].includes(ref.key));
      assert.equal(bytes.toString('ascii',0,4),'RIFF');
      assert.equal(bytes.toString('ascii',8,16),'WAVEfmt ');
      assert.equal(bytes.readUInt32LE(4),bytes.length-8);
      assert.equal(bytes.readUInt32LE(40),bytes.length-44);
      assert.equal(bytes.toString('hex',16,40),'100000000100020044ac000010b102000400100064617461');
    } else assert.equal(entry.mime, 'audio/mpeg');
    assert.equal(ref.contentVersion, 'sha256:' + sha(bytes));
    return bytes;
  }
  let musicBytes = 0, clipBytes = 0;
  for (const hash of used) {
    const ref = plan.resources[hash];
    const bytes = ref.parts ? Buffer.concat(ref.parts.map(read)) : read(ref);
    assert.equal(ref.contentVersion, 'sha256:' + hash);
    assert.equal(sha(bytes), hash);
    if (music.has(hash)) musicBytes += bytes.length;
    else clipBytes += bytes.length;
  }
  assert.equal(entries.size, 0, 'Unreferenced sound resources');
  return {maps: fields.length - 1, tracks: music.size, clips: used.size - music.size, entries: sounds.length, musicBytes, clipBytes};
}
