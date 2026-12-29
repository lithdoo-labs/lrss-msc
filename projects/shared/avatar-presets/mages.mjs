import {STATUS_SLOTS} from '../../../src/presentation/projection/area-effects.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {projectileLifetimeBound} from '../../../src/simulation/skills/projectile.mjs';
import {castTimeline} from '../../../src/simulation/skills/cast-effects.mjs';
import {HEAL, healTargets} from '../../../src/simulation/skills/heal.mjs';
import {summonPriority} from '../../../src/simulation/skills/player-summon.mjs';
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
  for (const {id, attack, secondary, zone, summon, summonBindings, teleport, parts} of specs) {
    const assets = await buildSkillContent(resolve(out, id), data[id], player);
    const {sounds, evidence, clips} = assets;
    const avatar = structuredClone(assets.avatar);
    // A mist variant is a single bitmap with a two-part opacity envelope.
    // Refuse to discard artwork if a later WZ revision changes either frame.
    const mist = [];
    const duplicates = new Set();
    if (zone === '2111003') {
      const tiles = evidence.skills[zone].data.tile;
      for (const [i, tile] of Object.entries(tiles)) {
        const key = zone+'/tile/'+i;
        const {frames} = clips[key];
        assert.equal(frames.length, 2);
        const [first, second] = frames;
        assert.deepEqual({...first, resource:null}, {...second, resource:null});
        assert.equal(first.resource.contentVersion, second.resource.contentVersion);
        assert.deepEqual([tile[0].a0,tile[0].a1,tile[1].a0,tile[1].a1], [128,255,255,128]);
        assert.ok(!tile.z);
        mist[Number(i)] = first;
        duplicates.add(second.resource.key);
        delete clips[key];
      }
      assert.equal(mist.length, 11);
    }
    // Share only byte-identical pages. Each outfit still has its own appearance and revision.
    const refs = new Map(Object.values(avatar.data.sprites.pages).map(({resource}) => [resource.key, resource]));
    for (const entry of assets.resources) {
      if (duplicates.has(entry.key)) continue;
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
    const definitions = {};
    const duration = name => actionDuration(avatar.children.find(n => n.attrs.name === name).data.clip);
    for (const key of [attack, secondary, zone, ...Object.values(summonBindings ?? {})].filter(Boolean)) {
      const {action, rank, level} = evidence.skills[key];
      const rows = evidence.bodyFrames[action];
      const name = evidence.skills[key].data.prepare?.action;
      const prepare = name && {action:name, durationMs:duration(name)};
      const {atMs, body} = castTimeline(rows, duration(action), prepare);
      const healing = key === HEAL && healTargets(level);
      assert.ok(healing ? atMs === 0 : atMs > (prepare?.durationMs ?? 0) && atMs < body.durationMs, action);
      const area = healing ? healing.area : level.lt ? {lt:level.lt, rb:level.rb} : {lt:[-300,-28], rb:[0,-28], ray:true};
      const projectile = clips[key + '/ball'] && {
        mode:area.ray ? 'locked' : 'piercing', range:Math.abs(area.lt[0]), speed:id === 'bishop' ? 1000/1.5 : 800,
        top:area.lt[1], bottom:area.rb[1], limit:level.mobCount ?? 1
      };
      definitions[key] = {version:1, revision:'cms079-r1-' + key + '-' + rank, id:key, rank, action,
        area, level:{mobCount:healing ? healing.maxTargets : level.mobCount ?? 1}, nodes:[{atMs, operation:'release'}], body,
        ...(healing && {heal:healing.heal}),
        ...(key === zone && {zone:{...area, durationMs:level.time * 1000, chance:level.prop,
          variants:Object.keys(evidence.skills[key].data.tile).length}}),
        ...(key === '2111006' && {poison:{chance:level.prop, durationMs:level.time * 1000}}),
        ...(projectile && {projectile}), ...(key === '2211002' && {freezeMs:level.time * 1000})};
    }
    if (summon) {
      const {action,rank,data} = evidence.skills[summon];
      const {range,attackAfter,mobCount,priority} = data.summon.attack1.info;
      const durations = {};
      const flying = !!data.summon.fly;
      for (const name of ['summoned','stand',flying ? 'fly' : 'move','attack1','die']) {
        durations[name] = actionDuration(clips[summon+'/summon/'+name]);
      }
      assert.ok(attackAfter > 0 && attackAfter < durations.attack1 && mobCount === 3);
      const durationMs = actionDuration(avatar.children.find(n=>n.attrs.name===action).data.clip);
      definitions[summon] = {version:1, revision:'cms079-r3-'+summon+'-'+rank,id:summon,rank,action,
        level:{mobCount},area:range,body:{durationMs},nodes:[{atMs:0,operation:'summon'}],
        summon:{durations,range,attackAfter,mobCount,priority:summonPriority(priority),
          ...(flying && {flight:{offset:60,speed:180}})}};
    }
    const tracks = [];
    if (mist.length) {
      const {lt, rb, durationMs} = definitions[zone].zone;
      tracks.push({id:'tile'+zone+'/0', slots:1, startMs:0, endMs:durationMs, behind:false,
        mist:{lt,rb}, clip:{sourceFacing:'left', playback:{mode:'hold'}, frames:mist}});
    }
    let particles;
    for (const [key, clip] of Object.entries(clips)) {
      const [owner, branch, variant] = key.split('/');
      const hit = branch === 'hit';
      const {level} = evidence.skills[owner];
      const source = evidence.skills[owner].data[branch];
      if (branch === 'special') {
        const {start, interval, count, duration} = source;
        particles ??= {id:owner, lt:level.lt, rb:level.rb, start, interval, count, duration, clips:[]};
        particles.clips[Number(variant)] = clip;
        continue;
      }
      const props = variant ? source[variant] : source;
      const z = props.z ?? 0;
      const alpha = clip.frames.map((_, i) => {
        const {a0, a1} = props[i];
        return a0 === undefined && a1 === undefined ? null : {a0, a1};
      });
      const tile = branch === 'tile';
      const id = branch === 'summon' ? 'summon/'+variant : tile ? 'tile' + owner + '/' + variant : ['hit','mob','ball','affected'].includes(branch) ? branch + owner : owner;
      const slots = branch === 'mob' || (hit && owner === zone) ? STATUS_SLOTS :
        tile ? 1 : hit ? definitions[owner].level.mobCount : 0;
      if (tile && owner === '12111005') clip.fixedSurface = true;
      const metadata = Object.fromEntries(['pos','repeat','hitAfter'].filter(k => k in props).map(k => [k,props[k]]));
      tracks.push({id, clip, branch, ...metadata, ...(branch === 'summon' && {summon:variant}), behind: z < 0, ...(alpha.some(Boolean) && {alpha}),
        startMs:0, endMs:actionDuration(clip),
        ...(slots && {slots})});
    }
    // One flight slot per mage. Even the fastest follow-up cannot reach its
    // release node before the previous projectile expires on the 20 ms clock.
    for (const def of Object.values(definitions)) {
      if (def.projectile) {
        const lifetime = projectileLifetimeBound(def.projectile, 20);
        const recovery = def.body.durationMs - def.nodes[0].atMs;
        assert.ok(Object.values(definitions).every(other => !other.projectile || recovery + other.nodes[0].atMs > lifetime),
          'overlapping projectile releases require additional slots');
      }
      def.effectEndMs = def.summon ? 0 : Math.max(...skillTracks({tracks, particles, definitions}).filter(t => t.id === def.id).map(t => t.endMs));
    }
    const move = evidence.skills[teleport];
    const buttons = {leftBumper:attack, rightBumper:secondary, north:zone ?? summon, east:teleport};
    const set = versionSkillSet(id, {sounds, buttons, tracks, ...(particles && {particles}),
      ...(summonBindings && {summonBindings:{summonId:summon,...summonBindings}}),
      teleport:{id:teleport, range:move.level.range, rank:move.rank}, definitions});
    const locomotionActions = {...assets.locomotion, sit:'sit'};
    const equipment = equipmentReference(id, avatar, locomotionActions);
    const preset = presets[id] = {avatar, set, equipment, locomotionActions};
    const skills = {};
    for (const [key, item] of Object.entries(evidence.skills)) {
      skills[key] = skill(key, item.rank, item.name, assets.resources.find(e => e.key === 'skill/' + key + '/icon'));
    }
    assert.deepEqual(assets.parts, parts);
    preview[id] = {parts:assets.parts,
      ...(assets.transparent && {transparent:assets.transparent}), actor:idleActor(preset), equipment, skillSet:{id, revision:set.revision},
      forms:{normal:{bindings:buttons}}, ...(summonBindings && {summonBindings:set.summonBindings}), skills};
  }
  return {presets, preview, resources};
}
