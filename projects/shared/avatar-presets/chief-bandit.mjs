import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {castTimeline} from '../../../src/simulation/skills/cast-effects.mjs';
import {buildSkillContent} from './skill-content.mjs';
import {equipmentReference, presetRoot} from './content.mjs';
import {versionSkillSet} from './skill-plan.mjs';
import {idleActor, skill} from './preview.mjs';

export async function buildChiefBandit({root, parserRoot, player, wzRoot}) {
  const id = 'chief-bandit';
  const out = resolve(root, id);
  const args = ['-B','-X','utf8',resolve(presetRoot,'extract_bandit.py'),parserRoot,out];
  if (wzRoot) args.push('--wz',wzRoot);
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python', args));
  const {avatar:sourceAvatar, sounds, parts, clips, resources, locomotion} = await buildSkillContent(out, evidence, player);
  const avatar = structuredClone(sourceAvatar);
  for (const page of Object.values(avatar.data.sprites.pages)) page.resource.key = id + '/' + page.resource.key;
  for (const entry of resources) if (entry.namespace === 'resource.Avatar') entry.key = id + '/' + entry.key;

  const buttons = {leftBumper:'4211002', rightBumper:'4201005', north:'4211006', east:'4001003'};
  const tracks = [], blasts = [];
  for (const [path, clip] of Object.entries(clips)) {
    const [owner, branch, variant] = path.split('/');
    const data = evidence.skills[owner].data[branch];
    const source = variant === undefined ? data : data[variant];
    const alpha = clip.frames.map((_,i) => {
      const {a0,a1} = source[i];
      return a0 === undefined && a1 === undefined ? null : {a0,a1};
    });
    const status = branch === 'mob', hit = branch === 'hit';
    if (hit && owner === buttons.north) {
      assert.deepEqual(clip.frames.map(f=>f.durationMs),[150,120,120,120]);
      assert.deepEqual(alpha.at(-1),{a0:255,a1:0});
      blasts[Number(variant)] = clip;
      continue;
    }
    tracks.push({id:hit || status ? branch + owner : owner, branch, clip, behind:source.z < 0,
      startMs:0, endMs:actionDuration(clip), ...(alpha.some(Boolean) && {alpha}),
      ...(branch === 'remain' && {anchor:'snapshot'}),
      ...(hit && {slots:1, variant:Number(variant)}),
      // At most four 4 s stuns can overlap with the 1050 ms body lock.
      ...(status && {slots:4, pos:source.pos, repeat:source.repeat})});
  }
  const definitions = {}, skills = {};
  let darkSight, pickpocket, flashJump;
  assert.equal(evidence.speed,4);
  for (const [key, {action, name, level, rank}] of Object.entries(evidence.skills)) {
    skills[key] = skill(key, rank, name, resources.find(e => e.key === 'skill/' + key + '/icon'));
    const effectEndMs = Math.max(...tracks.filter(t => t.id === key).map(t => t.endMs));
    if (key === '4111006') {
      assert.deepEqual([action,rank,effectEndMs],[null,20,600]);
      assert.deepEqual(clips[key + '/effect'].frames.map(f=>f.durationMs),[120,120,120,120,120]);
      flashJump = {id:key, rank, effectEndMs};
      continue;
    }
    const clip = avatar.children.find(n => n.attrs.name === action).data.clip;
    if (key === '4211003') {
      pickpocket = {id:key,action,rank,durationMs:level.time*1000,prop:level.prop,
        body:{durationMs:actionDuration(clip)},effectEndMs,icon:skills[key].icon};
      continue;
    }
    if (key === buttons.east) {
      darkSight = {id:key, action, rank, durationMs:level.time * 1000, body:{durationMs:actionDuration(clip)}, effectEndMs};
      continue;
    }
    for (const frame of clip.frames) frame.durationMs = Math.trunc(frame.durationMs * (10 + evidence.speed) / 16);
    const {body,atMs} = castTimeline(evidence.bodyFrames[action],actionDuration(clip));
    const area = level.lt ? {lt:level.lt, rb:level.rb} : evidence.area;
    definitions[key] = {version:1, revision:'cms079-r1-' + key + '-' + rank, id:key, rank, action, area,
      level:{...level, mobCount:level.mobCount ?? 1}, body, effectEndMs, nodes:[{atMs, operation:'release'}],
      ...(key === buttons.leftBumper && {stun:{chance:level.prop,durationMs:level.time * 1000}})};
  }
  const bomb = definitions[buttons.north];
  assert.deepEqual([bomb.action,bomb.body.durationMs,bomb.nodes[0].atMs,bomb.level.attackCount,bomb.level.mobCount,
    blasts.filter(Boolean).length,pickpocket.action,pickpocket.body.durationMs],['prone2',874,611,20,6,9,'alert4',900]);
  const set = versionSkillSet(id,{sounds, buttons, definitions, tracks, darkSight, pickpocket, blasts, flashJump});
  const locomotionActions = {...locomotion,sit:'sit'};
  const equipment = equipmentReference(id, avatar, locomotionActions);
  const preset = {avatar, set, equipment, locomotionActions};
  const preview = {parts, actor:idleActor(preset), equipment, skillSet:{id,revision:set.revision},
    forms:{normal:{bindings:buttons}}, skills};
  return {preset, preview, resources};
}
