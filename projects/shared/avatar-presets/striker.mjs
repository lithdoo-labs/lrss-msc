import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {brawlerProjectile} from '../../../src/simulation/skills/brawler-combat.mjs';
import {strikerRows,uppercutTimes} from '../../../src/simulation/skills/brawler.mjs';
import {equipmentReference,presetRoot} from './content.mjs';
import {idleActor,skill} from './preview.mjs';
import {buildSkillAssets} from './skill-content.mjs';
import {versionSkillSet} from './skill-plan.mjs';

const {normal:buttons,energy:energized} = strikerRows;
const nodes = {'5101002':[480],'5101003':uppercutTimes,'15101003':[0],'15101005':[180],'5121002':[810],'15111007':[540]};

function strikerTrack(path,clip,skills) {
  const [owner,branch,index] = path.split('/');
  const source = skills[owner].data[branch];
  const props = index === undefined ? source : source[index];
  const track = {id:owner,branch,clip,behind:props.z<0,startMs:0,endMs:actionDuration(clip)};
  if (owner === buttons.north && index === '1') return {...track,id:'energyAura',behind:true};
  if (branch === 'effect' || branch === 'effect0') return track;
  const slots = branch === 'keydown' || branch === 'ball' ? 1 : skills[owner].level.mobCount ?? 1;
  return {...track,id:branch+owner,slots,
    ...(branch === 'hit' && ['5101003','15101003'].includes(owner) && {variant:Number(index)}),
    ...(props.pos!==undefined && {pos:props.pos}), ...(props.repeat!==undefined && {repeat:props.repeat})};
}

function attackArea({data,level}) {
  if (data.area) return data.area;
  if (level.lt) return {lt:level.lt,rb:level.rb};
  if (level.range === 200) return {lt:[-level.range,-90],rb:[0,30]};
  assert.equal(level.range,600);
  return {lt:[-level.range,-60],rb:[0,0]};
}

// The outfit is shared with Brawler. Travel supplies it after dressing the hub,
// while Boss Battle passes the equivalent avatar with its imported atlas keys.
export async function buildStriker({root,parserRoot,wzRoot},chargeBar) {
  const role = 'striker', out = resolve(root,role);
  const args = ['-B','-X','utf8',resolve(presetRoot,'extract_striker.py'),parserRoot,out];
  if (wzRoot) args.push('--wz',wzRoot);
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python',args));
  const {resources,clips,sounds} = await buildSkillAssets(out,evidence);
  const tracks = Object.entries(clips).map(([path,clip])=>strikerTrack(path,clip,evidence.skills));
  const skills = {};
  for (const [id,{name,rank}] of Object.entries(evidence.skills)) {
    skills[id] = skill(id,rank,name,resources.find(r=>r.key==='skill/'+id+'/icon'));
  }
  const energy = {id:buttons.north,rank:skills[buttons.north].level,icon:skills[buttons.north].icon,bindings:energized};
  return (avatar,locomotionActions,parts,transparent) => {
    const poses = Object.fromEntries(avatar.children.map(node=>[node.attrs.name,node.data.clip]));
    assert.equal(actionDuration(poses.dash),1);
    const definitions = {};
    for (const [id,deadlines] of Object.entries(nodes)) {
      const source = evidence.skills[id], {action,level,rank} = source;
      const durationMs = actionDuration(poses[action]);
      const effectEndMs = Math.max(...tracks.filter(t=>t.id===id).map(t=>t.endMs));
      assert.ok(effectEndMs>0 && durationMs>deadlines.at(-1),id);
      assert.equal(Number(level.attackCount ?? 1),deadlines.length);
      const projectile = brawlerProjectile(id);
      definitions[id] = {version:1,revision:'cms079-r1-'+id+'-'+rank,id,rank,action,area:attackArea(source),
        level:{damage:level.damage,mobCount:level.mobCount ?? 1},body:{durationMs},effectEndMs,extraReuseMs:0,
        nodes:deadlines.map(atMs=>({atMs,operation:'release',lines:1})),
        ...(projectile && {projectile}), ...(id===buttons.leftBumper && {stun:{chance:100,durationMs:level.time*1000}}),
        ...(id===buttons.east && {charge:{action:'dash'}})};
    }
    const set = versionSkillSet(role,{buttons,energy,definitions,sounds,tracks,chargeBar});
    const equipment = equipmentReference(role,avatar,locomotionActions);
    const preset = {avatar,locomotionActions,equipment,set};
    const preview = {parts,transparent,actor:idleActor(preset),equipment,skillSet:{id:role,revision:set.revision},
      forms:{normal:{bindings:buttons},energy:{bindings:energized}},skills};
    return {preset,preview,resources};
  };
}
