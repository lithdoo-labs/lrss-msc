/** Adapts already admitted World Travel content. Source Plans stay private to the product. */
import {defineAction,defineBody,defineMap,defineMobTemplate} from '../../../../../src/simulation/contracts/definitions.mjs';
import {PlayerSkillRegistry,MobSkillRegistry} from '../../../../../src/simulation/skills/skill-registry.mjs';
import {FORM_ATTACKS} from '../avatar/form-skills.mjs';
import {ATTACK_PRESENTATIONS} from '../avatar/avatar-body-action.mjs';
const maps=new WeakMap(),players=new WeakMap(),bindings=new WeakMap();
export function playerDefinitions(content) {
  let registry=players.get(content);if(registry)return registry;
  registry=new PlayerSkillRegistry({capabilities:['attack']});
  for(const [id,policy] of Object.entries(content.policy.skills))registry.register({version:1,id,
    revision:content.compatibilityStamp,action:(content.skills[id].body ?? 'morph')+'/'+(content.skills[id].action ?? (FORM_ATTACKS[id] ?? ATTACK_PRESENTATIONS[id]).action),requires:['attack'],
    nodes:policy.nodeTimesMs.map(atMs=>({atMs,operation:'attack'}))});
  players.set(content,registry);return registry;
}
export function mobDefinition(binding) {
  let value=bindings.get(binding);if(value)return value;
  const registry=new MobSkillRegistry({capabilities:[binding.family]});
  value=registry.register({version:1,id:`${binding.skillId}:${binding.level}`,revision:JSON.stringify([binding.family,binding.action,binding.geometry,binding.releaseAgeMs,binding.bodyDurationMs,binding.bodyExitAgeMs,binding.durationMs,binding.sourceFields??null]),
    family:binding.family,requires:[binding.family],action:binding.action,
    bodyDurationMs:binding.bodyDurationMs,bodyExitAgeMs:binding.bodyExitAgeMs,
    events:[{atMs:binding.releaseAgeMs,operation:binding.family}]});
  bindings.set(binding,value);return value;
}
export function mapDefinitions(plan) {
  let value=maps.get(plan);if(value)return value;
  const actions=[],bodies=[],templates=[],skills=[];
  const revision=plan.compatibilityStamp;
  for(const template of plan.templates){
    const actionIds=[];
    for(const [name,action] of Object.entries(template.actions)){
      const id=`${template.templateId}/${name}`;actionIds.push(id);
      actions.push(defineAction({version:1,id,revision,playback:action.playback.mode,
        frames:action.frames.map(frame=>({durationMs:frame.durationMs,geometry:frame.contactFrame?.mainRect?[{purpose:'main-body',rect:frame.contactFrame.mainRect}]:[]}))}));
    }
    bodies.push(defineBody({version:1,id:template.templateId,revision,actions:actionIds,
      movement:{kind:template.motionKind,speedPercent:template.speedPercent}}));
    const adopted=(template.skillBindings??[]).map(mobDefinition);skills.push(...adopted);
    templates.push(defineMobTemplate({version:1,id:template.templateId,revision,body:template.templateId,skills:adopted.map(s=>s.id),
      bindings:adopted.map((s,index)=>({slot:String(index),skill:s.id,revision:s.revision,action:`${template.templateId}/${s.action}`}))}));
  }
  const map=defineMap({version:1,id:plan.mapId,revision,slots:plan.placements.map(p=>({id:p.placementId,template:p.templateId,
    placement:{kind:p.kind,x:p.worldX,y:p.worldY,facing:p.facing}})),geometry:{bounds:plan.worldBounds,
      supports:plan.footholdCollisionPlan.segments.map(s=>Object.fromEntries(['id','x1','y1','x2','y2','layer','platform','prev','next'].filter(k=>s[k]!==undefined).map(k=>[k,s[k]])))},movement:plan.motionConfig});
  value=Object.freeze({map,actions:Object.freeze(actions),bodies:Object.freeze(bodies),templates:Object.freeze(templates),skills:Object.freeze(skills)});
  maps.set(plan,value);return value;
}

export function playerBodies(skillPlan,avatar,revision){
  const actions=[];
  const geometry=frame=>[...(frame?.mainRect?[{purpose:'main-body',rect:frame.mainRect}]:[]),
    ...(frame?.contactRects??[]).map(({index,...rect})=>({purpose:'contact',rect}))];
  for(const child of avatar.children??[]){
    if(child.tag!=='ms-action')continue;
    const name=child.attrs.name,clip=child.data.clip;
    actions.push(defineAction({version:1,id:'avatar/'+name,revision,playback:clip.playback.mode,
      frames:clip.frames.map(f=>({durationMs:f.durationMs,geometry:[{purpose:'main-body',rect:name==='prone'?skillPlan.contact.ordinary.prone:skillPlan.contact.ordinary.standing}]}))}));
  }
  const forms = skillPlan.forms ? Object.values(skillPlan.forms).filter(f=>f.morphId) : [{...skillPlan.morph,contact:skillPlan.contact}];
  const bodyIds = ['avatar'];
  for (const form of forms) {
    const prefix = form.morphId ? 'morph/'+form.morphId : 'morph';
    bodyIds.push(prefix);
    for(const [name,clip] of Object.entries(form.actions))actions.push(defineAction({version:1,id:prefix+'/'+name,revision,
    playback:clip.playback.mode,frames:clip.frames.map((f,i)=>({durationMs:f.durationMs,geometry:geometry(form.contact.morph[name][i])}))}));
  }
  const bodies=bodyIds.map(id=>defineBody({version:1,id,revision,actions:actions.filter(a=>a.id.startsWith(id+'/')).map(a=>a.id)}));
  return Object.freeze({actions:Object.freeze(actions),bodies:Object.freeze(bodies)});
}
