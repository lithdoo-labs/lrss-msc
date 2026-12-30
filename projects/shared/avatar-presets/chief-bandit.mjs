import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {SHADOW_PARTNER, PARTNER_LAYER} from '../../../src/simulation/skills/shadow-partner.mjs';
import {castTimeline} from '../../../src/simulation/skills/cast-effects.mjs';
import {ASSASSINATE, ASSASSINATE_FINISH, FINISH_ACTION, STRIKE_LEAD_MS} from '../../../src/simulation/skills/assassinate.mjs';
import {buildSkillContent} from './skill-content.mjs';
import {equipmentReference, presetRoot} from './content.mjs';
import {versionSkillSet} from './skill-plan.mjs';
import {idleActor, skill} from './preview.mjs';

export const buildChiefBandit = options => buildThief('chief-bandit', options);
export const buildNightLord = options => buildThief('night-lord', options);

async function buildThief(id, {root, parserRoot, player, wzRoot}) {
  const ranged = id === 'night-lord';
  const out = resolve(root, id);
  const args = ['-B','-X','utf8',resolve(presetRoot,'extract_bandit.py'),parserRoot,out];
  if (ranged) args.push('--night-lord');
  if (wzRoot) args.push('--wz',wzRoot);
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python', args));
  const {avatar:sourceAvatar, sounds, parts, clips, resources, locomotion} = await buildSkillContent(out, evidence, player);
  const avatar = structuredClone(sourceAvatar);
  for (const page of Object.values(avatar.data.sprites.pages)) page.resource.key = id + '/' + page.resource.key;
  for (const entry of resources) if (entry.namespace === 'resource.Avatar') entry.key = id + '/' + entry.key;

  const buttons = ranged
    ? {leftBumper:'4121007', rightBumper:'4111005', north:SHADOW_PARTNER, east:'4001003'}
    : {leftBumper:'4211002', rightBumper:'4201005', north:'4211006', east:'4001003'};
  const tracks = [], blasts = [];
  for (const [path, clip] of Object.entries(clips)) {
    const [owner, branch, variant] = path.split('/');
    if (owner === SHADOW_PARTNER && (branch === 'special' || branch === 'dead')) continue;
    const data = evidence.skills[owner].data[branch];
    const source = variant === undefined ? data : data[variant];
    const alpha = clip.frames.map((_,i) => {
      const {a0,a1} = source[i];
      return a0 === undefined && a1 === undefined ? null : {a0,a1};
    });
    const ball = branch === 'ball';
    if (ball && data.rotatePeriod) clip.rotatePeriod = data.rotatePeriod;
    const status = branch === 'mob', hit = branch === 'hit';
    if (hit && owner === buttons.north) {
      assert.deepEqual(clip.frames.map(f=>f.durationMs),[150,120,120,120]);
      assert.deepEqual(alpha.at(-1),{a0:255,a1:0});
      blasts[Number(variant)] = clip;
      continue;
    }
    const trackId = branch === 'special' ? ASSASSINATE_FINISH : hit || status || ball ? branch + owner : owner;
    tracks.push({id:trackId, branch, clip, behind:source.z < 0,
      startMs:0, endMs:actionDuration(clip), ...(alpha.some(Boolean) && {alpha}),
      ...((branch === 'remain' || owner === ASSASSINATE) && {anchor:'snapshot'}),
      ...(ball && {slots:2*(evidence.skills[owner].level.bulletCount ?? 1)}),
      ...(hit && (ranged ? {slots:12} : {slots:1, variant:Number(variant)})),
      // At most four 4 s stuns can overlap with the 1050 ms body lock.
      ...(status && {slots:4, pos:source.pos, repeat:source.repeat})});
  }
  const definitions = {}, skills = {};
  let darkSight, pickpocket, flashJump, shadowPartner;
  assert.equal(evidence.speed,ranged ? 3 : 4);
  const melee = ranged && Object.entries(evidence.area).map(([action,{lt,rb}]) => ({
    action,lt,rb,...clawTiming(action),
  }));
  // Ordinary claw actions use the lead before the last frame. Avenger uses its own signed alias delays.
  function clawTiming(action) {
    const clip = avatar.children.find(n=>n.attrs.name === action).data.clip;
    const rows = evidence.bodyFrames[action];
    const total = actionDuration(clip);
    const lead = total - clip.frames.at(-1).durationMs;
    for (const f of clip.frames) f.durationMs = Math.trunc(f.durationMs * (10+evidence.speed)/16);
    const durationMs = actionDuration(clip);
    const atMs = rows.some(f=>f.delay<0) ? castTimeline(rows,durationMs).atMs : Math.trunc(durationMs*lead/total);
    return {durationMs,atMs};
  }
  for (const [key, entry] of Object.entries(evidence.skills)) {
    const {name,level,rank} = entry;
    const action = key === '4121007' ? 'swingO1' : entry.action;
    skills[key] = skill(key, rank, name, resources.find(e => e.key === 'skill/' + key + '/icon'));
    const effectEndMs = Math.max(...tracks.filter(t => t.id === key).map(t => t.endMs));
    if (key === '4111006') {
      assert.deepEqual([action,rank,effectEndMs],[null,20,600]);
      assert.deepEqual(clips[key + '/effect'].frames.map(f=>f.durationMs),[120,120,120,120,120]);
      flashJump = {id:key, rank, effectEndMs};
      continue;
    }
    const clip = avatar.children.find(n => n.attrs.name === action).data.clip;
    if (key === SHADOW_PARTNER) {
      const poses = evidence.partnerPoses, layer = clips[key+'/special'], dead = clips[key+'/dead'];
      for (const node of avatar.children) {
        const pose = poses[node.attrs.name];
        assert.equal(pose?.length, node.data.clip.frames.length, 'Shadow pose '+node.attrs.name);
        for (const i of pose) assert.ok(layer.frames[i]);
      }
      const deadStart = layer.frames.length;
      assert.deepEqual(dead.frames.map(f=>f.durationMs),[200,120,120]);
      assert.deepEqual([action,rank,level.time,level.x,level.y,actionDuration(clip),effectEndMs,
        actionDuration(clips[key+'/effect0'])],['alert',30,180,80,50,1500,1500,935]);
      const combined = {...layer,frames:[...layer.frames,...dead.frames]};
      tracks.push({id:PARTNER_LAYER,branch:'special',behind:true,clip:combined,startMs:0,endMs:actionDuration(dead)});
      shadowPartner = {id:key,action,rank,level,poses,deadStart,durationMs:level.time*1000,
        body:{durationMs:actionDuration(clip)},effectEndMs,icon:skills[key].icon};
      continue;
    }
    if (key === '4211003') {
      pickpocket = {id:key,action,rank,durationMs:level.time*1000,prop:level.prop,
        body:{durationMs:actionDuration(clip)},effectEndMs,icon:skills[key].icon};
      continue;
    }
    if (key === buttons.east) {
      darkSight = {id:key, action, rank, durationMs:level.time * 1000, body:{durationMs:actionDuration(clip)}, effectEndMs};
      continue;
    }
    if (ranged) {
      const single = key === buttons.leftBumper;
      const {durationMs,atMs} = clawTiming(action);
      const actions = single ? ['swingO1','swingO2','swingO3'] : [action];
      for (const pose of actions.slice(1)) assert.deepEqual(clawTiming(pose), {durationMs,atMs});
      const range = evidence.reach;
      // Avenger can hit from the player's feet. Only crouching forces a stab.
      const area = single ? {lt:[-range,-28],rb:[-65,-28],ray:true} : {lt:[-range,-64],rb:[0,9]};
      const throwing = {range, start:65, y:-28, count:level.bulletCount ?? 1, limit:level.mobCount ?? 1,
        top:-64,bottom:9,mode:single?'single':'pierce', actions,
        ...(single ? {melee} : {hitStart:Math.abs(area.rb[0]), melee:melee.filter(pose=>pose.action==='proneStab')})};
      const max = level.mobCount ?? 1;
      assert.deepEqual([range,throwing.count,max,durationMs,atMs],single?[400,3,1,648,364]:[400,1,6,681,583]);
      definitions[key] = {version:1,revision:'cms079-r1-'+key+'-'+rank,id:key,rank,action,area,throwing,
        level:{...level,mobCount:max},body:{durationMs},effectEndMs,nodes:[{atMs,operation:'release'}]};
      continue;
    }
    for (const frame of clip.frames) frame.durationMs = Math.trunc(frame.durationMs * (10 + evidence.speed) / 16);
    const {body,atMs} = castTimeline(evidence.bodyFrames[action],actionDuration(clip));
    const area = level.lt ? {lt:level.lt, rb:level.rb} : evidence.area;
    const nodes = [{atMs,operation:'release'}];
    let finisher;
    if (key === ASSASSINATE) {
      const end = avatar.children.find(n=>n.attrs.name === FINISH_ACTION).data.clip;
      for (const frame of end.frames) frame.durationMs = Math.trunc(frame.durationMs * (10 + evidence.speed) / 16);
      finisher = {action:FINISH_ACTION,atMs:body.durationMs,durationMs:actionDuration(end),
        distance:Math.abs(area.lt[0]),effectEndMs:actionDuration(clips[key+'/special'])};
      nodes[0].atMs += STRIKE_LEAD_MS;
      nodes[0].lines = level.attackCount;
      nodes.push({atMs:finisher.atMs+STRIKE_LEAD_MS,operation:'release',lines:1});
      assert.deepEqual([action,rank,area,level.mobCount,level.attackCount,atMs,body.durationMs,finisher.durationMs,
        effectEndMs,finisher.effectEndMs],['assassination',30,{lt:[-100,-120],rb:[-10,0]},1,3,612,1592,366,1960,600]);
      assert.ok(sounds[ASSASSINATE_FINISH]);
    }
    definitions[key] = {version:1, revision:'cms079-r1-' + key + '-' + rank, id:key, rank, action, area,
      level:{...level, mobCount:level.mobCount ?? 1}, body, effectEndMs, nodes, ...(finisher && {finisher}),
      ...(key === buttons.leftBumper && {stun:{chance:level.prop,durationMs:level.time * 1000}})};
  }
  if (!ranged) {
    const bomb = definitions[buttons.north];
    assert.deepEqual([bomb.action,bomb.body.durationMs,bomb.nodes[0].atMs,bomb.level.attackCount,bomb.level.mobCount,
      blasts.filter(Boolean).length,pickpocket.action,pickpocket.body.durationMs],['prone2',874,611,20,6,9,'alert4',900]);
  }
  const set = versionSkillSet(id,{sounds, buttons, definitions, tracks, darkSight, ...(ranged ? {shadowPartner} : {pickpocket, blasts,revealAttackId:ASSASSINATE}), flashJump});
  const locomotionActions = {...locomotion,sit:'sit'};
  const equipment = equipmentReference(id, avatar, locomotionActions);
  const preset = {avatar, set, equipment, locomotionActions};
  const preview = {parts, actor:idleActor(preset), equipment, skillSet:{id,revision:set.revision},
    forms:{normal:{bindings:buttons}}, skills};
  return {preset, preview, resources};
}
