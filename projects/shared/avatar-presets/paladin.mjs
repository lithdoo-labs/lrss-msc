import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {castTimeline} from '../../../src/simulation/skills/cast-effects.mjs';
import {PALADIN as P, PALADIN_NUMBERS, chargeBranch, chargeIds, paladinOff, paladinOn, paladinLimits} from '../../../src/simulation/skills/paladin.mjs';
import {equipmentReference, presetRoot} from './content.mjs';
import {buildSkillContent, keyDownBar} from './skill-content.mjs';
import {applyWeaponSpeed, versionSkillSet} from './skill-plan.mjs';
import {idleActor, skill} from './preview.mjs';

const role = 'paladin';
const elements = new Map(chargeIds.map(id => [String(chargeBranch(id)), id]));

function buildTracks({clips, evidence}, pose) {
  const tracks = [];
  for (const [path, clip] of Object.entries(clips)) {
    const [owner, branch, variant, ...rest] = path.split('/');
    const data = path.split('/').slice(1).reduce((node, key) => node[key], evidence.skills[owner].data);
    const alpha = clip.frames.map((_, i) => {
      const {a0, a1} = data[i];
      return a0 === undefined && a1 === undefined ? null : {a0:a0 ?? 255, a1:a1 ?? 255};
    });
    const base = {branch, clip, behind:data.z < 0, startMs:0, endMs:actionDuration(clip),
      ...(alpha.some(Boolean) && {alpha})};
    if (branch === 'trail') {
      const charged = owner === P.blow;
      const action = charged ? rest[0] : variant;
      const frame = Number(rest.at(-1));
      const body = pose(action);
      assert.equal(frame, body.frames.length - 1, path);
      const startMs = actionDuration(body) - body.frames[frame].durationMs;
      for (const id of charged ? [P.blow] : [P.group, P.strong]) {
        tracks.push({...base, id, pose:action, startMs, endMs:startMs + base.endMs,
          ...(charged && {element:elements.get(variant)})});
      }
    } else if (branch === 'hit') {
      // A stab after a swing can land before the previous holy impact ends.
      const slots = owner === P.blow && elements.get(variant) === P.holy ? PALADIN_NUMBERS : paladinLimits[owner];
      tracks.push({...base, id:'hit' + owner, variant:Number(variant), slots});
    } else if (branch === 'mob') {
      const level = evidence.skills[owner].level;
      // Account for the shorter wind-up when a stab follows a swing.
      const swing = pose('swingO1'), stab = pose('stabO1');
      const leadDifference = stab.frames.at(-1).durationMs - swing.frames.at(-1).durationMs;
      const slots = level.mobCount * Math.ceil((level.time * 1000 + leadDifference) / actionDuration(swing));
      tracks.push({...base, id:'mob' + owner, slots, pos:data.pos, repeat:data.repeat});
    } else if (branch === 'catchSuccess' || branch === 'catchFail') {
      tracks.push({...base, id:branch, branch:'catch', slots:evidence.skills[owner].level.mobCount});
    } else {
      assert.equal(branch, 'effect', path);
      if (variant) assert.ok(elements.has(variant), path);
      tracks.push({...base, id:owner, ...(variant && {element:elements.get(variant)})});
    }
  }
  return tracks;
}

