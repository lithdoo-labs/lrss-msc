import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {HERO as H, HERO_MARKERS, heroLimits, heroOff, heroOn} from '../../../src/simulation/skills/hero.mjs';
import {equipmentReference, presetRoot} from './content.mjs';
import {buildSkillContent} from './skill-content.mjs';
import {applyWeaponSpeed, versionSkillSet} from './skill-plan.mjs';
import {idleActor, skill} from './preview.mjs';

const role = 'hero';

function axePoses(trail, pose, speed, sourceMs) {
  return Object.entries(trail.axe).map(([action, {lt,rb}]) => {
    const clip = pose(action);
    assert.equal(actionDuration(clip), sourceMs);
    applyWeaponSpeed(clip, speed);
    const durationMs = actionDuration(clip);
    const atMs = durationMs - clip.frames.at(-1).durationMs;
    return {action, area:{lt,rb}, atMs, durationMs};
  });
}

function buildTracks({clips, evidence}, pose) {
  const tracks = [];
  for (const [path, clip] of Object.entries(clips)) {
    const [owner, branch, variant, action, frame] = path.split('/');
    if (branch === 'state') continue;
    const data = path.split('/').slice(1).reduce((node, key) => node[key], evidence.skills[owner].data);
    const alpha = clip.frames.map((_, i) => {
      const {a0, a1} = data[i];
      return a0 === undefined && a1 === undefined ? null : {a0:a0 ?? 255, a1:a1 ?? 255};
    });
    const base = {branch, clip, behind:data.z < 0, startMs:0, endMs:actionDuration(clip),
      ...(alpha.some(Boolean) && {alpha})};
    if (branch === 'trail') {
      const body = pose(action);
      assert.equal(Number(frame), body.frames.length - 1, path);
      const startMs = actionDuration(body) - body.frames[frame].durationMs;
      for (const id of owner === H.final ? [H.final] : Object.keys(heroLimits)) {
        tracks.push({...base, id, pose:action, startMs, endMs:startMs + base.endMs});
      }
    } else if (branch === 'hit') {
      const slots = owner === H.final ? heroLimits[H.group] : heroLimits[owner];
      tracks.push({...base, id:'hit' + owner, variant:Number(variant), slots,
        ...(data.pos !== undefined && {pos:data.pos})});
    } else if (branch === 'mob') {
      assert.equal(owner, H.coma);
      tracks.push({...base, id:'mob' + owner, slots:HERO_MARKERS, pos:data.pos, repeat:data.repeat});
    } else if (branch === 'special') {
      assert.equal(owner, H.stance);
      tracks.push({...base, id:'special' + owner});
    } else {
      assert.ok(branch === 'finish' || branch === 'effect', path);
      tracks.push({...base, id:owner, ...(branch === 'finish' && {finish:Number(variant)})});
    }
  }
  const orbit = {...clips[H.combo + '/state'], frames:[
    ...clips[H.combo + '/state'].frames, ...clips[H.advanced + '/state'].frames,
  ]};
  assert.equal(orbit.frames.length, 12);
  tracks.push({id:'comboOrbit', branch:'state', slots:11, clip:orbit, behind:false,
    startMs:0, endMs:actionDuration(orbit)});
  return tracks;
}

export async function buildHero({root, parserRoot, player, wzRoot}) {
  const out = resolve(root, role);
  const args = ['-B', '-X', 'utf8', resolve(presetRoot, 'extract_hero.py'), parserRoot, out];
  if (wzRoot) args.push('--wz', wzRoot);
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python', args));
  const stance = evidence.skills[H.stance];
  stance.useVariants = {
    [H.stance]:{cue:'Use', ...stance.useSound},
    [H.stance + '_1']:{cue:'Use1', ...stance.resistSound},
  };
  const assets = await buildSkillContent(out, evidence, player);
  const {parts, sounds, resources, locomotion, clips} = assets;
  const avatar = structuredClone(assets.avatar);
  for (const page of Object.values(avatar.data.sprites.pages)) page.resource.key = role + '/' + page.resource.key;
  for (const entry of resources) if (entry.namespace === 'resource.Avatar') entry.key = role + '/' + entry.key;
  const pose = action => avatar.children.find(n => n.attrs.name === action).data.clip;
  // Round each frame before deriving release times and the matching axe trails.
  const variants = axePoses(evidence.skills[H.strong].data.trail, pose, evidence.speed, 800);
  const followUp = axePoses(evidence.skills[H.final].data.trail, pose, evidence.speed, 700);
  const tracks = buildTracks(assets, pose);
  const definitions = {}, skills = {};
  const {action, area, atMs} = variants[0];
  for (const [id, count] of Object.entries(heroLimits)) {
    const {rank, level} = evidence.skills[id];
    assert.deepEqual([level.mobCount ?? 1, level.attackCount ?? 1], [count, 1]);
    const effectEndMs = Math.max(...tracks.filter(t => t.id === id).map(t => t.endMs));
    definitions[id] = {version:1, revision:'cms079-r1-' + id + '-' + rank, id, rank, action, area,
      body:{durationMs:actionDuration(pose(action))}, level:{...level, mobCount:count},
      nodes:[{operation:'release', atMs}], effectEndMs, hero:{id, action, area, atMs, variants}};
  }
  for (const [id, {rank, name}] of Object.entries(evidence.skills)) {
    skills[id] = skill(id, rank, name, resources.find(e => e.key === 'skill/' + id + '/icon'));
  }
  function ability(id) {
    const {rank, action, level} = evidence.skills[id];
    return {id, rank, action, level, body:{durationMs:actionDuration(pose(action))},
      icon:skills[id].icon, effectEndMs:actionDuration(clips[id + '/effect'])};
  }
  const advanced = evidence.skills[H.advanced];
  const hero = {
    combo:{...ability(H.combo), advanced:{id:H.advanced, rank:advanced.rank, level:advanced.level}},
    final:{...ability(H.final), variants:followUp},
    stance:ability(H.stance),
  };
  const set = versionSkillSet(role, {sounds, buttons:heroOff, definitions, tracks, hero});
  const locomotionActions = {...locomotion, sit:'sit'};
  const equipment = equipmentReference(role, avatar, locomotionActions);
  const preset = {avatar, set, equipment, locomotionActions};
  const preview = {parts, actor:idleActor(preset), equipment, skillSet:{id:role, revision:set.revision},
    forms:{normal:{bindings:heroOff}}, charged:heroOn, skills};
  return {preset, preview, resources};
}
