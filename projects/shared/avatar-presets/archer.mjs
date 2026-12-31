import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {castTimeline} from '../../../src/simulation/skills/cast-effects.mjs';
import {RAIN, STRAFE, PULSE, HURRICANE, HURRICANE_PREPARE_MS, bowSpec} from '../../../src/simulation/skills/bow.mjs';
import {buildSkillContent} from './skill-content.mjs';
import {equipmentReference, presetRoot} from './content.mjs';
import {versionSkillSet} from './skill-plan.mjs';
import {idleActor, skill} from './preview.mjs';

export async function buildArcher({root, parserRoot, player, wzRoot}) {
  const id = 'archer', out = resolve(root, id);
  const args = ['-B','-X','utf8',resolve(presetRoot,'extract_archer.py'),parserRoot,out];
  if (wzRoot) args.push('--wz',wzRoot);
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python', args));
  const {avatar:source, sounds, parts, clips, resources, locomotion} = await buildSkillContent(out,evidence,player);
  const avatar = structuredClone(source);
  for (const page of Object.values(avatar.data.sprites.pages)) page.resource.key = id + '/' + page.resource.key;
  for (const entry of resources) if (entry.namespace === 'resource.Avatar') entry.key = id + '/' + entry.key;

  const buttons = {leftBumper:RAIN, rightBumper:STRAFE, north:PULSE, east:HURRICANE};
  const definitions = {}, skills = {}, tracks = [];
  const timing = {};
  // All four attacks share shoot1. Scale a pose once, never once per binding.
  for (const action of evidence.actions) {
    const clip = avatar.children.find(n=>n.attrs.name === action).data.clip;
    for (const frame of clip.frames) frame.durationMs = Math.trunc(frame.durationMs*(10+evidence.speed)/16);
    const durationMs = actionDuration(clip);
    timing[action] = {durationMs, atMs:castTimeline(evidence.bodyFrames[action],durationMs).atMs};
  }
  const melee = Object.entries(evidence.area).map(([action,rect])=>({action,...rect,...timing[action]}));
  const action = evidence.skills[HURRICANE].data.prepare.action;
  assert.equal(evidence.skills[HURRICANE].data.prepare.time,HURRICANE_PREPARE_MS);
  const {durationMs,atMs} = timing[action];
  assert.deepEqual([action,durationMs,atMs,evidence.reach],['shoot1',800,450,420]);
  for (const [key, entry] of Object.entries(evidence.skills)) {
    const {rank, name, level, data} = entry;
    const throwing = bowSpec(key, level, evidence.reach, melee, data.special);
    const area = key === RAIN ? {lt:level.lt,rb:level.rb}
      : {lt:[-throwing.range,throwing.top],rb:[-throwing.start,throwing.bottom],...(throwing.mode==='single' && {ray:true})};
    const branch = key===HURRICANE ? 'prepare' : 'effect';
    const effect = clips[key+'/'+branch];
    const effectEndMs = actionDuration(effect);
    const add = (owner,kind,clip,slots) => tracks.push({id:owner,branch:kind,clip,
      behind:false,startMs:0,endMs:actionDuration(clip),...(slots && {slots})});
    add(key,branch,effect);
    add('ball'+key,'ball',clips[key+(key===RAIN ? '/special/0' : '/ball')],throwing.slots);
    add('hit'+key,'hit',clips[key+'/hit/0'],key===STRAFE ? 8 : key===HURRICANE ? 10 : 6);
    if (key===HURRICANE) {
      for (const kind of ['keydown','keydownend']) add(kind+key,kind,clips[key+'/'+kind],1);
    }
    skills[key] = skill(key,rank,name,resources.find(r=>r.key==='skill/'+key+'/icon'));
    definitions[key] = {version:1,revision:'cms079-r1-'+key+'-'+rank,id:key,rank,action,area,throwing,
      level:{...level,mobCount:throwing.limit},body:{durationMs},effectEndMs,nodes:[{atMs,operation:'release'}]};
  }
  const set = versionSkillSet(id,{buttons,definitions,sounds,tracks});
  const locomotionActions = {...locomotion,sit:'sit'};
  const equipment = equipmentReference(id,avatar,locomotionActions);
  const preset = {avatar,set,locomotionActions,equipment};
  return {preset,resources,preview:{parts,equipment,actor:idleActor(preset),skills,
    skillSet:{id,revision:set.revision},forms:{normal:{bindings:buttons}}}};
}