function attacks(evidence, tracks, pose) {
  function poses(trail) {
    return Object.entries(trail).map(([action, {lt,rb}]) => {
      const clip = pose(action);
      assert.equal(actionDuration(clip), actionDuration(pose('swingO1')));
      return {action, area:{lt,rb}, atMs:actionDuration(clip) - clip.frames.at(-1).durationMs};
    });
  }
  const ordinary = poses(evidence.skills[P.strong].data.trail);
  const charged = Object.values(evidence.skills[P.blow].data.trail).map(poses);
  // Different elemental images, identical attack geometry.
  for (const variants of charged) assert.deepEqual(variants, charged[0]);
  const definitions = {};
  for (const [id, count] of Object.entries(paladinLimits)) {
    const {rank, level, action, data} = evidence.skills[id];
    assert.deepEqual([level.mobCount ?? 1, level.attackCount ?? 1], [count, 1]);
    const variants = id === P.blow ? charged[0] : ordinary;
    const paladin = action
      ? {id, action, area:data.area, atMs:castTimeline(evidence.bodyFrames[action], actionDuration(pose(action))).atMs}
      : {id, ...variants[0], variants};
    const body = {durationMs:actionDuration(pose(paladin.action))};
    const effectEndMs = Math.max(...tracks.filter(t => t.id === id).map(t => t.endMs));
    // The ordinary damage evaluator in each product owns the actual hit amount.
    definitions[id] = {version:1, revision:'cms079-r1-' + id + '-' + rank, id, rank,
      action:paladin.action, area:paladin.area, body, level:{...level, mobCount:count},
      nodes:[{operation:'release', atMs:paladin.atMs}], effectEndMs, paladin,
      ...(id === P.blow && {stun:{chance:level.prop, durationMs:level.time * 1000}})};
  }
  return definitions;
}

export async function buildPaladin({root, parserRoot, player, wzRoot}) {
  const out = resolve(root, role);
  const args = ['-B', '-X', 'utf8', resolve(presetRoot, 'extract_paladin.py'), parserRoot, out];
  if (wzRoot) args.push('--wz', wzRoot);
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python', args));
  // The sound dispatch orders fire before ice, unlike the visual branch indices.
  const blast = evidence.skills[P.blast];
  blast.useVariants = Object.fromEntries(chargeIds.map((id, index) => {
    const cue = 'Use' + (index + 2);
    return [P.blast + '_' + chargeBranch(id), {cue, ...blast.variantSounds[cue]}];
  }));
  const assets = await buildSkillContent(out, evidence, player);
  const {parts, sounds, resources, locomotion, clips} = assets;
  const avatar = structuredClone(assets.avatar);
  for (const page of Object.values(avatar.data.sprites.pages)) page.resource.key = role + '/' + page.resource.key;
  for (const entry of resources) if (entry.namespace === 'resource.Avatar') entry.key = role + '/' + entry.key;
  const pose = action => avatar.children.find(n => n.attrs.name === action).data.clip;
  // Elemental charges share the same five mace actions. Scale each just once.
  for (const action of [...Object.keys(evidence.skills[P.strong].data.trail), blast.action]) {
    applyWeaponSpeed(pose(action), evidence.speed);
  }
  const tracks = buildTracks(assets, pose);
  const definitions = attacks(evidence, tracks, pose);
  const skills = {};
  for (const [id, {rank, name}] of Object.entries(evidence.skills)) {
    skills[id] = skill(id, rank, name, resources.find(e => e.key === 'skill/' + id + '/icon'));
  }
  function ability(id) {
    const {rank, action} = evidence.skills[id];
    return {id, rank, action, body:{durationMs:actionDuration(pose(action))},
      icon:skills[id].icon, effectEndMs:actionDuration(clips[id + '/effect'])};
  }
  const advanced = evidence.skills[P.advanced];
  const enchant = {
    charges:Object.fromEntries(chargeIds.map(id => [id, ability(id)])),
    advanced:{id:P.advanced, rank:advanced.rank, level:advanced.level},
    magnet:{...ability(P.magnet), level:evidence.skills[P.magnet].level},
  };
  const set = versionSkillSet(role, {sounds, buttons:paladinOff, definitions, tracks, enchant,
    chargeBar:await keyDownBar(out,resources,'KeyDownBar1')});
  const locomotionActions = {...locomotion, sit:'sit'};
  const equipment = equipmentReference(role, avatar, locomotionActions);
  const preset = {avatar, set, equipment, locomotionActions};
  const preview = {parts, actor:idleActor(preset), equipment, skillSet:{id:role, revision:set.revision},
    forms:{normal:{bindings:paladinOff}}, enchanted:paladinOn, skills};
  return {preset, preview, resources};
}
