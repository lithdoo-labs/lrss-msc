import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {actionDuration} from '../../../src/simulation/execution/action-state.mjs';
import {buildPlayerContactPlan} from '../../../src/simulation/contact/contact-plan.mjs';
import {BATTLESHIP, CAPTAIN_SHOTS, GRENADE, GRENADE_LIMIT} from '../../../src/simulation/skills/captain.mjs';
import {composeInternalPaintPlan} from '../../../src/presentation/components/ms-avatar/src/compose-internal-plan.mjs';
import {seekClipPresentation} from '../../../src/presentation/components/ms-avatar/src/presentation-timing.mjs';
import {avatarVisualItems, avatarVisualRects} from '../../../src/presentation/components/ms-avatar/src/visual-geometry.mjs';
import {validateEffectData, validateMorphData} from '../../../src/presentation/components/ms-skill-visual/src/validate.mjs';
import {equipmentReference, presetRoot, sha256} from './content.mjs';
import {idleActor, skill} from './preview.mjs';
import {buildSkillContent, keyDownBar, resourceEntry} from './skill-content.mjs';
import {versionSkillSet} from './skill-plan.mjs';

const role = 'captain';
const buttons = {leftBumper:'5201004',rightBumper:'5210000',east:BATTLESHIP,north:GRENADE};
const armed = {leftBumper:'5221007',rightBumper:'5221008',east:'cancel',north:'inherit'};
const throwMs = 300;
const releases = {'5201004':90, '5210000':90, [GRENADE]:0, '5221007':180, '5221008':600};

// The flag and muzzle flashes are authored relative to the gun at release.
// Convert once to the actor origin so both games can mirror the whole clip about the feet.
function alignGunEffects(avatar, actions, skills, clips) {
  const plan = composeInternalPaintPlan(avatar.data, actions);
  for (const id of [buttons.leftBumper, buttons.rightBumper]) {
    const {action} = skills[id];
    const {frameIndex} = seekClipPresentation(actions[action], releases[id]);
    const frame = plan.actions[action].frames[frameIndex];
    const {layout} = avatarVisualItems(frame, plan.zOrder);
    const muzzle = layout.anchors.get('muzzle');
    assert.ok(muzzle, 'Missing muzzle at release of ' + action);
    const clip = clips[id + '/effect'];
    const [point] = avatarVisualRects(frame, layout,
      [{left:muzzle[0], top:muzzle[1], width:0, height:0}], clip.sourceFacing);
    for (const image of clip.frames) {
      image.origin = [image.origin[0] - point.left, image.origin[1] - point.top];
    }
    validateEffectData({clip});
  }
}

// Use the same atlas crop, anchor placement, z order and hidden-layer filter as the live avatar.
function riderLayers(avatar, resources) {
  const sit = avatar.children.find(node=>node.attrs.name==='sit').data.clip;
  const plan = composeInternalPaintPlan(avatar.data, {sit});
  const {layout, positioned, skipped} = avatarVisualItems(plan.actions.sit.frames[0],
    plan.zOrder, plan.expression.frames[0].layers);
  assert.deepEqual(skipped, []);
  const [x,y] = layout.anchors.get('navel');
  const pages = {};
  const layers = positioned.map(({layer,left,top})=>{
    const {key,namespace} = layer.resource;
    pages[key] ??= resources.find(r=>r.key===key && r.namespace===namespace).body;
    return {page:key,source:layer.source,left:left-x,top:top-y};
  });
  return {pages,layers};
}

