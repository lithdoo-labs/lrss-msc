import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {validateEffectData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {castTimeline} from '../../../src/simulation/skills/cast-effects.mjs';
import {ERUPTION, ICE_ARROW, PHOENIX, PIERCE, MAX_CHARGE_MS, crossbowSpec} from '../../../src/simulation/skills/crossbow.mjs';
import {buildSkillContent, keyDownBar} from './skill-content.mjs';
import {equipmentReference, presetRoot} from './content.mjs';
import {versionSkillSet} from './skill-plan.mjs';
import {idleActor, skill} from './preview.mjs';

function marksmanTracks(clips, skills, definitions) {
  return Object.entries(clips).map(([path,clip]) => {
    const [owner,branch,index] = path.split('/');
    const source = skills[owner].data[branch];
    const props = index === undefined ? source : source[index];
    const alpha = clip.frames.map((_, i) => {
      const {a0, a1} = props[i];
      return a0 === undefined && a1 === undefined ? null : {a0, a1};
    });
    if (owner === ICE_ARROW && branch === 'effect0') {
      // WZ z is draw order. z0/z1 are zoom percentages local to each frame.
      const zoom = clip.frames.map((_, i) => {
        const {z0,z1} = props[i];
        return z0 === undefined && z1 === undefined ? null : {z0,z1};
      });
      assert.deepEqual(zoom,[null,{z0:100,z1:200}]);
      clip.zoom = zoom;
      validateEffectData({clip});
    }
    const track = {id:owner, branch, clip, behind:(props.z ?? 0) < 0, startMs:0, endMs:actionDuration(clip),
      ...(alpha.some(Boolean) && {alpha})};
    if (branch === 'effect' || branch === 'effect0') return track;
    if (branch === 'summon') return {...track,id:'summon/'+index,summon:index};
    if (branch === 'tile') return {...track,id:'tile'+owner+'/'+index,slots:11};
    if (branch === 'hit') {
      // Pierce can hit at maximum range and then again up close on the next tap.
      // Ice's 1300 ms hit clip can overlap three casts with staggered arrival times.
      const slots = owner===PHOENIX ? (index==='0'?1:3) : owner===PIERCE ? 2 : owner===ICE_ARROW ? 18 : 6;
      return {...track,id:'hit'+owner,slots,
        ...((owner===PHOENIX || owner===PIERCE) && {variant:Number(index)}),
        ...(props.pos!==undefined && {pos:props.pos}), ...(props.hitAfter!==undefined && {hitAfter:props.hitAfter})};
    }
    if (branch === 'special' && owner === ICE_ARROW) {
      const phase = 'special'+index;
      return {...track,id:phase+owner,branch:phase,slots:10};
    }
    if (branch === 'ball' || branch === 'special')
      return {...track,id:'ball'+owner,branch:'ball',slots:definitions[owner].throwing.slots};
    assert.ok(branch === 'prepare' || branch === 'keydown',path);
    return {...track,id:branch+owner,slots:1};
  });
}

export async function buildMarksman({root, parserRoot, player, wzRoot, packSheets=false}) {
  const id = 'marksman', out = resolve(root,id);
  const args = ['-B','-X','utf8',resolve(presetRoot,'extract_marksman.py'),parserRoot,out];
  if (wzRoot) args.push('--wz',wzRoot);
  if (packSheets) args.push('--pack-sheets');
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python',args));
  const {avatar:source, sounds, parts, nameTag, transparent, clips, resources, locomotion} = await buildSkillContent(out,evidence,player);
  const avatar = structuredClone(source);
  for (const page of Object.values(avatar.data.sprites.pages)) page.resource.key = id+'/'+page.resource.key;
  for (const entry of resources) if (entry.namespace === 'resource.Avatar') entry.key = id+'/'+entry.key;
  const buttons = {leftBumper:ERUPTION, rightBumper:ICE_ARROW, north:PHOENIX, east:PIERCE};
  const definitions = {}, skills = {}, timing = {};
  assert.equal(evidence.speed,6);
  for (const action of evidence.actions) {
    const clip = avatar.children.find(n=>n.attrs.name === action).data.clip;
    assert.ok(clip.frames.every(f=>f.layers.some(layer=>layer.id==='weapon')),action);
    const durationMs = actionDuration(clip);
    timing[action] = {durationMs,atMs:castTimeline(evidence.bodyFrames[action],durationMs).atMs};
  }
  const melee = Object.entries(evidence.area).map(([action,rect])=>({action,...rect,...timing[action]}));
  const {durationMs,atMs} = timing.shoot2;
  assert.deepEqual([durationMs,atMs,evidence.reach,timing.alert2.durationMs,timing.dash.durationMs],[820,670,420,600,1]);
  for (const [key, {rank,name,level,data}] of Object.entries(evidence.skills)) {
    skills[key] = skill(key,rank,name,resources.find(r=>r.key==='skill/'+key+'/icon'));
    const base = {version:1,revision:'cms079-r1-'+key+'-'+rank,id:key,rank};
    if (key === PHOENIX) {
      const {range,attackAfter,mobCount,type} = data.summon.attack1.info;
      const durations = Object.fromEntries(Object.keys(data.summon).map(action=>
        [action,actionDuration(clips[key+'/summon/'+action])]));
      assert.deepEqual([type,mobCount,attackAfter,durations.attack1,data.tile.effectDistance],[1,4,1440,1830,20]);
      // Persistent toggle. The short freeze is product tuning independent of the WZ summon lifetime.
      definitions[key] = {...base,action:'alert2',area:range,level:{mobCount},freezeMs:2000,
        body:{durationMs:timing.alert2.durationMs},effectEndMs:0,nodes:[{atMs:0,operation:'summon'}],
        summon:{phoenix:true,durations,range,attackAfter,mobCount,flight:{offset:60,height:60,speed:180}}};
      continue;
    }
    const throwing = crossbowSpec(key,level,evidence.reach,melee,data.special);
    const area = key === ERUPTION ? {lt:level.lt,rb:level.rb}
      : {lt:[-throwing.range,throwing.top],rb:[-throwing.start,throwing.bottom],...(key===ICE_ARROW && {ray:true})};
    const charge = key===PIERCE && {action:data.prepare.action,prepareMs:data.prepare.time,maxMs:MAX_CHARGE_MS};
    if (charge) {
      assert.deepEqual([charge.action,charge.prepareMs,data.ball.delay,data.hit.order],['dash',1200,300,1]);
      assert.equal(actionDuration(clips[key+'/prepare']),charge.prepareMs);
      assert.equal(actionDuration(clips[key+'/keydown']),480);
    }
    definitions[key] = {...base,action:'shoot2',area,level,throwing,body:{durationMs},
      effectEndMs:actionDuration(clips[key+'/effect']),nodes:[{atMs:charge ? data.ball.delay : atMs,operation:'release'}],
      ...(charge && {charge}), ...(key===ICE_ARROW && {freezeMs:level.time*1000})};
  }
  const tracks = marksmanTracks(clips,evidence.skills,definitions);
  const set = versionSkillSet(id,{buttons,definitions,sounds,tracks,chargeBar:await keyDownBar(out,resources,'KeyDownBar')});
  const locomotionActions = {...locomotion,sit:'sit'};
  const equipment = equipmentReference(id,avatar,locomotionActions);
  const preset = {avatar,set,locomotionActions,equipment,nameTag};
  return {preset,resources,preview:{parts,equipment,nameTag,transparent,actor:idleActor(preset),skills,
    skillSet:{id,revision:set.revision},forms:{normal:{bindings:buttons}}}};
}
