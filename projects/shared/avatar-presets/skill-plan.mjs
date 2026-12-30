import assert from 'node:assert/strict';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {sha256} from './content.mjs';

export function versionSkillSet(id, set) {
  return {...set, version: 1, id, revision: 'sha256:' + sha256(Buffer.from(JSON.stringify(set)))};
}

export function applyWeaponSpeed(clip, attackSpeed) {
  const speed = Math.max(2, Math.min(10, attackSpeed));
  for (const frame of clip.frames) frame.durationMs = Math.trunc(frame.durationMs * (speed + 10) / 16);
}

export function compileSkills(assets, rank) {
  const {clips, evidence} = assets;
  const avatar = structuredClone(assets.avatar);
  const set = {sounds: assets.sounds, buttons: {}, definitions: {}, tracks: []};
  const effects = [];
  for (const [id, {button, data}] of Object.entries(evidence.skills)) {
    const level = data.level[rank];
    assert.ok(level, 'Missing skill level ' + rank);
    const action = level.action ?? data.action[0];
    const rows = evidence.bodyFrames[action];
    const clip = avatar.children.find(node => node.attrs.name === action).data.clip;
    const sourceMs = actionDuration(clip);
    const preMs = rows.some(row => row.action)
      ? rows.reduce((sum, row) => sum + Math.max(0, -row.delay), 0)
      : sourceMs - clip.frames.at(-1).durationMs;
    applyWeaponSpeed(clip, evidence.weapon.attackSpeed);
    const durationMs = actionDuration(clip);
    const atMs = Math.trunc(durationMs * preMs / sourceMs);
    const afterimage = data.afterimage?.[evidence.weapon.afterImage]?.[action];
    const {lt, rb} = afterimage ?? level;
    assert.ok(lt && rb, id);
    if (data.weapon) assert.equal(data.weapon, Math.trunc(evidence.weaponId / 10000) % 100);

    let effectEndMs = 0;
    for (const [path, effect] of Object.entries(clips)) {
      const [owner, branch, weapon, variant, frame] = path.split('/');
      if (owner !== id || branch === 'hit') continue;
      const trail = branch === 'afterimage';
      if (trail && (weapon !== evidence.weapon.afterImage || variant !== action)) continue;
      if (id === '1311001' && /^effect[1-9]/.test(branch) && Number(branch.slice(6)) > level.attackCount) continue;
      const source = trail ? afterimage[frame] : data[branch];
      const alpha = effect.frames.map((_, i) => {
        const {a0, a1} = source[i];
        return {a0, a1};
      });
      const startMs = trail ? clip.frames.slice(0, Number(frame)).reduce((sum, f) => sum + f.durationMs, 0) : 0;
      const endMs = startMs + actionDuration(effect);
      effectEndMs = Math.max(endMs, effectEndMs);
      set.tracks.push({id, startMs, endMs, behind: source.z < 0, alpha});
      effects.push({key: 'use:' + path, tag: 'ms-effect', data: {clip: effect}, children: [],
        attrs: {'world-x': '0', 'world-y': '0', 'frame-index': '0', 'elapsed-ms': '0', facing: 'left',
          opacity: '255', visible: 'false'}});
    }
    set.buttons[button] = id;
    set.definitions[id] = {version: 1, revision: 'openms-07994de-' + rank, id, rank, action, level, area: {lt, rb},
      nodes: [{atMs, operation: 'release'}], body: {durationMs}, effectEndMs};
  }
  return {set: versionSkillSet('dragon-knight', set), avatar, effects};
}