async function buildShip(out, avatar, resources) {
  const dir = resolve(out,'ship');
  const frames = JSON.parse(execFileSync(process.env.PYTHON ?? 'python',
    ['-B','-X','utf8',resolve(presetRoot,'compose_captain.py'),dir],
    {input:JSON.stringify(riderLayers(avatar,resources))}));
  const bytes = await readFile(resolve(dir,'ship.png'));
  const size = [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  const entry = resourceEntry('resource.Skill','skill/'+BATTLESHIP+'/ship/0','image/png',bytes);
  resources.push(entry);
  const resource = {namespace:entry.namespace,key:entry.key,contentVersion:'sha256:'+sha256(bytes)};
  const actions = {}, rows = [];
  // The ship has no separate climbing or seated art. Stay aboard and use its idle pose.
  const aliases = {stand:'stand1',walk:'walk1',jump:'jump',fly:'fly',prone:'stand1',sit:'stand1',
    rope:'stand1',ladder:'stand1',alert:'stand1',dash:'stand1',cannon:'cannon',torpedo:'torpedo'};
  for (const [name, key] of Object.entries(aliases)) {
    const mode = ['dash','jump','cannon','torpedo'].includes(name) ? 'hold' : 'loop';
    const action = actions[name] = {sourceFacing:'left',playback:{mode},frames:[]};
    const source = name === 'dash' ? frames[key].slice(0,1) : frames[key];
    for (const {properties, ...frame} of source) {
      assert.deepEqual(size,[frame.pageWidth,frame.pageHeight]);
      rows.push({action:name,frame:String(action.frames.length),properties});
      action.frames.push({...frame,resource,...(name==='dash' && {durationMs:throwMs})});
    }
  }
  validateMorphData({actions});
  assert.deepEqual([actionDuration(actions.cannon),actionDuration(actions.torpedo)],[780,990]);
  return {bindings:armed,enterSkill:BATTLESHIP,morphId:'1932000',actions,
    contact:buildPlayerContactPlan(rows,actions),stats:{speed:0,jump:0}};
}

// Reserve separate slots for overlapping volleys, timed hits and independent grenade flights.
const slots = {
  '5201004':{hit:6,mob:18},
  '5210000':{hit:6,ball:6},
  '5221007':{hit:8,ball:8},
  '5221008':{hit:12,ball:2},
  [GRENADE]:{ball:GRENADE_LIMIT,special:GRENADE_LIMIT,hit:6*GRENADE_LIMIT},
};

function skillTracks(clips, skills) {
  return Object.entries(clips).map(([path,clip])=>{
    const [owner,branch,variant] = path.split('/');
    const data = skills[owner].data[branch];
    const source = variant === undefined ? data : data[variant];
    const alpha = clip.frames.map((_,i)=>{
      const {a0,a1} = source[i];
      return a0===undefined && a1===undefined ? null : {a0,a1};
    });
    const lanes = slots[owner]?.[branch];
    return {id:lanes ? branch+owner : owner,branch,clip,behind:source.z<0,startMs:0,endMs:actionDuration(clip),
      ...(lanes && {slots:lanes}), ...(alpha.some(Boolean) && {alpha}),
      ...(source.pos!==undefined && {pos:source.pos}), ...(source.repeat!==undefined && {repeat:source.repeat})};
  });
}

export async function buildCaptain({root,parserRoot,player,wzRoot}) {
  const out = resolve(root,role);
  const args = ['-B','-X','utf8',resolve(presetRoot,'extract_captain.py'),parserRoot,out];
  if (wzRoot) args.push('--wz',wzRoot);
  const evidence = JSON.parse(execFileSync(process.env.PYTHON ?? 'python',args));
  const assets = await buildSkillContent(out,evidence,player);
  const {resources,sounds,parts,clips} = assets;
  const avatar = structuredClone(assets.avatar);
  for (const page of Object.values(avatar.data.sprites.pages)) page.resource.key = role+'/'+page.resource.key;
  for (const entry of resources) if (entry.namespace==='resource.Avatar') entry.key = role+'/'+entry.key;
  const normal = Object.fromEntries(avatar.children.map(node=>[node.attrs.name,node.data.clip]));
  // dash is a 1 ms alias supplied for charge preparation. The release has its own brief body lock.
  assert.equal(actionDuration(normal.dash),1);
  normal.dash.frames[0].durationMs = throwMs;
  const ship = await buildShip(out,avatar,resources);
  const forms = {normal:{bindings:buttons},armed:ship};
  alignGunEffects(avatar,normal,evidence.skills,clips);
  const tracks = skillTracks(clips,evidence.skills);
  const definitions = {}, skills = {};
  for (const [id,{action,name,rank,level}] of Object.entries(evidence.skills)) {
    skills[id] = skill(id,rank,name,resources.find(r=>r.key==='skill/'+id+'/icon'));
    if (id === BATTLESHIP) continue;
    const form = Object.values(armed).includes(id) ? 'armed' : 'normal';
    const durationMs = actionDuration((form==='normal' ? normal : ship.actions)[action]);
    const effectEndMs = Math.max(...tracks.filter(t=>t.id===id).map(t=>t.endMs));
    const atMs = releases[id], throwing = CAPTAIN_SHOTS[id];
    const area = level.lt ? {lt:level.lt,rb:level.rb} : {lt:[-level.range,-28],rb:[0,-28],ray:true};
    const mobCount = level.mobCount ?? 1;
    assert.ok(durationMs>atMs && effectEndMs>0);
    if (throwing) assert.deepEqual([throwing.actions[0],throwing.range,throwing.count,throwing.limit],
      [action,level.range ?? -area.lt[0],level.bulletCount ?? 1,mobCount]);
    definitions[id] = {version:1,revision:'cms079-r1-'+id+'-'+rank,id,rank,action,form,area,
      level:{...level,mobCount},body:{durationMs},effectEndMs,extraReuseMs:0,nodes:[{atMs,operation:'release'}],
      ...(throwing && {throwing}), ...(id===buttons.leftBumper && {stun:{chance:level.prop,durationMs:level.time*1000}})};
  }
  const set = versionSkillSet(role,{forms,buttons,definitions,tracks,sounds,chargeBar:await keyDownBar(out,resources,'KeyDownBar')});
  const locomotionActions = {...assets.locomotion,sit:'sit'};
  const equipment = equipmentReference(role,avatar,locomotionActions);
  const preset = {avatar,locomotionActions,set,equipment};
  const preview = {parts,actor:idleActor(preset),equipment,skillSet:{id:role,revision:set.revision},skills,
    forms:{normal:{bindings:buttons},armed:{bindings:armed}}};
  return {preset,preview,resources};
}
