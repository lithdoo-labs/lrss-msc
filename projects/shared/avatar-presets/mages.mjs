import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {skillTracks} from '../../../src/simulation/skills/skill-particles.mjs';
import {versionSkillSet} from './skill-plan.mjs';
import {buildSkillContent} from './skill-content.mjs';
import {equipmentReference} from './content.mjs';
import {idleActor, skill} from './preview.mjs';

const specs = JSON.parse(readFileSync(new URL('./mages.json', import.meta.url)));

export async function buildMages({root, parserRoot, player, wzRoot}) {
  const out = resolve(root, 'mages');
  const args = ['-X', 'utf8', '-B', fileURLToPath(new URL('./extract_mages.py', import.meta.url)),
    parserRoot, '--out', out];
  if (wzRoot) args.push('--wz', wzRoot);
  const data = JSON.parse(execFileSync(process.env.PYTHON ?? 'python', args, {maxBuffer: 16 << 20}));
  const presets = {}, preview = {}, resources = [];
  const pages = new Map();
  for (const {id, attack, teleport, parts} of specs) {
    const assets = await buildSkillContent(resolve(out, id), data[id], player);
    const {sounds, evidence, clips} = assets;
    const avatar = structuredClone(assets.avatar);
    // Share only byte-identical pages. Each outfit still has its own appearance and revision.
    const refs = new Map(Object.values(avatar.data.sprites.pages).map(({resource}) => [resource.key, resource]));
    for (const entry of assets.resources) {
      if (entry.namespace === 'resource.Avatar') {
        const ref = refs.get(entry.key);
        if (pages.has(ref.contentVersion)) {
          ref.key = pages.get(ref.contentVersion);
          continue;
        }
        ref.key = entry.key = id + '/' + entry.key;
        pages.set(ref.contentVersion, ref.key);
      }
      if (entry.key.startsWith('skill/' + teleport + '/effect/')) continue;
      resources.push(entry);
    }
    const teleportClip = clips[teleport + '/effect'];
    for (const [i,frame] of teleportClip.frames.entries()) {
      const entry = assets.resources.find(e => e.key === frame.resource.key);
      frame.resource.key = 'skill/Teleport/' + i;
      const prior = resources.find(e => e.key === frame.resource.key);
      if (prior) assert.equal(prior.body,entry.body);
      else resources.push({...entry,key:frame.resource.key});
    }
    const {action, rank, level} = evidence.skills[attack];
    const rows = evidence.bodyFrames[action];
    const atMs = rows.reduce((ms, row) => ms + Math.max(0, -row.delay), 0);
    const durationMs = actionDuration(avatar.children.find(n => n.attrs.name === action).data.clip);
    assert.ok(atMs > 0 && atMs < durationMs, action);
    const tracks = [];
    let particles;
    for (const [key, clip] of Object.entries(clips)) {
      const [owner, branch, variant] = key.split('/');
      const hit = branch === 'hit';
      const source = evidence.skills[owner].data[branch];
      if (branch === 'special') {
        const {start, interval, count, duration} = source;
        particles ??= {id:owner, lt:level.lt, rb:level.rb, start, interval, count, duration, clips:[]};
        particles.clips[Number(variant)] = clip;
        continue;
      }
      const startMs = branch === 'effect' && evidence.skills[owner].data.prepare ? atMs : 0;
      const props = variant ? source[variant] : source;
      const z = props.z ?? 0;
      const alpha = clip.frames.map((_, i) => {
        const {a0, a1} = props[i];
        return a0 === undefined && a1 === undefined ? null : {a0, a1};
      });
      tracks.push({id: hit ? 'hit' + owner : owner, clip, behind: z < 0, ...(alpha.some(Boolean) && {alpha}),
        startMs, endMs: startMs + actionDuration(clip),
        ...(hit ? {slots:level.mobCount ?? 1} : {})});
    }
    const effectEndMs = Math.max(...skillTracks({tracks, particles}).filter(t => t.id === attack).map(t => t.endMs));
    const move = evidence.skills[teleport];
    const buttons = {leftBumper:attack, rightBumper:null, north:null, east:teleport};
    const area = level.lt ? {lt:level.lt, rb:level.rb} : {lt:[-300,-28], rb:[0,-28], ray:true};
    const set = versionSkillSet(id, {sounds, buttons, tracks, ...(particles && {particles}),
      teleport:{id:teleport, range:move.level.range, rank:move.rank},
      definitions:{[attack]:{version:1, revision:'cms079-' + attack + '-' + rank, id:attack, rank, action,
        area, level:{mobCount:level.mobCount ?? 1}, nodes:[{atMs, operation:'release'}], body:{durationMs}, effectEndMs}}});
    const locomotionActions = {...assets.locomotion, sit:'sit'};
    const equipment = equipmentReference(id, avatar, locomotionActions);
    const preset = presets[id] = {avatar, set, equipment, locomotionActions};
    const skills = {};
    for (const [key, item] of Object.entries(evidence.skills)) {
      skills[key] = skill(key, item.rank, item.name, assets.resources.find(e => e.key === 'skill/' + key + '/icon'));
    }
    assert.deepEqual({...assets.parts, ...assets.missing}, parts);
    preview[id] = {parts:assets.parts, ...(assets.missing && {missing:assets.missing}),
      ...(assets.transparent && {transparent:assets.transparent}), actor:idleActor(preset), equipment, skillSet:{id, revision:set.revision},
      forms:{normal:{bindings:buttons}}, skills};
  }
  return {presets, preview, resources};
}
