import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {castTimeline} from '../../../src/simulation/skills/cast-effects.mjs';
import {DAWN,DAWN_MARKERS,DAWN_STUN_MS,dawnLimits,dawnLines,dawnOff,dawnOn} from '../../../src/simulation/skills/dawn-warrior.mjs';
import {equipmentReference,presetRoot} from './content.mjs';
import {buildSkillContent} from './skill-content.mjs';
import {versionSkillSet} from './skill-plan.mjs';
import {idleActor,skill} from './preview.mjs';

export async function buildDawnWarrior({root,parserRoot,player,wzRoot}) {
  const id = 'dawn-warrior';
  const out = resolve(root,id);
  const args = ['-B','-X','utf8',resolve(presetRoot,'extract_dawn.py'),parserRoot,out];
  if (wzRoot) args.push('--wz',wzRoot);
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python',args));
  const {avatar:source,sounds,parts,clips,resources,locomotion} = await buildSkillContent(out,evidence,player);
  const avatar = structuredClone(source);
  for (const page of Object.values(avatar.data.sprites.pages)) page.resource.key = id+'/'+page.resource.key;
  for (const entry of resources) if (entry.namespace==='resource.Avatar') entry.key = id+'/'+entry.key;
  const pose = action => avatar.children.find(n=>n.attrs.name===action).data.clip;
  const tracks = [], definitions = {}, skills = {};
  const trail = evidence.skills[DAWN.strong].data.trail;
  const variants = Object.entries(trail).map(([action,{lt,rb}])=>{
    const clip = pose(action);
    assert.equal(actionDuration(clip),800);
    return {action,area:{lt,rb},atMs:800-clip.frames.at(-1).durationMs};
  });
  for (const [path,clip] of Object.entries(clips)) {
    const [owner,branch,variant] = path.split('/');
    if (branch==='state') continue;
    const data = path.split('/').slice(1).reduce((node,key)=>node[key],evidence.skills[owner].data);
    const alpha = clip.frames.map((_,i)=>{
      const {a0,a1} = data[i];
      return a0===undefined && a1===undefined ? null : {a0:a0??255,a1:a1??255};
    });
    const base = {branch,clip,behind:data.z<0,startMs:0,endMs:actionDuration(clip),
      ...(alpha.some(Boolean) && {alpha})};
    if (branch==='trail') {
      const startMs = variants.find(v=>v.action===variant).atMs;
      for (const key of [DAWN.strong,DAWN.group,DAWN.panic])
        tracks.push({...base,id:key,pose:variant,startMs,endMs:startMs+base.endMs});
    } else if (branch==='hit') {
      tracks.push({...base,id:'hit'+owner,variant:Number(variant),slots:dawnLimits[owner],
        ...(data.pos!==undefined && {pos:data.pos}),...(data.hitAfter && {hitAfter:data.hitAfter})});
    } else if (branch==='mob') {
      tracks.push({...base,id:'mob'+owner,slots:DAWN_MARKERS,pos:data.pos,repeat:data.repeat});
    } else if (branch==='ball') tracks.push({...base,id:'ball'+owner});
    else tracks.push({...base,id:owner,...(branch==='finish' && {finish:Number(variant)})});
  }
  const orbit = {...clips[DAWN.combo+'/state'],frames:[...clips[DAWN.combo+'/state'].frames,...clips[DAWN.advanced+'/state'].frames]};
  assert.equal(orbit.frames.length,12);
  tracks.push({id:'comboOrbit',branch:'state',slots:11,clip:orbit,behind:false,startMs:0,endMs:actionDuration(orbit)});
  for (const [key,{rank,name,level,action}] of Object.entries(evidence.skills)) {
    skills[key] = skill(key,rank,name,resources.find(e=>e.key==='skill/'+key+'/icon'));
    if (key===DAWN.advanced || key===DAWN.combo) continue;
    if (key===DAWN.shout) assert.equal(level.time*1000,DAWN_STUN_MS);
    const body = {durationMs:actionDuration(pose(action ?? variants[0].action))};
    const blade = key===DAWN.blade;
    const area = blade ? {lt:[-level.range,-28],rb:[0,-28],ray:true}
      : action ? {lt:level.lt,rb:level.rb} : variants[0].area;
    const atMs = action ? castTimeline(evidence.bodyFrames[action],body.durationMs).atMs : variants[0].atMs;
    const dawn = {id:key,action:action ?? variants[0].action,area,atMs,damage:level.damage,...(!action && {variants})};
    const effectEndMs = Math.max(...tracks.filter(t=>t.id===key).map(t=>t.endMs));
    assert.deepEqual([level.mobCount??1,level.attackCount??1],[dawnLimits[key],dawnLines(key)]);
    definitions[key] = {version:1,revision:'cms079-r1-'+key+'-'+rank,id:key,rank,action:dawn.action,area,
      body,level:{...level,mobCount:dawnLimits[key]},nodes:[{operation:'release',atMs}],effectEndMs,dawn,
      ...(blade && {projectile:{mode:'blade',range:level.range,limit:level.mobCount,start:70,top:-28,bottom:-28,speed:1000/1.5}}),
      ...(key===DAWN.shout && {stun:{chance:level.prop,durationMs:level.time*1000}})};
  }
  // Soul Blade's hop is authored as `move` on the injected blade rows (CMS079
  // 00002000.img/blade, wzpy tuple vectors). A lost displacement fails the build here.
  assert.deepEqual(pose('blade').frames.map(frame => frame.move ?? null),
    [[-1,-4],[6,-13],[11,-27],[11,-32],[11,-33],[11,-34],[11,-34],[16,0]]);
  const {action,rank} = evidence.skills[DAWN.combo];
  const advanced = evidence.skills[DAWN.advanced];
  const combo = {id:DAWN.combo,rank,action,body:{durationMs:actionDuration(pose(action))},
    icon:skills[DAWN.combo].icon,effectEndMs:actionDuration(clips[DAWN.combo+'/effect']),
    advanced:{id:DAWN.advanced,rank:advanced.rank,level:advanced.level}};
  const set = versionSkillSet(id,{sounds,buttons:dawnOff,definitions,tracks,combo});
  const locomotionActions = {...locomotion,sit:'sit'};
  const equipment = equipmentReference(id,avatar,locomotionActions);
  const preset = {avatar,set,equipment,locomotionActions};
  const preview = {parts,actor:idleActor(preset),equipment,skillSet:{id,revision:set.revision},
    forms:{normal:{bindings:dawnOff}},charged:dawnOn,skills};
  return {preset,preview,resources};
}
